// Runs the stress checks INSIDE any browser you point at it, including real
// Safari, where Playwright cannot go. It serves the built game with a fake
// microphone and a self-driving test page, then prints the report the page
// sends back.   node test/inpage.mjs   then open the printed address.
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { CATEGORIES } from '../src/data/index.js';

const PORT = Number(process.env.PORT || 8777);
const game = readFileSync(new URL('../docs/index.html', import.meta.url), 'utf8');

const init = () => {
  window.__errors = [];
  addEventListener('error', (e) => window.__errors.push(String(e.message || e.type)));
  addEventListener('unhandledrejection', (e) => window.__errors.push(`rejection: ${e.reason}`));
  let live = null, n = 0;
  window.SpeechRecognition = window.webkitSpeechRecognition = class {
    start() { live = this; this.i = 0; n++; setTimeout(() => this.onstart && this.onstart(), 10); }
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
  const real = performance.now.bind(performance);
  let frozenAt = null, skew = 0;
  performance.now = () => (frozenAt ?? real()) + skew;
  window.__freeze = (on) => { if (on) { if (frozenAt == null) frozenAt = real(); } else if (frozenAt != null) { skew -= real() - frozenAt; frozenAt = null; } };
  window.__skip = (ms) => { skew += ms; };
};
const gameTest = game.replace('<head>', `<head><script>(${init})()</script>`);

const driver = async (CATS) => {
  const f = document.getElementById('f');
  const log = document.getElementById('log');
  const out = { ua: navigator.userAgent, results: [], css: {}, fonts: {} };
  const W = () => f.contentWindow, D = () => f.contentDocument, $ = (id) => D().getElementById(id);
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const waitFor = async (fn, ms = 6000, what = 'condition') => { const t = Date.now(); while (Date.now() - t < ms) { try { if (fn()) return true; } catch { /* not yet */ } await sleep(25); } throw new Error(`timed out waiting for ${what}`); };
  const load = (query, w, h, storage) => new Promise((res) => {
    f.style.width = `${w}px`; f.style.height = `${h}px`;
    if (storage !== undefined) localStorage.setItem('krillion-drinking.v1', storage); else localStorage.removeItem('krillion-drinking.v1');
    f.onload = () => res();
    f.src = `game-test.html${query}${query ? '&' : '?'}r=${Math.random()}`;
  });
  const vis = (el) => el && !el.disabled && !el.closest('[hidden]') && el.getClientRects().length > 0;
  const click = (sel) => { const el = D().querySelector(sel); if (!vis(el)) return false; el.click(); return true; };
  const must = (sel) => { if (!click(sel)) throw new Error(`could not tap ${sel}`); };
  const say = (t, final = true) => W().__say(t, final);
  const skip = async (ms) => { W().__skip(ms); await sleep(130); };
  const used = () => { const t = $('used').textContent.trim(); return t.startsWith('Said:') ? t.split(',').length : 0; };
  const playing = () => waitFor(() => $('overlay').hidden && !$('play').hidden && $('pauseLayer').hidden, 6000, 'play screen');
  const type = (el, v) => { el.value = v; el.dispatchEvent(new Event('input', { bubbles: true })); };
  const setup = async (names, cats, lives) => {
    while (D().querySelectorAll('#players li').length < names.length) must('#addPlayer');
    while (D().querySelectorAll('#players li').length > names.length) must('[data-rm="0"]');
    names.forEach((n, i) => type($(`p${i}`), n));
    if (cats) { must('#catsNone'); const first = D().querySelector('#cats .check[aria-pressed="true"]').dataset.cat; for (const c of cats) if (c !== first) must(`[data-cat="${c}"]`); if (!cats.includes(first)) must(`[data-cat="${first}"]`); }
    if (lives) { $('options').open = true; must(`[data-opt="lives"] [data-val="${lives}"]`); }
  };
  const toRound = async (frozen = true) => { must('#startBtn'); await waitFor(() => $('micHeard'), 4000, 'mic check'); if (frozen) W().__freeze(true); say('ready'); await waitFor(() => D().querySelector('[data-act="skipIntro"]'), 4000, 'countdown'); };
  const finish = async () => { for (let i = 0; i < 900 && $('over').hidden; i++) { if (!$('pauseLayer').hidden) click('#resumeBtn'); W().__skip(2500); await sleep(40); } return !$('over').hidden; };
  const layout = () => {
    const res = [];
    const w = W().innerWidth;
    if (D().documentElement.scrollWidth > w) res.push(`page scrolls sideways by ${D().documentElement.scrollWidth - w}px`);
    const top = D().elementFromPoint(w / 2, W().innerHeight / 2);
    const scope = (top && top.closest('.overlay')) || D().querySelector('.screen:not([hidden])');
    for (const el of scope.querySelectorAll('button, input, .who, .toast, .prompt, .card-title, .ask, .logo, .sub, #secs, .line, .tag, .chip')) {
      if (el.closest('[hidden]') || !el.getClientRects().length) continue;
      const r = el.getBoundingClientRect();
      if (!r.width) continue;
      const id = el.id || el.dataset.act || el.className || el.tagName;
      if (r.left < -1 || r.right > w + 1) res.push(`${id} sticks out sideways (${Math.round(r.left)}..${Math.round(r.right)} of ${w})`);
      if (el.tagName === 'BUTTON' && el.scrollWidth > el.clientWidth + 2) res.push(`${id} label is clipped`);
    }
    return res;
  };

  async function scenario(name, fn) {
    const fails = [], notes = [];
    const t0 = Date.now();
    log.textContent += `… ${name}\n`;
    try { await fn({ fail: (m) => fails.length < 10 && fails.push(m), note: (m) => notes.push(m), expect: (c, m) => { if (!c && fails.length < 10) fails.push(m); } }); } catch (e) { fails.push(`threw: ${e.message}`); }
    try { for (const e of new Set(W().__errors || [])) fails.push(`page error: ${e}`); } catch { /* frame gone */ }
    out.results.push({ name, ok: !fails.length, fails, notes, secs: +((Date.now() - t0) / 1000).toFixed(1) });
    log.textContent += `${fails.length ? 'FAIL' : 'ok  '} ${name}${fails.map((x) => `\n     - ${x}`).join('')}${notes.map((x) => `\n     · ${x}`).join('')}\n`;
  }

  await scenario('layouts', async ({ fail }) => {
    const names = ['WWWWWWWWWWWWWW', 'Bartholomew', 'Al', 'Christopher Jo', 'Muki', 'Tashvi', 'Daniel', 'iiiiiiiiiiiiii', 'Mihir', 'Sai'];
    for (const [w, h] of [[320, 568], [375, 667], [390, 844], [430, 932], [844, 390], [768, 1024]]) {
      await load('?dev=fast', w, h);
      const at = async (screen) => { await sleep(80); for (const p of layout()) fail(`${w}x${h} ${screen}: ${p}`); };
      await setup(names, ['countries'], 2);
      $('rules').open = true;
      await at('setup');
      await toRound(); await at('countdown');
      must('[data-act="skipIntro"]'); await playing(); await at('play');
      const seat = D().querySelector('.seat').getBoundingClientRect();
      if (seat.bottom > W().innerHeight) fail(`${w}x${h}: nameplate runs below the screen`);
      const dock = D().querySelector('.dock').getBoundingClientRect();
      if (dock.bottom > W().innerHeight + 1 || dock.top < 0) fail(`${w}x${h}: host buttons are off screen (${Math.round(dock.top)}..${Math.round(dock.bottom)} of ${W().innerHeight})`);
      say('Saint Vincent and the Grenadines'); await waitFor(() => !$('toast').hidden, 3000, 'toast'); await at('toast');
      say('supercalifragilistic expialidocious nonsense words'); await waitFor(() => /Not on the list/.test($('toast').textContent), 3000, 'miss'); await at('miss');
      must('#typeBtn'); type($('typeInput'), 'zzzzzzzzzzzzzzzzzzzzzzzzzzzz'); $('typeForm').requestSubmit(); await at('typing'); must('#typeCancel');
      must('#pauseBtn'); D().querySelector('.diag').open = true; await at('paused'); must('#resumeBtn');
      W().__skip(6000); await waitFor(() => /Pop!/.test($('overlay').textContent), 4000, 'pop'); await at('pop');
      if (!(await finish())) fail(`${w}x${h}: never reached the end screen`);
      await at('over');
    }
  });

  await scenario('speech and rules', async ({ expect, note }) => {
    await load('', 390, 844);
    await setup(['Ann', 'Bo', 'Cy', 'Di'], ['countries'], 2);
    await toRound();
    say('France'); must('[data-act="skipIntro"]'); await playing();
    expect($('who').textContent === 'Ann' && used() === 0, 'speech during the countdown counted');
    say('niger', false); await skip(300); say('nigeria', false); await skip(400);
    expect(/Said: Nigeria$/.test($('used').textContent.trim()), `revised guess ended as "${$('used').textContent.trim()}"`);
    const before = W().__sessions(); W().__drop(); await waitFor(() => W().__sessions() > before && $('micBtn').dataset.state === 'listening', 4000, 'mic restart');
    say('peru', false); await skip(400); say('peru chile', false); await skip(400); say('peru chile oh what um bolivia', false); await skip(1000);
    expect(/Nigeria, Peru, Chile, Bolivia$/.test($('used').textContent.trim()) && $('who').textContent === 'Ann', `growing phrase gave "${$('used').textContent.trim()}", turn ${$('who').textContent}`);
    say('peru chile oh what um bolivia', true); await skip(200); // the phrase finally ends; nothing in it may count twice
    expect(used() === 4 && $('who').textContent === 'Ann', 'the final copy of an old phrase counted again');
    say('Tuvalu'); await skip(100);
    expect(/Tuvalu.*One in a krillion.*everyone else drinks.*\+1 life/.test($('toast').textContent), `krillion toast reads "${$('toast').textContent}"`);
    say('Tuvalu'); await skip(100);
    expect(/Already said/.test($('toast').textContent), 'a repeat was not caught');
    say('Wakanda'); await skip(100); must('[data-act="countIt"]'); await skip(100);
    expect(/Wakanda/.test($('used').textContent) && /Schooler/.test($('toast').textContent), `Count it gave "${$('toast').textContent}"`);
    const n = used(), who = $('who').textContent;
    must('#undoBtn'); await waitFor(() => !$('pauseLayer').hidden, 2000, 'undo pause'); must('#resumeBtn');
    expect(used() === n - 1 && $('who').textContent !== who, 'undo did not take back the last answer');
    must('#pauseBtn'); say('Japan'); must('#resumeBtn'); await skip(100);
    expect(!/Japan/.test($('used').textContent), 'speech while paused counted');
    W().__kill('not-allowed'); await waitFor(() => !$('pauseLayer').hidden, 2000, 'mic-failure pause');
    expect(/microphone stopped/i.test($('pauseNote').textContent), 'a dead mic did not pause the game');
    must('#resumeBtn'); await waitFor(() => $('micBtn').dataset.state === 'listening', 3000, 'mic back');
    await skip(46000); await waitFor(() => /Pop!/.test($('overlay').textContent), 3000, 'pop');
    expect(/drinks 2 and loses a life/.test($('overlay').textContent), `pop screen reads "${$('overlay').textContent.trim()}"`);
    expect(await finish(), 'game never ended');
    note($('overLine').textContent);
  });

  await scenario('clean sweep (all 30 NBA teams)', async ({ expect }) => {
    await load('?dev=fast', 390, 844);
    await setup(['Ann', 'Bo', 'Cy'], ['nba'], 2);
    await toRound(); must('[data-act="skipIntro"]'); await playing();
    for (const name of CATS.nba) { say(name); await sleep(60); }
    await waitFor(() => /Clean sweep/.test($('overlay').textContent), 3000, 'clean sweep').catch(() => expect(false, `no clean sweep; ${used()} of 30 counted`));
  });

  await scenario('real-time fuse', async ({ expect, note }) => {
    await load('', 390, 844);
    await setup(['Ann', 'Bo'], ['countries'], 2);
    $('options').open = true; must('[data-opt="clock"] [data-val="20"]');
    await toRound(false); must('[data-act="skipIntro"]'); await playing();
    const t0 = Date.now();
    await sleep(14000); say('France'); await waitFor(() => $('who').textContent === 'Bo', 3000, 'hand-over');
    expect($('secs').textContent === '8', `under 8s left should hand over 8s, clock shows ${$('secs').textContent}`);
    const mark = Date.now();
    await waitFor(() => /Pop!/.test($('overlay').textContent), 12000, 'pop');
    const took = (Date.now() - mark) / 1000;
    expect(Math.abs(took - 8) < 0.6, `an 8s fuse popped after ${took.toFixed(2)}s`);
    note(`8s fuse popped after ${took.toFixed(2)}s (${((Date.now() - t0) / 1000).toFixed(0)}s of real play)`);
  });

  await scenario('damaged saved settings', async ({ expect }) => {
    for (const c of ['not json', '{"names":[null,5,{},true]}', '{"clock":"abc","lives":-1}', '{"clock":1e9,"lives":1e9}', '{"off":"all"}', JSON.stringify({ names: ['x'.repeat(5000), '<img src=x onerror=window.__xss=1>'] })]) {
      await load('?dev=fast', 390, 844, c);
      must('#startBtn');
      const ok = await waitFor(() => $('micHeard'), 3000).then(() => true, () => false);
      expect(ok, `saved ${c.slice(0, 30)}: would not start`);
      if (!ok) continue;
      say('ready'); await waitFor(() => D().querySelector('[data-act="skipIntro"]'), 3000, 'countdown'); must('[data-act="skipIntro"]'); await sleep(200);
      expect(/^[1-5]$/.test($('secs').textContent), `saved ${c.slice(0, 30)}: clock reads "${$('secs').textContent}"`);
      expect(!W().__xss && D().querySelectorAll('#who img, #roster img').length === 0, `saved ${c.slice(0, 30)}: a name ran as HTML`);
      expect(await finish(), `saved ${c.slice(0, 30)}: never ended`);
    }
    localStorage.removeItem('krillion-drinking.v1');
  });

  await scenario('random play', async ({ fail, expect, note }) => {
    let seed = 7; const r = () => { seed = (seed + 0x6d2b79f5) >>> 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
    const pick = (n) => Math.floor(r() * n);
    await load('?dev=fast', 390, 844);
    await setup(['P1', 'P2', 'P3', 'P4', 'P5'], null, 2);
    must('#startBtn');
    let steps = 0, games = 0;
    const until = Date.now() + 40000;
    while (Date.now() < until) {
      steps++;
      const txt = D().getElementById('app').innerText;
      const bad = txt.match(/undefined|NaN|\bnull\b|\[object|Infinity/);
      if (bad) fail(`step ${steps}: "${bad[0]}" on screen`);
      if (D().documentElement.scrollWidth > W().innerWidth) fail(`step ${steps}: sideways scroll`);
      if (['setup', 'play', 'over'].filter((s) => !$(s).hidden).length !== 1) fail(`step ${steps}: more than one screen showing`);
      const overlayText = $('overlay').hidden ? '' : $('overlay').textContent;
      if (!$('over').hidden) { games++; click('#againBtn'); await sleep(30); continue; }
      if (/Say/i.test(overlayText)) { say('ready'); await sleep(40); continue; }
      if (/mic is off/i.test(overlayText)) { click('[data-act="retryMic"]'); await sleep(40); continue; }
      if (!$('pauseLayer').hidden) { click('#resumeBtn'); await sleep(30); continue; }
      if (!$('setup').hidden) { click('#startBtn'); await sleep(30); continue; }
      if (!overlayText) {
        const on = [...D().querySelectorAll('#roster li.on')];
        if (on.length !== 1) fail(`step ${steps}: ${on.length} players marked as up`);
        else if (on[0].children[1].textContent !== $('who').textContent) fail(`step ${steps}: nameplate and roster disagree`);
        if (!/^[0-5]$/.test($('secs').textContent)) fail(`step ${steps}: clock reads "${$('secs').textContent}"`);
      }
      const id = Object.keys(CATS).find((k) => CATS[k].prompt === $('prompt').textContent);
      if (!id) { fail(`step ${steps}: unknown prompt "${$('prompt').textContent}"`); break; }
      const list = CATS[id].names, a = list[pick(list.length)], op = r();
      if (op < 0.3) say(a);
      else if (op < 0.4) { say(a.slice(0, Math.ceil(a.length / 2)), false); await sleep(pick(100)); say(a, r() < 0.5); }
      else if (op < 0.5) say(['banana phone', 'i dont know', 'cheers', 'hurry up', 'zzz qqq'][pick(5)]);
      else if (op < 0.56) click('#undoBtn');
      else if (op < 0.6) click('#pauseBtn');
      else if (op < 0.65) { if (click('#typeBtn')) { type($('typeInput'), r() < 0.6 ? a : 'qwertyuiop'); $('typeForm').requestSubmit(); if (!click('[data-act="countTyped"]')) click('#typeCancel'); } }
      else if (op < 0.69) click('[data-act="countIt"]');
      else if (op < 0.74) W().__drop();
      else if (op < 0.77) W().__kill(['network', 'no-speech', 'not-allowed'][pick(3)]);
      else if (op < 0.82) click('[data-act="skipIntro"]');
      else if (op < 0.86) { const land = f.style.width === '390px'; f.style.width = land ? '844px' : '390px'; f.style.height = land ? '390px' : '844px'; }
      await sleep(pick(150));
    }
    f.style.width = '390px'; f.style.height = '844px';
    click('#typeCancel');
    if (await finish()) games++; else fail('left alone, the game never ended');
    note(`${steps} random actions, ${games} games finished`);
  });

  for (const [k, v] of Object.entries({ containerQueries: 'container-type: inline-size', cqiUnits: 'width: 1cqi', dvh: 'height: 1dvh', textWrapBalance: 'text-wrap: balance', translate: 'translate: 1px 1px', aspectRatio: 'aspect-ratio: 1 / 1', stickyPosition: 'position: sticky' })) out.css[k] = CSS.supports(v);
  try { await D().fonts.ready; for (const fam of ['Jersey 15', 'Silkscreen']) out.fonts[fam] = D().fonts.check(`22px "${fam}"`); } catch { /* no font api */ }
  out.wakeLock = 'wakeLock' in navigator;
  out.passed = out.results.filter((x) => x.ok).length;
  out.total = out.results.length;
  log.textContent += `\n${out.passed}/${out.total} passed\n`;
  document.title = `done ${out.passed}/${out.total}`;
  await fetch('/report', { method: 'POST', body: JSON.stringify(out) }).catch(() => {});
};

const CATS = Object.fromEntries(CATEGORIES.map((c) => [c.id, { names: c.answers.map((a) => a.name) }]));
const harness = (asks) => `<!doctype html><meta charset="utf-8"><title>Krillion stress test (running)</title>
<body style="margin:0;background:#111;color:#ddd;font:13px/1.4 ui-monospace,Menlo,monospace">
<div style="display:flex;gap:16px;align-items:flex-start;padding:12px">
<iframe id="f" style="border:1px solid #444;background:#000;flex:none" allow="microphone"></iframe>
<pre id="log" style="white-space:pre-wrap;margin:0">Krillion: Drinking Edition, in-page stress test\n</pre></div>
<script>
const CATS = ${JSON.stringify(CATS)};
const asks = ${JSON.stringify(asks)};
for (const k of Object.keys(CATS)) CATS[k].prompt = asks[k];
CATS.nba = Object.assign(CATS.nba.names.slice(), CATS.nba);
(${driver})(CATS);
</script>`;

// the wording of each prompt as the game shows it
const src = readFileSync(new URL('../src/app.js', import.meta.url), 'utf8');
const ask = new Function(`${src.match(/function ask\(prompt\) \{[\s\S]*?\n\}/)[0]}; return ask;`)();
const asks = Object.fromEntries(CATEGORIES.map((c) => [c.id, ask(c.prompt)]));

let done;
const finished = new Promise((r) => { done = r; });
const server = createServer((req, res) => {
  if (req.method === 'POST' && req.url === '/report') { let b = ''; req.on('data', (d) => { b += d; }); req.on('end', () => { res.end('ok'); done(JSON.parse(b)); }); return; }
  res.setHeader('content-type', 'text/html; charset=utf-8');
  res.setHeader('cache-control', 'no-store');
  if (req.url.startsWith('/game-test.html')) res.end(gameTest);
  else if (req.url === '/' || req.url.startsWith('/harness')) res.end(harness(asks));
  else { res.statusCode = 404; res.end('not found'); }
});
server.listen(PORT, '127.0.0.1', () => console.log(`open http://127.0.0.1:${PORT}/ in the browser to test`));
const report = await Promise.race([finished, new Promise((r) => setTimeout(() => r(null), Number(process.env.WAIT_MS || 600000)))]);
if (!report) { console.log('no report came back'); process.exit(2); }
console.log(`\n${report.ua}`);
for (const r of report.results) console.log(`${r.ok ? 'ok  ' : 'FAIL'} ${r.name} (${r.secs}s)${r.fails.map((x) => `\n       - ${x}`).join('')}${r.notes.map((x) => `\n       · ${x}`).join('')}`);
console.log(`css: ${JSON.stringify(report.css)}\nfonts: ${JSON.stringify(report.fonts)} wakeLock: ${report.wakeLock}`);
console.log(`in-page: ${report.passed}/${report.total} passed`);
server.close();
process.exit(report.passed === report.total ? 0 : 1);
