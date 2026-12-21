export const bucketOf = r => (r <= 5 ? '0-5' : r <= 10 ? '6-10' : '11+');
const ORDER = ['0-5', '6-10', '11+'];
export const pointsFor = (guess, runs) => [10, 3, 0][Math.abs(ORDER.indexOf(guess) - ORDER.indexOf(bucketOf(runs)))];
export function scorecard(balls) {
  const runs = balls.reduce((s, b) => s + b.runs, 0), legal = balls.filter(b => b.legal).length;
  return { runs, wickets: balls.filter(b => b.wicket).length, overs: `${Math.floor(legal / 6)}.${legal % 6}`, runRate: legal ? +(runs * 6 / legal).toFixed(2) : 0 };
}
export const legalIn = (balls, over) => balls.filter(b => b.over_no === over && b.legal).length;
export const inningsOver = balls => scorecard(balls).wickets >= 10 || legalIn(balls, 20) >= 6;
export function nextBall(balls, rand = Math.random) {
  const over_no = Math.floor(balls.filter(b => b.legal).length / 6) + 1;
  const wickets = balls.filter(b => b.wicket).length;
  const r = rand(), wide = r < 0.05, wicket = !wide && r > 0.94;
  const runs = wide ? 1 : wicket ? 0 : [0, 0, 1, 1, 1, 2, 4, 6][Math.floor(rand() * 8)];
  return { over_no, legal: !wide, runs, wicket, extra: wide ? 'wide' : null, batter: `Batter ${wickets + 1}`, bowler: `Bowler ${(over_no - 1) % 5 + 1}` };
}
