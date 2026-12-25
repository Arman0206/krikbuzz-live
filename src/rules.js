export const bucketOf = r => (r <= 5 ? '0-5' : r <= 10 ? '6-10' : '11+');
const ORDER = ['0-5', '6-10', '11+'];
export const pointsFor = (guess, runs) => [10, 3, 0][Math.abs(ORDER.indexOf(guess) - ORDER.indexOf(bucketOf(runs)))];
export function scorecard(balls) {
  const runs = balls.reduce((s, b) => s + b.runs, 0), legal = balls.filter(b => b.legal).length;
  return { runs, wickets: balls.filter(b => b.wicket).length, overs: `${Math.floor(legal / 6)}.${legal % 6}`, runRate: legal ? +(runs * 6 / legal).toFixed(2) : 0 };
}
export const legalIn = (balls, over) => balls.filter(b => b.over_no === over && b.legal).length;
export const inningsOver = balls => scorecard(balls).wickets >= 10 || legalIn(balls, 20) >= 6;
// Invented names, so no real player is given made-up statistics. Lions bat in odd innings, Tigers in even ones.
export const SQUADS = [
  ['Arjun Mehta', 'Kabir Rao', 'Vivaan Iyer', 'Rohan Das', 'Ishaan Nair', 'Dev Malhotra', 'Aditya Sen', 'Nikhil Joshi', 'Sameer Khan', 'Tarun Bhat', 'Yash Kulkarni'],
  ['Manav Kapoor', 'Reyansh Pillai', 'Karan Verma', 'Ayaan Sheikh', 'Pranav Menon', 'Harsh Vora', 'Siddharth Roy', 'Aniket Patil', 'Varun Shetty', 'Farhan Ali', 'Gaurav Saini'],
];
// Who is on strike, worked out from the balls already bowled in this innings.
export function crease(balls) {
  let striker = 0, other = 1, next = 2, legal = 0;
  for (const b of balls) {
    if (b.wicket) striker = next++;
    else if (b.legal && b.runs % 2) [striker, other] = [other, striker]; // odd runs: batters cross
    if (b.legal && ++legal % 6 === 0) [striker, other] = [other, striker]; // end of over
  }
  return { striker, other };
}
export function nextBall(balls, rand = Math.random, innings = 1) {
  const over_no = Math.floor(balls.filter(b => b.legal).length / 6) + 1;
  const batting = SQUADS[(innings - 1) % 2], bowling = SQUADS[innings % 2];
  const r = rand(), wide = r < 0.05, wicket = !wide && r > 0.94;
  const runs = wide ? 1 : wicket ? 0 : [0, 0, 1, 1, 1, 2, 4, 6][Math.floor(rand() * 8)];
  // The last five players of the fielding side rotate as bowlers.
  return { over_no, legal: !wide, runs, wicket, extra: wide ? 'wide' : null, batter: batting[crease(balls).striker], bowler: bowling[6 + (over_no - 1) % 5] };
}
