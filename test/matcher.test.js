import test from 'node:test';
import assert from 'node:assert/strict';
import { words, stem, buildIndex, findMatch, phonetic } from '../src/matcher.js';
import { CATEGORIES } from '../src/data/index.js';

const cat = (id) => CATEGORIES.find((c) => c.id === id);
const idx = Object.fromEntries(CATEGORIES.map((c) => [c.id, buildIndex(c.answers)]));
const hear = (id, text, opts) => {
  const m = findMatch(idx[id], words(text), opts);
  return m ? { name: cat(id).answers[m.id].name, ...m } : null;
};
const name = (id, text) => hear(id, text)?.name ?? null;

test('normalising strips accents, punctuation and plurals', () => {
  assert.deepEqual(words("Côte d'Ivoire!"), ['cote', 'divoire']);
  assert.deepEqual(words('St. Lucia & Saint Kitts'), ['st', 'lucia', 'and', 'st', 'kitts']);
  assert.equal(stem('strawberries'), 'strawberry');
  assert.equal(stem('tomatoes'), 'tomato');
  assert.equal(stem('peaches'), 'peach');
  assert.equal(stem('walrus'), 'walrus');
});

test('sound-alike words share a phonetic key', () => {
  assert.equal(phonetic('greece'), phonetic('grease'));
  assert.equal(phonetic('chile'), phonetic('chilly'));
});

test('exact answers, aliases and plurals', () => {
  assert.equal(name('countries', 'France'), 'France');
  assert.equal(name('countries', 'the Netherlands'), 'Netherlands');
  assert.equal(name('countries', 'england'), 'United Kingdom');
  assert.equal(name('countries', "Côte d'Ivoire"), 'Ivory Coast');
  assert.equal(name('fruits', 'strawberries'), 'Strawberry');
  assert.equal(name('animals', 'wolves'), 'Wolf');
  assert.equal(name('nfl', 'the 49ers'), 'San Francisco 49ers');
  assert.equal(name('nfl', 'forty niners'), 'San Francisco 49ers');
  assert.equal(name('capitals', 'Washington, D.C.'), 'Washington, D.C.');
  assert.equal(name('capitals', 'washington dc'), 'Washington, D.C.');
  assert.equal(name('presidents', 'George H. W. Bush'), 'George H. W. Bush');
  assert.equal(name('presidents', 'george bush'), 'George W. Bush');
  assert.equal(name('presidents', 'JFK'), 'John F. Kennedy');
});

test('longest phrase wins over a shorter answer inside it', () => {
  assert.equal(name('countries', 'papua new guinea'), 'Papua New Guinea');
  assert.equal(name('countries', 'north korea'), 'North Korea');
  assert.equal(name('countries', 'south sudan'), 'South Sudan');
  assert.equal(name('countries', 'democratic republic of the congo'), 'DR Congo');
  assert.equal(name('countries', 'republic of the congo'), 'Republic of the Congo');
  assert.equal(name('vegetables', 'sweet potato'), 'Sweet potato');
  assert.equal(name('animals', 'polar bear'), 'Polar bear');
  assert.equal(name('animals', 'sea lion'), 'Sea lion');
  assert.equal(name('presidents', 'john quincy adams'), 'John Quincy Adams');
  assert.equal(name('states', 'west virginia'), 'West Virginia');
});

test('compound words split by the recogniser still match', () => {
  assert.equal(name('animals', 'sea horse'), 'Seahorse');
  assert.equal(name('fruits', 'water melon'), 'Watermelon');
  assert.equal(name('fruits', 'grape fruit'), 'Grapefruit');
});

test('picks the answer out of surrounding chatter', () => {
  assert.equal(name('countries', 'um I think maybe Portugal'), 'Portugal');
  assert.equal(name('animals', 'a great white shark'), 'Shark');
});

test('first answer said wins when two are in one phrase', () => {
  const m = hear('countries', 'france germany');
  assert.equal(m.name, 'France');
  assert.equal(m.end, 1);
});

test('near misses snap to the closest answer', () => {
  assert.equal(name('countries', 'kazakstan'), 'Kazakhstan');
  assert.equal(name('countries', 'grease'), 'Greece');
  assert.equal(name('countries', 'chilly'), 'Chile');
  assert.equal(name('countries', 'hungry'), 'Hungary');
  assert.equal(name('countries', 'check republic'), 'Czech Republic');
  assert.equal(name('elements', 'are gone'), 'Argon');
  assert.equal(name('elements', 'nickle'), 'Nickel');
  assert.equal(name('countries', 'slovania'), 'Slovenia', 'sounds like Slovenia, not Slovakia');
  assert.equal(hear('countries', 'kazakstan').kind, 'fuzzy');
});

test('does not confuse different answers or accept noise', () => {
  assert.equal(name('countries', 'austria'), 'Austria');
  assert.equal(name('countries', 'australia'), 'Australia');
  assert.equal(name('countries', 'nigeria'), 'Nigeria');
  assert.equal(name('countries', 'niger'), 'Niger');
  assert.equal(name('countries', 'pair'), null, 'short answers need an exact match');
  assert.equal(name('countries', 'I cannot think of anything'), null);
  assert.equal(name('elements', 'herbium'), null, 'tie between erbium and terbium');
  assert.equal(name('animals', 'what is left'), null);
  assert.equal(hear('countries', 'kazakstan', { fuzzy: false }), null);
});

test('flags answers that might be the start of a longer one', () => {
  assert.equal(hear('countries', 'guinea').open, true);
  assert.equal(hear('countries', 'niger').open, true);
  assert.equal(hear('countries', 'dominica').open, true);
  assert.equal(hear('fruits', 'mandarin').open, true);
  assert.equal(hear('fruits', 'grape').open, true);
  assert.equal(hear('countries', 'france').open, false);
  assert.equal(hear('countries', 'guinea please').open, false, 'only open at the end of the phrase');
});

test('library sanity', () => {
  const expected = { africa: 54, countries: 197, capitals: 197, states: 50, elements: 118, presidents: 45, nba: 30, nfl: 32 };
  for (const c of CATEGORIES) {
    assert.deepEqual(idx[c.id].collisions, [], `${c.id}: two answers share a spoken form`);
    assert.equal(new Set(c.answers.map((a) => a.name)).size, c.answers.length, `${c.id}: duplicate names`);
    for (const tier of [1, 2, 3, 4, 5]) assert.ok(c.answers.some((a) => a.tier === tier), `${c.id}: no tier ${tier}`);
    for (const a of c.answers) assert.ok(a.name, `${c.id}: blank name`);
    if (expected[c.id]) assert.equal(c.answers.length, expected[c.id], `${c.id}: count`);
    // every answer must be reachable by saying its own name
    for (const a of c.answers) assert.equal(findMatch(idx[c.id], words(a.name))?.id, a.id, `${c.id}: "${a.name}" does not match itself`);
  }
});
