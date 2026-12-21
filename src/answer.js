import { scorecard } from './rules.js';
const top = (balls, key, value) => {
  const totals = {};
  for (const b of balls) totals[b[key]] = (totals[b[key]] || 0) + value(b);
  const best = Math.max(0, ...Object.values(totals));
  return best ? { names: Object.keys(totals).filter(n => totals[n] === best).join(', '), best } : null;
};
export function answer(intent, balls) {
  const none = "I can't answer that from this match's data.";
  if (!balls.length) return none;
  const s = scorecard(balls);
  if (intent === 'score') return `This innings: ${s.runs}/${s.wickets} after ${s.overs} overs.`;
  if (intent === 'run_rate') return `The run rate is ${s.runRate}.`;
  if (intent === 'fours' || intent === 'sixes') return `${balls.filter(b => b.runs === (intent === 'fours' ? 4 : 6)).length} ${intent} this innings.`;
  if (intent === 'top_scorer') { const t = top(balls, 'batter', b => (b.extra ? 0 : b.runs)); return t ? `Top scorer this innings: ${t.names} with ${t.best} runs.` : none; }
  if (intent === 'top_wickets') { const t = top(balls, 'bowler', b => +b.wicket); return t ? `Most wickets this innings: ${t.names} with ${t.best}.` : none; }
  return none;
}
