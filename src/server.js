import express from 'express';
import http from 'node:http';
import fs from 'node:fs';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import pg from 'pg';
import { WebSocketServer } from 'ws';
import * as R from './rules.js';
import * as AI from './ai.js';
import { answer } from './answer.js';
import { highlights } from './summary.js';
const { DATABASE_URL, JWT_SECRET, ADMIN_EMAIL, ADMIN_PASSWORD, PORT = 3000 } = process.env;
if (!DATABASE_URL || !JWT_SECRET) throw new Error('Set DATABASE_URL and JWT_SECRET');
const db = new pg.Pool({ connectionString: DATABASE_URL });
db.on('error', console.error);
const q = async (sql, args) => (await db.query(sql, args)).rows;
await db.query(fs.readFileSync(new URL('./schema.sql', import.meta.url), 'utf8'));
if (ADMIN_EMAIL && ADMIN_PASSWORD)
  await q(`insert into users(email,name,hash,role) values($1,'Admin',$2,'admin') on conflict do nothing`, [ADMIN_EMAIL.toLowerCase(), await bcrypt.hash(ADMIN_PASSWORD, 10)]);
const app = express();
app.set('trust proxy', 1); // behind Render's proxy, so req.ip is the real client
app.use(express.json({ limit: '10kb' }), express.static('public'));
const server = http.createServer(app);
const wss = new WebSocketServer({ server, path: '/ws' });
const send = (ws, msg) => ws.readyState === 1 && ws.send(JSON.stringify(msg));
function broadcast(matchId, msg) {
  for (const ws of wss.clients) if (ws.matchId === matchId) ws.queue ? ws.queue.push(msg) : send(ws, msg);
}
// Replay is capped to the newest REPLAY_MAX balls after `since`, so a client asking from seq 0 cannot pull the whole table.
const REPLAY_MAX = Number(process.env.REPLAY_MAX) || 1000;
const KEEP_BALLS = Number(process.env.KEEP_BALLS) || 20000;
const ballsSince = (id, since) => q('select * from balls where match_id=$1 and seq > greatest($2::int, (select coalesce(max(seq),0) from balls where match_id=$1) - $3::int) order by seq', [id, since, REPLAY_MAX]);
const inningsBalls = id => q('select * from balls where match_id=$1 and innings=(select max(innings) from balls where match_id=$1) order by seq', [id]);
// Replay first while buffering live messages, so order is kept and nothing is missed.
wss.on('connection', async (ws, req) => {
  const params = new URL(req.url, 'http://x').searchParams;
  ws.queue = [];
  ws.matchId = params.get('matchId');
  ws.on('error', () => {});
  try {
    let last = parseInt(params.get('since'), 10) || 0;
    for (const b of await ballsSince(ws.matchId, last)) { send(ws, { type: 'ball', ...b }); last = b.seq; }
    for (const m of ws.queue) if (m.type !== 'ball' || m.seq > last) send(ws, m);
    ws.queue = null;
  } catch { ws.close(1011); }
});
// One queue for bowling and predictions, so they never interleave.
let chain = Promise.resolve();
const queued = fn => (chain = chain.catch(() => {}).then(fn));
async function current(id) {
  let balls = await inningsBalls(id), innings = balls.at(-1)?.innings || 1;
  if (balls.length && R.inningsOver(balls)) { innings++; balls = []; }
  return { balls, innings };
}
const bowl = () => queued(async () => {
  const { balls, innings } = await current('demo');
  const [{ seq }] = await q("select coalesce(max(seq),0)+1 as seq from balls where match_id='demo'");
  const b = { match_id: 'demo', seq, innings, ...R.nextBall(balls, Math.random, innings), commentary: null };
  const cols = Object.keys(b);
  await q(`insert into balls(${cols}) values(${cols.map((_, i) => '$' + (i + 1))})`, Object.values(b));
  const all = [...balls, b];
  // The demo match never ends, so drop old balls now and then to keep the database small.
  if (seq % 200 === 0) q('delete from balls where match_id=$1 and seq <= $2', ['demo', seq - KEEP_BALLS]).catch(console.error);
  broadcast('demo', { type: 'ball', ...b, score: R.scorecard(all) });
  if (R.legalIn(all, b.over_no) === 6 || R.inningsOver(all)) await settle(b, all);
  // Not awaited, like commentary: the summary never delays the feed.
  if (R.inningsOver(all)) summarise(innings, all).catch(console.error);
  // Not awaited: commentary never delays the live feed.
  // Gemini has a daily free quota, so it is only used while someone is watching.
  const watched = [...wss.clients].some(ws => ws.matchId === 'demo');
  (watched ? AI.commentary(b) : Promise.resolve(AI.template(b))).then(async text => {
    await q("update balls set commentary=$1 where match_id='demo' and seq=$2", [text, seq]);
    broadcast('demo', { type: 'commentary', seq, text });
  }).catch(console.error);
  return b;
});
async function summarise(innings, balls) {
  const facts = highlights(balls, innings);
  const watched = [...wss.clients].some(ws => ws.matchId === 'demo');
  const lines = watched ? await AI.wordHighlights(facts) : facts;
  await q("insert into summaries values('demo',$1,$2) on conflict do nothing", [innings, JSON.stringify(lines)]);
  broadcast('demo', { type: 'summary', innings, highlights: lines });
}
async function settle(b, balls) {
  const runs = balls.filter(x => x.over_no === b.over_no).reduce((s, x) => s + x.runs, 0);
  for (const bucket of ['0-5', '6-10', '11+'])
    await q('update predictions set points=$1 where match_id=$2 and innings=$3 and over_no=$4 and bucket=$5', [R.pointsFor(bucket, runs), b.match_id, b.innings, b.over_no, bucket]);
  broadcast(b.match_id, { type: 'leaderboard' });
}
const fail = (res, code, error) => res.status(code).json({ error });
// Login and signup are slow (bcrypt) and guessable: 20 attempts per 10 minutes per IP.
const authHits = new Map();
const authLimit = (req, res, next) => {
  const now = Date.now(), hits = (authHits.get(req.ip) || []).filter(t => now - t < 600_000);
  if (hits.length >= 20) return fail(res, 429, 'Too many attempts. Try again in a few minutes.');
  authHits.set(req.ip, [...hits, now]);
  next();
};
setInterval(() => { for (const [ip, hits] of authHits) if (!hits.some(t => Date.now() - t < 600_000)) authHits.delete(ip); }, 60_000).unref();
const auth = role => (req, res, next) => {
  try { req.user = jwt.verify(req.headers.authorization?.split(' ')[1], JWT_SECRET, { algorithms: ['HS256'] }); }
  catch { return fail(res, 401, 'Log in first'); }
  return role && req.user.role !== role ? fail(res, 403, 'Not allowed') : next();
};
const session = ({ id, email, name, role }) => ({ token: jwt.sign({ id, name, role }, JWT_SECRET, { expiresIn: '7d' }), user: { id, email, name, role } });
app.get('/api/health', (req, res) => res.json({ status: 'ok' }));
app.post('/api/auth/signup', authLimit, async (req, res) => {
  const { email, password, name } = req.body || {};
  if (![email, password, name].every(v => typeof v === 'string') || !email.includes('@') || password.length < 8 || !name.trim()) return fail(res, 400, 'Name, valid email and 8+ character password required');
  const [u] = await q('insert into users(email,name,hash) values($1,$2,$3) on conflict do nothing returning *', [email.toLowerCase(), name.trim().slice(0, 40), await bcrypt.hash(password, 10)]);
  return u ? res.status(201).json(session(u)) : fail(res, 409, 'Email already registered');
});
app.post('/api/auth/login', authLimit, async (req, res) => {
  const { email, password } = req.body || {};
  const [u] = await q('select * from users where email=$1', [String(email).toLowerCase()]);
  if (!u || !(await bcrypt.compare(String(password), u.hash))) return fail(res, 401, 'Wrong email or password');
  res.json(session(u));
});
app.get('/api/matches', async (req, res) => res.json({ matches: await Promise.all((await q('select * from matches')).map(async m => {
  const b = await inningsBalls(m.id);
  return { ...m, innings: b.at(-1)?.innings || 1, over: b.at(-1)?.over_no || 0, lastSeq: b.at(-1)?.seq || 0, score: R.scorecard(b) };
})) }));
app.param('id', async (req, res, next, id) => (await q('select 1 from matches where id=$1', [id])).length ? next() : fail(res, 404, 'No such match'));
app.get('/api/matches/:id/balls', async (req, res) => res.json({ balls: await ballsSince(req.params.id, parseInt(req.query.since, 10) || 0) }));
app.post('/api/matches/:id/predictions', auth(), async (req, res) => {
  const { innings, over, bucket } = req.body || {};
  if (!['0-5', '6-10', '11+'].includes(bucket) || !Number.isInteger(innings) || !Number.isInteger(over) || over < 1 || over > 20) return fail(res, 400, 'Invalid prediction');
  await queued(async () => {
    const now = await current(req.params.id);
    if (innings !== now.innings || over !== (now.balls.at(-1)?.over_no || 0) + 1) return fail(res, 409, 'Predictions are locked for that over');
    const rows = await q('insert into predictions(user_id,match_id,innings,over_no,bucket) values($1,$2,$3,$4,$5) on conflict do nothing returning *', [req.user.id, req.params.id, innings, over, bucket]);
    return rows.length ? res.status(201).json(rows[0]) : fail(res, 409, 'You already predicted this over');
  });
});
app.get('/api/matches/:id/summary', async (req, res) => res.json({ summary: (await q('select innings, highlights from summaries where match_id=$1 order by innings desc limit 1', [req.params.id]))[0] || null }));
app.get('/api/matches/:id/leaderboard', async (req, res) => res.json({ leaderboard: await q('select u.name, coalesce(sum(p.points),0)::int as points from predictions p join users u on u.id=p.user_id where match_id=$1 group by u.id order by points desc, u.name limit 20', [req.params.id]) }));
const recent = new Map();
setInterval(() => { for (const [id, times] of recent) if (!times.some(t => Date.now() - t < 10_000)) recent.delete(id); }, 60_000).unref();
app.get('/api/matches/:id/chat', async (req, res) => res.json({ messages: (await q('select c.id, u.name, c.text from chat c join users u on u.id=c.user_id where match_id=$1 order by c.id desc limit 30', [req.params.id])).reverse() }));
app.post('/api/matches/:id/chat', auth(), async (req, res) => {
  const text = typeof req.body?.text === 'string' ? req.body.text.trim() : '';
  if (!text || text.length > 300) return fail(res, 400, 'Message must be 1-300 characters');
  const times = (recent.get(req.user.id) || []).filter(t => Date.now() - t < 10_000);
  if (times.length >= 5) return fail(res, 429, 'Slow down: 5 messages per 10 seconds');
  recent.set(req.user.id, [...times, Date.now()]);
  if (await AI.isAbusive(text)) return fail(res, 422, 'Message blocked by moderation');
  const [m] = await q('insert into chat(match_id,user_id,text) values($1,$2,$3) returning id,text', [req.params.id, req.user.id, text]);
  const msg = { ...m, name: req.user.name };
  broadcast(req.params.id, { type: 'chat', ...msg });
  res.status(201).json(msg);
});
// Each question can cost an LLM call, so limit them: 10 per minute per user.
const asked = new Map();
setInterval(() => { for (const [id, times] of asked) if (!times.some(t => Date.now() - t < 60_000)) asked.delete(id); }, 60_000).unref();
app.post('/api/matches/:id/ask', auth(), async (req, res) => {
  const times = (asked.get(req.user.id) || []).filter(t => Date.now() - t < 60_000);
  if (times.length >= 10) return fail(res, 429, 'Slow down: 10 questions per minute');
  asked.set(req.user.id, [...times, Date.now()]);
  res.json({ answer: answer(await AI.intentOf(String(req.body?.question || '').slice(0, 200)), await inningsBalls(req.params.id)) });
});
app.post('/api/matches/:id/simulate', auth('admin'), async (req, res) => req.params.id === 'demo' ? res.json({ ball: await bowl() }) : fail(res, 400, 'Only demo is simulated'));
server.listen(PORT, () => console.log(`http://localhost:${PORT}`));
// Fixed-rate loop: waits only the time left in each 2.5 s slot, so slow database calls never pile up bowls.
(async function simulate() {
  for (;;) {
    const started = Date.now();
    await bowl().catch(console.error);
    await new Promise(r => setTimeout(r, Math.max(0, 2500 - (Date.now() - started))));
  }
})();