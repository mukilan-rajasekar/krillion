import test from 'node:test';
import assert from 'node:assert/strict';
import { AnswerListener, DELAYS } from '../src/listener.js';
import { buildIndex } from '../src/matcher.js';
import { CATEGORIES } from '../src/data/index.js';

const cat = (id) => CATEGORIES.find((c) => c.id === id);
const make = (id) => new AnswerListener(buildIndex(cat(id).answers));
const nameOf = (id, d) => (d ? cat(id).answers[d.id].name : null);
const say = (L, key, text, t, isFinal = false) => L.onResult({ key, alternatives: [text], isFinal }, t);

test('an interim match is confirmed after a short hold, timed from when it was first heard', () => {
  const L = make('countries');
  say(L, 'a:0', 'france', 1000);
  assert.equal(L.poll(1000 + DELAYS.exact - 1), null);
  say(L, 'a:0', 'France', 1100); // same guess again does not restart the clock
  const d = L.poll(1000 + DELAYS.exact);
  assert.equal(nameOf('countries', d), 'France');
  assert.equal(d.since, 1000);
});

test('a final result is decided immediately', () => {
  const L = make('countries');
  say(L, 'a:0', 'Portugal.', 500, true);
  assert.equal(nameOf('countries', L.poll(500)), 'Portugal');
});

test('a revised guess replaces the earlier one', () => {
  const L = make('countries');
  say(L, 'a:0', 'niger', 0);
  assert.equal(L.poll(DELAYS.exact + 50), null, 'could still become "nigeria", so it waits longer');
  say(L, 'a:0', 'nigeria', 400);
  assert.equal(nameOf('countries', L.poll(400 + DELAYS.exact)), 'Nigeria');
});

test('an answer that could be longer is accepted if nothing more comes', () => {
  const L = make('countries');
  say(L, 'a:0', 'niger', 0);
  assert.equal(nameOf('countries', L.poll(DELAYS.open)), 'Niger');
});

test('a two-word answer is taken whole, not split across two players', () => {
  const L = make('fruits');
  say(L, 'a:0', 'mandarin', 0);
  say(L, 'a:0', 'mandarin orange', 300);
  const d = L.poll(300 + DELAYS.exact);
  assert.equal(nameOf('fruits', d), 'Mandarin');
  L.consume(d, 600);
  assert.equal(L.poll(5000), null, '"orange" must not carry over to the next player');
});

test('rapid-fire answers from two players are both caught, in order', () => {
  const L = make('countries');
  say(L, 'a:0', 'france germany', 0);
  const first = L.poll(DELAYS.exact);
  assert.equal(nameOf('countries', first), 'France');
  L.consume(first, 300);
  const second = L.poll(300 + DELAYS.exact);
  assert.equal(nameOf('countries', second), 'Germany');
  assert.equal(second.since, 300, 'the second answer is timed from the hand-over');
});

test('speech from before a flush is never counted', () => {
  const L = make('countries');
  say(L, 'a:0', 'spain', 0);
  L.flush();
  assert.equal(L.poll(5000), null);
  say(L, 'a:0', 'spain italy', 6000); // the same running transcript keeps growing
  assert.equal(nameOf('countries', L.poll(6000 + DELAYS.exact)), 'Italy');
});

test('ignored speech is skipped the same way', () => {
  const L = make('countries');
  L.ignore({ key: 'a:0', alternatives: ['ready'] });
  say(L, 'a:0', 'ready japan', 100);
  assert.equal(nameOf('countries', L.poll(100 + DELAYS.exact)), 'Japan');
});

test('near misses wait longer and still resolve', () => {
  const L = make('countries');
  say(L, 'a:0', 'kazakstan', 0);
  assert.equal(L.poll(DELAYS.exact + 10), null);
  assert.equal(nameOf('countries', L.poll(DELAYS.fuzzy)), 'Kazakhstan');
});

test('a finished phrase that matches nothing is reported as a miss', () => {
  const L = make('fruits');
  say(L, 'a:0', 'chocolate cake', 0, true);
  assert.equal(L.poll(5000), null);
  assert.equal(L.miss.text, 'chocolate cake');
  say(L, 'b:0', 'banana', 100, true);
  assert.equal(L.miss, null);
  assert.equal(nameOf('fruits', L.poll(100)), 'Banana');
});

test('uses the recogniser\'s alternative guesses', () => {
  const L = make('countries');
  L.onResult({ key: 'a:0', alternatives: ['chat', 'Chad'], isFinal: true }, 0);
  assert.equal(nameOf('countries', L.poll(0)), 'Chad');
});
