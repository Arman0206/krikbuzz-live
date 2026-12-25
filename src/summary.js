import { scorecard } from './rules.js';
import { top } from './answer.js';

// The three highlights of a finished innings. Code computes every fact here; the LLM may only reword them.
export function highlights(balls, innings) {
  const s = scorecard(balls), team = innings % 2 ? 'Lions' : 'Tigers';
  const scorer = top(balls, 'batter', b => (b.extra ? 0 : b.runs));
  const bowler = top(balls, 'bowler', b => +b.wicket);
  const overs = {};
  for (const b of balls) overs[b.over_no] = (overs[b.over_no] || 0) + b.runs;
  const [over, most] = Object.entries(overs).sort((a, b) => b[1] - a[1])[0];
  return [
    `${team} finished on ${s.runs}/${s.wickets} from ${s.overs} overs.`,
    scorer && `Top score: ${scorer.names} with ${scorer.best} runs.`,
    bowler ? `Most wickets: ${bowler.names} with ${bowler.best}.` : `Over ${over} was the most expensive, costing ${most} runs.`,
  ].filter(Boolean);
}
