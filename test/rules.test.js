import test from 'node:test';
import assert from 'node:assert/strict';
import { scorecard, pointsFor, crease } from '../src/rules.js';
import { answer } from '../src/answer.js';
import { highlights } from '../src/summary.js';
import { keywordIntent, grounded, intentOf, faithful } from '../src/ai.js';
const b = o => ({ runs: 0, legal: true, wicket: false, batter: 'A', bowler: 'B', extra: null, ...o });
test('wides add runs but no legal ball', () => assert.deepEqual(scorecard([b({ runs: 4 }), b({ runs: 1, legal: false, extra: 'wide' })]), { runs: 5, wickets: 0, overs: '0.1', runRate: 30 }));
test('prediction points', () => assert.deepEqual([pointsFor('6-10', 7), pointsFor('0-5', 7), pointsFor('11+', 2)], [10, 3, 0]));
test('unanswerable questions are refused', () => assert.match(answer(keywordIntent('Who will win?'), [b()]), /can't answer/));
test('commentary guard rejects invented events and numbers', () => {
  const ball = { batter: 'Batter 1', bowler: 'Bowler 1', runs: 0, wicket: false, extra: null };
  assert.equal(grounded('Batter 1 is out to Bowler 1.', ball), false);
  assert.equal(grounded('Batter 1 hits a boundary.', ball), false);
  assert.equal(grounded('Batter 1 scores 3 off Bowler 1.', ball), false);
  assert.equal(grounded('Batter 1 defends the ball from Bowler 1.', ball), true);
  assert.equal(grounded('Bowler 1 strikes!', { ...ball, wicket: true }), true);
  assert.equal(grounded('Bowler 1', ball), false); // too short to be a real line
});
test('guard rejects an invented run even when a player name contains the digit', () => {
  const dot = { batter: 'Batter 1', bowler: 'Bowler 2', runs: 0, wicket: false, extra: null };
  assert.equal(grounded('Batter 1 takes 1 quick run off Bowler 2.', dot), false);
  assert.equal(grounded('Batter 1 takes 1 run off Bowler 2.', { ...dot, runs: 1 }), true);
});
test('questions naming a player or over are refused, not answered with a total', () =>
  assert.equal(keywordIntent('How many sixes did Batter 2 hit?'), 'unknown'));
test('the model cannot turn a conditional question into a total', async () =>
  assert.equal(await intentOf('How many sixes did Batter 2 hit?'), 'unknown'));

test('strike rotates on odd runs and at the end of an over, and a wicket brings the next batter', () => {
  const ball = (runs, o) => b({ runs, ...o });
  assert.deepEqual(crease([ball(1)]), { striker: 1, other: 0 });
  assert.deepEqual(crease([ball(1, { legal: false, extra: 'wide' })]), { striker: 0, other: 1 });
  assert.deepEqual(crease(Array(6).fill(ball(0))), { striker: 1, other: 0 });
  assert.equal(crease([ball(0, { wicket: true })]).striker, 2);
});
test('new questions are recognised and conditions are refused', () => {
  for (const [q, i] of [['How many wickets have fallen?', 'wickets'], ['How many wides?', 'wides'], ['Who is bowling now?', 'current_bowler'], ['What happened in the last over?', 'last_over']]) assert.equal(keywordIntent(q), i);
  for (const q of ['How many sixes did Mehta hit?', 'How many sixes did Rohit hit?', 'How many sixes in the last over?', 'How many wickets has the current bowler taken?']) assert.equal(keywordIntent(q), 'unknown');
});
test('new answers are computed from the balls', () => {
  const over = [...Array(6).fill(b({ runs: 2, over_no: 1 })), b({ runs: 1, over_no: 2, bowler: 'C' })];
  assert.equal(answer('last_over', over), 'Over 1: 12 runs, wickets: 0.');
  assert.equal(answer('current_bowler', over), 'C bowled the latest ball (over 2).');
});

test('player questions are answered from that player\'s balls only', () => {
  const balls = [b({ runs: 4, batter: 'Rohan Das', bowler: 'Siddharth Roy' }), b({ runs: 1, legal: false, extra: 'wide', batter: 'Rohan Das', bowler: 'Siddharth Roy' }), b({ runs: 6, batter: 'Dev Malhotra' })];
  const ask = q => answer(keywordIntent(q), balls);
  assert.equal(ask('how many runs Rohan Das has scored'), 'Rohan Das, this innings: runs 4, balls faced 1.');
  assert.equal(ask('How many overs has Siddharth Roy bowled in this innings?'), 'Siddharth Roy, this innings: overs bowled 0.1.');
  assert.equal(ask('How many wickets has Roy taken?'), 'Siddharth Roy, this innings: wickets 0.');
  assert.match(ask('How many runs has Arjun Mehta scored?'), /has not faced/);
  assert.equal(keywordIntent('how many runs Tarun Bhatt is scored'), 'player_runs:Tarun Bhat');
  assert.match(ask('How many runs has Rohan Das scored in the powerplay?'), /can't answer/);
});

test('player questions work in any word order but refuse extra conditions', () => {
  for (const q of ['how many runs Tarun Bhatt did score', 'how many runs did Tarun Bhat score', 'how many runs Tarun Bhatt is scored', 'how much has Bhat scored so far', "what is Tarun Bhat's score?"]) assert.equal(keywordIntent(q), 'player_runs:Tarun Bhat', q);
  for (const q of ['how many runs did Bhat score off Roy', 'how many runs did Bhat score in the last over', 'how many runs did Bhat score in over 3', 'will Bhat score runs', 'how many sixes did Bhat score']) assert.equal(keywordIntent(q), 'unknown', q);
});

test('innings highlights are computed from the balls', () => {
  const balls = [b({ runs: 6, batter: 'Rohan Das', over_no: 1 }), b({ wicket: true, bowler: 'Siddharth Roy', over_no: 1 })];
  assert.deepEqual(highlights(balls, 1), ['Lions finished on 6/1 from 0.2 overs.', 'Top score: Rohan Das with 6 runs.', 'Most wickets: Siddharth Roy with 1.']);
});
test('a reworded highlight must keep the facts', () => {
  const fact = 'Top score: Rohan Das with 46 runs.';
  assert.equal(faithful(fact, 'Rohan Das led the way with a fine 46!'), true);
  for (const bad of ['Rohan Das led the way with 64!', 'Dev Malhotra made 46.', 'Rohan Das hit 46 with three sixes.', 'Rohan Das won it with 46.']) assert.equal(faithful(fact, bad), false, bad);
});
test('the team total is answered in common phrasings, with conditions still refused', () => {
  for (const q of ['How many total runs scored in this innings', 'What is the score?', "What's the current score", 'Total runs so far', 'How many runs have been scored?'])
    assert.equal(keywordIntent(q), 'score', q);
  for (const q of ['How many runs will they score?', 'How many runs in over 3?'])
    assert.equal(keywordIntent(q), 'unknown', q);
});

