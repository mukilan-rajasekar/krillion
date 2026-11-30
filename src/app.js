import { newGame, beginRound, answer, expire, nextRound, pause, resume, clockLeft, categoryId, TIER_NAMES, TIER_DEPTH, POP_SIPS } from './engine.js';
import { buildIndex, findMatch, words } from './matcher.js';
import { AnswerListener } from './listener.js';
import { createSpeech } from './speech.js';
import { createSound } from './sound.js';
import { CATEGORIES, GROUPS } from './data/index.js';
import { PUFFER } from './puffer.js';
import { ask } from './ask.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const now = () => performance.now();
const titleCase = (s) => s.replace(/\b[a-z]/g, (c) => c.toUpperCase());
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const metres = (n) => `${n.toLocaleString('en-US')}m`;


for (const el of document.querySelectorAll('.puffer')) el.innerHTML = PUFFER;

// "?dev=fast" shortens every timer so the whole game can be tested in seconds.
const DEV = new URLSearchParams(location.search).get('dev') === 'fast';
const INTRO_MS = DEV ? 500 : 3500;
const OUT_MS = DEV ? 600 : 3200;
const GRACE_MS = 1500; // how long "time's up" waits for an answer already being spoken
const CREDIT_MS = 300; // recognisers lag behind the voice; give that time back
const MAX_PLAYERS = 10;

// One flat colour per seat. All of them carry near-black text.
const COLORS = ['#ffd84d', '#7fd1ff', '#ff9ec0', '#8ce0a0', '#ffa24d', '#c3a6ff', '#5fe0d0', '#ff8573', '#d3e65c', '#e9e2d5'];
const colorOf = (i) => COLORS[i % COLORS.length];

// ---------- which build this is ----------
// The public build carries ads and info pages; the private one has neither.
const PUBLIC_BUILD = typeof PUBLIC !== 'undefined' && PUBLIC === true;
const SITE_INFO = typeof SITE !== 'undefined' ? SITE : { url: '', ads: null };
const ADS = PUBLIC_BUILD && SITE_INFO.ads && SITE_INFO.ads.client ? SITE_INFO.ads : null;

// ---------- saved preferences (this device only) ----------
const STORE = 'krillion-drinking.v1';
const isIOS = /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const prefs = { names: ['', ''], clock: 30, lives: 3, sound: !isIOS, continuous: true, off: [], drinking: !PUBLIC_BUILD };
// Saved settings are only trusted as far as they make sense: anything odd
// (an older version, a half-written save) falls back to the default.
try {
  const saved = JSON.parse(localStorage.getItem(STORE));
  if (saved && typeof saved === 'object') for (const k of Object.keys(prefs)) if (Object.prototype.hasOwnProperty.call(saved, k)) prefs[k] = saved[k];
} catch { /* fresh start */ }
if (!Array.isArray(prefs.names) || !prefs.names.length) prefs.names = ['', ''];
prefs.names = prefs.names.slice(0, MAX_PLAYERS).map((n) => (typeof n === 'string' ? n.slice(0, 14) : ''));
if (![20, 30, 45].includes(prefs.clock)) prefs.clock = 30;
if (![2, 3, 5].includes(prefs.lives)) prefs.lives = 3;
if (typeof prefs.sound !== 'boolean') prefs.sound = !isIOS;
if (typeof prefs.continuous !== 'boolean') prefs.continuous = true;
if (typeof prefs.drinking !== 'boolean') prefs.drinking = !PUBLIC_BUILD;
if (!Array.isArray(prefs.off)) prefs.off = [];
prefs.off = [...new Set(prefs.off)].filter((id) => CATEGORIES.some((c) => c.id === id));
if (prefs.off.length >= CATEGORIES.length) prefs.off = [];
const save = () => { try { localStorage.setItem(STORE, JSON.stringify(prefs)); } catch { /* not saved */ } };

// ---------- state ----------
let mode = 'setup'; // setup | miccheck | play | over
let game = null;
let cat = null;
let names = [];
let history = [];
let paused = false;
let pausedAt = 0;
let phaseEnds = 0;
let typing = false;
let typingOnly = false;
let lastAccept = null;
let toastUntil = 0;
let toastKey = '';
let lastSecond = null;
let wake = null;
let micHint = null;
let lastTurnKey = '';
let heardMark = 0; // speech results seen when the last round began
const indexCache = {};
const listener = new AnswerListener();
const sound = createSound();
const speech = createSpeech({ onResult: onSpeech, onState: renderMic });

// ---------- small render helpers ----------
const HEART = '<svg viewBox="0 0 7 6" shape-rendering="crispEdges" aria-hidden="true"><path d="M1 0h2v1h1V0h2v1h1v2h-1v1h-1v1h-1v1h-1v-1h-1v-1h-1v-1H0V1h1z"/></svg>';
const LOST = HEART.replace('<svg', '<svg class="lost"');
function lives(have, outOf = have) {
  const n = Math.max(have, outOf);
  let html = '';
  for (let i = 0; i < n; i++) html += i < have ? HEART : LOST;
  return `<span class="lives-row" role="img" aria-label="${plural(have, 'life').replace('lifes', 'lives')}">${html}</span>`;
}

function show(id) {
  for (const s of ['setup', 'play', 'over']) $(s).hidden = s !== id;
  // the browser bar matches the sky on the setup screen and the water in play
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', id === 'setup' ? '#5aa9e6' : '#14407a');
  window.scrollTo(0, 0);
}
function seat(color) {
  $('app').style.setProperty('--seat', color || '#5fd8ff');
}
function overlay(html, kind = '') {
  const el = $('overlay');
  el.hidden = !html;
  el.className = `overlay${kind ? ` is-${kind}` : ''}`;
  el.innerHTML = html || '';
}
function setName(el, name) {
  el.textContent = name;
  el.style.setProperty('--len', Math.max(5, name.length));
}

// ---------- setup screen ----------
function renderPlayers() {
  $('players').innerHTML = prefs.names.map((n, i) => `
    <li>
      <span class="swatch" style="background:${colorOf(i)}" aria-hidden="true">${i + 1}</span>
      <label class="sr" for="p${i}">Player ${i + 1} name</label>
      <input id="p${i}" data-i="${i}" type="text" value="${esc(n)}" placeholder="Player ${i + 1}" maxlength="14" autocomplete="off" autocapitalize="words" autocorrect="off" spellcheck="false">
      <button type="button" class="x" data-rm="${i}" aria-label="Remove player ${i + 1}"${prefs.names.length <= 1 ? ' disabled' : ''}>&times;</button>
    </li>`).join('');
  $('addPlayer').hidden = prefs.names.length >= MAX_PLAYERS;
}
function renderCats() {
  $('cats').innerHTML = Object.entries(GROUPS).map(([group, ids]) => {
    const on = ids.filter((id) => !prefs.off.includes(id)).length;
    return `<button type="button" class="grp" data-group="${esc(group)}" aria-label="${esc(group)}: ${on} of ${ids.length} on. Tap to turn the group ${on === ids.length ? 'off' : 'on'}."><span>${esc(group)}</span><small>${on}/${ids.length}</small></button>` + ids.map((id) => {
      const c = CATEGORIES.find((x) => x.id === id);
      return `
    <button type="button" class="check" data-cat="${c.id}" aria-pressed="${!prefs.off.includes(c.id)}"><i aria-hidden="true"></i><span>${esc(c.prompt)}</span><small>${c.answers.length}</small></button>`;
    }).join('');
  }).join('');
  $('catCount').textContent = `${CATEGORIES.length - prefs.off.length} of ${CATEGORIES.length}`;
}
function renderOptions() {
  for (const seg of document.querySelectorAll('.seg')) {
    const cur = String(prefs[seg.dataset.opt]);
    for (const b of seg.children) b.setAttribute('aria-pressed', String(b.dataset.val === cur));
  }
}
/** Points only, or drinking rules: the wording everywhere follows this switch. */
function applyMode() {
  $('app').classList.toggle('no-drink', !prefs.drinking);
}
function fillAd(id, slot) {
  const el = $(id);
  if (!ADS || !ADS.slots || !ADS.slots[slot] || el.dataset.filled) return;
  el.dataset.filled = '1';
  el.hidden = false;
  el.innerHTML = `<span class="ad-label">Advertisement</span><ins class="adsbygoogle" style="display:block" data-ad-client="${esc(ADS.client)}" data-ad-slot="${esc(ADS.slots[slot])}" data-ad-format="auto" data-full-width-responsive="true"></ins>`;
  try { (window.adsbygoogle = window.adsbygoogle || []).push({}); } catch { /* blocked or not loaded */ }
}
/** An ad between rounds, at most every third round. The game waits while one shows. */
function adBreak() {
  if (!ADS || !ADS.breaks || typeof window.adBreak !== 'function' || !game || game.round % 3 !== 0) return;
  try {
    window.adBreak({ type: 'next', name: 'between-rounds', beforeAd: () => setPaused(true, 'Ad break. The game picks up right after.'), afterAd: () => setPaused(false) });
  } catch { /* no ad, no break */ }
}
async function share() {
  const url = SITE_INFO.url || location.href.split('?')[0];
  const data = { title: 'Drinkrillion', text: 'One phone, everyone answers out loud. Rare answers sink deeper.', url };
  try {
    if (navigator.share) { await navigator.share(data); return; }
    await navigator.clipboard.writeText(url);
    for (const b of document.querySelectorAll('[data-act="share"]')) { const was = b.textContent; b.textContent = 'Link copied'; setTimeout(() => { b.textContent = was; }, 1800); }
  } catch { /* cancelled */ }
}

function renderSetup() {
  seat('');
  applyMode();
  $('foot').hidden = !PUBLIC_BUILD;
  $('shareBtn').hidden = !SITE_INFO.url;
  fillAd('adSetup', 'setup');
  renderPlayers();
  renderCats();
  renderOptions();
  $('supportNote').textContent = speech.supported
    ? 'Allow the microphone when your browser asks.'
    : 'This browser can’t listen for speech, so answers are typed. For voice, open this page in Safari or Chrome.';
}

$('players').addEventListener('input', (e) => {
  const i = e.target.dataset.i;
  if (i != null) { prefs.names[+i] = e.target.value; save(); }
});
$('players').addEventListener('click', (e) => {
  const rm = e.target.closest('[data-rm]');
  if (!rm || prefs.names.length <= 1) return;
  prefs.names.splice(+rm.dataset.rm, 1);
  save();
  renderPlayers();
});
$('addPlayer').addEventListener('click', () => {
  if (prefs.names.length >= MAX_PLAYERS) return;
  prefs.names.push('');
  save();
  renderPlayers();
  $(`p${prefs.names.length - 1}`).focus();
});
$('cats').addEventListener('click', (e) => {
  const grp = e.target.closest('[data-group]');
  if (grp) {
    const ids = GROUPS[grp.dataset.group] || [];
    const allOn = ids.every((id) => !prefs.off.includes(id));
    if (allOn) { const next = [...new Set([...prefs.off, ...ids])]; if (next.length < CATEGORIES.length) prefs.off = next; } // keep at least one
    else prefs.off = prefs.off.filter((id) => !ids.includes(id));
    save();
    renderCats();
    return;
  }
  const item = e.target.closest('[data-cat]');
  if (!item) return;
  const id = item.dataset.cat;
  if (prefs.off.includes(id)) prefs.off = prefs.off.filter((x) => x !== id);
  else if (prefs.off.length < CATEGORIES.length - 1) prefs.off.push(id); // keep at least one
  save();
  renderCats();
});
$('catsAll').addEventListener('click', () => { prefs.off = []; save(); renderCats(); });
$('catsNone').addEventListener('click', () => { prefs.off = CATEGORIES.slice(1).map((c) => c.id); save(); renderCats(); });
$('setup').addEventListener('click', (e) => {
  const b = e.target.closest('.seg button');
  if (!b) return;
  const opt = b.parentElement.dataset.opt;
  prefs[opt] = b.dataset.val === 'true' ? true : b.dataset.val === 'false' ? false : Number(b.dataset.val);
  save();
  renderOptions();
  applyMode();
});
$('startBtn').addEventListener('click', start);

// ---------- starting a game ----------
function start() {
  names = prefs.names.map((n, i) => n.trim() || `Player ${i + 1}`);
  sound.enable(prefs.sound);
  keepAwake();
  if (!speech.supported) { typingOnly = true; beginGame(); return; }
  typingOnly = false;
  speech.setContinuous(prefs.continuous);
  speech.start(); // inside the tap, so the browser can ask for the microphone
  mode = 'miccheck';
  renderMicCheck();
  clearTimeout(micHint);
  micHint = setTimeout(() => { if (mode === 'miccheck') renderMicCheck(true); }, 7000);
}

function renderMicCheck(slow = false) {
  const st = speech.info.state;
  if (st === 'blocked' || st === 'stopped') {
    const why = window.claude
      ? 'This preview can’t use the microphone. Voice works on the hosted copy of the game.'
      : st === 'blocked'
        ? 'This page isn’t allowed to use the microphone. Allow it for this site in your browser, then try again.'
        : 'Listening stopped unexpectedly.';
    overlay(`<div class="card">
      <h2 class="card-title">The mic is off</h2>
      <p>${why} You can also play by typing answers.</p>
      <button type="button" class="btn fill big" data-act="retryMic">Try again</button>
      <button type="button" class="btn" data-act="typeMode">Play by typing</button>
      <button type="button" class="btn" data-act="cancelStart">Back</button>
    </div>`, 'plain');
    return;
  }
  overlay(`<div class="card">
    <p class="kicker">Mic check</p>
    <h2 class="card-title">Say “ready”</h2>
    <p class="heard" id="micHeard" aria-live="polite"></p>
    <p>${slow ? 'Nothing heard yet. Check that the microphone is allowed for this site, and speak up.' : 'Checking this device can hear the table before the clock starts.'}</p>
    <button type="button" class="btn${slow ? ' fill' : ''}" data-act="skipCheck">Start without the check</button>
    ${slow ? '<button type="button" class="btn" data-act="typeMode">Play by typing</button>' : ''}
    <button type="button" class="btn" data-act="cancelStart">Back</button>
  </div>`, 'plain');
}

function shuffle(a) {
  const out = a.slice();
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

function beginGame() {
  clearTimeout(micHint);
  const pool = CATEGORIES.filter((c) => !prefs.off.includes(c.id));
  const order = shuffle(pool.length ? pool : CATEGORIES).map((c) => ({ id: c.id, size: c.answers.length }));
  game = newGame({
    names,
    categories: order,
    settings: {
      clockMs: DEV ? 5000 : prefs.clock * 1000,
      floorMs: DEV ? 2500 : 8000,
      startHearts: prefs.lives,
      maxHearts: Math.max(6, prefs.lives + 1),
    },
  });
  history = [];
  paused = false;
  typing = false;
  cat = null;
  lastAccept = null;
  mode = 'play';
  $('pauseLayer').hidden = true;
  show('play');
  enterIntro(now());
}

function setCategory() {
  const id = categoryId(game);
  if (cat && cat.id === id) return;
  const c = CATEGORIES.find((x) => x.id === id);
  indexCache[id] = indexCache[id] || buildIndex(c.answers, words(ask(c.prompt)));
  cat = { ...c, index: indexCache[id] };
  listener.setIndex(cat.index);
}

// ---------- round flow ----------
function enterIntro(t) {
  setCategory();
  listener.flush();
  // A whole round with nothing heard can mean the recogniser has silently
  // stalled. Restart it now, while nothing counts anyway.
  if (!typingOnly && game.round > 1 && speech.info.results === heardMark && speech.info.state !== 'blocked') speech.start();
  heardMark = speech.info.results;
  closeTyping();
  phaseEnds = t + INTRO_MS;
  hideToast();
  const p = game.players[game.turn];
  renderPlay();
  overlay(`<div class="card">
    <p class="kicker">Round ${game.round}</p>
    <h2 class="ask">${esc(ask(cat.prompt))}</h2>
    <p class="line"><span class="chip" style="background:${colorOf(game.turn)}">${esc(p.name)}</span> dives first</p>
    <div class="count" id="count">${Math.ceil(INTRO_MS / 1000)}</div>
    <button type="button" class="btn" data-act="skipIntro">Start now</button>
  </div>`);
}

function startRound(t) {
  game = beginRound(game, t);
  listener.flush();
  overlay('');
  lastSecond = null;
  renderPlay();
  if (typingOnly) $('typeInput').focus();
}

function snapshot(before, at, kind) {
  const snap = JSON.parse(JSON.stringify(before));
  snap.clock = { left: kind === 'out' ? snap.cfg.floorMs : Math.max(clockLeft(before, at), 1000), since: null };
  history.push(snap);
  if (history.length > 12) history.shift();
}

/** Try to bank an answer for the current player. Returns true if it counted. */
function commit(ans, at, t, key = null) {
  const before = game;
  const spokenAt = before.clock.since == null ? at : Math.max(at, before.clock.since);
  const res = answer(before, ans, spokenAt, t);
  if (!res.ok) return res.reason;
  snapshot(before, spokenAt, 'answer');
  game = res.state;
  lastAccept = { id: ans.id, t, key };
  listener.miss = null;
  sound.good(ans.tier);
  const extra = res.heart === 'bonus' ? '<b class="bonus">+1 life</b>' : res.heart === 'restored' ? '<b class="bonus">life back</b>' : '';
  const call = prefs.drinking ? { sip: 'take a sip', give: 'hand out a sip', all: 'everyone else drinks' }[res.drink] : '';
  // The answer itself is the biggest thing on the card, so the whole table can see what counted.
  toast(`<span class="by">${esc(before.players[res.by].name)} said</span><b class="ans">${esc(ans.label)}</b><span class="rar">${TIER_NAMES[ans.tier]} · ${metres(TIER_DEPTH[ans.tier])}</span>${call ? `<b class="call">${call}</b>` : ''}${extra}`, ans.tier >= 4 ? 4500 : 3000, '', `answer tier${ans.tier}`);
  if (ans.tier >= 4) { const s = document.querySelector('.seat'); s.classList.remove('hit'); void s.offsetWidth; s.classList.add('hit'); }
  lastSecond = null;
  renderPlay();
  if (game.phase === 'cleared') {
    phaseEnds = t + OUT_MS;
    overlay(`<div class="card"><p class="kicker">Round ${game.round}</p><h2 class="card-title">Clean sweep</h2><p class="line">Every answer said. Nobody loses a life.${prefs.drinking ? ' Cheers, everybody drinks.' : ''}</p></div>`);
  }
  return true;
}

function decide(d, t) {
  const a = cat.answers[d.id];
  if (game.used.some((u) => u.id === a.id)) {
    // The tail end of an answer we just accepted is not a repeat.
    const echo = lastAccept && lastAccept.id === a.id && lastAccept.key === d.key && t - lastAccept.t < 2500;
    if (!echo) { sound.bad(); toast(`Already said: <b>${esc(a.name)}</b>${prefs.drinking ? '<b class="call">sip</b>' : ''}`, 2600); }
    listener.consume(d, t);
    return;
  }
  commit({ id: a.id, label: a.name, tier: a.tier }, d.since - CREDIT_MS, t, d.key);
  listener.consume(d, t);
}

function timeUp(t) {
  const before = game;
  game = expire(game, t);
  if (game === before) return;
  snapshot(before, t, 'out');
  sound.boom();
  closeTyping();
  hideToast();
  const i = game.last.player;
  const p = game.players[i];
  phaseEnds = t + OUT_MS;
  renderPlay();
  overlay(`<div class="card">
    <span class="puffer big">${PUFFER}</span>
    <h2 class="card-title">Pop!</h2>
    <p class="line"><span class="chip" style="background:${colorOf(i)}">${esc(p.name)}</span> ${p.out ? (prefs.drinking ? 'is out. Finish your drink.' : 'is out') : prefs.drinking ? `drinks ${POP_SIPS} and loses a life` : 'loses a life'}</p>
    <div class="lives big">${lives(p.hearts, game.cfg.startHearts)}</div>
  </div>`, 'dark');
}

function tick() {
  if (mode !== 'play' || !game || paused) return;
  const t = now();
  if (toastUntil && t > toastUntil) hideToast();

  if (game.phase === 'intro') {
    const c = $('count');
    if (c) c.textContent = Math.max(1, Math.ceil((phaseEnds - t) / 1000));
    if (t >= phaseEnds) startRound(t);
    return;
  }
  if (game.phase === 'popped' || game.phase === 'cleared') {
    if (t >= phaseEnds) { game = nextRound(game); enterIntro(t); adBreak(); }
    return;
  }
  if (game.phase === 'over') {
    if (t >= phaseEnds) showOver();
    return;
  }

  const d = listener.poll(t);
  if (d) decide(d, t);
  if (game.phase !== 'playing') return;

  const left = clockLeft(game, t);
  if (left <= 0 && !typing) {
    const midAnswer = listener.pending || t - listener.lastHeardAt < 600;
    if (!(midAnswer && -left < GRACE_MS)) { timeUp(t); return; }
  }
  drawClock(left);
  drawHeard();
}

function drawClock(left) {
  const ms = Math.max(left, 0);
  const part = Math.min(1, ms / game.cfg.clockMs);
  $('fill').style.width = `${part * 100}%`;
  $('clock').style.setProperty('--puff', (1 - part).toFixed(3));
  const secs = Math.ceil(ms / 1000);
  const running = game.phase === 'playing' && game.clock.since != null;
  $('clock').className = `clock${running && ms <= 5000 ? ' low' : ''}${running ? '' : ' off'}`;
  if (secs !== lastSecond) {
    $('secs').textContent = secs;
    if (lastSecond !== null && running && secs <= 5 && secs > 0) sound.tick();
    lastSecond = secs;
  }
}

function drawHeard() {
  const miss = listener.miss;
  if (miss && toastKey !== `miss:${miss.at}`) {
    toast(`<span>Not on the list:</span><b>“${esc(miss.text)}”</b><button type="button" class="btn" data-act="countIt">Count it</button>`, 6000, `miss:${miss.at}`);
  }
  const text = !typingOnly && speech.info.state === 'listening' && listener.heard ? `“${listener.heard}”` : '';
  if ($('live').textContent !== text) $('live').textContent = text;
}

function toast(html, ms, key = '', kind = '') {
  const el = $('toast');
  el.innerHTML = html;
  el.className = 'toast';
  void el.offsetWidth; // restart the entrance animation
  el.className = `toast ${kind} in`;
  el.hidden = false;
  toastUntil = now() + ms;
  toastKey = key;
}
function hideToast() {
  $('toast').hidden = true;
  toastUntil = 0;
}

function renderPlay() {
  if (!game || !cat) return;
  const p = game.players[game.turn];
  seat(colorOf(game.turn));
  $('roundLabel').textContent = `Round ${game.round}`;
  const question = ask(cat.prompt);
  $('prompt').textContent = question;
  $('prompt').dataset.size = question.length <= 20 ? 'l' : question.length <= 34 ? 'm' : 's'; // short questions are shown bigger
  const turnKey = `${game.round}:${game.turn}:${game.used.length}`;
  if (turnKey !== lastTurnKey) { lastTurnKey = turnKey; const w = $('who'); w.classList.remove('in'); void w.offsetWidth; w.classList.add('in'); } // the new name slides in
  setName($('who'), p.name);
  $('whoLives').innerHTML = lives(p.hearts, game.cfg.startHearts);
  $('whoDepth').textContent = `Depth ${metres(p.depth)}`;
  $('roster').innerHTML = game.players.map((q, i) => `
    <li class="${i === game.turn ? 'on' : ''}${q.out ? ' out' : ''}"><i style="background:${colorOf(i)}" aria-hidden="true"></i><span>${esc(q.name)}</span><span class="n"${q.out ? '' : ` aria-label="${plural(q.hearts, 'life').replace('lifes', 'lives')}, ${metres(q.depth)} deep"`}>${q.out ? 'out' : `${q.hearts}${HEART} ${metres(q.depth)}`}</span></li>`).join('');
  $('used').innerHTML = game.used.length
    ? `<span class="dim">Said:</span> ${game.used.map((u) => (u.tier >= 4 ? `<b>${esc(u.label)}</b>` : esc(u.label))).join(', ')}`
    : '<span class="dim">Nothing said yet this round.</span>';
  $('undoBtn').disabled = !history.length;
  $('typeBtn').hidden = typingOnly;
  $('typeForm').hidden = !(typing || typingOnly);
  $('typeCancel').hidden = typingOnly;
  drawClock(clockLeft(game, now()));
  renderMic();
}

function renderMic() {
  const st = typingOnly ? 'typing' : speech.info.state;
  const label = { listening: 'Listening', starting: 'Starting mic', blocked: 'Mic blocked, tap', stopped: 'Mic stopped, tap', idle: 'Mic off, tap', typing: 'Typing mode' }[st] || st;
  $('micBtn').dataset.state = st;
  $('micLabel').textContent = label;
  if (mode === 'miccheck' && (st === 'blocked' || st === 'stopped')) renderMicCheck();
  // Never let the clock run while nobody can be heard.
  if (mode === 'play' && game && game.phase !== 'over' && !paused && (st === 'blocked' || st === 'stopped')) {
    setPaused(true, 'The microphone stopped, so the game is paused. Resume turns it back on.', true);
  }
}

// ---------- speech in ----------
function onSpeech(r) {
  if (mode === 'miccheck') {
    const text = (r.alternatives[0] || '').trim();
    const el = $('micHeard');
    if (el) el.textContent = text ? `“${text}”` : '';
    if (/\b(ready|start|begin|go)\b/i.test(r.alternatives.join(' '))) { listener.ignore(r); beginGame(); }
    return;
  }
  if (mode !== 'play' || !game) return;
  if (game.phase === 'playing' && !paused && !typing) listener.onResult(r, now());
  else listener.ignore(r);
}

// ---------- host controls ----------
function setPaused(on, note = '', micTrouble = false) {
  if (mode !== 'play' || on === paused) return;
  const t = now();
  paused = on;
  if (on) {
    pausedAt = t;
    if (game.phase === 'playing') game = pause(game, t);
    $('pauseNote').textContent = note || 'Nothing counts while the game is paused.';
    $('pauseTypeBtn').hidden = !micTrouble;
    renderDiag();
  } else {
    phaseEnds += t - pausedAt;
    if (game.phase === 'playing' && !typing) game = resume(game, t);
    listener.flush();
    keepAwake();
    if (!typingOnly && speech.info.state !== 'listening' && speech.info.state !== 'starting') speech.start();
  }
  $('pauseLayer').hidden = !paused; // a failed mic restart may have paused again
  renderPlay();
}

function undo() {
  if (!history.length || mode !== 'play') return;
  game = history.pop();
  cat = null;
  setCategory();
  typing = false;
  overlay('');
  hideToast();
  const last = game.used[game.used.length - 1];
  paused = false; // force the pause screen to open on the restored state
  setPaused(true, `Went back one step. It is ${game.players[game.turn].name}’s turn${last ? `, after “${last.label}”` : ''}.`);
}

function openTyping() {
  if (typingOnly || typing || game.phase !== 'playing') return;
  typing = true;
  game = pause(game, now());
  $('typeNote').hidden = true;
  renderPlay();
  $('typeInput').value = '';
  $('typeInput').focus();
}
function closeTyping() {
  if (typing) {
    typing = false;
    if (game.phase === 'playing' && !paused) game = resume(game, now());
    listener.flush();
  }
  $('typeInput').value = '';
  $('typeNote').hidden = true;
  $('typeForm').hidden = !typingOnly;
}
function typeNote(html) {
  $('typeNote').innerHTML = html;
  $('typeNote').hidden = false;
}
function finishTyped(result) {
  if (result !== true) return;
  if (typing) { typing = false; listener.flush(); }
  $('typeInput').value = '';
  $('typeNote').hidden = true;
  renderPlay();
  if (typingOnly) $('typeInput').focus();
}
function submitTyped() {
  if (!game || game.phase !== 'playing') return;
  const text = $('typeInput').value.trim();
  if (!text) return;
  const t = now();
  const m = findMatch(cat.index, words(text));
  if (!m) {
    typeNote(`<span>“${esc(text)}” isn’t on the list.</span><button type="button" class="btn" data-act="countTyped">Count it anyway</button>`);
    return;
  }
  const a = cat.answers[m.id];
  const r = commit({ id: a.id, label: a.name, tier: a.tier }, t, t);
  if (r === 'duplicate') { sound.bad(); typeNote(`<span>${esc(a.name)} has already been said.${prefs.drinking ? ' Sip.' : ''}</span>`); }
  finishTyped(r);
}
function countCustom(text) {
  const label = titleCase(text.trim());
  if (!label || game.phase !== 'playing') return;
  const t = now();
  const r = commit({ id: null, label, tier: 2 }, t, t); // off-list answers are safe: no sip, no reward
  if (r === 'duplicate') toast(`Already said: <b>${esc(label)}</b>`, 2200);
  listener.miss = null;
  finishTyped(r);
}

$('pauseBtn').addEventListener('click', () => setPaused(true));
$('resumeBtn').addEventListener('click', () => setPaused(false));
$('endBtn').addEventListener('click', () => { speech.stop(); goSetup(); });
$('pauseTypeBtn').addEventListener('click', () => { typingOnly = true; speech.stop(); setPaused(false); $('typeInput').focus(); });
$('undoBtn').addEventListener('click', undo);
$('typeBtn').addEventListener('click', openTyping);
$('typeCancel').addEventListener('click', () => { closeTyping(); renderPlay(); });
$('typeForm').addEventListener('submit', (e) => { e.preventDefault(); submitTyped(); });
$('micBtn').addEventListener('click', () => {
  if (typingOnly) return;
  if (speech.info.state !== 'listening') speech.start();
});
document.addEventListener('click', (e) => {
  const act = e.target.closest('[data-act]')?.dataset.act;
  if (!act) return;
  if (act === 'skipIntro' && game?.phase === 'intro') phaseEnds = 0;
  else if (act === 'skipCheck') beginGame();
  else if (act === 'typeMode') { speech.stop(); typingOnly = true; beginGame(); }
  else if (act === 'retryMic') { speech.start(); renderMicCheck(); }
  else if (act === 'cancelStart') { speech.stop(); goSetup(); }
  else if (act === 'countIt' && listener.miss) countCustom(listener.miss.text);
  else if (act === 'countTyped') countCustom($('typeInput').value);
  else if (act === 'share') share();
});

function renderDiag() {
  const i = speech.info;
  $('diag').textContent = [
    `speech supported: ${i.supported}`,
    `state: ${i.state}`,
    `mode: ${speech.continuous ? 'always on' : 'phrase by phrase'}${i.fellBack ? ' (switched automatically)' : ''}`,
    `sessions started: ${i.sessions}`,
    `results received: ${i.results}`,
    `last error: ${i.lastError || 'none'}`,
    `last heard: ${i.lastText || 'nothing yet'}`,
    `sound: ${prefs.sound ? 'on' : 'off'}`,
    `build: ${typeof BUILD === 'string' ? BUILD : 'dev'}`,
  ].join('\n');
}

// ---------- game over ----------
function showOver() {
  mode = 'over';
  speech.stop();
  overlay('');
  releaseWake();
  const solo = game.players.length === 1;
  const w = game.winner != null ? game.players[game.winner] : null;
  seat(colorOf(w ? game.winner : 0));
  $('overLead').textContent = w ? 'Last one afloat' : 'Game over';
  setName($('overName'), w ? w.name : plural(game.players[0].answers, 'answer'));
  $('overLine').textContent = w
    ? `Won after ${plural(game.round, 'round')}.${prefs.drinking ? ' Everyone else drinks.' : ''}`
    : `${game.players[0].name} lasted ${plural(game.round, 'round')}.`;
  const order = game.players.map((p, i) => ({ p, i })).sort((a, b) => (b.i === game.winner) - (a.i === game.winner) || b.p.depth - a.p.depth);
  $('standings').innerHTML = order.map(({ p }) => `
    <li>
      <b>${esc(p.name)}</b>
      <span>${p.out || solo ? 'out' : `<span class="lives">${lives(p.hearts)}</span>`}</span>
      <span class="meta">${metres(p.depth)} deep, ${plural(p.answers, 'answer')}${prefs.drinking ? `, ${plural(p.sips, 'sip')}` : ''}${p.best ? `, rarest: <b>${esc(p.best.label)}</b> (${TIER_NAMES[p.best.tier].toLowerCase()})` : ''}</span>
    </li>`).join('');
  show('over');
  fillAd('adOver', 'over');
}

function goSetup() {
  clearTimeout(micHint);
  mode = 'setup';
  game = null;
  paused = false;
  overlay('');
  $('pauseLayer').hidden = true;
  releaseWake();
  renderSetup();
  show('setup');
}
$('againBtn').addEventListener('click', start);
$('changeBtn').addEventListener('click', goSetup);

// ---------- keep the screen on, pause when the page is hidden ----------
async function keepAwake() {
  try { if (!wake && navigator.wakeLock) { wake = await navigator.wakeLock.request('screen'); wake.addEventListener('release', () => { wake = null; }); } } catch { wake = null; }
}
function releaseWake() {
  try { wake?.release(); } catch { /* already released */ }
  wake = null;
}
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    if (mode === 'play' && game && game.phase !== 'over') setPaused(true, 'Paused because the screen was hidden.');
  } else if (mode === 'play') keepAwake();
});

renderSetup();
show('setup');
setInterval(tick, 50);
