import { scorecard, legalIn } from './rules.js';
export const top = (balls, key, value) => {
  const totals = {};
  for (const b of balls) totals[b[key]] = (totals[b[key]] || 0) + value(b);
  const best = Math.max(0, ...Object.values(totals));
  return best ? { names: Object.keys(totals).filter(n => totals[n] === best).join(', '), best } : null;
};
export function answer(intent, balls) {
  const none = "I can't answer that from this match's data.";
  if (!balls.length) return none;
  const s = scorecard(balls);
  const [kind, player] = intent.split(':');
  if (kind === 'player_runs') {
    const faced = balls.filter(b => b.batter === player);
    if (!faced.length) return `${player} has not faced a ball in this innings.`;
    return `${player}, this innings: runs ${faced.reduce((t, b) => t + (b.extra ? 0 : b.runs), 0)}, balls faced ${faced.filter(b => b.legal).length}.`;
  }
  if (kind === 'player_overs' || kind === 'player_wickets') {
    const bowled = balls.filter(b => b.bowler === player);
    if (!bowled.length) return `${player} has not bowled in this innings.`;
    const f = scorecard(bowled);
    return kind === 'player_overs' ? `${player}, this innings: overs bowled ${f.overs}.` : `${player}, this innings: wickets ${f.wickets}.`;
  }
  if (intent === 'score') return `This innings: ${s.runs}/${s.wickets} after ${s.overs} overs.`;
  if (intent === 'wickets') return `Wickets fallen this innings: ${s.wickets}.`;
  if (intent === 'wides') return `Wides this innings: ${balls.filter(b => b.extra === 'wide').length}.`;
  if (intent === 'current_bowler') { const b = balls.at(-1); return `${b.bowler} bowled the latest ball (over ${b.over_no}).`; }
  if (intent === 'last_over') {
    const last = balls.at(-1).over_no, over = legalIn(balls, last) >= 6 ? last : last - 1;
    if (over < 1) return 'No over is complete yet this innings.';
    const o = scorecard(balls.filter(b => b.over_no === over));
    return `Over ${over}: ${o.runs} runs, wickets: ${o.wickets}.`;
  }
  if (intent === 'run_rate') return `The run rate is ${s.runRate}.`;
  if (intent === 'fours' || intent === 'sixes') return `${balls.filter(b => b.runs === (intent === 'fours' ? 4 : 6)).length} ${intent} this innings.`;
  if (intent === 'top_scorer') { const t = top(balls, 'batter', b => (b.extra ? 0 : b.runs)); return t ? `Top scorer this innings: ${t.names} with ${t.best} runs.` : none; }
  if (intent === 'top_wickets') { const t = top(balls, 'bowler', b => +b.wicket); return t ? `Most wickets this innings: ${t.names} with ${t.best}.` : none; }
  return none;
}
