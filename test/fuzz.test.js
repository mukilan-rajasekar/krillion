// Plays thousands of random games against the rules and checks that nothing
// impossible ever happens. Every state is frozen, so a rule that mutates its
// input instead of returning a new state throws.
import test from 'node:test';
import assert from 'node:assert/strict';
import { newGame, beginRound, answer, expire, nextRound, pause, resume, clockLeft, categoryId, TIER_DEPTH, POP_SIPS } from '../src/engine.js';

function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const freeze = (o) => { if (o && typeof o === 'object' && !Object.isFrozen(o)) { Object.freeze(o); Object.values(o).forEach(freeze); } return o; };

function check(s, ctx) {
  const { cfg } = s;
  const alive = s.players.filter((p) => !p.out);
  for (const p of s.players) {
    assert.ok(Number.isInteger(p.hearts) && p.hearts >= 0 && p.hearts <= cfg.maxHearts, `${ctx}: hearts ${p.hearts}`);
    assert.equal(p.out, p.hearts === 0, `${ctx}: out flag disagrees with hearts`);
    assert.ok(p.sips >= 0 && p.depth >= 0 && p.answers >= 0, `${ctx}: negative tally`);
  }
  if (s.phase === 'over') {
    assert.ok(alive.length <= 1, `${ctx}: game over with ${alive.length} alive`);
    if (s.players.length > 1) assert.equal(s.players[s.winner], alive[0], `${ctx}: winner is not the survivor`);
  } else {
    assert.ok(alive.length >= (s.players.length === 1 ? 1 : 2), `${ctx}: game should be over`);
    assert.equal(s.players[s.turn].out, false, `${ctx}: turn is on a player who is out`);
  }
  const ids = s.used.filter((u) => u.id != null).map((u) => u.id);
  assert.equal(new Set(ids).size, ids.length, `${ctx}: an answer was accepted twice`);
  assert.ok(s.queue.includes(categoryId(s)), `${ctx}: no category`);
  assert.ok(s.clock.left <= cfg.clockMs, `${ctx}: clock above full`);
}

test('5,000 random games never reach an impossible state', () => {
  let games = 0, steps = 0, sweeps = 0;
  for (let seed = 1; seed <= 5000; seed++) {
    const r = rng(seed);
    const pick = (n) => Math.floor(r() * n);
    const n = 1 + pick(10);
    const lives = [2, 3, 5][pick(3)];
    const clockMs = [20000, 30000, 45000][pick(3)];
    const categories = Array.from({ length: 1 + pick(5) }, (_, i) => ({ id: `c${i}`, size: 3 + pick(40) }));
    const settings = { clockMs, floorMs: 8000, startHearts: lives, maxHearts: Math.max(6, lives + 1) };
    let s = freeze(newGame({ names: Array.from({ length: n }, (_, i) => `P${i}`), categories, settings }));
    let t = 0;
    // an independent tally of what the sips and depths should be
    const want = s.players.map(() => ({ sips: 0, depth: 0, answers: 0 }));

    for (let k = 0; k < 600 && s.phase !== 'over'; k++) {
      steps++;
      const ctx = `seed ${seed} step ${k} (${s.phase})`;
      const before = s;
      if (s.phase === 'intro') {
        assert.equal(answer(s, { id: 0, label: 'x', tier: 1 }, t).ok, false, `${ctx}: answer accepted before the round began`);
        assert.equal(expire(s, t + 1e9), s, `${ctx}: popped before the round began`);
        s = beginRound(s, t);
        assert.equal(clockLeft(s, t), clockMs, `${ctx}: round did not start on a full clock`);
      } else if (s.phase === 'popped' || s.phase === 'cleared') {
        assert.equal(answer(s, { id: 0, label: 'x', tier: 1 }, t).ok, false, `${ctx}: answer accepted between rounds`);
        const round = s.round;
        s = nextRound(s);
        assert.equal(s.round, round + 1);
        assert.equal(s.used.length, 0, `${ctx}: answers carried into the next round`);
      } else {
        const op = r();
        const left = clockLeft(s, t);
        const size = s.sizes[categoryId(s)];
        if (op < 0.5) { // a fresh answer, in time
          const usedIds = new Set(s.used.map((u) => u.id));
          let id = pick(size);
          while (usedIds.has(id)) id = (id + 1) % size;
          const tier = 1 + pick(5);
          const by = s.turn;
          const hearts = s.players[by].hearts;
          const res = answer(s, { id, label: `a${id}`, tier }, t);
          assert.equal(res.ok, true, `${ctx}: a valid answer was refused (${res.reason})`);
          want[by].answers++;
          want[by].depth += TIER_DEPTH[tier];
          if (tier === 1) want[by].sips++;
          if (tier === 5) res.state.players.forEach((p, i) => { if (i !== by && !p.out) want[i].sips++; });
          const gain = tier === 5 ? (hearts < settings.maxHearts ? 1 : 0) : tier === 4 ? (hearts < lives ? 1 : 0) : 0;
          assert.equal(res.state.players[by].hearts, hearts + gain, `${ctx}: wrong lives after a tier ${tier} answer`);
          if (res.state.phase === 'cleared') { sweeps++; res.state.players.forEach((p, i) => { if (!p.out) want[i].sips++; }); }
          else {
            assert.equal(clockLeft(res.state, t), Math.max(left, settings.floorMs), `${ctx}: next player got the wrong clock`);
            if (n > 1) assert.notEqual(res.state.turn, by, `${ctx}: the turn did not pass`);
          }
          s = res.state;
        } else if (op < 0.58 && s.used.length) { // repeat something already said
          const u = s.used[pick(s.used.length)];
          const res = answer(s, { id: u.id, label: u.label, tier: 5 }, t);
          assert.equal(res.ok, false, `${ctx}: a repeat was accepted`);
          assert.equal(res.state, s);
        } else if (op < 0.64) { // an off-list answer the host counts
          const by = s.turn;
          const res = answer(s, { id: null, label: `custom ${k}`, tier: 2 }, t);
          assert.equal(res.ok, true);
          want[by].answers++;
          want[by].depth += TIER_DEPTH[2];
          s = res.state;
        } else if (op < 0.7) { // pause for a while: the clock must not move
          const p = pause(s, t);
          t += pick(600000);
          assert.equal(clockLeft(p, t), left, `${ctx}: the clock ran while paused`);
          assert.equal(expire(p, t), p, `${ctx}: popped while paused`);
          s = resume(freeze(p), t);
          assert.equal(clockLeft(s, t), left, `${ctx}: resuming changed the clock`);
        } else if (op < 0.85) { // time passes, but not all of it
          t += pick(Math.max(1, left));
          assert.equal(expire(s, t - 1), s, `${ctx}: popped early`);
        } else { // the clock runs out
          t += left + pick(5000);
          const by = s.turn;
          const hearts = s.players[by].hearts;
          const late = answer(s, { id: 9999, label: 'late', tier: 5 }, t);
          assert.equal(late.ok, false, `${ctx}: an answer after the clock ran out was accepted`);
          s = expire(s, t);
          assert.equal(s.players[by].hearts, hearts - 1, `${ctx}: a pop did not cost exactly one life`);
          want[by].sips += POP_SIPS;
        }
      }
      assert.ok(s === before || !Object.isFrozen(s), `${ctx}: returned a frozen (old) state as new`);
      freeze(s);
      check(s, ctx);
      s.players.forEach((p, i) => {
        assert.equal(p.sips, want[i].sips, `${ctx}: sips for player ${i}`);
        assert.equal(p.depth, want[i].depth, `${ctx}: depth for player ${i}`);
        assert.equal(p.answers, want[i].answers, `${ctx}: answers for player ${i}`);
      });
    }

    // Whatever state the game is in, silence must always end it.
    let guard = 0;
    while (s.phase !== 'over') {
      assert.ok(++guard < 400, `seed ${seed}: the game never ends`);
      if (s.phase === 'intro') s = beginRound(s, t);
      else if (s.phase === 'playing') { t += clockLeft(resume(s, t), t) + 1; s = expire(resume(s, t - 1) === s ? s : s, t); if (s.phase === 'playing') { s = resume(s, t); t += clockLeft(s, t) + 1; s = expire(s, t); } }
      else s = nextRound(s);
      freeze(s);
      check(s, `seed ${seed} endgame`);
    }
    games++;
  }
  console.log(`fuzz: ${games} games, ${steps} moves, ${sweeps} clean sweeps`);
});
