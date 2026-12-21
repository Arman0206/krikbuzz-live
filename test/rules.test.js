import test from 'node:test';
import assert from 'node:assert/strict';
import { scorecard, pointsFor } from '../src/rules.js';
import { answer } from '../src/answer.js';
import { keywordIntent } from '../src/ai.js';
const b = o => ({ runs: 0, legal: true, wicket: false, batter: 'A', bowler: 'B', extra: null, ...o });
test('wides add runs but no legal ball', () => assert.deepEqual(scorecard([b({ runs: 4 }), b({ runs: 1, legal: false, extra: 'wide' })]), { runs: 5, wickets: 0, overs: '0.1', runRate: 30 }));
test('prediction points', () => assert.deepEqual([pointsFor('6-10', 7), pointsFor('0-5', 7), pointsFor('11+', 2)], [10, 3, 0]));
test('unanswerable questions are refused', () => assert.match(answer(keywordIntent('Who will win?'), [b()]), /can't answer/));
