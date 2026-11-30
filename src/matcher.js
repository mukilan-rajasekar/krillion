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
    .replace(/\+\+/g, ' plus plus ')
    .replace(/#/g, ' sharp ')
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

// Things a table says that are not answers. A phrase made only of these words
// can still be an exact answer ("Cheers", "Up"), but is never stretched into a
// near-miss: "cheers" is not Cherry and "I don't know" is not Donut.
const CHATTER = new Set(`a an the um uh er hmm i im ill its it is that thats this what whats who how why
  dont know no nope yes yeah yep ok okay oh my god wait hold on hang hey siri come hurry up go going
  pass skip ready start stop pause undo time out turn your my me you we us everyone everybody else
  said say says saying already been done one two three in of to for and or so like just maybe think thought
  name something thing kind
  drink drinks drinking sip sips shot shots cheers chug finish beer take takes taking hand hands give gives lose loses lost win wins back
  plus clean sweep begin dive again round fuse
  mine mean man happy holiday bad big real right wrong sure easy hard more less here there now then guys please sorry thanks thank hello hi bye
  well actually literally basically honestly seriously really very too much many some any all both each last first second third same different
  can cant could would should will wont did didnt does doesnt do have has had was were be am are not never ever always got get gets let see look tell told hear
  about with from at by but if because when where they them their she her him his our which these those saw nope smile raw creep sign other x
  good nice fair count counts counted type typed phone listening heard
  krillion drinkrillion plankton schooler rare deep cut puffer pop popped life lives depth
  bro dude lol damn nah ah ha`.split(/\s+/).filter(Boolean).flatMap((w) => [w, stem(w)]));

// Everyday phrases that happen to end or start with a one-word answer ("Up",
// "Go", "Life", "shot"). Inside one of these the word is not an answer, so
// "time's up" does not hand the player the film Up. Said on its own it still counts.
const IDIOMS = new Set(`hurry up, drink up, shut up, give up, time up, times up, whats up, speak up, wake up, hang up, listen up,
  hold up, get up, next up, youre up, your up, im up, whos up, is up, up next, up to, up now,
  go go, lets go, let go, your go, my go, you go, i go, to go, gotta go, go on, go ahead, go again, go first, go next, go now,
  a life, one life, extra life, last life, lost life, lose life, loses life, my life, your life, for life, real life, no life, life back, life left, life lost,
  a shot, take shot, takes shot, do shot, shot shot, another shot, hand out, hands out, a drinkrillion`.split(',').map((p) => p.trim().split(/\s+/).map(stem).join(' ')));

// One-word answers that are also words in nearly every sentence (the films
// It, Us, Saw, Nope, The Thing). They only count when they are all that was
// said, give or take an "um" or a "the": "I saw it" is not two horror films.
export const SOLO = new Set('it us x nope saw smile raw creep sign thing other holiday me he we'.split(' '));
const FILLER = new Set('the a an um uh er'.split(' '));

/**
 * answers: [{ id, name, aliases: [] }]
 * Each spoken form is reduced to a "key": stemmed words joined with no spaces,
 * so "sea horses", "seahorse" and "Sea Horse" are all the same key.
 */
export function buildIndex(answers, ignore = []) {
  // `ignore`: extra words that must never be stretched into a near-miss, such
  // as the words of the prompt itself ("name a car brand" is not Acura).
  const chatter = new Set([...CHATTER, ...ignore, ...ignore.map(stem)]);
  // The prompt read out loud is never an answer, even when it contains one
  // ("Name a Harry Potter character", "Name a Mario character").
  const full = ignore.map(stem);
  const core = full[0] === 'name' ? full.slice(full[1] === 'a' || full[1] === 'an' ? 2 : 1) : full;
  const promptSeqs = [full, core].filter((q, i) => q.length >= (i ? 2 : 3));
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
  return { exact, forms, open, maxWords, collisions, chatter, promptSeqs };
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
  const maxLen = Math.min(index.maxWords + 2, 10);

  // words that are part of the prompt being read out
  let blocked = null;
  for (const seq of index.promptSeqs || []) {
    for (let i = 0; i + seq.length <= n; i++) {
      if (!seq.every((w, k) => st[i + k] === w)) continue;
      blocked = blocked || new Array(n).fill(false);
      for (let k = 0; k < seq.length; k++) blocked[i + k] = true;
    }
  }
  const free = (s, len) => { if (!blocked) return true; for (let i = s; i < s + len; i++) if (blocked[i]) return false; return true; };

  for (let s = 0; s < n; s++) {
    for (let len = Math.min(maxLen, n - s); len >= 1; len--) {
      if (!free(s, len)) continue;
      const key = st.slice(s, s + len).join('');
      const id = index.exact.get(key);
      if (id !== undefined) {
        if (len === 1 && SOLO.has(key)) {
          if (!st.every((w, i) => i === s || FILLER.has(w))) continue;
          return { id, kind: 'exact', score: 1, start: s, end: s + len, open: true };
        }
        if (len === 1 && ((s > 0 && IDIOMS.has(`${st[s - 1]} ${key}`)) || (s + 1 < n && IDIOMS.has(`${key} ${st[s + 1]}`)))) continue;
        // Still open if what follows could be the rest of a longer answer
        // ("captain" + "ho" on the way to "captain hook").
        const rest = s + len === n ? key : st.slice(s).join('');
        const open = rest === key ? index.open.has(key) : index.forms.some((f) => f.key.length > rest.length && f.key.startsWith(rest));
        return { id, kind: 'exact', score: 1, start: s, end: s + len, open };
      }
    }
  }
  if (!fuzzy) return null;

  const best = new Map(); // id -> { score, start, end }
  const from = Math.max(0, n - 6);
  for (let s = from; s < n; s++) {
    for (let len = 1; len <= Math.min(maxLen, n - s); len++) {
      if (!free(s, len)) continue;
      const span = st.slice(s, s + len);
      if (span.every((w) => index.chatter.has(w))) continue;
      const key = span.join('');
      if (key.length < MIN_FUZZY_HEARD) continue;
      const ph = phonetic(key);
      for (const f of index.forms) {
        if (f.key.length < MIN_FUZZY_ANSWER || SOLO.has(f.key)) continue;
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
