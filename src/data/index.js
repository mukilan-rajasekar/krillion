import countriesText from './countries.js';
import * as lists from './lists.js';
import * as open from './prompts.js';
import * as more from './more.js';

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

/** A ranked subset of the country list, for prompts like "Country that borders China". */
function subset(text) {
  return rank(text.split(',').map((s) => s.trim()).filter(Boolean).map((name) => {
    const c = countries.find((x) => x.name === name);
    if (!c) throw new Error(`Unknown country in a subset: ${name}`);
    return c;
  }));
}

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
  // ---- the second batch (more.js) ----
  { id: 'cocktails', prompt: 'Cocktail', answers: simple(more.cocktails) },
  { id: 'beers', prompt: 'Beer brand', answers: simple(more.beers) },
  { id: 'liquors', prompt: 'Liquor brand', answers: simple(more.liquors) },
  { id: 'drinkingGames', prompt: 'Drinking game', answers: simple(more.drinkingGames) },
  { id: 'barThings', prompt: 'Thing you find at a bar', answers: simple(more.barThings) },
  { id: 'mixers', prompt: 'Thing people mix with alcohol', answers: simple(more.mixers) },
  { id: 'fastFood', prompt: 'Fast food chain', answers: simple(more.fastFood) },
  { id: 'candy', prompt: 'Candy', answers: simple(more.candy) },
  { id: 'indianDish', prompt: 'Indian dish', answers: simple(more.indianDish) },
  { id: 'cheese', prompt: 'Cheese', answers: simple(more.cheese) },
  { id: 'soda', prompt: 'Soda', answers: simple(more.soda) },
  { id: 'pasta', prompt: 'Type of pasta', answers: simple(more.pasta) },
  { id: 'thanksgiving', prompt: 'Thanksgiving food', answers: simple(more.thanksgiving) },
  { id: 'harryPotter', prompt: 'Harry Potter character', answers: simple(more.harryPotter) },
  { id: 'marvelMovies', prompt: 'Marvel movie', answers: simple(more.marvelMovies) },
  { id: 'taylorSwift', prompt: 'Taylor Swift song', answers: simple(more.taylorSwift) },
  { id: 'officeChars', prompt: 'Character from The Office', answers: simple(more.officeChars) },
  { id: 'disneyVillains', prompt: 'Disney villain', answers: simple(more.disneyVillains) },
  { id: 'marioChars', prompt: 'Mario character', answers: simple(more.marioChars) },
  { id: 'rappers', prompt: 'Rapper', answers: simple(more.rappers) },
  { id: 'horrorMovies', prompt: 'Horror movie', answers: simple(more.horrorMovies) },
  { id: 'christmasMovies', prompt: 'Christmas movie', answers: simple(more.christmasMovies) },
  { id: 'famousChris', prompt: 'Famous person named Chris', answers: simple(more.famousChris) },
  { id: 'colleges', prompt: 'US college', answers: simple(more.colleges) },
  { id: 'majors', prompt: 'College major', answers: simple(more.majors) },
  { id: 'dorm', prompt: 'Thing in a dorm room', answers: simple(more.dorm) },
  { id: 'nycHoods', prompt: 'Neighborhood in New York City', answers: simple(more.nycHoods) },
  { id: 'banks', prompt: 'Bank or investment firm', answers: simple(more.banks) },
  { id: 'techCos', prompt: 'Tech company', answers: simple(more.techCos) },
  { id: 'billionaires', prompt: 'Billionaire', answers: simple(more.billionaires) },
  { id: 'crypto', prompt: 'Cryptocurrency', answers: simple(more.crypto) },
  { id: 'programming', prompt: 'Programming language', answers: simple(more.programming) },
  { id: 'cricketers', prompt: 'Cricketer', answers: simple(more.cricketers) },
  { id: 'soccerClubs', prompt: 'Soccer club', answers: simple(more.soccerClubs) },
  { id: 'olympicSports', prompt: 'Olympic sport', answers: simple(more.olympicSports) },
  { id: 'mlb', prompt: 'MLB team', answers: simple(more.mlb) },
  { id: 'europe', prompt: 'Country in Europe', answers: subset(more.europe) },
  { id: 'bordersChina', prompt: 'Country that borders China', answers: subset(more.bordersChina) },
  { id: 'landlocked', prompt: 'Landlocked country', answers: subset(more.landlocked) },
  { id: 'spanish', prompt: 'Country where Spanish is an official language', answers: subset(more.spanish) },
  { id: 'stateCapitals', prompt: 'US state capital', answers: simple(more.stateCapitals) },
  { id: 'greekLetters', prompt: 'Greek letter', answers: simple(more.greekLetters) },
  { id: 'greekGods', prompt: 'Greek god or goddess', answers: simple(more.greekGods) },
  { id: 'seaCreatures', prompt: 'Sea creature', answers: simple(more.seaCreatures) },
  { id: 'dogBreeds', prompt: 'Dog breed', answers: simple(more.dogBreeds) },
  { id: 'instruments', prompt: 'Musical instrument', answers: simple(more.instruments) },
  { id: 'colors', prompt: 'Color', answers: simple(more.colors) },
  { id: 'casino', prompt: 'Casino game', answers: simple(more.casino) },
  { id: 'luxury', prompt: 'Luxury brand', answers: simple(more.luxury) },
  { id: 'shoeBrands', prompt: 'Shoe brand', answers: simple(more.shoeBrands) },
];

// How the prompts are grouped on the setup screen. Tapping a group's name turns
// the whole group on or off.
export const GROUPS = {
  Drinks: ['cocktails', 'beers', 'liquors', 'drinkingGames', 'barThings', 'mixers'],
  Food: ['breakfast', 'pizza', 'iceCream', 'eggWays', 'redFood', 'fruits', 'vegetables', 'fastFood', 'candy', 'indianDish', 'cheese', 'soda', 'pasta', 'thanksgiving'],
  'Screen and music': ['animated', 'marvelMovies', 'superheroes', 'disneyVillains', 'harryPotter', 'officeChars', 'sitcoms', 'horrorMovies', 'christmasMovies', 'marioChars', 'taylorSwift', 'rappers', 'famousChris', 'boardGames', 'dances'],
  'Campus and money': ['colleges', 'majors', 'dorm', 'banks', 'techCos', 'billionaires', 'crypto', 'programming', 'luxury', 'shoeBrands', 'cars', 'casino'],
  Sports: ['sports', 'ballSports', 'olympicSports', 'nba', 'nfl', 'mlb', 'soccerClubs', 'cricketers'],
  'Around the world': ['countries', 'capitals', 'europe', 'africa', 'bordersChina', 'landlocked', 'spanish', 'states', 'stateCapitals', 'nycHoods', 'presidents'],
  'Everyday things': ['wheels', 'fears', 'pairs', 'pirates', 'plugIn', 'beach', 'uniforms', 'buttons', 'collect', 'camping', 'melts', 'wallet', 'colors', 'instruments'],
  'Nature and myths': ['animals', 'dogBreeds', 'seaCreatures', 'shells', 'elements', 'greekLetters', 'greekGods'],
};
for (const [group, ids] of Object.entries(GROUPS)) for (const id of ids) { const c = CATEGORIES.find((x) => x.id === id); if (!c) throw new Error(`Unknown prompt in a group: ${id}`); c.group = group; }
for (const c of CATEGORIES) if (!c.group) throw new Error(`Prompt without a group: ${c.id}`);
