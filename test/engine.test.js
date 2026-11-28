import test from 'node:test';
import assert from 'node:assert/strict';
import { newGame, beginRound, answer, expire, nextRound, pause, resume, clockLeft, categoryId } from '../src/engine.js';

const cats = [{ id: 'a', size: 100 }, { id: 'b', size: 100 }];
const start = (names = ['Ann', 'Bo', 'Cy'], settings) => beginRound(newGame({ names, categories: cats, settings }), 0);
const ans = (id, tier = 1) => ({ id, label: `answer ${id}`, tier });

test('a new round lights a full clock for the first player', () => {
  const s = start();
  assert.equal(s.phase, 'playing');
  assert.equal(s.turn, 0);
  assert.equal(clockLeft(s, 0), 30000);
  assert.equal(clockLeft(s, 12000), 18000);
});

test('the next player inherits the time that was left', () => {
  const r = answer(start(), ans(1), 10000);
  assert.equal(r.ok, true);
  assert.equal(r.state.turn, 1);
  assert.equal(clockLeft(r.state, 10000), 20000);
});

test('the clock never passes with less than the 8 second floor', () => {
  const r = answer(start(), ans(1), 27000);
  assert.equal(clockLeft(r.state, 27000), 8000);
  const r2 = answer(r.state, ans(2), 34000);
  assert.equal(clockLeft(r2.state, 34000), 8000);
});

test('an answer is judged when it was spoken, but the next clock starts now', () => {
  const r = answer(start(), ans(1), 29500, 30400); // spoken with 0.5s left, confirmed 0.9s later
  assert.equal(r.ok, true);
  assert.equal(clockLeft(r.state, 30400), 8000);
});

test('late and repeated answers are reclockd', () => {
  const s = start();
  assert.equal(answer(s, ans(1), 30001).reason, 'late');
  const r = answer(s, ans(1), 1000);
  assert.equal(answer(r.state, ans(1), 2000).reason, 'duplicate');
  assert.equal(answer(newGame({ names: ['A', 'B'], categories: cats }), ans(1), 0).reason, 'not-playing');
});

test('letting the clock run out costs a heart and starts a new category', () => {
  let s = start();
  assert.equal(expire(s, 29000), s, 'not yet');
  s = expire(s, 30000);
  assert.equal(s.phase, 'popped');
  assert.equal(s.players[0].hearts, 2);
  assert.equal(s.turn, 1, 'the next player opens the new round');
  const before = categoryId(s);
  s = nextRound(s);
  assert.equal(s.phase, 'intro');
  assert.notEqual(categoryId(s), before);
  assert.deepEqual(s.used, []);
  assert.equal(s.round, 2);
});

test('players are knocked out at zero hearts and the last one standing wins', () => {
  let s = start(['Ann', 'Bo'], { startHearts: 1 });
  s = expire(s, 30000);
  assert.equal(s.phase, 'over');
  assert.equal(s.players[0].out, true);
  assert.equal(s.winner, 1);
});

test('turns skip players who are out', () => {
  let s = start(['Ann', 'Bo', 'Cy'], { startHearts: 1 });
  s = answer(s, ans(1), 1000).state; // Bo's turn
  s = expire(s, 60000); // Bo out
  assert.equal(s.players[1].out, true);
  assert.equal(s.turn, 2);
  s = beginRound(nextRound(s), 0);
  s = answer(s, ans(1), 1000).state; // Cy -> Ann, skipping Bo
  assert.equal(s.turn, 0);
  s = answer(s, ans(2), 2000).state; // Ann -> Cy
  assert.equal(s.turn, 2);
});

test('rare answers earn hearts', () => {
  let s = start();
  let r = answer(s, ans(1, 5), 1000);
  assert.equal(r.heart, 'bonus');
  assert.equal(r.state.players[0].hearts, 4);

  r = answer(s, ans(1, 4), 1000);
  assert.equal(r.heart, null, 'tier 4 only restores a lost heart');
  assert.equal(r.state.players[0].hearts, 3);

  s = expire(start(['Ann']), 30000); // solo: Ann drops to 2
  s = beginRound(nextRound(s), 0);
  r = answer(s, ans(1, 4), 1000);
  assert.equal(r.heart, 'restored');
  assert.equal(r.state.players[0].hearts, 3);
});

test('hearts are capped', () => {
  let s = start(['Ann'], { maxHearts: 4 });
  s = answer(s, ans(1, 5), 100).state;
  s = answer(s, ans(2, 5), 200).state;
  assert.equal(s.players[0].hearts, 4);
});

test('pausing stops the clock', () => {
  let s = pause(start(), 5000);
  assert.equal(clockLeft(s, 999999), 25000);
  s = resume(s, 100000);
  assert.equal(clockLeft(s, 101000), 24000);
});

test('saying every answer clears the category with no penalty', () => {
  let s = beginRound(newGame({ names: ['Ann', 'Bo'], categories: [{ id: 'tiny', size: 2 }, { id: 'b', size: 9 }] }), 0);
  s = answer(s, ans(1), 100).state;
  s = answer(s, ans(2), 200).state;
  assert.equal(s.phase, 'cleared');
  assert.deepEqual(s.players.map((p) => p.hearts), [3, 3]);
  assert.equal(nextRound(s).phase, 'intro');
});

test('solo play ends when the hearts run out', () => {
  let s = start(['Ann'], { startHearts: 1 });
  s = answer(s, ans(1), 1000).state;
  assert.equal(s.turn, 0);
  s = expire(s, 99999);
  assert.equal(s.phase, 'over');
  assert.equal(s.winner, null);
  assert.equal(s.players[0].answers, 1);
});

test('host-counted answers without an id are tracked by their text', () => {
  const r = answer(start(), { id: null, label: 'Kiwi bird', tier: 1 }, 1000);
  assert.equal(r.ok, true);
  assert.equal(answer(r.state, { id: null, label: 'kiwi bird', tier: 1 }, 2000).reason, 'duplicate');
});

// ---------- drinking edition ----------
test('answers sink the player by their tier and plankton costs a sip', async () => {
  const { newGame, beginRound, answer, TIER_DEPTH } = await import('../src/engine.js');
  let s = beginRound(newGame({ names: ['A', 'B', 'C'], categories: [{ id: 'x', size: 50 }] }), 0);
  let r = answer(s, { id: 1, label: 'one', tier: 1 }, 100);
  assert.equal(r.drink, 'sip');
  assert.equal(r.state.players[0].sips, 1);
  assert.equal(r.state.players[0].depth, TIER_DEPTH[1]);
  r = answer(r.state, { id: 2, label: 'two', tier: 3 }, 200);
  assert.equal(r.drink, null);
  assert.equal(r.state.players[1].sips, 0);
  assert.equal(r.state.players[1].depth, TIER_DEPTH[3]);
  r = answer(r.state, { id: 3, label: 'three', tier: 4 }, 300);
  assert.equal(r.drink, 'give');
});

test('a one in a krillion answer makes everyone else drink, and a pop costs two', async () => {
  const { newGame, beginRound, answer, expire, POP_SIPS } = await import('../src/engine.js');
  let s = beginRound(newGame({ names: ['A', 'B', 'C'], categories: [{ id: 'x', size: 50 }] }), 0);
  const r = answer(s, { id: 9, label: 'deep', tier: 5 }, 100);
  assert.equal(r.drink, 'all');
  assert.deepEqual(r.state.players.map((p) => p.sips), [0, 1, 1]);
  assert.equal(r.state.players[0].depth, 1000);
  s = expire(r.state, 10 ** 7);
  assert.equal(s.players[1].sips, 1 + POP_SIPS);
});
