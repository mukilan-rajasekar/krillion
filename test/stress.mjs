// Stress test: plays the built game hard in real browser engines with a fake
// microphone and a controllable clock. Run: node test/stress.mjs [chromium] [webkit]
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { mkdirSync } from 'node:fs';
import { CATEGORIES } from '../src/data/index.js';

const pw = createRequire(import.meta.url)('playwright');
const URL0 = 'file://' + fileURLToPath(new URL('../docs/index.html', import.meta.url));
const SHOTS = process.env.SHOTS;
if (SHOTS) mkdirSync(SHOTS, { recursive: true });
const engines = process.argv.slice(2).length ? process.argv.slice(2) : ['chromium', 'webkit'];
const MONKEY_MS = Number(process.env.MONKEY_MS || 45000);
const STORE = 'krillion-drinking.v1';

const init = () => {
  // fake microphone
  let live = null, n = 0;
  window.SpeechRecognition = window.webkitSpeechRecognition = class {
    start() { live = this; this.i = 0; n++; window.__continuous = this.continuous; setTimeout(() => this.onstart && this.onstart(), 10); }
    abort() { if (live === this) live = null; }
    stop() { this.abort(); }
  };
  window.__sessions = () => n;
  window.__say = (text, final = true, sameSlot = false) => {
    if (!live) return false;
    const r = [{ transcript: text }]; r.isFinal = final;
    const results = []; results[live.i] = r;
    live.onresult({ resultIndex: live.i, results });
    if (final && !sameSlot) live.i++;
    return true;
  };
  window.__drop = () => { const l = live; live = null; l && l.onend && l.onend(); };
  window.__kill = (error) => { const l = live; live = null; if (l) { l.onerror({ error }); l.onend(); } };
  // controllable clock: the game reads performance.now() for everything
  const real = performance.now.bind(performance);
  let frozenAt = null, skew = 0;
  performance.now = () => (frozenAt ?? real()) + skew;
  window.__freeze = (on) => { if (on) { if (frozenAt == null) frozenAt = real(); } else if (frozenAt != null) { skew -= real() - frozenAt; frozenAt = null; } };
  window.__skip = (ms) => { skew += ms; };
  window.__hide = (on) => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => on }); document.dispatchEvent(new Event('visibilitychange')); };
};

function rng(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const results = [];
let errors = [];
let engine = '';

async function scenario(name, fn) {
  const t0 = Date.now();
  errors = [];
  const fails = [];
  const notes = [];
  const ctxs = [];
  const api = {
    fail: (m) => { if (fails.length < 12) fails.push(m); },
    note: (m) => notes.push(m),
    expect: (cond, m) => { if (!cond && fails.length < 12) fails.push(m); },
    open: async (query = '', viewport = { width: 390, height: 844 }, storage) => {
      const ctx = await browser.newContext({ viewport, deviceScaleFactor: 1, hasTouch: true });
      ctxs.push(ctx);
      const page = await ctx.newPage();
      page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
      page.on('console', (m) => { if (m.type() === 'error' && !/fonts\.g|Failed to load resource|net::ERR/.test(m.text())) errors.push(`console: ${m.text()}`); });
      await page.addInitScript(init);
      if (storage !== undefined) await page.addInitScript(([k, v]) => { try { localStorage.setItem(k, v); } catch { /* ignore */ } }, [STORE, storage]);
      await page.goto(URL0 + query);
      return page;
    },
  };
  try { await fn(api); } catch (e) { fails.push(`threw: ${String(e.message || e).split('\n').slice(0, 4).join(' | ')}`); }
  for (const e of [...new Set(errors)].slice(0, 6)) fails.push(e);
  for (const c of ctxs) await c.close().catch(() => {});
  results.push({ engine, name, ok: !fails.length, fails, notes, ms: Date.now() - t0 });
  console.log(`${fails.length ? 'FAIL' : 'ok  '} [${engine}] ${name} (${((Date.now() - t0) / 1000).toFixed(1)}s)${fails.map((f) => `\n       - ${f}`).join('')}${notes.map((f) => `\n       · ${f}`).join('')}`);
}

// ---------- page helpers ----------
const say = (page, text, final = true, same = false) => page.evaluate(([t, f, s]) => window.__say(t, f, s), [text, final, same]);
const clickIf = (page, sel) => page.evaluate((s) => { const el = document.querySelector(s); if (!el || el.disabled || el.closest('[hidden]') || !el.getClientRects().length) return false; el.click(); return true; }, sel);
const typeIn = (page, text) => page.evaluate((t) => { const f = document.getElementById('typeForm'); if (f.hidden) return false; document.getElementById('typeInput').value = t; f.requestSubmit(); return true; }, text);
const shot = async (page, name) => { if (SHOTS) await page.screenshot({ path: `${SHOTS}/${engine}-${name}.png` }); };
const probe = (page) => page.evaluate(() => {
  const $ = (id) => document.getElementById(id);
  const txt = $('app').innerText;
  return {
    screens: ['setup', 'play', 'over'].filter((s) => !$(s).hidden),
    overlay: !$('overlay').hidden, overlayText: $('overlay').innerText.replace(/\s+/g, ' ').slice(0, 90), paused: !$('pauseLayer').hidden,
    pauseNote: $('pauseNote').textContent,
    who: $('who').textContent, secs: $('secs').textContent, prompt: $('prompt').textContent, round: $('roundLabel').textContent,
    roster: [...document.querySelectorAll('#roster li')].map((li) => ({ on: li.classList.contains('on'), out: li.classList.contains('out'), name: li.children[1].textContent, n: li.children[2].textContent })),
    hearts: document.querySelectorAll('#whoLives svg:not(.lost)').length,
    depth: $('whoDepth').textContent,
    bad: txt.match(/undefined|NaN|\bnull\b|\[object/g) || [],
    overflow: document.documentElement.scrollWidth - innerWidth,
    mic: $('micBtn').dataset.state, used: $('used').textContent.trim(), toast: $('toast').hidden ? '' : $('toast').textContent,
    typeForm: !$('typeForm').hidden, lead: $('overLead').textContent, standings: [...document.querySelectorAll('#standings li')].map((li) => li.innerText.replace(/\s+/g, ' ')),
  };
});
const usedCount = (s) => (s.used.startsWith('Said:') ? s.used.split(',').length : 0);
const catOf = (prompt) => {
  const p = prompt.replace(/^Name (an? )?/, '').toLowerCase();
  return CATEGORIES.find((c) => c.prompt.toLowerCase() === p);
};
async function setup(page, { names = ['Ann', 'Bo'], cats = null, lives = null, clock = null } = {}) {
  while ((await page.locator('#players li').count()) < names.length) await page.click('#addPlayer');
  while ((await page.locator('#players li').count()) > names.length) await page.click('[data-rm="0"]');
  for (let i = 0; i < names.length; i++) await page.fill(`#p${i}`, names[i]);
  if (cats) {
    await page.click('#catsNone');
    const first = await page.evaluate(() => document.querySelector('#cats .check[aria-pressed="true"]').dataset.cat);
    for (const c of cats) if (c !== first) await page.click(`[data-cat="${c}"]`);
    if (!cats.includes(first)) await page.click(`[data-cat="${first}"]`);
  }
  if (lives || clock) {
    await page.evaluate(() => { document.getElementById('options').open = true; });
    if (lives) await page.click(`[data-opt="lives"] [data-val="${lives}"]`);
    if (clock) await page.click(`[data-opt="clock"] [data-val="${clock}"]`);
  }
}
async function begin(page, { skipIntro = true } = {}) {
  await page.click('#startBtn');
  await page.waitForSelector('#micHeard');
  await say(page, 'ready');
  await page.waitForFunction(() => !document.getElementById('play').hidden);
  if (skipIntro) { await page.waitForSelector('[data-act="skipIntro"]'); await page.click('[data-act="skipIntro"]'); await playing(page); }
}
const playing = (page) => page.waitForFunction(() => document.getElementById('overlay').hidden && !document.getElementById('play').hidden && document.getElementById('pauseLayer').hidden);
const finish = async (page) => { for (let i = 0; i < 900 && (await page.evaluate(() => document.getElementById('over').hidden)); i++) { await page.evaluate(() => { if (!document.getElementById('pauseLayer').hidden) document.getElementById('resumeBtn').click(); window.__skip(2500); }); await page.waitForTimeout(40); } return page.evaluate(() => !document.getElementById('over').hidden); };
const whoIs = (page, name) => page.waitForFunction((n) => document.getElementById('who').textContent === n, name, { timeout: 5000 });

const layout = (page) => page.evaluate(() => {
  const out = [];
  const W = innerWidth;
  if (document.documentElement.scrollWidth > W) out.push(`page scrolls sideways by ${document.documentElement.scrollWidth - W}px`);
  const top = document.elementFromPoint(W / 2, innerHeight / 2);
  const layer = top && top.closest('.overlay');
  const scope = layer || document.querySelector('.screen:not([hidden])');
  for (const el of scope.querySelectorAll('button, input, .who, .toast, .prompt, .card-title, .ask, .logo, .sub, #secs, .line, .tag, .chip')) {
    if (el.closest('[hidden]') || !el.getClientRects().length) continue;
    const r = el.getBoundingClientRect();
    if (!r.width) continue;
    const id = el.id || el.dataset.act || el.className || el.tagName;
    if (r.left < -1 || r.right > W + 1) out.push(`${id} sticks out sideways (${Math.round(r.left)}..${Math.round(r.right)} of ${W})`);
    if (el.tagName === 'BUTTON' && el.scrollWidth > el.clientWidth + 2) out.push(`${id} label is clipped`);
    if (el.tagName === 'BUTTON' && r.height < 30) out.push(`${id} is only ${Math.round(r.height)}px tall`);
  }
  return out;
});

// =====================================================================
const scenarios = {
  // Walk every screen at many sizes with 10 players and awkward names.
  async layouts({ open, expect, fail, note }) {
    const names = ['WWWWWWWWWWWWWW', 'Bartholomew', 'Al', 'Christopher Jo', 'Muki', 'Tashvi', 'Daniel', 'iiiiiiiiiiiiii', 'Mihir', 'Sai'];
    const sizes = [[320, 568], [360, 640], [375, 667], [390, 844], [430, 932], [844, 390], [768, 1024], [1280, 800]];
    for (const [w, h] of sizes) {
      const page = await open('?dev=fast', { width: w, height: h });
      const at = async (screen) => {
        await page.waitForTimeout(60);
        for (const p of await layout(page)) fail(`${w}x${h} ${screen}: ${p}`);
        if ([320, 390, 844, 1280].includes(w)) await shot(page, `layout-${w}x${h}-${screen}`);
      };
      await setup(page, { names, cats: ['countries'], lives: 2 });
      await page.evaluate(() => { document.getElementById('rules').open = true; });
      await at('setup');
      await page.click('#startBtn');
      await page.waitForSelector('#micHeard');
      await at('miccheck');
      await page.evaluate(() => window.__freeze(true));
      await say(page, 'ready');
      await page.waitForSelector('.ask');
      await at('intro');
      await page.click('[data-act="skipIntro"]');
      await playing(page);
      await at('play');
      const fold = await page.evaluate(() => ({ host: document.querySelector('.hostbar').getBoundingClientRect().bottom, seat: document.querySelector('.seat').getBoundingClientRect().bottom, h: innerHeight }));
      if (fold.seat > fold.h) fail(`${w}x${h}: the player nameplate runs below the screen (${Math.round(fold.seat)} of ${fold.h})`);
      if (fold.host > fold.h + 1) note(`${w}x${h}: with 10 players the Undo / Type it bar starts ${Math.round(fold.host - fold.h)}px below the screen (needs a scroll)`);
      await say(page, 'Saint Vincent and the Grenadines');
      await page.waitForFunction(() => !document.getElementById('toast').hidden);
      await at('toast');
      await say(page, 'supercalifragilistic expialidocious nonsense words');
      await page.waitForFunction(() => /Not on the list/.test(document.getElementById('toast').textContent));
      await at('miss');
      await page.click('#typeBtn');
      await page.fill('#typeInput', 'zzzzzzzzzzzzzzzzzzzzzzzzzzzzzz');
      await page.evaluate(() => document.getElementById('typeForm').requestSubmit());
      await at('typing');
      await page.click('#typeCancel');
      await page.click('#pauseBtn');
      await page.evaluate(() => { document.querySelector('.diag').open = true; });
      await at('paused');
      await page.click('#resumeBtn');
      await page.evaluate(() => window.__skip(6000));
      await page.waitForFunction(() => /Pop!/.test(document.getElementById('overlay').textContent));
      await at('pop');
      for (let i = 0; i < 400 && (await page.evaluate(() => document.getElementById('over').hidden)); i++) { await page.evaluate(() => window.__skip(3000)); await page.waitForTimeout(60); }
      expect(await page.evaluate(() => !document.getElementById('over').hidden), `${w}x${h}: never reached the end screen`);
      await at('over');
      await page.context().close();
    }
  },

  // Random speech, taps, mic failures and tab switches for a long time.
  async monkey({ open, expect, fail, note }) {
    let games = 0, steps = 0, answers = 0;
    for (const seed of [11, 23]) {
      const r = rng(seed + (engine === 'webkit' ? 100 : 0));
      const pick = (n) => Math.floor(r() * n);
      const n = [3, 10][seed % 2 ? 0 : 1] ?? 4;
      const page = await open('?dev=fast', seed % 2 ? { width: 390, height: 844 } : { width: 360, height: 640 });
      await setup(page, { names: Array.from({ length: seed === 11 ? 10 : 3 }, (_, i) => `P${i + 1}`), lives: seed === 11 ? 2 : 3 });
      const players = seed === 11 ? 10 : 3;
      await page.click('#startBtn');
      const until = Date.now() + MONKEY_MS / 2;
      let lastProgress = Date.now(), lastSig = '';
      while (Date.now() < until) {
        steps++;
        const s = await probe(page);
        const where = `seed ${seed} step ${steps}`;
        if (s.screens.length !== 1) fail(`${where}: ${s.screens.length} screens showing`);
        if (s.bad.length) fail(`${where}: "${s.bad[0]}" on screen (${s.screens[0]})`);
        if (s.overflow > 0) fail(`${where}: sideways scroll ${s.overflow}px`);
        const sig = `${s.screens[0]}|${s.round}|${s.who}|${s.used.length}|${s.overlayText}|${s.paused}`;
        if (sig !== lastSig) { lastSig = sig; lastProgress = Date.now(); }
        if (Date.now() - lastProgress > 12000) { fail(`${where}: stuck for 12s on ${sig}`); break; }
        if (s.screens[0] === 'over') {
          games++;
          expect(s.standings.length === players, `${where}: ${s.standings.length} rows on the end screen`);
          expect(/afloat|Game over/.test(s.lead), `${where}: odd end heading "${s.lead}"`);
          await clickIf(page, r() < 0.8 ? '#againBtn' : '#changeBtn');
          continue;
        }
        if (s.overlay && /Say/i.test(s.overlayText)) { if (r() < 0.2) await clickIf(page, '[data-act="skipCheck"]'); else await say(page, ['ready', 'ok go', 'start'][pick(3)]); await sleep(40); continue; }
        if (s.overlay && /mic is off/i.test(s.overlayText)) { await clickIf(page, '[data-act="retryMic"]'); await sleep(40); continue; }
        if (s.screens[0] === 'setup') { await clickIf(page, '#startBtn'); await sleep(30); continue; }
        if (s.paused) { await clickIf(page, r() < 0.85 ? '#resumeBtn' : '#pauseTypeBtn'); await sleep(30); continue; }
        if (!s.overlay) {
          const on = s.roster.filter((x) => x.on);
          if (on.length !== 1) fail(`${where}: ${on.length} players marked as up`);
          else if (on[0].out) fail(`${where}: it is the turn of someone who is out`);
          else if (on[0].name !== s.who) fail(`${where}: nameplate says ${s.who}, roster says ${on[0].name}`);
          if (!/^\d+$/.test(s.secs) || +s.secs > 5) fail(`${where}: clock reads "${s.secs}"`);
          if (s.roster.length !== players) fail(`${where}: roster has ${s.roster.length}`);
        }
        const cat = catOf(s.prompt);
        if (!cat) { fail(`${where}: unknown prompt "${s.prompt}"`); break; }
        const a = cat.answers[pick(cat.answers.length)];
        const form = r() < 0.3 && a.aliases.length ? a.aliases[pick(a.aliases.length)] : a.name;
        const op = r();
        if (seed === 23 && op < 0.5 && r() < 0.7) { await sleep(pick(500)); continue; } // a sleepy table, so whole games play out
        if (op < 0.34) { answers++; if (s.typeForm && s.mic === 'typing') await typeIn(page, form); else await say(page, form); }
        else if (op < 0.44) { await say(page, form.slice(0, Math.ceil(form.length / 2)), false); await sleep(pick(120)); await say(page, form, r() < 0.5); }
        else if (op < 0.50) await say(page, `um ${form} no wait ${cat.answers[pick(cat.answers.length)].name}`, r() < 0.7);
        else if (op < 0.58) await say(page, ['banana phone xylophone', 'i dont know', 'cheers', 'hurry up', 'what was it', 'zzz qqq'][pick(6)]);
        else if (op < 0.63) await clickIf(page, '#undoBtn');
        else if (op < 0.67) await clickIf(page, '#pauseBtn');
        else if (op < 0.72) { if (await clickIf(page, '#typeBtn')) { await typeIn(page, r() < 0.6 ? form : 'qwertyuiop'); if (r() < 0.5) await clickIf(page, '[data-act="countTyped"]'); else await clickIf(page, '#typeCancel'); } }
        else if (op < 0.76) await clickIf(page, '[data-act="countIt"]');
        else if (op < 0.81) await page.evaluate(() => window.__drop());
        else if (op < 0.84) await page.evaluate((e) => window.__kill(e), ['network', 'no-speech', 'audio-capture', 'aborted'][pick(4)]);
        else if (op < 0.855) await page.evaluate(() => window.__kill('not-allowed'));
        else if (op < 0.88) { await page.evaluate(() => window.__hide(true)); await sleep(pick(200)); await page.evaluate(() => window.__hide(false)); }
        else if (op < 0.93) await clickIf(page, '[data-act="skipIntro"]');
        else if (op < 0.95) await page.setViewportSize(r() < 0.5 ? { width: 844, height: 390 } : { width: 390, height: 844 });
        else if (op < 0.97) await clickIf(page, '#micBtn');
        await sleep(pick(110));
      }
      // Liveness: leave it alone and it must finish by itself.
      for (let i = 0; i < 20; i++) { const s = await probe(page); if (s.paused) await clickIf(page, '#resumeBtn'); else break; await sleep(50); }
      await clickIf(page, '#typeCancel');
      // worst case: every life still in play has to be popped away, one fuse at a time
      const livesLeft = (await probe(page)).roster.reduce((n, p) => n + (parseInt(p.n, 10) || 0), 0);
      const budget = 30000 + livesLeft * 6500;
      const done = await page.waitForFunction(() => !document.getElementById('over').hidden || !document.getElementById('setup').hidden, null, { timeout: budget }).then(() => true, () => false);
      if (!done) { for (let k = 0; k < 3; k++) { const q = await probe(page); note(`seed ${seed} after ${budget / 1000}s (${livesLeft} lives): ${q.round}, ${q.who}, ${q.secs}s, lives ${q.roster.map((p) => p.n).join(' / ')}, typing=${q.typeForm}, mic=${q.mic}, overlay="${q.overlayText}"`); await sleep(2500); } }
      if (done && (await page.evaluate(() => !document.getElementById('over').hidden))) games++;
      if (!done) { const s = await probe(page); fail(`seed ${seed}: left alone, the game never ended (paused=${s.paused}, overlay="${s.overlayText}", mic=${s.mic}, who=${s.who}, secs=${s.secs})`); }
      await page.context().close();
    }
    note(`${steps} random actions, ${answers} answers, ${games} full games finished`);
    expect(games >= 1, 'no game finished during the run');
  },

  // Real clock, no shortcuts: the fuse must be accurate.
  async timing({ open, expect, note }) {
    const page = await open('');
    await setup(page, { names: ['Ann', 'Bo'], cats: ['countries'], clock: 20 });
    await begin(page);
    const t0 = Date.now();
    await page.waitForTimeout(5000);
    await say(page, 'France');
    await whoIs(page, 'Bo');
    const afterPass = +(await page.locator('#secs').textContent());
    expect(afterPass === 15 || afterPass === 16, `after answering at 5s the next player has ${afterPass}s (wanted 15 to 16)`);
    await page.click('#pauseBtn');
    const before = await page.locator('#secs').textContent();
    await page.waitForTimeout(3000);
    await page.click('#resumeBtn');
    await page.waitForTimeout(100);
    const after = await page.locator('#secs').textContent();
    expect(+before - +after <= 1, `a 3s pause cost ${before - after}s of clock`);
    await page.evaluate(() => window.__hide(true));
    await page.waitForTimeout(2500);
    expect(await page.evaluate(() => !document.getElementById('pauseLayer').hidden), 'hiding the page did not pause the game');
    await page.evaluate(() => window.__hide(false));
    await page.click('#resumeBtn');
    const leftNow = +(await page.locator('#secs').textContent());
    await page.waitForTimeout((leftNow - 4) * 1000); // run it down under the 8s floor
    await say(page, 'Tuvalu');
    await whoIs(page, 'Ann');
    const floor = +(await page.locator('#secs').textContent());
    expect(floor === 8, `answering with under 8s left gave the next player ${floor}s (wanted 8)`);
    const mark = Date.now();
    await page.waitForFunction(() => /Pop!/.test(document.getElementById('overlay').textContent), null, { timeout: 12000 });
    const took = (Date.now() - mark) / 1000;
    expect(Math.abs(took - 8) < 0.5, `an 8s fuse popped after ${took.toFixed(2)}s`);
    note(`8s fuse popped after ${took.toFixed(2)}s; whole check ran ${((Date.now() - t0) / 1000).toFixed(0)}s of real play`);
    expect(/Ann\s+drinks 2 and loses a life/.test(await page.locator('#overlay').textContent()), 'pop screen names the wrong player');
  },

  // A full 30s fuse with nobody speaking, measured against the wall clock.
  async fullFuse({ open, expect, note }) {
    const page = await open('');
    await setup(page, { names: ['Ann', 'Bo'], cats: ['countries'], clock: 30 });
    await begin(page);
    const mark = Date.now();
    await page.waitForFunction(() => /Pop!/.test(document.getElementById('overlay').textContent), null, { timeout: 40000 });
    const took = (Date.now() - mark) / 1000;
    expect(Math.abs(took - 30) < 0.6, `a 30s fuse popped after ${took.toFixed(2)}s`);
    note(`30s fuse popped after ${took.toFixed(2)}s`);
  },

  // Undo must put back lives, depth, sips, the turn and the list of answers.
  async undo({ open, expect }) {
    const page = await open('?dev=fast');
    await setup(page, { names: ['Ann', 'Bo', 'Cy'], cats: ['countries'], lives: 3 });
    await page.click('#startBtn'); await page.waitForSelector('#micHeard');
    await page.evaluate(() => window.__freeze(true));
    await say(page, 'ready'); await page.waitForSelector('[data-act="skipIntro"]'); await page.click('[data-act="skipIntro"]'); await playing(page);
    await say(page, 'France'); await whoIs(page, 'Bo');
    await say(page, 'Tuvalu'); await whoIs(page, 'Cy');
    let s = await probe(page);
    expect(/^4 1,000m$/.test(s.roster[1].n), `after a krillion answer Bo shows "${s.roster[1].n}"`);
    await page.click('#undoBtn'); await page.waitForSelector('#pauseLayer:not([hidden])');
    expect(/Bo/.test(await page.locator('#pauseNote').textContent()), 'undo note does not name Bo');
    await page.click('#resumeBtn');
    s = await probe(page);
    expect(s.who === 'Bo' && /^3 0m$/.test(s.roster[1].n) && usedCount(s) === 1, `undo left Bo at "${s.roster[1].n}", ${usedCount(s)} said, turn ${s.who}`);
    await page.click('#undoBtn'); await page.click('#resumeBtn');
    s = await probe(page);
    expect(s.who === 'Ann' && /^3 0m$/.test(s.roster[0].n) && usedCount(s) === 0, `second undo left Ann at "${s.roster[0].n}", ${usedCount(s)} said`);
    expect(await page.locator('#undoBtn').isDisabled(), 'undo still enabled with nothing left to undo');
    // undo a pop: the life comes back and the same prompt returns
    await say(page, 'Germany'); await whoIs(page, 'Bo');
    await page.evaluate(() => window.__skip(6000));
    await page.waitForFunction(() => /Pop!/.test(document.getElementById('overlay').textContent));
    await page.click('#undoBtn', { force: true }).catch(() => {});
    if (await page.evaluate(() => document.getElementById('pauseLayer').hidden)) { // overlay covers the button: wait for the next round, then undo
      await page.evaluate(() => window.__skip(1000)); await page.waitForSelector('[data-act="skipIntro"]'); await page.click('[data-act="skipIntro"]'); await playing(page);
      await page.click('#undoBtn');
    }
    await page.waitForSelector('#pauseLayer:not([hidden])'); await page.click('#resumeBtn');
    s = await probe(page);
    expect(s.who === 'Bo' && /^3 /.test(s.roster[1].n) && s.round === 'Round 1' && usedCount(s) === 1, `undoing a pop left ${s.who} ${s.roster[1].n} ${s.round} said=${usedCount(s)}`);
    // the end screen must reflect only what stood: play on to the end
    await page.evaluate(() => window.__freeze(false));
    for (let i = 0; i < 600 && (await page.evaluate(() => document.getElementById('over').hidden)); i++) { await page.evaluate(() => window.__skip(3000)); await page.waitForTimeout(50); }
    s = await probe(page);
    const ann = s.standings.find((l) => l.startsWith('Ann'));
    expect(ann && /100m deep, 1 answer,/.test(ann), `end screen for Ann reads "${ann}"`);
  },

  // Say every answer on a list: clean sweep, nobody loses a life, next round starts.
  async cleanSweep({ open, expect }) {
    for (const id of ['nba', 'shells']) {
      const cat = CATEGORIES.find((c) => c.id === id);
      const page = await open('?dev=fast');
      await setup(page, { names: ['Ann', 'Bo', 'Cy'], cats: [id], lives: 2 });
      await page.click('#startBtn'); await page.waitForSelector('#micHeard');
      await page.evaluate(() => window.__freeze(true));
      await say(page, 'ready'); await page.waitForSelector('[data-act="skipIntro"]'); await page.click('[data-act="skipIntro"]'); await playing(page);
      for (let i = 0; i < cat.answers.length; i++) {
        await say(page, cat.answers[i].name);
        await page.waitForFunction((n) => { const t = document.getElementById('used').textContent; return (t.startsWith('Said:') ? t.split(',').length : 0) >= n || /Clean sweep/.test(document.getElementById('overlay').textContent); }, i + 1, { timeout: 4000 })
          .catch(() => expect(false, `${id}: "${cat.answers[i].name}" (answer ${i + 1}) was not accepted`));
      }
      expect(/Clean sweep/.test(await page.locator('#overlay').textContent()), `${id}: no clean sweep after all ${cat.answers.length} answers`);
      await page.evaluate(() => window.__skip(1000)); await page.waitForSelector('[data-act="skipIntro"]'); await page.click('[data-act="skipIntro"]'); await playing(page);
      const s = await probe(page);
      expect(s.round === 'Round 2' && usedCount(s) === 0, `${id}: after the sweep it is ${s.round} with ${usedCount(s)} said`);
      expect(s.roster.every((p) => +p.n[0] >= 2), `${id}: someone lost a life in a sweep: ${s.roster.map((p) => p.n)}`);
      await page.context().close();
    }
  },

  // Saved settings that are corrupt, hostile or from an old version.
  async badStorage({ open, expect }) {
    const all = CATEGORIES.map((c) => c.id);
    const cases = ['not json', '[]', 'null', '42', '{"names":[null,5,{},true]}', '{"names":"abc"}', '{"names":[]}', '{"clock":"abc","lives":-1}', '{"clock":0,"lives":0}', '{"clock":1e9,"lives":1e9}',
      '{"off":"all"}', JSON.stringify({ off: all }), JSON.stringify({ off: ['nope', 'breakfast'] }), JSON.stringify({ names: Array.from({ length: 60 }, (_, i) => `n${i}`) }),
      JSON.stringify({ names: ['x'.repeat(5000), '<img src=x onerror=window.__xss=1>'] }), '{"sound":"yes","continuous":"no"}', '{"names":["a","b"],"__proto__":{"polluted":1}}'];
    for (const c of cases) {
      const page = await open('?dev=fast', { width: 390, height: 844 }, c);
      const label = c.slice(0, 40);
      const rows = await page.locator('#players li').count();
      expect(rows >= 1 && rows <= 10, `saved ${label}: ${rows} player rows`);
      await page.click('#startBtn');
      const ok = await page.waitForSelector('#micHeard', { timeout: 3000 }).then(() => true, () => false);
      expect(ok, `saved ${label}: the game would not start`);
      if (ok) {
        await say(page, 'ready');
        await page.waitForSelector('[data-act="skipIntro"]', { timeout: 3000 }).then(() => page.click('[data-act="skipIntro"]'), () => expect(false, `saved ${label}: no round began`));
        await page.waitForTimeout(200);
        const s = await probe(page);
        expect(/^\d+$/.test(s.secs) && +s.secs >= 1 && +s.secs <= 5, `saved ${label}: clock reads "${s.secs}"`);
        expect(s.hearts >= 1 && s.hearts <= 6, `saved ${label}: ${s.hearts} lives`);
        expect(!s.bad.length, `saved ${label}: "${s.bad[0]}" on screen`);
        expect(s.overflow <= 0, `saved ${label}: sideways scroll`);
        expect(s.roster.length <= 10, `saved ${label}: ${s.roster.length} players in the game`);
        expect(await finish(page), `saved ${label}: the game never ended`);
      }
      expect(!(await page.evaluate(() => window.__xss || ({}).polluted)), `saved ${label}: script injection ran`);
      await page.context().close();
    }
  },

  // Names people will actually type, and some they shouldn't.
  async names({ open, expect }) {
    const sets = [['', ''], ['   ', '\t'], ['Sam', 'Sam', 'Sam'], ['🍺🍺🍺', '👨‍👩‍👧‍👦'], ['<b>x</b>', '"\'&<>'], ['مرحبا', '日本語のなまえ'], ['A', 'WWWWWWWWWWWWWW'], ['France', 'ready']];
    for (const names of sets) {
      const page = await open('?dev=fast');
      await setup(page, { names, cats: ['countries'], lives: 2 });
      await begin(page);
      const s = await probe(page);
      expect(s.who.trim().length > 0, `names ${JSON.stringify(names)}: blank nameplate`);
      expect(!s.bad.length && s.overflow <= 0, `names ${JSON.stringify(names)}: bad render`);
      expect((await page.locator('#who b, #roster b, #who img').count()) === 0, `names ${JSON.stringify(names)}: name was treated as HTML`);
      await say(page, 'France'); await page.waitForTimeout(200);
      await say(page, 'chocolate cake'); await page.waitForTimeout(100);
      expect(await finish(page), `names ${JSON.stringify(names)}: game never ended`);
      expect((await page.locator('#standings img, #standings li > b > b').count()) === 0, `names ${JSON.stringify(names)}: end screen treated a name as HTML`);
      await page.context().close();
    }
  },

  // The ways a recogniser actually delivers speech.
  async speech({ open, expect, note }) {
    const page = await open('');
    const tick = (ms) => page.evaluate((n) => window.__skip(n), ms).then(() => page.waitForTimeout(120));
    await setup(page, { names: ['Ann', 'Bo', 'Cy', 'Di'], cats: ['countries'], lives: 2, clock: 45 });
    await page.click('#startBtn'); await page.waitForSelector('#micHeard');
    await say(page, 'ready'); await say(page, 'ready'); // twice: must still be one game
    await page.waitForSelector('[data-act="skipIntro"]');
    await page.evaluate(() => window.__freeze(true));
    await say(page, 'France'); // during the countdown: must not count
    await page.click('[data-act="skipIntro"]'); await playing(page);
    let s = await probe(page);
    expect(s.who === 'Ann' && usedCount(s) === 0, `speech during the countdown counted (turn ${s.who}, ${usedCount(s)} said)`);

    // a guess that gets revised: "niger" -> "nigeria"
    await say(page, 'niger', false); await tick(300); await say(page, 'nigeria', false); await tick(400);
    await whoIs(page, 'Bo').catch(() => {});
    s = await probe(page);
    expect(/Said: Nigeria$/.test(s.used), `revised guess ended as "${s.used}"`);

    // one never-finished phrase that keeps growing as each player speaks (how iPhone Safari often behaves)
    const before = await page.evaluate(() => window.__sessions());
    await page.evaluate(() => window.__drop()); await page.waitForFunction((b) => window.__sessions() > b, before); await page.waitForFunction(() => document.getElementById('micBtn').dataset.state === 'listening');
    await say(page, 'peru', false); await tick(400); await whoIs(page, 'Cy').catch(() => {});
    await say(page, 'peru chile', false); await tick(400); await whoIs(page, 'Di').catch(() => {});
    await say(page, 'peru chile oh what um bolivia', false); await tick(1000); await whoIs(page, 'Ann').catch(() => {});
    s = await probe(page);
    expect(/Nigeria, Peru, Chile, Bolivia$/.test(s.used) && s.who === 'Ann', `growing phrase gave "${s.used}", turn ${s.who}`);
    await say(page, 'peru chile oh what um bolivia', true); await tick(300);
    s = await probe(page);
    expect(s.who === 'Ann' && usedCount(s) === 4 && !/Already said/.test(s.toast), `the final copy of an old phrase counted again (turn ${s.who}, toast "${s.toast}")`);

    // two answers blurted in one breath
    await say(page, 'Spain Portugal'); await tick(300); await tick(300);
    s = await probe(page);
    note(`"Spain Portugal" in one breath by one player: ${usedCount(s) - 4} answer(s) counted, turn went to ${s.who}`);

    // a repeat, a miss, then Count it
    const n0 = usedCount(s);
    await say(page, 'Spain'); await page.waitForFunction(() => /Already said/.test(document.getElementById('toast').textContent));
    await say(page, 'Wakanda'); await page.waitForFunction(() => /Not on the list/.test(document.getElementById('toast').textContent));
    await page.click('[data-act="countIt"]'); await page.waitForTimeout(100);
    s = await probe(page);
    expect(usedCount(s) === n0 + 1 && /Wakanda/.test(s.used) && /Schooler/.test(s.toast) && !/sip/i.test(s.toast), `Count it gave "${s.toast}"`);

    // speech while paused, and while the type box is open, is ignored
    const turn = s.who;
    await page.click('#pauseBtn'); await say(page, 'Japan'); await page.click('#resumeBtn');
    await page.click('#typeBtn'); await say(page, 'Japan'); await page.waitForTimeout(100); await page.click('#typeCancel'); await page.waitForTimeout(100);
    s = await probe(page);
    expect(s.who === turn && !/Japan/.test(s.used), `speech while paused or typing counted ("${s.used}")`);

    // an answer that starts just before the fuse runs out still counts
    const left = await page.evaluate(() => Number(document.getElementById('secs').textContent));
    await tick(left * 1000 - 1100);
    const lastSecond = await page.evaluate(() => document.getElementById('secs').textContent);
    await say(page, 'Japan', false);
    await tick(400);
    s = await probe(page);
    expect(/Japan/.test(s.used) && !/Pop!/.test(s.overlayText), `an answer with ${lastSecond}s showing was lost (said "${s.used}", overlay "${s.overlayText}")`);

    // speech on the pop screen must not leak into the next round
    await tick(46000); await page.waitForFunction(() => /Pop!/.test(document.getElementById('overlay').textContent));
    await say(page, 'Canada');
    await tick(4000); await page.waitForSelector('[data-act="skipIntro"]'); await say(page, 'Mexico'); await page.click('[data-act="skipIntro"]'); await playing(page);
    s = await probe(page);
    expect(usedCount(s) === 0, `speech between rounds leaked into the next round ("${s.used}")`);
  },

  // Typing only (no speech support at all), solo.
  async typingSolo({ open, expect }) {
    const ctxPage = await open('?dev=fast');
    await ctxPage.context().close();
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
    await page.addInitScript(() => { for (const k of ['webkitSpeechRecognition', 'SpeechRecognition']) Object.defineProperty(window, k, { value: undefined, configurable: true }); });
    await page.goto(URL0 + '?dev=fast');
    await page.click('[data-rm="1"]');
    await page.fill('#p0', 'Solo');
    await page.click('#catsNone');
    await page.click('#startBtn');
    await playing(page);
    const cat = catOf(await page.locator('#prompt').textContent());
    let typed = 0;
    for (const a of cat.answers.slice(0, 8)) {
      if (!(await page.evaluate(() => document.getElementById('overlay').hidden && !document.getElementById('play').hidden))) break;
      await page.fill('#typeInput', a.name.toUpperCase() + '  ');
      await page.press('#typeInput', 'Enter');
      typed++;
      await page.waitForTimeout(80);
    }
    const s = await probe(page);
    expect(usedCount(s) === typed, `typed ${typed} answers, ${usedCount(s)} counted`);
    const done = await page.waitForSelector('#over:not([hidden])', { timeout: 60000 }).then(() => true, () => false);
    expect(done, 'solo typed game never ended');
    expect((await page.locator('#overLead').textContent()) === 'Game over', 'solo end heading');
    await ctx.close();
  },

  // Twenty-five games back to back: nothing may speed up, stack or leak.
  // The first and last are timed against the wall clock; the rest are fast-forwarded.
  async marathon({ open, expect, note }) {
    const page = await open('?dev=fast');
    await setup(page, { names: ['Ann', 'Bo'], cats: ['countries'], lives: 2 });
    const times = [];
    await page.click('#startBtn');
    for (let g = 0; g < 25; g++) {
      await page.waitForSelector('#micHeard');
      const t = Date.now();
      await say(page, 'ready');
      if (g === 0 || g === 24) { await page.waitForSelector('#over:not([hidden])', { timeout: 60000 }); times.push(Date.now() - t); }
      else {
        if (g % 3 === 0) { await page.waitForSelector('[data-act="skipIntro"]'); await page.click('[data-act="skipIntro"]'); await playing(page); await say(page, ['France', 'Tuvalu', 'Chad', 'Fiji', 'Oman', 'Peru', 'Togo', 'Laos'][g / 3 - 1]); await page.waitForTimeout(60); }
        expect(await finish(page), `game ${g + 1} never ended`);
      }
      const rows = await page.locator('#standings li').count();
      expect(rows === 2, `game ${g + 1}: ${rows} rows on the end screen`);
      await page.click('#againBtn');
    }
    const [first, last] = times;
    expect(Math.abs(last - first) < first * 0.12, `games changed speed: the first took ${first}ms, the 25th ${last}ms`);
    const sessions = await page.evaluate(() => window.__sessions());
    expect(sessions <= 25 * 5, `${sessions} mic sessions opened over 25 games`);
    note(`25 games; the first took ${first}ms and the 25th ${last}ms; ${sessions} mic sessions`);
  },

  // Impatient thumbs.
  async doubleTaps({ open, expect }) {
    const page = await open('?dev=fast');
    await setup(page, { names: ['Ann', 'Bo'], cats: ['countries'], lives: 2 });
    for (let i = 0; i < 5; i++) { await page.click('#startBtn'); await page.waitForSelector('#micHeard'); await page.click('[data-act="cancelStart"]'); }
    expect(await page.evaluate(() => !document.getElementById('setup').hidden && document.getElementById('overlay').hidden), 'Back did not return to setup');
    await page.evaluate(() => { const b = document.getElementById('startBtn'); b.click(); b.click(); b.click(); });
    await page.waitForSelector('#micHeard');
    await page.evaluate(() => { const b = document.querySelector('[data-act="skipCheck"]'); b.click(); b.click(); });
    await page.waitForSelector('[data-act="skipIntro"]');
    await page.evaluate(() => { const b = document.querySelector('[data-act="skipIntro"]'); b.click(); b.click(); });
    await playing(page);
    let s = await probe(page);
    expect(s.round === 'Round 1' && s.who === 'Ann', `after double taps: ${s.round}, ${s.who}`);
    for (let i = 0; i < 30; i++) { await page.evaluate(() => { document.getElementById('pauseBtn').click(); document.getElementById('resumeBtn').click(); }); }
    await page.evaluate(() => { for (let i = 0; i < 10; i++) document.getElementById('micBtn').click(); });
    await page.waitForFunction(() => document.getElementById('micBtn').dataset.state === 'listening');
    await say(page, 'France'); await whoIs(page, 'Bo');
    await page.evaluate(() => { const b = document.getElementById('undoBtn'); b.click(); b.click(); b.click(); });
    await page.click('#resumeBtn');
    s = await probe(page);
    expect(s.who === 'Ann' && usedCount(s) === 0, `triple undo left ${s.who}, ${usedCount(s)} said`);
    await page.click('#pauseBtn'); await page.click('#endBtn');
    expect(await page.evaluate(() => !document.getElementById('setup').hidden), 'End game did not return to setup');
    await page.waitForTimeout(7000); // nothing from the dead game may fire
    expect(await page.evaluate(() => !document.getElementById('setup').hidden && document.getElementById('overlay').hidden), 'the ended game kept running');
    expect((await page.evaluate(() => JSON.parse(localStorage.getItem('krillion-drinking.v1')).names.join())) === 'Ann,Bo', 'names were not remembered');
    await page.reload();
    expect((await page.inputValue('#p0')) === 'Ann' && (await page.locator('#catCount').textContent()).startsWith('1 of'), 'settings were not restored after a reload');
  },
};

// =====================================================================
let browser;
for (engine of engines) {
  try { browser = await pw[engine].launch(); } catch (e) { console.log(`SKIP [${engine}] could not launch here: ${String(e.message).split('\n')[0]}`); continue; }
  for (const [name, fn] of Object.entries(scenarios)) {
    if (process.env.ONLY && !process.env.ONLY.split(',').includes(name)) continue;
    await scenario(name, fn);
  }
  await browser.close();
}
const failed = results.filter((r) => !r.ok);
console.log(`\nstress: ${results.length - failed.length}/${results.length} scenarios passed`);
process.exit(failed.length ? 1 : 0);
