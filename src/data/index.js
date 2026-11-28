import countriesText from './countries.js';
import * as lists from './lists.js';
import * as open from './prompts.js';

/** Rarity tier (1 common .. 5 rarest) from an answer's position in its list. */
export function tierFor(i, n) {
  const p = i / n;
  if (p < 0.3) return 1;
  if (p < 0.55) return 2;
  if (p < 0.77) return 3;
  if (p < 0.92) return 4;
  return 5;
}

const splitAliases = (s) => (s ? s.split(',').map((x) => x.trim()).filter(Boolean) : []);

function parseSide(side) {
  const [name, aliases] = side.split('|').map((x) => x.trim());
  return { name, aliases: splitAliases(aliases) };
}

function rank(entries) {
  return entries.map((e, i) => ({ id: i, name: e.name, aliases: e.aliases, tier: tierFor(i, entries.length) }));
}

const lines = (text) => text.split('\n').map((l) => l.trim()).filter(Boolean);
const simple = (text) => rank(lines(text).map(parseSide));

const countryRows = lines(countriesText).map((l) => l.split('||').map((x) => x.trim()));
const countries = countryRows.map((r) => parseSide(r[0]));

const AFRICA = new Set(`Egypt, South Africa, Kenya, Nigeria, Morocco, Ethiopia, Ghana, Algeria, Libya, Tunisia, Sudan, Somalia,
Uganda, Tanzania, Zimbabwe, Madagascar, Senegal, Cameroon, Ivory Coast, DR Congo, Angola, Mozambique, Zambia, Rwanda, Mali,
Niger, Chad, Botswana, Namibia, Malawi, Liberia, Sierra Leone, Togo, Benin, Burkina Faso, Guinea, Gabon, Republic of the Congo,
South Sudan, Eritrea, Djibouti, Burundi, Lesotho, Eswatini, Mauritania, Mauritius, Gambia, Central African Republic,
Equatorial Guinea, Guinea-Bissau, Cape Verde, Seychelles, Comoros, Sao Tome and Principe`.split(',').map((s) => s.trim()));

// The prompt is what players see. Everyday prompts with a twist come first;
// the closed "quiz" lists follow.
export const CATEGORIES = [
  { id: 'breakfast', prompt: 'Breakfast food', answers: simple(open.breakfast) },
  { id: 'wheels', prompt: 'Thing with wheels', answers: simple(open.wheels) },
  { id: 'fears', prompt: 'Something people are afraid of', answers: simple(open.fears) },
  { id: 'pizza', prompt: 'Pizza topping', answers: simple(open.pizza) },
  { id: 'pairs', prompt: 'Thing that comes in pairs', answers: simple(open.pairs) },
  { id: 'pirates', prompt: 'Something to do with pirates', answers: simple(open.pirates) },
  { id: 'plugIn', prompt: 'Thing you plug in', answers: simple(open.plugIn) },
  { id: 'iceCream', prompt: 'Ice cream flavor', answers: simple(open.iceCream) },
  { id: 'beach', prompt: 'Thing you find at a beach', answers: simple(open.beach) },
  { id: 'uniforms', prompt: 'Job with a uniform', answers: simple(open.uniforms) },
  { id: 'redFood', prompt: 'Food that’s red', answers: simple(open.redFood) },
  { id: 'buttons', prompt: 'Thing that has buttons', answers: simple(open.buttons) },
  { id: 'collect', prompt: 'Thing people collect', answers: simple(open.collect) },
  { id: 'eggWays', prompt: 'Way to cook an egg', answers: simple(open.eggWays) },
  { id: 'camping', prompt: 'Thing you take camping', answers: simple(open.camping) },
  { id: 'melts', prompt: 'Thing that melts', answers: simple(open.melts) },
  { id: 'wallet', prompt: 'Thing kept in a wallet', answers: simple(open.wallet) },
  { id: 'shells', prompt: 'Animal with a shell', answers: simple(open.shells) },
  { id: 'ballSports', prompt: 'Sport played with a ball', answers: simple(open.ballSports) },
  { id: 'dances', prompt: 'Kind of dance', answers: simple(open.dances) },
  { id: 'boardGames', prompt: 'Board game', answers: simple(open.boardGames) },
  { id: 'animated', prompt: 'Animated movie', answers: simple(open.animated) },
  { id: 'superheroes', prompt: 'Superhero', answers: simple(open.superheroes) },
  { id: 'sitcoms', prompt: 'TV sitcom', answers: simple(open.sitcoms) },
  { id: 'animals', prompt: 'Animal', answers: simple(lists.animals) },
  { id: 'fruits', prompt: 'Fruit', answers: simple(lists.fruits) },
  { id: 'vegetables', prompt: 'Vegetable', answers: simple(lists.vegetables) },
  { id: 'sports', prompt: 'Sport', answers: simple(lists.sports) },
  { id: 'cars', prompt: 'Car brand', answers: simple(lists.cars) },
  { id: 'countries', prompt: 'Country', answers: rank(countries) },
  { id: 'africa', prompt: 'Country in Africa', answers: rank(countries.filter((c) => AFRICA.has(c.name))) },
  { id: 'capitals', prompt: 'Capital city', answers: rank(countryRows.map((r) => parseSide(r[1]))) },
  { id: 'states', prompt: 'US state', answers: simple(lists.states) },
  { id: 'nba', prompt: 'NBA team', answers: simple(lists.nba) },
  { id: 'nfl', prompt: 'NFL team', answers: simple(lists.nfl) },
  { id: 'presidents', prompt: 'US president', answers: simple(lists.presidents) },
  { id: 'elements', prompt: 'Chemical element', answers: simple(lists.elements) },
];
