// Game rules as pure functions. No DOM, no audio, no clocks: every function
// takes the current time, so the whole game can be tested without waiting.

export const DEFAULTS = { clockMs: 30000, floorMs: 8000, startHearts: 3, maxHearts: 6 };
export const TIER_NAMES = ['', 'Plankton', 'Schooler', 'Rare', 'Deep cut', 'One in a drinkrillion'];
// How far each tier sinks the player who said it, in metres.
export const TIER_DEPTH = [0, 100, 300, 600, 850, 1000];
// Drinking rules. Sips are only counted so the end screen can show a tally.
export const POP_SIPS = 2;

const clone = (s) => JSON.parse(JSON.stringify(s));

/** categories: [{ id, size }] already in play order. */
export function newGame({ names, categories, settings = {} }) {
  const cfg = { ...DEFAULTS, ...settings };
  return {
    cfg,
    phase: 'intro', // intro -> playing -> popped | cleared -> intro ... -> over
    round: 1,
    players: names.map((name) => ({ name, hearts: cfg.startHearts, out: false, answers: 0, best: null, depth: 0, sips: 0 })),
    turn: 0,
    queue: categories.map((c) => c.id),
    sizes: Object.fromEntries(categories.map((c) => [c.id, c.size])),
    catPos: 0,
    used: [], // { id, label, tier, by }
    clock: { left: cfg.clockMs, since: null }, // since === null means not burning
    last: null,
    winner: null,
  };
}

export const categoryId = (s) => s.queue[s.catPos % s.queue.length];

export const clockLeft = (s, now) => (s.clock.since == null ? s.clock.left : s.clock.left - (now - s.clock.since));

function nextAlive(s, from) {
  const n = s.players.length;
  for (let k = 1; k <= n; k++) {
    const i = (from + k) % n;
    if (!s.players[i].out) return i;
  }
  return from;
}

/** Start the clock for a new category. */
export function beginRound(s, now) {
  if (s.phase !== 'intro') return s;
  const t = clone(s);
  t.phase = 'playing';
  t.clock = { left: t.cfg.clockMs, since: now };
  return t;
}

/**
 * The current player gives an answer.
 * `at` is when it was spoken (judged against the clock); `now` is when the
 * next player's clock starts. The next player inherits whatever was left,
 * but never less than the floor.
 */
export function answer(s, a, at, now = at) {
  if (s.phase !== 'playing') return { state: s, ok: false, reason: 'not-playing' };
  const dup = a.id != null ? s.used.some((u) => u.id === a.id) : s.used.some((u) => u.label.toLowerCase() === a.label.toLowerCase());
  if (dup) return { state: s, ok: false, reason: 'duplicate' };
  const left = clockLeft(s, at);
  if (left <= 0) return { state: s, ok: false, reason: 'late' };

  const t = clone(s);
  const by = t.turn;
  const p = t.players[by];
  let heart = null;
  if (a.tier >= 5 && p.hearts < t.cfg.maxHearts) { p.hearts++; heart = 'bonus'; }
  else if (a.tier === 4 && p.hearts < t.cfg.startHearts) { p.hearts++; heart = 'restored'; }
  p.answers++;
  p.depth += TIER_DEPTH[a.tier] || 0;
  // plankton: the speaker sips. deep cut: they hand one out. drinkrillion: everyone else drinks.
  let drink = null;
  if (a.tier === 1) { p.sips++; drink = 'sip'; }
  else if (a.tier === 4) drink = 'give';
  else if (a.tier >= 5) { drink = 'all'; t.players.forEach((q, i) => { if (i !== by && !q.out) q.sips++; }); }
  if (!p.best || a.tier > p.best.tier) p.best = { label: a.label, tier: a.tier };
  t.used.push({ id: a.id ?? null, label: a.label, tier: a.tier, by });
  t.turn = nextAlive(t, by);

  const size = t.sizes[categoryId(t)];
  if (size && t.used.filter((u) => u.id != null).length >= size) {
    t.phase = 'cleared'; // every answer has been said: nobody loses a heart, everybody toasts
    t.players.forEach((q) => { if (!q.out) q.sips++; });
    t.clock = { left: 0, since: null };
  } else {
    t.clock = { left: Math.max(left, t.cfg.floorMs), since: now };
  }
  return { state: t, ok: true, heart, drink, by };
}

/** The clock ran out on the current player. */
export function expire(s, now) {
  if (s.phase !== 'playing' || clockLeft(s, now) > 0) return s;
  const t = clone(s);
  const p = t.players[t.turn];
  p.hearts = Math.max(0, p.hearts - 1);
  p.sips += POP_SIPS;
  if (p.hearts === 0) p.out = true;
  t.last = { type: 'pop', player: t.turn, out: p.out };
  t.clock = { left: 0, since: null };
  const alive = t.players.filter((q) => !q.out);
  const solo = t.players.length === 1;
  if (alive.length <= (solo ? 0 : 1)) {
    t.phase = 'over';
    t.winner = solo ? null : t.players.indexOf(alive[0]);
  } else {
    t.phase = 'popped';
    t.turn = nextAlive(t, t.turn);
  }
  return t;
}

/** Move on to a fresh category after a pop. */
export function nextRound(s) {
  if (s.phase !== 'popped' && s.phase !== 'cleared') return s;
  const t = clone(s);
  t.phase = 'intro';
  t.round++;
  t.catPos++;
  t.used = [];
  t.clock = { left: t.cfg.clockMs, since: null };
  return t;
}

export function pause(s, now) {
  if (s.clock.since == null) return s;
  const t = clone(s);
  t.clock = { left: clockLeft(s, now), since: null };
  return t;
}

export function resume(s, now) {
  if (s.phase !== 'playing' || s.clock.since != null) return s;
  const t = clone(s);
  t.clock = { left: s.clock.left, since: now };
  return t;
}
