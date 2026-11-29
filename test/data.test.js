// Audits every answer list against the matcher, and the wording of every prompt.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { words, stem, buildIndex, findMatch, SOLO } from '../src/matcher.js';
import { AnswerListener } from '../src/listener.js';
import { CATEGORIES } from '../src/data/index.js';

const src = readFileSync(new URL('../src/app.js', import.meta.url), 'utf8');
const ask = new Function(`${src.match(/function ask\(prompt\) \{[\s\S]*?\n\}/)[0]}; return ask;`)();
const idx = Object.fromEntries(CATEGORIES.map((c) => [c.id, buildIndex(c.answers, words(ask(c.prompt)))]));
const total = CATEGORIES.reduce((n, c) => n + c.answers.length, 0);

test('every answer and alias is recognised as itself, alone and inside chatter', () => {
  const bad = [];
  for (const c of CATEGORIES) {
    for (const a of c.answers) {
      for (const form of [a.name, ...a.aliases]) {
        // one-word answers like "It" and "Saw" only count when said on their own
        const solo = words(form).filter((w) => w !== 'the').length === 1 && SOLO.has(stem(words(form).pop()));
        for (const said of solo ? [form, `um ${form}`] : [form, `um ${form}`, `uh I think ${form} maybe`]) {
          const m = findMatch(idx[c.id], words(said));
          if (!m || m.id !== a.id) bad.push(`${c.id}: "${said}" -> ${m ? c.answers[m.id].name : 'nothing'} (wanted ${a.name})`);
        }
      }
    }
  }
  assert.deepEqual(bad, []);
});

test('no list has two answers that sound the same, and none repeats a name', () => {
  const bad = [];
  for (const c of CATEGORIES) {
    for (const x of idx[c.id].collisions) bad.push(`${c.id}: "${x.form}" is claimed by both ${c.answers[x.a].name} and ${c.answers[x.b].name}`);
    const names = c.answers.map((a) => a.name.toLowerCase());
    for (const n of new Set(names)) if (names.filter((m) => m === n).length > 1) bad.push(`${c.id}: ${n} is listed twice`);
    c.answers.forEach((a, i) => { if (a.id !== i || !a.name || !(a.tier >= 1 && a.tier <= 5)) bad.push(`${c.id}: broken entry ${i}`); });
    if (new Set(c.answers.map((a) => a.tier)).size !== 5) bad.push(`${c.id}: not every tier is reachable`);
  }
  assert.deepEqual(bad, []);
});

test('reading the prompt out loud never counts as an answer', () => {
  const bad = [];
  for (const c of CATEGORIES) {
    for (const said of [ask(c.prompt), c.prompt, `ok ${ask(c.prompt)} um`]) {
      const m = findMatch(idx[c.id], words(said));
      if (m) bad.push(`${c.id}: "${said}" counts as ${c.answers[m.id].name}`);
    }
  }
  assert.deepEqual(bad, []);
});

test('every prompt reads as a sentence', () => {
  const lines = CATEGORIES.map((c) => ask(c.prompt));
  for (const l of lines) assert.match(l, /^Name (a|an|something) \S/, l);
  const wrongArticle = lines.filter((l) => /^Name a [aeiou]/i.test(l) && !/^Name a US /.test(l)).concat(lines.filter((l) => /^Name an [^aeiouNM]/i.test(l)));
  assert.deepEqual(wrongArticle, []);
});

// Things people shout at a drinking game that are not answers.
const CHATTER = ['um', 'uh', 'er', 'hmm', 'wait', 'wait wait wait', 'hold on', 'i dont know', 'i got nothing', 'pass', 'skip', 'what', 'what is it',
  'oh my god', 'hurry up', 'come on', 'go', 'go go go', 'no', 'no no no', 'yes', 'yeah', 'ok', 'okay', 'ready', 'start', 'drink', 'drink up',
  'sip', 'take a sip', 'cheers', 'shot', 'shots', 'chug', 'your turn', 'my turn', 'its your turn', 'thats been said', 'already said',
  'time', 'stop', 'pause', 'undo', 'type it', 'count it', 'one', 'two', 'three', 'lol', 'bro', 'dude', 'damn', 'thats a good one',
  'plankton', 'schooler', 'rare', 'deep cut', 'one in a krillion', 'krillion', 'puffer', 'pop', 'life', 'lives', 'everyone drinks',
  'hand out a sip', 'everyone else drinks', 'drinks two and loses a life', 'life back', 'plus one life', 'clean sweep', 'begin descent', 'dive again',
  'i saw it', 'what is it', 'tell us', 'nope not that', 'the thing is', 'happy holidays', 'hold on a second', 'thats mine', 'so mean', 'oh man',
  'muki', 'tashvi', 'daniel', 'mihir', 'sai', 'derek', 'jason', 'anna', 'hey siri', 'the phone', 'is it listening', 'that counts', 'thats not fair'];

test('table chatter is never stretched into a near-miss answer', () => {
  const hits = [];
  const fuzzy = [];
  for (const c of CATEGORIES) for (const said of CHATTER) {
    const m = findMatch(idx[c.id], words(said));
    if (m) (m.kind === 'fuzzy' ? fuzzy : hits).push(`${c.id}: "${said}" -> ${c.answers[m.id].name}`);
  }
  assert.deepEqual(fuzzy, []);
  console.log(`chatter that is a real answer on some list (${hits.length}):\n  ${hits.join('\n  ')}`);
});

test('everyday phrases are not answers, but the word on its own still is', () => {
  const hear = (id, said) => { const m = findMatch(idx[id], words(said)); return m ? CATEGORIES.find((c) => c.id === id).answers[m.id].name : null; };
  for (const said of ['hurry up', "time's up", 'times up', 'i give up', 'drink up', "what's up", 'shut up']) assert.equal(hear('animated', said), null, said);
  for (const said of ['go go go', 'your go', "let's go", 'go on', 'loses a life', 'extra life', 'a life back']) assert.equal(hear('boardGames', said), null, said);
  for (const said of ['take a shot', 'shots shots shots', 'do shots']) assert.equal(hear('fears', said), null, said);
  assert.equal(hear('animated', 'up'), 'Up');
  assert.equal(hear('animated', 'um up'), 'Up');
  assert.equal(hear('animated', 'the movie up'), 'Up');
  assert.equal(hear('animated', 'hurry up frozen'), 'Frozen');
  assert.equal(hear('boardGames', 'go'), 'Go');
  assert.equal(hear('boardGames', 'life'), 'Life');
  assert.equal(hear('boardGames', 'the game of life'), 'Life');
  assert.equal(hear('fears', 'shots'), 'Needles');
  // films with everyday titles
  for (const said of ['i saw it', 'what is it', 'tell us', 'nope not that one', 'the thing is', 'give us a smile']) assert.equal(hear('horrorMovies', said), null, said);
  assert.equal(hear('horrorMovies', 'it'), 'It');
  assert.equal(hear('horrorMovies', 'um saw'), 'Saw');
  assert.equal(hear('horrorMovies', 'the thing'), 'The Thing');
  assert.equal(hear('horrorMovies', 'i saw scream'), 'Scream');
});

test('the new lists have the right counts and wording', () => {
  const n = (id) => CATEGORIES.find((c) => c.id === id).answers.length;
  assert.equal(CATEGORIES.length, 87);
  assert.equal(new Set(CATEGORIES.map((c) => c.id)).size, CATEGORIES.length, 'two prompts share an id');
  assert.equal(new Set(CATEGORIES.map((c) => c.prompt)).size, CATEGORIES.length, 'two prompts share their wording');
  assert.deepEqual([n('mlb'), n('stateCapitals'), n('bordersChina'), n('spanish'), n('greekLetters'), n('landlocked')], [30, 50, 14, 20, 24, 45]);
  for (const [prompt, want] of [['Disney villain', 'Name a Disney villain'], ['Indian dish', 'Name an Indian dish'], ['MLB team', 'Name an MLB team'], ['US college', 'Name a US college'],
    ['Olympic sport', 'Name an Olympic sport'], ['Character from The Office', 'Name a character from The Office'], ['Thing you find at a bar', 'Name a thing you find at a bar']]) assert.equal(ask(prompt), want);
  const hear = (id, said) => { const m = findMatch(idx[id], words(said)); return m ? CATEGORIES.find((c) => c.id === id).answers[m.id].name : null; };
  assert.equal(hear('programming', 'C++'), 'C++');
  assert.equal(hear('programming', 'c plus plus'), 'C++');
  assert.equal(hear('programming', 'c sharp'), 'C#');
  assert.equal(hear('programming', 'c'), 'C');
  assert.equal(hear('marioChars', 'name a mario character'), null);
  assert.equal(hear('marioChars', 'mario'), 'Mario');
  assert.equal(hear('harryPotter', 'name a harry potter character um hermione'), 'Hermione Granger');
  assert.equal(hear('indianDish', 'chicken tikka masala'), 'Chicken tikka masala');
  assert.equal(hear('marvelMovies', 'avengers endgame'), 'Avengers: Endgame');
  assert.equal(hear('rappers', 'fifty cent'), '50 Cent');
  assert.equal(hear('banks', 'goldman'), 'Goldman Sachs');
  assert.equal(hear('colleges', 'penn state'), 'Penn State');
});

test('the listener credits each answer once however the recogniser delivers it', () => {
  // Replays every list three ways: one final phrase per answer, a guess that
  // is typed out letter by letter, and one never-ending phrase (iPhone style).
  let n = 0;
  for (const c of CATEGORIES) {
    for (const style of ['final', 'letters', 'words', 'cumulative']) {
      const L = new AnswerListener(idx[c.id]);
      let t = 0;
      const got = [];
      const drain = (until) => { for (; t <= until; t += 50) { const d = L.poll(t); if (d) { got.push(d.id); L.consume(d, t); } } };
      const sample = c.answers.filter((_, i) => i % 7 === 0).slice(0, 12);
      let running = '';
      sample.forEach((a, i) => {
        if (style === 'final') L.onResult({ key: `1:${i}`, alternatives: [a.name], isFinal: true }, t);
        else if (style === 'letters' || style === 'words') {
          const cuts = style === 'letters' ? Array.from({ length: Math.floor((a.name.length - 1) / 2) }, (_, k) => 2 + 2 * k) : [...a.name.matchAll(/ /g)].map((m) => m.index);
          for (const k of cuts) { L.onResult({ key: `1:${i}`, alternatives: [a.name.slice(0, k)], isFinal: false }, t); drain(t + 100); }
          L.onResult({ key: `1:${i}`, alternatives: [a.name], isFinal: false }, t);
        } else { running += ` ${a.name}`; L.onResult({ key: '1:0', alternatives: [running.trim()], isFinal: false }, t); }
        drain(t + 2000);
        n++;
      });
      const want = sample.map((a) => a.id);
      if (style === 'letters' || style === 'words') {
        // a half-said word may legitimately be another answer ("niger" on the way to "nigeria"); the full one must still land
        for (const id of want) assert.ok(got.includes(id), `${c.id} ${style}: ${c.answers[id].name} was never credited (got ${got.map((g) => c.answers[g].name)})`);
      } else assert.deepEqual(got, want, `${c.id} ${style}`);
    }
  }
  console.log(`listener: ${n} spoken answers replayed across ${CATEGORIES.length} lists (${total} answers on file)`);
});
