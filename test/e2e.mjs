// Plays a whole game in a real browser with a scripted fake microphone.
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { mkdirSync, readFileSync } from 'node:fs';
import assert from 'node:assert/strict';

const { chromium } = createRequire(import.meta.url)('playwright');
const page_url = 'file://' + fileURLToPath(new URL('../docs/index.html', import.meta.url));
const shots = process.env.SHOTS;
if (shots) mkdirSync(shots, { recursive: true });

const fakeMic = () => {
  // Stands in for webkitSpeechRecognition. window.__say(text, final) "speaks".
  let live = null, n = 0;
  window.SpeechRecognition = window.webkitSpeechRecognition = class {
    start() { live = this; this.i = 0; n++; window.__continuous = this.continuous; setTimeout(() => this.onstart && this.onstart(), 10); }
    abort() { if (live === this) live = null; }
    stop() { this.abort(); }
  };
  window.__sessions = () => n;
  window.__say = (text, final = true) => {
    if (!live) return false;
    const r = [{ transcript: text }]; r.isFinal = final;
    const results = []; results[live.i] = r;
    live.onresult({ resultIndex: live.i, results });
    if (final) live.i++;
    return true;
  };
  window.__drop = () => { const l = live; live = null; l && l.onend && l.onend(); };
  window.__kill = (error) => { const l = live; live = null; if (l) { l.onerror({ error }); l.onend(); } };
};

const browser = await chromium.launch();
const errors = [];

async function open(query, viewport = { width: 390, height: 844 }) {
  const ctx = await browser.newContext({ viewport, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.addInitScript(fakeMic);
  await page.goto(page_url + query);
  return page;
}
const snap = async (page, name) => { if (shots) await page.screenshot({ path: `${shots}/${name}.png` }); };
const say = (page, text, final = true) => page.evaluate(([t, f]) => window.__say(t, f), [text, final]);
const who = (page) => page.locator('#who').textContent();
const usedCount = (page) => page.evaluate(() => { const t = document.getElementById('used').textContent.trim(); return t.startsWith('Said:') ? t.split(',').length : 0; });
const playing = (page) => page.waitForFunction(() => document.getElementById('overlay').hidden && !document.getElementById('play').hidden);

// ---------- 1. a full fast game by voice ----------
{
  const page = await open('?dev=fast');
  await snap(page, '1-setup');
  await page.fill('#p0', 'Maya');
  await page.fill('#p1', 'Sam');
  await page.click('#addPlayer');
  await page.fill('#p2', 'Alexandria');
  // only countries, so the script knows what to say
  await page.click('#catsNone');
  await page.click('[data-cat="countries"]');
  await page.click('[data-cat="breakfast"]');
  assert.equal(await page.locator('#catCount').textContent(), `1 of ${await page.locator('#cats .check').count()}`);
  await page.click('#options summary');
  await page.click('[data-opt="lives"] [data-val="2"]');
  await page.click('#startBtn');
  await page.waitForSelector('#micHeard');
  await snap(page, '2-miccheck');
  await say(page, 'ready');
  await playing(page);
  assert.equal(await who(page), 'Maya');
  assert.equal(await page.locator('#prompt').textContent(), 'Name a country');
  assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector('.seat')).backgroundColor), 'rgb(255, 216, 77)', 'nameplate takes the first player\'s colour');
  assert.equal(await page.locator('#micBtn').getAttribute('data-state'), 'listening');

  // interim then final, like a real recogniser
  await say(page, 'fran', false);
  await say(page, 'France', false);
  await page.waitForFunction(() => document.getElementById('who').textContent === 'Sam');
  assert.match(await page.locator('#toast').textContent(), /Maya said.*France.*Plankton.*take a sip/);
  await say(page, 'France', true); // late final of the same phrase must not count as Sam's
  await page.waitForTimeout(150);
  assert.equal(await who(page), 'Sam');

  await say(page, 'France'); // Sam repeats it
  await page.waitForFunction(() => /Already said/.test(document.getElementById('toast').textContent));
  assert.equal(await who(page), 'Sam');

  await say(page, 'chocolate cake'); // not a country
  await page.waitForFunction(() => /Not on the list/.test(document.getElementById('toast').textContent));
  assert.equal(await who(page), 'Sam');

  await say(page, 'um kazakstan I guess'); // near miss, inside chatter
  await page.waitForFunction(() => document.getElementById('who').textContent === 'Alexandria');
  await say(page, 'Tuvalu'); // rarest tier: +1 heart
  await page.waitForFunction(() => document.getElementById('who').textContent === 'Maya');
  assert.match(await page.locator('#toast').textContent(), /Tuvalu.*One in a drinkrillion.*everyone else drinks.*\+1 life/);
  await snap(page, '3-play');
  assert.equal(await usedCount(page), 3);

  // recogniser session drops: it must come back by itself
  const before = await page.evaluate(() => window.__sessions());
  await page.evaluate(() => window.__drop());
  await page.waitForFunction((b) => window.__sessions() > b, before);
  await page.waitForFunction(() => document.getElementById('micBtn').dataset.state === 'listening');

  // Maya says nothing: pop
  await page.waitForFunction(() => /Pop!/.test(document.getElementById('overlay').textContent));
  await snap(page, '4-pop');
  assert.match(await page.locator('#overlay').textContent(), /Maya\s+drinks 2 and loses a life/);
  await playing(page);
  assert.equal(await who(page), 'Sam', 'next player opens the new round');
  assert.equal(await usedCount(page), 0);
  assert.equal(await page.locator('#roundLabel').textContent(), 'Round 2');

  // host tools: type it, undo
  await page.click('#typeBtn');
  await page.fill('#typeInput', 'brazil');
  await page.press('#typeInput', 'Enter');
  await page.waitForFunction(() => document.getElementById('who').textContent === 'Alexandria');
  await page.click('#undoBtn');
  await page.waitForSelector('#pauseLayer:not([hidden])');
  await snap(page, '5-paused');
  assert.match(await page.locator('#pauseNote').textContent(), /Sam/);
  await page.click('#resumeBtn');
  assert.equal(await who(page), 'Sam');
  assert.equal(await usedCount(page), 0);

  // let everyone time out until someone wins
  await page.waitForSelector('#over:not([hidden])', { timeout: 60000 });
  await snap(page, '6-over');
  assert.equal(await page.locator('#overLead').textContent(), 'Last one afloat');
  assert.equal(await page.locator('#standings li').count(), 3);
  await page.click('#againBtn');
  await page.waitForSelector('#micHeard');
  await page.close();
}

// ---------- 2. no speech support: typing mode ----------
{
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.addInitScript(() => { delete window.webkitSpeechRecognition; delete window.SpeechRecognition; Object.defineProperty(window, 'webkitSpeechRecognition', { value: undefined }); Object.defineProperty(window, 'SpeechRecognition', { value: undefined }); });
  await page.goto(page_url + '?dev=fast');
  assert.match(await page.locator('#supportNote').textContent(), /typed/);
  await page.fill('#p0', 'Solo');
  await page.click('[data-rm="1"]');
  await page.click('#startBtn');
  await playing(page);
  assert.equal(await page.locator('#micLabel').textContent(), 'Typing mode');
  const word = await page.locator('#prompt').textContent();
  await page.fill('#typeInput', 'zzzz');
  await page.press('#typeInput', 'Enter');
  assert.match(await page.locator('#typeNote').textContent(), /isn.t on the list/);
  await page.click('[data-act="countTyped"]');
  await page.waitForFunction(() => /^Said:\s*Zzzz/.test(document.getElementById('used').textContent.trim()));
  await page.waitForSelector('#over:not([hidden])', { timeout: 60000 });
  assert.equal(await page.locator('#overLead').textContent(), 'Game over');
  assert.ok(word);
  await page.close();
}

// ---------- 3. blocked microphone ----------
{
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.addInitScript(() => {
    window.SpeechRecognition = window.webkitSpeechRecognition = class { start() { setTimeout(() => { this.onerror({ error: 'not-allowed' }); this.onend(); }, 20); } abort() {} };
  });
  await page.goto(page_url + '?dev=fast');
  await page.click('#startBtn');
  await page.waitForFunction(() => /mic is off/i.test(document.getElementById('overlay').textContent));
  await snap(page, '7-blocked');
  await page.click('[data-act="typeMode"]');
  await playing(page);
  assert.equal(await page.locator('#micLabel').textContent(), 'Typing mode');
  await page.close();
}

// ---------- 3b. the mic dies mid-game: pause, never punish ----------
{
  const page = await open('?dev=fast');
  await page.click('#startBtn');
  await page.waitForSelector('#micHeard');
  await say(page, 'ready');
  await playing(page);
  const secsBefore = Number(await page.locator('#secs').textContent());
  await page.evaluate(() => window.__kill('not-allowed'));
  await page.waitForSelector('#pauseLayer:not([hidden])');
  assert.match(await page.locator('#pauseNote').textContent(), /microphone stopped/i);
  assert.equal(await page.locator('#pauseTypeBtn').isVisible(), true);
  await page.waitForTimeout(3000); // longer than the fast clock: nobody may lose a life
  assert.equal(await page.locator('#overlay').isHidden(), true, 'no time-out while the mic is dead');
  await page.click('#resumeBtn'); // a tap, so the browser lets the mic restart
  await page.waitForFunction(() => document.getElementById('micBtn').dataset.state === 'listening');
  assert.equal(await page.locator('#pauseLayer').isHidden(), true);
  assert.ok(Number(await page.locator('#secs').textContent()) <= secsBefore);
  await page.close();
}

// ---------- 3c. "always on" keeps dropping: switch to phrase-by-phrase by itself ----------
{
  const page = await open('?dev=fast');
  await page.click('#startBtn');
  await page.waitForSelector('#micHeard');
  assert.equal(await page.evaluate(() => window.__continuous), true);
  for (let i = 0; i < 12 && (await page.evaluate(() => window.__continuous)); i++) {
    const before = await page.evaluate(() => window.__sessions());
    await page.evaluate(() => window.__drop());
    await page.waitForFunction((b) => window.__sessions() > b, before);
  }
  assert.equal(await page.evaluate(() => window.__continuous), false, 'fell back to phrase mode');
  await say(page, 'ready');
  await playing(page);
  assert.equal(await page.locator('#micBtn').getAttribute('data-state'), 'listening');
  await page.close();
}

// ---------- 3d. the public build: points only by default, drinking rules one tap away, no ads without an id ----------
{
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.addInitScript(fakeMic);
  await page.goto('file://' + fileURLToPath(new URL('../public/index.html', import.meta.url)) + '?dev=fast');
  assert.equal(await page.locator('#foot').isVisible(), true, 'public build shows the footer links');
  const cfg = JSON.parse(readFileSync(new URL('../site.config.json', import.meta.url), 'utf8'));
  assert.equal(await page.locator('#adSetup').isHidden(), !(cfg.ads.client && cfg.ads.slots.setup), 'the setup ad slot only shows once it has an ad unit');
  assert.equal(await page.locator('head > script[src*="adsbygoogle.js"]').count(), cfg.ads.client ? 1 : 0, 'the AdSense script is only there with a client id');
  assert.equal(await page.locator('meta[name="robots"]').count(), 0, 'public build is indexable');
  assert.match(await page.locator('.tag').innerText(), /sink deeper$/);
  await page.click('#catsNone'); await page.click('[data-cat="countries"]'); await page.click('[data-cat="breakfast"]');
  await page.click('#startBtn'); await page.waitForSelector('#micHeard'); await say(page, 'ready'); await playing(page);
  await say(page, 'France');
  await page.waitForFunction(() => /France/.test(document.getElementById('toast').textContent));
  assert.doesNotMatch(await page.locator('#toast').textContent(), /sip|drink/i, 'points only: no drinking calls');
  await page.waitForFunction(() => /Pop!/.test(document.getElementById('overlay').textContent));
  assert.match(await page.locator('#overlay').textContent(), /loses a life/);
  assert.doesNotMatch(await page.locator('#overlay').textContent(), /drink/i);
  await page.waitForSelector('#over:not([hidden])', { timeout: 60000 });
  assert.doesNotMatch(await page.locator('#over').innerText(), /sip|drink/i, 'points only: no sip tally');
  await page.click('#changeBtn');
  await page.click('[data-opt="drinking"] [data-val="true"]');
  assert.match(await page.locator('.tag').innerText(), /obvious ones drink$/);
  await page.click('#startBtn'); await page.waitForSelector('#micHeard'); await say(page, 'ready'); await playing(page);
  await say(page, 'France');
  await page.waitForFunction(() => /take a sip/.test(document.getElementById('toast').textContent));
  await ctx.close();
}
// the private build is hidden from search and has no public chrome
{
  const page = await open('?dev=fast');
  assert.equal(await page.locator('meta[name="robots"]').getAttribute('content'), 'noindex, nofollow');
  assert.equal(await page.locator('#foot').isHidden(), true);
  assert.match(await page.locator('.tag').innerText(), /obvious ones drink$/, 'private build starts with drinking rules on');
  await page.close();
}

// ---------- 4. looks at other sizes ----------
if (shots) {
  const page = await open('', { width: 1100, height: 800 });
  await snap(page, '8-setup-desktop');
  await page.fill('#p0', 'Christopher');
  await page.click('#startBtn');
  await say(page, 'ready');
  await page.click('[data-act="skipIntro"]');
  await playing(page);
  await say(page, 'Lesotho');
  await page.waitForTimeout(500);
  await snap(page, '9-play-desktop');
  await page.close();
  const small = await open('', { width: 320, height: 568 });
  await small.fill('#p0', 'Bartholomew');
  await small.click('#startBtn');
  await say(small, 'ready');
  await small.waitForSelector('.ask');
  await snap(small, '10-intro-small');
  await small.click('[data-act="skipIntro"]');
  await playing(small);
  await snap(small, '11-play-small');
  const overflow = await small.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  assert.ok(overflow <= 0, `page scrolls sideways by ${overflow}px at 320 wide`);
  await small.close();
}

await browser.close();
assert.deepEqual(errors, [], 'no console or page errors');
console.log('e2e: all scenarios passed');
