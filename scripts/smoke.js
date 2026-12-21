import WebSocket from 'ws';
const base = process.argv[2] || 'http://localhost:3000';
const post = (path, body, token) => fetch(base + path, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` }, body: JSON.stringify(body) });
const ok = (name, pass) => { console.log(pass ? 'PASS' : 'FAIL', name); if (!pass) process.exitCode = 1; };
ok('health', (await (await fetch(base + '/api/health')).json()).status === 'ok');
const { token } = await (await post('/api/auth/signup', { email: `t${Date.now()}@x.com`, password: 'password123', name: 'Test' })).json();
ok('signup', !!token);
ok('fan cannot simulate', (await post('/api/matches/demo/simulate', {}, token)).status === 403);
ok('abuse blocked', (await post('/api/matches/demo/chat', { text: 'you idiot' }, token)).status === 422);
const codes = [];
for (let i = 0; i < 5; i++) codes.push((await post('/api/matches/demo/chat', { text: 'good shot' }, token)).status);
ok('rate limit', codes.at(-1) === 429);
const { matches: [m] } = await (await fetch(base + '/api/matches')).json();
const got = await Promise.all(Array.from({ length: 50 }, () => new Promise(done => {
  const ws = new WebSocket(`${base.replace('http', 'ws')}/ws?matchId=demo&since=${m.lastSeq}`), seqs = [];
  ws.on('message', d => { const x = JSON.parse(d); if (x.type === 'ball') seqs.push(x.seq); });
  setTimeout(() => { ws.close(); done(seqs); }, 9000);
})));
ok('50 clients get ordered balls with no gaps', got.every(s => s.length >= 2 && s.every((n, i) => n === m.lastSeq + 1 + i)));
