# Drinkrillion

A fan-made party game for a group in the same room. One phone sits in the
middle of the table. On your turn, say an answer to the prompt out loud before
the puffer pops; a valid answer passes the puffer on. Rarer answers sink you
deeper. Drinking rules are optional.

Not affiliated with Krillion or its makers.

There are two builds of the same game:

- **Private** (`docs/`, GitHub Pages): no ads, hidden from search, drinking
  rules on by default.
- **Public** (`public/`, Vercel): ad slots, the how-to-play, prompts, about
  and privacy pages, a sitemap, and points-only by default.

`site.config.json` holds the public address, the AdSense ids and the Search
Console verification code. Ads stay off until it has a client id.

## Rules

- Each prompt starts with a 30 second fuse.
- A valid answer passes the puffer to the next player with whatever time was
  left, but never less than 8 seconds.
- Every answer has a tier, and each tier sinks you a set depth:
  - **Plankton** (100m): the answer everyone thinks of. Take a sip.
  - **Schooler** (300m) and **Rare** (600m): safe.
  - **Deep cut** (850m): hand out a sip, and win back a lost life.
  - **One in a drinkrillion** (1,000m): everyone else drinks, and you earn an
    extra life.
- Repeat an answer that was already said: sip.
- If the puffer pops on your turn you drink 2, lose a life, and a new prompt
  starts.
- No lives left and you're out: finish your drink. Last one afloat wins.
- If every answer on a list gets said, nobody loses a life and everybody drinks.
- The big nameplate takes the colour of whoever's turn it is.

Any drink works, and anyone can skip a sip. The end screen shows each
player's depth and a rough sip tally.

Host buttons: **Undo** (take back the last answer or pop), **Type it**
(when the mic mishears), **Count it** (when a fair answer isn't on the list;
it counts as a Schooler) and **Pause**.

## Play it

`npm run build` writes both builds. GitHub Pages serves `docs/` from the
`main` branch and Vercel serves `public/`. Speech recognition needs an
HTTPS page and an internet connection; it uses the browser's own speech
recognition (Safari on iPhone, Chrome elsewhere). Where that isn't available
the game falls back to typed answers.

Add `?dev=fast` to the URL to shorten every timer for testing.

## Work on it

```bash
npm install
```

```bash
npm run build
```

```bash
npm test
```

```bash
npm run e2e
```

`npm test` covers the rules, the answer matcher, the listener and the answer
lists, including 5,000 random games against the rules and an audit of every
answer on file. `npm run e2e` plays whole games in a real browser with a
scripted fake microphone (needs Playwright available).

```bash
npm run stress
```

```bash
npm run inpage
```

`npm run stress` is the long one: every screen at eight sizes with ten
players, random play with mic failures, fuse accuracy against the wall clock,
undo, clean sweeps, damaged saved settings and 25 games back to back.
`npm run inpage` serves the same kind of checks as a self-driving page, for
browsers Playwright cannot launch here (open the printed address in Safari).
Neither can test a real voice on a real phone.

- `src/engine.js` – the rules, as pure functions with no clock or DOM.
- `src/matcher.js` – picks the closest entry in a question's answer list from
  whatever the recogniser heard (spelling and sound-alike matching).
- `src/listener.js` – turns the recogniser's changing guesses into decisions.
- `src/speech.js` – wrapper around the browser's Web Speech API.
- `src/data/` – the questions and their answer lists.
- `src/app.js`, `src/page.html`, `src/styles.css` – the screen, including the
  pixel puffer and the ocean theme.

## Adding a question

Add a list to `src/data/prompts.js` or `src/data/more.js`: one answer per line, `Name | alias, alias`,
ordered from the answers most people say first down to the ones almost nobody
says. Rarity is sliced from that order. Register it in `src/data/index.js`,
then run `npm test`, which checks that no two answers share a spoken form.
