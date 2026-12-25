// Usage: npm run e2e -- <url>   (optional: ADMIN_EMAIL and ADMIN_PASSWORD env vars for the admin check)
import WebSocket from 'ws';
import { pointsFor } from '../src/rules.js';
const base = process.argv[2] || 'http://localhost:3000';
const call = (path, body, token) => fetch(base + path, { method: body ? 'POST' : 'GET',
  headers: { 'content-type': 'application/json', ...(token && { authorization: `Bearer ${token}` }) },
  body: body && JSON.stringify(body) });
const ok = (name, pass) => { console.log(pass ? 'PASS' : 'FAIL', name); if (!pass) process.exitCode = 1; };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const listen = (since, ms) => new Promise(done => {
  const ws = new WebSocket(`${base.replace('http', 'ws')}/ws?matchId=demo&since=${since}`), seqs = [], t0 = Date.now(), lag = [];
  ws.on('message', d => { const m = JSON.parse(d); if (m.type === 'ball') seqs.push(m.seq); });
  setTimeout(() => { ws.close(); done(seqs); }, ms);
});

// 1. Reconnect: connect, drop, wait for balls to be bowled, reconnect with the last seq seen.
const { matches: [m0] } = await (await call('/api/matches')).json();
const first = await listen(m0.lastSeq, 6000);
const last = first.at(-1) ?? m0.lastSeq;
await sleep(8000); // offline: balls keep being bowled
const second = await listen(last, 4000);
const consecutive = a => a.every((n, i) => i === 0 || n === a[i - 1] + 1);
ok('reconnect replays every missed ball in order', second.length >= 3 && second[0] === last + 1 && consecutive(second));
const { balls } = await (await call(`/api/matches/demo/balls?since=${last}`)).json();
ok('REST replay matches the WebSocket replay', balls.length >= second.length && balls[0].seq === last + 1);

// 2. Auth and roles
const email = `e2e${Date.now()}@x.com`;
const { token } = await (await call('/api/auth/signup', { email, password: 'password123', name: `E2E${Date.now() % 1e8}` })).json();
ok('duplicate email is rejected', (await call('/api/auth/signup', { email, password: 'password123', name: 'E2E' })).status === 409);
ok('wrong password is rejected', (await call('/api/auth/login', { email, password: 'wrongpass1' })).status === 401);
ok('no token means 401', (await call('/api/matches/demo/chat', { text: 'hi' })).status === 401);
ok('fan cannot simulate', (await call('/api/matches/demo/simulate', {}, token)).status === 403);
const { ADMIN_EMAIL: ae, ADMIN_PASSWORD: ap } = process.env;
if (ae && ap) {
  const admin = await (await call('/api/auth/login', { email: ae, password: ap })).json();
  ok('admin can simulate', (await call('/api/matches/demo/simulate', {}, admin.token)).status === 200);
}

// 3. Predictions: one per over, locked once that over has started
const { matches: [m] } = await (await call('/api/matches')).json();
const body = { innings: m.innings, over: m.over + 1, bucket: '6-10' };
const first1 = await call('/api/matches/demo/predictions', body, token);
if (first1.status === 201) {
  ok('prediction for the next over is accepted', true);
  ok('second prediction for the same over is rejected', (await call('/api/matches/demo/predictions', { ...body, bucket: '0-5' }, token)).status === 409);
} else ok('prediction for the next over is accepted (an over just started, rerun)', false);
ok('prediction for an over already started is locked', (await call('/api/matches/demo/predictions', { ...body, over: Math.max(1, m.over) }, token)).status === 409);
ok('invalid bucket is rejected', (await call('/api/matches/demo/predictions', { ...body, bucket: '99' }, token)).status === 400);

// 4. Scoring: wait for the predicted over to finish, then check the points (takes up to a minute)
if (first1.status === 201) {
  const me = (await (await call('/api/auth/login', { email, password: 'password123' })).json()).user.name;
  let over = [];
  for (let i = 0; i < 40 && over.filter(b => b.legal).length < 6; i++) {
    await sleep(2000);
    const { balls } = await (await call(`/api/matches/demo/balls?since=${m.lastSeq}`)).json();
    over = balls.filter(b => b.innings === body.innings && b.over_no === body.over);
  }
  await sleep(2000);
  const runs = over.reduce((s, b) => s + b.runs, 0), expected = pointsFor('6-10', runs);
  const row = (await (await call('/api/matches/demo/leaderboard')).json()).leaderboard.find(r => r.name === me);
  if (row) ok(`prediction scored: ${runs} runs gives ${expected} points`, row.points === expected);
  else console.log('SKIP scoring: not in the top 20 of the leaderboard, or the innings ended first');
}
