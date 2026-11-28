// Turns a stream of speech-recognition results into answer decisions.
//
// Recognisers revise their guesses as someone speaks ("niger" -> "nigeria"),
// so a match is held as "pending" for a short moment and only becomes a
// decision if it survives. The decision carries `since`: the time the answer
// was first heard, so the wait never costs the player clock time.

import { words, findMatch } from './matcher.js';

export const DELAYS = { exact: 250, open: 900, fuzzy: 800 };

export class AnswerListener {
  constructor(index = null) {
    this.index = index;
    this.results = new Map(); // key -> { alts: string[][], isFinal }
    this.consumed = new Map(); // key -> number of leading words already used
    this.pending = null;
    this.heard = '';
    this.miss = null; // { text, at }: a finished phrase that matched nothing
    this.lastHeardAt = -Infinity;
  }

  setIndex(index) {
    this.index = index;
    this.flush();
  }

  /** Forget everything heard so far (new round, resume from pause). */
  flush() {
    for (const [key, r] of this.results) this.#consumeTo(key, r.alts[0].length);
    this.results.clear();
    this.pending = null;
    this.heard = '';
    this.miss = null;
  }

  /** Note a result without acting on it (speech outside a live turn). */
  ignore({ key, alternatives }) {
    this.#consumeTo(key, words(alternatives?.[0]).length);
    this.results.delete(key);
    if (this.pending?.key === key) this.pending = null;
  }

  onResult({ key, alternatives, isFinal }, t) {
    const alts = (alternatives || []).map(words).filter((a) => a.length);
    if (!alts.length) return;
    this.results.set(key, { alts, isFinal: !!isFinal });
    this.lastHeardAt = t;
    this.#evaluate(key, t);
  }

  /** Returns a decision once a pending match has held long enough. */
  poll(t) {
    if (this.pending && t >= this.pending.due) {
      const p = this.pending;
      this.pending = null;
      return p;
    }
    return null;
  }

  /** Mark a decision's words as used, then look at whatever was said after it. */
  consume(p, t) {
    this.#consumeTo(p.key, p.end);
    if (this.pending?.key === p.key) this.pending = null;
    for (const key of this.results.keys()) {
      if (this.pending) break;
      this.#evaluate(key, t);
    }
  }

  #consumeTo(key, n) {
    this.consumed.set(key, Math.max(this.consumed.get(key) || 0, n));
  }

  #evaluate(key, t) {
    const r = this.results.get(key);
    if (!r) return;
    if (this.pending && this.pending.key !== key) return; // first heard, first served
    const from = this.consumed.get(key) || 0;

    let best = null;
    for (const ws of r.alts) {
      const offset = Math.max(from, ws.length - 12);
      const tail = ws.slice(offset);
      if (!tail.length) continue;
      const m = findMatch(this.index, tail);
      if (!m) continue;
      const better = !best || (m.kind === 'exact' && best.kind !== 'exact') || (m.kind === best.kind && m.score > best.score);
      if (better) best = { ...m, start: m.start + offset, end: m.end + offset, text: tail.slice(m.start, m.end).join(' ') };
    }

    const primaryTail = r.alts[0].slice(from);
    this.heard = primaryTail.join(' ');

    if (best) {
      const same = this.pending && this.pending.id === best.id;
      const since = same ? this.pending.since : t;
      const delay = best.kind === 'fuzzy' ? DELAYS.fuzzy : best.open ? DELAYS.open : DELAYS.exact;
      this.pending = { id: best.id, kind: best.kind, key, end: best.end, text: best.text, since, due: r.isFinal ? t : since + delay };
      this.miss = null;
      return;
    }
    this.pending = null;
    if (r.isFinal && primaryTail.length) {
      this.miss = { text: primaryTail.join(' '), at: t };
      this.#consumeTo(key, r.alts[0].length);
    }
  }
}
