// Closed-set answer matching.
// We never need a perfect transcript: we only need to decide which entry of a
// finite answer list (if any) the heard words are closest to.

const WORD_MAP = { saint: 'st' };

/** Lowercase, strip accents and punctuation, split into words. */
export function words(text) {
  return String(text ?? '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/&/g, ' and ')
    .replace(/['’`]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .split(' ')
    .filter(Boolean)
    .map((w) => WORD_MAP[w] || w);
}

/** Crude plural stripping. Applied to both sides, so odd stems are harmless. */
export function stem(w) {
  if (w.length > 4 && w.endsWith('ies')) return w.slice(0, -3) + 'y';
  if (w.length > 4 && /(ch|sh|ss|x|o)es$/.test(w)) return w.slice(0, -2);
  if (w.length > 3 && w.endsWith('s') && !/(ss|us|is)$/.test(w)) return w.slice(0, -1);
  return w;
}

const isVowel = (c) => c !== '' && 'aeiou'.includes(c);
const isSoft = (c) => c !== '' && 'iey'.includes(c);

/** Simplified Metaphone: words that sound alike get the same key. */
export function phonetic(input) {
  let w = String(input).replace(/[^a-z]/g, '');
  if (!w) return '';
  w = w.replace(/^(kn|gn|pn|wr|ps)/, (m) => m[1]).replace(/^x/, 's').replace(/^wh/, 'w');
  let out = '';
  for (let i = 0; i < w.length; i++) {
    const c = w[i];
    const p = w[i - 1] || '';
    const n = w[i + 1] || '';
    const n2 = w[i + 2] || '';
    if (c === p && c !== 'c') continue;
    let code = '';
    switch (c) {
      case 'a': case 'e': case 'i': case 'o': case 'u':
        if (i === 0) code = 'A';
        break;
      case 'b':
        if (!(p === 'm' && i === w.length - 1)) code = 'B';
        break;
      case 'c':
        if (n === 'h') { code = n2 === 'r' ? 'K' : 'X'; i++; }
        else if (n === 'i' && n2 === 'a') code = 'X';
        else if (isSoft(n)) code = 'S';
        else code = 'K';
        break;
      case 'd':
        if (n === 'g' && isSoft(n2)) { code = 'J'; i++; } else code = 'T';
        break;
      case 'g':
        if (n === 'h' && !isVowel(n2)) { i++; break; }
        if (n === 'n' && i + 2 >= w.length) break;
        code = isSoft(n) && p !== 'g' ? 'J' : 'K';
        break;
      case 'h':
        if (isVowel(n) && !'csptg'.includes(p || '-')) code = 'H';
        break;
      case 'k':
        if (p !== 'c') code = 'K';
        break;
      case 'p':
        if (n === 'h') { code = 'F'; i++; } else code = 'P';
        break;
      case 'q': code = 'K'; break;
      case 's':
        if (n === 'h') { code = 'X'; i++; }
        else if (n === 'i' && (n2 === 'o' || n2 === 'a')) code = 'X';
        else code = 'S';
        break;
      case 't':
        if (n === 'h') { code = '0'; i++; }
        else if (n === 'i' && (n2 === 'o' || n2 === 'a')) code = 'X';
        else code = 'T';
        break;
      case 'v': code = 'F'; break;
      case 'w': case 'y':
        if (isVowel(n)) code = c.toUpperCase();
        break;
      case 'x': code = 'KS'; break;
      case 'z': code = 'S'; break;
      default: code = c.toUpperCase(); // f j l m n r
    }
    out += code;
  }
  return out;
}

export function lev(a, b) {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  let prev = new Array(b.length + 1);
  let cur = new Array(b.length + 1);
  for (let j = 0; j <= b.length; j++) prev[j] = j;
  for (let i = 1; i <= a.length; i++) {
    cur[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const cost = a.charCodeAt(i - 1) === b.charCodeAt(j - 1) ? 0 : 1;
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + cost);
    }
    [prev, cur] = [cur, prev];
  }
  return prev[b.length];
}

export const sim = (a, b) => {
  const m = Math.max(a.length, b.length);
  return m ? 1 - lev(a, b) / m : 0;
};

const FUZZY_ACCEPT = 0.82; // how close a near-miss has to be
const FUZZY_MARGIN = 0.05; // and how far ahead of the runner-up
const MIN_FUZZY_HEARD = 4; // short fragments must match exactly
const MIN_FUZZY_ANSWER = 5; // short answers (Chad, Peru, tin) must match exactly

/**
 * answers: [{ id, name, aliases: [] }]
 * Each spoken form is reduced to a "key": stemmed words joined with no spaces,
 * so "sea horses", "seahorse" and "Sea Horse" are all the same key.
 */
export function buildIndex(answers) {
  const exact = new Map();
  const forms = [];
  const collisions = [];
  let maxWords = 1;
  for (const a of answers) {
    for (const form of [a.name, ...(a.aliases || [])]) {
      let ws = words(form);
      if (ws.length > 1 && ws[0] === 'the') ws = ws.slice(1);
      if (!ws.length) continue;
      const st = ws.map(stem);
      const key = st.join('');
      if (exact.has(key)) {
        if (exact.get(key) !== a.id) collisions.push({ form, key, a: exact.get(key), b: a.id });
        continue;
      }
      exact.set(key, a.id);
      forms.push({ id: a.id, key, ph: phonetic(key) });
      maxWords = Math.max(maxWords, ws.length);
    }
  }
  // A key is "open" if some longer form starts with it ("guinea" -> "guinea
  // bissau", "mandarin" -> "mandarin orange"). Open matches wait a moment in
  // case the speaker is still mid-phrase.
  const open = new Set();
  for (const f of forms) {
    for (const g of forms) {
      if (g.key.length > f.key.length && g.key.startsWith(f.key)) { open.add(f.key); break; }
    }
  }
  return { exact, forms, open, maxWords, collisions };
}

/**
 * Find the answer in a run of heard words.
 * Exact matches win: the earliest-starting one, longest first, so
 * "papua new guinea" beats "guinea" and "sweet potato" beats "potato".
 * Otherwise the single clearly-closest near-miss, if there is one.
 * Returns { id, kind, score, start, end, open } or null.
 */
export function findMatch(index, heardWords, { fuzzy = true } = {}) {
  if (!index || !heardWords.length) return null;
  const st = heardWords.map(stem);
  const n = st.length;
  const maxLen = Math.min(index.maxWords + 2, 7);

  for (let s = 0; s < n; s++) {
    for (let len = Math.min(maxLen, n - s); len >= 1; len--) {
      const key = st.slice(s, s + len).join('');
      const id = index.exact.get(key);
      if (id !== undefined) {
        return { id, kind: 'exact', score: 1, start: s, end: s + len, open: s + len === n && index.open.has(key) };
      }
    }
  }
  if (!fuzzy) return null;

  const best = new Map(); // id -> { score, start, end }
  const from = Math.max(0, n - 6);
  for (let s = from; s < n; s++) {
    for (let len = 1; len <= Math.min(maxLen, n - s); len++) {
      const key = st.slice(s, s + len).join('');
      if (key.length < MIN_FUZZY_HEARD) continue;
      const ph = phonetic(key);
      for (const f of index.forms) {
        if (f.key.length < MIN_FUZZY_ANSWER) continue;
        if (Math.abs(f.key.length - key.length) > 3) continue;
        const t = sim(key, f.key);
        let score = t;
        if (ph.length >= 2 && f.ph.length >= 2) score = Math.max(t, 0.55 * sim(ph, f.ph) + 0.45 * t);
        if (score < 0.6) continue;
        const cur = best.get(f.id);
        if (!cur || score > cur.score) best.set(f.id, { score, start: s, end: s + len });
      }
    }
  }
  let top = null;
  let runnerUp = 0;
  for (const [id, b] of best) {
    if (!top || b.score > top.score) { if (top) runnerUp = Math.max(runnerUp, top.score); top = { id, ...b }; }
    else runnerUp = Math.max(runnerUp, b.score);
  }
  if (!top || top.score < FUZZY_ACCEPT || top.score - runnerUp < FUZZY_MARGIN) return null;
  return { id: top.id, kind: 'fuzzy', score: top.score, start: top.start, end: top.end, open: false };
}
