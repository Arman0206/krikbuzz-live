// Usage: node scripts/cluster.js <urlA> <urlB>   (two instances sharing one database and one Redis)
import WebSocket from 'ws';
const [A, B] = process.argv.slice(2), sleep = ms => new Promise(r => setTimeout(r, ms));
const ok = (name, pass) => { console.log(`${pass ? 'PASS' : 'FAIL'} ${name}`); if (!pass) process.exitCode = 1; };
const call = async (base, path, body, token) => {
  const res = await fetch(base + path, body ? { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + token }, body: JSON.stringify(body) } : {});
  return { status: res.status, ...(await res.json()) };
};
const since = (await call(A, '/api/matches')).matches[0].lastSeq;
const got = [[], []], chats = [];
const sockets = [A, B].map((base, i) => {
  const ws = new WebSocket(`${base.replace('http', 'ws')}/ws?matchId=demo&since=${since}`);
  ws.on('message', d => { const m = JSON.parse(d); if (m.type === 'ball') got[i].push(m.seq); if (m.type === 'chat' && i === 1) chats.push(m.text); });
  return ws;
});
await sleep(1000);
const user = { email: `c${Date.now()}@x.io`, password: 'password123', name: 'Cluster' };
const { token } = await call(A, '/api/auth/signup', user, '');
const text = `hello ${Date.now()}`;
const statuses = [];
for (let i = 0; i < 6; i++) statuses.push((await call(i % 2 ? B : A, '/api/matches/demo/chat', { text: i ? `${text} ${i}` : text }, token)).status);
ok('chat sent on one instance reaches fans on the other', (await sleep(500), chats.includes(text)));
ok('chat limit is shared: the 6th message is refused', statuses.filter(s => s === 201).length === 5 && statuses[5] === 429);
const m = (await call(B, '/api/matches')).matches[0];
const body = { innings: m.innings, over: m.over + 1, bucket: '6-10' };
const first = await call(B, '/api/matches/demo/predictions', body, token), again = await call(A, '/api/matches/demo/predictions', body, token);
ok('prediction accepted once across both instances', (first.status === 201 && again.status === 409) || m.over >= 20);
await sleep(10000);
const inOrder = s => s.every((n, i) => !i || n === s[i - 1] + 1);
ok('both instances deliver every ball in order', got.every(s => s.length >= 4 && s[0] === since + 1 && inOrder(s)));
ok('only one simulator is running (about one ball per 2.5 s)', got[0].length <= 7);
sockets.forEach(ws => ws.close());
