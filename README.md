# Hot Seat

A voice-driven hot-potato trivia game for a group in the same room. One phone
sits in the middle of the table. On your turn, say an answer to the question
out loud before the clock runs out; a valid answer passes the clock on.

## Rules

- Each question starts with a 30 second clock.
- A valid answer passes the clock to the next player with whatever time was
  left, but never less than 8 seconds.
- If the clock runs out on your turn you lose a life and a new question starts.
- Every answer has a rarity: Common, Uncommon, Rare, Epic, Legendary.
  An Epic answer wins back a lost life; a Legendary answer earns an extra one.
- No lives left and you're out. Last player standing wins.
- The screen takes the colour of whoever's turn it is.

Host buttons: **Undo** (take back the last answer or time-out), **Type it**
(when the mic mishears), **Count it** (when a fair answer isn't on the list)
and **Pause**.

## Play it

The built game is the single file `docs/index.html`. GitHub Pages serves it
from the `/docs` folder of the `main` branch. Speech recognition needs an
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
lists. `npm run e2e` plays whole games in a real browser with a scripted fake
microphone (needs Playwright available).

- `src/engine.js` – the rules, as pure functions with no clock or DOM.
- `src/matcher.js` – picks the closest entry in a question's answer list from
  whatever the recogniser heard (spelling and sound-alike matching).
- `src/listener.js` – turns the recogniser's changing guesses into decisions.
- `src/speech.js` – wrapper around the browser's Web Speech API.
- `src/data/` – the questions and their answer lists.
- `src/app.js`, `src/page.html`, `src/styles.css` – the screen.

## Adding a question

Add a list to `src/data/prompts.js`: one answer per line, `Name | alias, alias`,
ordered from the answers most people say first down to the ones almost nobody
says. Rarity is sliced from that order. Register it in `src/data/index.js`,
then run `npm test`, which checks that no two answers share a spoken form.
