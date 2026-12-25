// Everything that must be shared between instances. With no REDIS_URL it all stays in memory, as before.
import { randomUUID } from 'node:crypto';
const id = randomUUID(), url = process.env.REDIS_URL;
let pub, sub, leader = !url;
if (url) {
  const { createClient } = await import('redis');
  pub = createClient({ url });
  sub = pub.duplicate();
  for (const c of [pub, sub]) c.on('error', e => console.error('redis', e.message));
  await Promise.all([pub.connect(), sub.connect()]);
}

// Fan-out: publish once, and every instance (including this one) delivers to its own sockets.
let deliver = () => {};
export async function onMessage(fn) {
  deliver = fn;
  if (sub) await sub.subscribe('krikbuzz', raw => { const { matchId, msg } = JSON.parse(raw); deliver(matchId, msg); });
}
export async function publish(matchId, msg) {
  if (!pub) return deliver(matchId, msg);
  await pub.publish('krikbuzz', JSON.stringify({ matchId, msg })).catch(e => console.error('publish', e.message));
}

// Leader election: only the leader runs the simulator. The key expires, so another instance takes over if it dies.
const RENEW = "if redis.call('get', KEYS[1]) == ARGV[1] then return redis.call('pexpire', KEYS[1], ARGV[2]) end return 0";
const RELEASE = "if redis.call('get', KEYS[1]) == ARGV[1] then return redis.call('del', KEYS[1]) end return 0";
export const isLeader = () => leader;
async function elect() {
  try {
    const mine = await pub.eval(RENEW, { keys: ['krikbuzz:leader'], arguments: [id, '6000'] });
    leader = !!mine || !!(await pub.set('krikbuzz:leader', id, { NX: true, PX: 6000 }));
  } catch { leader = false; }
}
if (pub) { await elect(); setInterval(elect, 2000); }

// A lock across instances, so bowling and predictions never interleave. It expires if its holder dies.
export async function withLock(fn) {
  if (!pub) return fn();
  const token = randomUUID();
  for (let i = 0; !(await pub.set('krikbuzz:lock', token, { NX: true, PX: 10_000 })); i++) {
    if (i > 750) throw new Error('lock timeout');
    await new Promise(r => setTimeout(r, 20));
  }
  try { return await fn(); }
  finally { await pub.eval(RELEASE, { keys: ['krikbuzz:lock'], arguments: [token] }); }
}

// Sliding-window limit, shared by all instances. True means the caller is over the limit.
const LIMIT = `redis.call('zremrangebyscore', KEYS[1], 0, ARGV[1] - ARGV[2])
if redis.call('zcard', KEYS[1]) >= tonumber(ARGV[3]) then return 1 end
redis.call('zadd', KEYS[1], ARGV[1], ARGV[4])
redis.call('pexpire', KEYS[1], ARGV[2])
return 0`;
const hits = new Map();
export async function limited(key, max, ms) {
  const now = Date.now();
  if (pub) return !!(await pub.eval(LIMIT, { keys: ['krikbuzz:rl:' + key], arguments: [String(now), String(ms), String(max), randomUUID()] }));
  const recent = (hits.get(key)?.times || []).filter(t => now - t < ms);
  if (recent.length >= max) return true;
  hits.set(key, { times: [...recent, now], until: now + ms });
  return false;
}
setInterval(() => { for (const [key, h] of hits) if (h.until < Date.now()) hits.delete(key); }, 60_000).unref();

// Commentary uses the LLM only while someone is watching, on any instance.
export const markWatched = () => pub?.set('krikbuzz:watched', '1', { PX: 5000 }).catch(() => {});
export const watchedElsewhere = async () => !!(pub && (await pub.exists('krikbuzz:watched')));
