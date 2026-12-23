// Usage: npm run load -- <url> [clients=500] [seconds=30]
// Opens many WebSocket fans and measures, for every ball, how long after the FIRST fan got it the other fans got it.
import WebSocket from 'ws';
const base = process.argv[2] || 'http://localhost:3000';
const N = Number(process.argv[3]) || 500, SECS = Number(process.argv[4]) || 30;
const pct = (a, p) => a.length ? a.slice().sort((x, y) => x - y)[Math.min(a.length - 1, Math.floor(a.length * p))] : 0;
const { matches: [m] } = await (await fetch(base + '/api/matches')).json();
const first = new Map(), ramp = new Set(), spread = [], seen = [], sockets = [];
let failed = 0, measuring = false; // balls first seen while fans were still connecting are not timed
const connect = i => new Promise(done => {
  const ws = new WebSocket(`${base.replace('http', 'ws')}/ws?matchId=demo&since=${m.lastSeq}`);
  seen[i] = [];
  ws.on('open', done);
  ws.on('error', () => { failed++; done(); });
  ws.on('message', d => {
    const t = performance.now(), x = JSON.parse(d);
    if (x.type !== 'ball') return;
    seen[i].push(x.seq);
    if (!first.has(x.seq)) { first.set(x.seq, t); if (!measuring) ramp.add(x.seq); }
    if (!ramp.has(x.seq)) spread.push(t - first.get(x.seq));
  });
  sockets.push(ws);
});
for (let i = 0; i < N; i += 50) await Promise.all(Array.from({ length: Math.min(50, N - i) }, (_, k) => connect(i + k)));
measuring = true;
console.log(`connected ${sockets.length - failed}/${N} fans, listening for ${SECS}s...`);
await new Promise(r => setTimeout(r, SECS * 1000));
sockets.forEach(ws => ws.close());
const balls = first.size, complete = seen.filter(s => s.length >= balls - 1 && s.every((n, i) => i === 0 || n === s[i - 1] + 1)).length;
console.log(`balls bowled: ${balls} (${balls - ramp.size} timed, ${ramp.size} during connect)`);
console.log(`deliveries over 1000 ms: ${spread.filter(x => x > 1000).length} of ${spread.length}`);
console.log(`fans with every ball, in order: ${complete}/${N - failed}`);
console.log(`fan-out spread (last fan minus first fan, ms): p50 ${pct(spread, .5).toFixed(1)}  p95 ${pct(spread, .95).toFixed(1)}  max ${Math.max(0, ...spread).toFixed(1)}`);
process.exit(failed ? 1 : 0);
