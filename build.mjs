// Builds two versions of the game from the same source:
//   docs/    – the private copy: no ads, hidden from search, drinking rules on.
//              Served by GitHub Pages from the /docs folder.
//   public/  – the public site for Vercel: the game with ad slots, plus the
//              how-to-play, prompts, about and privacy pages and the files
//              search engines look for. Settings live in site.config.json.
//   dist/artifact.html – the game as a page fragment for a Claude artifact preview
import { build } from 'esbuild';
import { readFileSync, writeFileSync, mkdirSync, existsSync, copyFileSync } from 'node:fs';
import { CATEGORIES, GROUPS } from './src/data/index.js';
import { ask } from './src/ask.js';
import { PUFFER_ROWS, PUFFER_INK } from './src/puffer.js';

const site = JSON.parse(readFileSync('site.config.json', 'utf8'));
const stamp = new Date().toISOString();
const css = readFileSync('src/styles.css', 'utf8');
const body = readFileSync('src/page.html', 'utf8');
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

async function bundle(isPublic) {
  const out = await build({
    entryPoints: ['src/app.js'], bundle: true, format: 'iife', target: ['safari15', 'chrome100'], minify: true, write: false, legalComments: 'none',
    define: {
      BUILD: JSON.stringify(`${stamp.slice(0, 16).replace('T', ' ')} UTC${isPublic ? ' public' : ''}`),
      PUBLIC: String(isPublic),
      SITE: JSON.stringify({ url: site.url, ads: isPublic ? site.ads : null }),
    },
  });
  return out.outputFiles[0].text.replace(/<\/script/gi, '<\\/script');
}

const FONTS = 'https://fonts.googleapis.com/css2?family=Jersey+15&family=Silkscreen:wght@400;700&display=swap';
const RESET = ':root{padding-top:env(safe-area-inset-top,0px);padding-bottom:env(safe-area-inset-bottom,0px)}body{margin:0}[hidden]{display:none!important}';
const ICON = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-1 -3 18 18" shape-rendering="crispEdges"><rect x="-1" y="-3" width="18" height="18" fill="#14407a"/>${PUFFER_ROWS.map((row, y) => [...row].map((c, x) => (PUFFER_INK[c] ? `<rect x="${x}" y="${y}" width="1" height="1" fill="${PUFFER_INK[c]}"/>` : '')).join('')).join('')}</svg>`;
const fontLinks = `<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="${FONTS}">`;

const total = CATEGORIES.reduce((n, c) => n + c.answers.length, 0);
const roundTotal = `${Math.floor(total / 1000)},000`;
const DESC = `Free party game for one phone. Say an answer out loud before the puffer pops; rare answers sink you deeper. ${CATEGORIES.length} prompts, over ${roundTotal} answers, optional drinking rules. No app, no sign-up.`;

// ---------- what goes in <head> on the public site ----------
const ads = site.ads && site.ads.client ? site.ads : null;
const adHead = ads ? `<meta name="google-adsense-account" content="${esc(ads.client)}">
<script async src="https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${esc(ads.client)}" crossorigin="anonymous"${ads.breaks ? ' data-ad-frequency-hint="120s"' : ''}></script>${ads.breaks ? `
<script>window.adsbygoogle=window.adsbygoogle||[];var adBreak=adConfig=function(o){adsbygoogle.push(o);};adConfig({preloadAdBreaks:'on',sound:'off'});</script>` : ''}` : '';
const seoHead = (path, title, description) => `<link rel="canonical" href="${site.url}${path}">
<meta name="description" content="${esc(description)}">
<meta property="og:type" content="website">
<meta property="og:site_name" content="${esc(site.name)}">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(description)}">
<meta property="og:url" content="${site.url}${path}">
<meta property="og:image" content="${site.url}/og.png">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta name="twitter:card" content="summary_large_image">
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="apple-touch-icon" href="/icon.png">${site.googleSiteVerification ? `
<meta name="google-site-verification" content="${esc(site.googleSiteVerification)}">` : ''}${adHead ? `
${adHead}` : ''}${site.vercelAnalytics ? `
<script defer src="/_vercel/insights/script.js"></script>` : ''}`;

// ---------- the game pages ----------
const gamePage = ({ js, title, head, robots }) => `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<meta name="theme-color" content="#5aa9e6">
<title>${esc(title)}</title>${robots ? `
<meta name="robots" content="${robots}">` : ''}
${head}
${fontLinks}
<style>${RESET}
${css}</style>
</head>
<body>
${body}
<script>${js}</script>
</body>
</html>
`;

const privateJs = await bundle(false);
const publicJs = await bundle(true);
const PUBLIC_TITLE = `${site.name}: the say-it-out-loud trivia party game`;
const jsonLd = `<script type="application/ld+json">${JSON.stringify({ '@context': 'https://schema.org', '@type': 'WebApplication', name: site.name, url: site.url, applicationCategory: 'GameApplication', operatingSystem: 'Any', browserRequirements: 'Requires a browser with speech recognition for voice play (Safari or Chrome)', description: DESC, offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' } })}</script>`;

mkdirSync('dist', { recursive: true });
mkdirSync('docs', { recursive: true });
mkdirSync('public', { recursive: true });
writeFileSync('docs/index.html', gamePage({ js: privateJs, title: site.name, robots: 'noindex, nofollow', head: `<meta name="description" content="${esc(site.name)}, the private no-ads copy.">\n<link rel="icon" href="data:image/svg+xml,${encodeURIComponent(ICON)}">` }));
writeFileSync('docs/.nojekyll', '');
writeFileSync('public/index.html', gamePage({ js: publicJs, title: PUBLIC_TITLE, head: `${seoHead('/', PUBLIC_TITLE, DESC)}\n${jsonLd}` }));
writeFileSync('dist/artifact.html', `<title>${site.name}</title>
<meta name="claude:viewport-fit-sides" content="cover">
<link rel="stylesheet" href="${FONTS}">
<style>
${css}</style>
${body}
<script>${privateJs}</script>
`);

// ---------- the reading pages ----------
const PAGE_CSS = `:root{--navy:#0a1428;--abyss:#04070f;--line:#5fd8ff;--pink:#ff5d7a;--ink:#eaf6ff;--dim:#9dbbd8;color-scheme:dark}
*{box-sizing:border-box}html{background:var(--abyss)}
body{margin:0;background:linear-gradient(180deg,#14407a 0,#0d2348 22rem,var(--navy) 46rem,var(--abyss) 100%);color:var(--ink);font:400 21px/1.35 "Jersey 15",ui-monospace,Menlo,monospace;-webkit-text-size-adjust:100%;font-synthesis:none}
main,header.top,footer{max-width:42rem;margin-inline:auto;padding-inline:max(16px,env(safe-area-inset-left,0px))}
header.top{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:.4rem 1.2rem;padding-block:1.2rem .6rem}
.brand{font:700 1.15rem/1 "Silkscreen",monospace;letter-spacing:.06em;text-transform:uppercase;color:var(--pink);text-decoration:none;text-shadow:2px 2px 0 #fff,-2px -1px 0 #6fe3ff}
nav a,footer a{color:var(--line);font:400 .72rem/1 "Silkscreen",monospace;letter-spacing:.1em;text-transform:uppercase;text-underline-offset:4px;margin-right:1rem;display:inline-block;padding:.5rem 0}
h1{font:700 clamp(1.5rem,6vw,2.3rem)/1.1 "Silkscreen",monospace;letter-spacing:.04em;text-transform:uppercase;color:var(--line);text-shadow:3px 3px 0 #050912;margin:1.2rem 0 .8rem}
h2{font:700 1rem/1.2 "Silkscreen",monospace;letter-spacing:.12em;text-transform:uppercase;margin:2rem 0 .5rem;padding-bottom:.4rem;border-bottom:3px solid rgba(95,216,255,.35)}
h3{font-size:1.25rem;margin:1.2rem 0 .2rem;font-weight:400;color:#fff}
p,li{max-width:36rem}p{margin:.6rem 0}ul,ol{padding-left:1.3rem;margin:.6rem 0}li{margin:.35rem 0}
a{color:var(--line)}strong,b{font-weight:400;color:#fff}.dim,small{color:var(--dim)}
.t1{color:#a9c4b4}.t2{color:#7fd1ff}.t3{color:#c9b0ff}.t4{color:#ffa24d}.t5{color:#ffd84d}
.cta{display:inline-block;margin:1.2rem 0;padding:.9rem 1.4rem;background:var(--line);color:var(--navy);font:700 1rem/1 "Silkscreen",monospace;letter-spacing:.18em;text-transform:uppercase;text-decoration:none;box-shadow:0 0 0 3px #050912}
table{border-collapse:collapse;width:100%;max-width:36rem;margin:.8rem 0}th,td{text-align:left;padding:.4rem .6rem .4rem 0;border-bottom:2px solid rgba(95,216,255,.16);vertical-align:top}th{color:var(--dim);font-weight:400}
.plist{list-style:none;padding:0}.plist li{padding:.45rem 0;border-bottom:2px solid rgba(95,216,255,.16);max-width:none}.plist small{display:block}
.ad{margin:1.4rem 0;min-height:100px;text-align:center}.ad span{display:block;font-size:.8rem;color:var(--dim);opacity:.7}
footer{padding-block:2.4rem 3rem;color:var(--dim);font-size:.95rem}footer p{margin:.3rem 0}`;
const NAV = `<a href="/">Play</a><a href="/how-to-play">How to play</a><a href="/prompts">Prompts</a><a href="/about">About</a><a href="/privacy">Privacy</a>`;
const pageAd = ads && ads.slots && ads.slots.page ? `<div class="ad"><span>Advertisement</span><ins class="adsbygoogle" style="display:block" data-ad-client="${esc(ads.client)}" data-ad-slot="${esc(ads.slots.page)}" data-ad-format="auto" data-full-width-responsive="true"></ins><script>(adsbygoogle=window.adsbygoogle||[]).push({});</script></div>` : '';
const page = (path, title, description, html, extraHead = '') => `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<meta name="theme-color" content="#14407a">
<title>${esc(title)}</title>
${seoHead(path, title, description)}${extraHead}
${fontLinks}
<style>${PAGE_CSS}</style>
</head>
<body>
<header class="top"><a class="brand" href="/">${esc(site.name)}</a><nav>${NAV}</nav></header>
<main>
${html}
${pageAd}
<a class="cta" href="/">Play now</a>
</main>
<footer>
<p>${NAV}</p>
<p>${esc(site.name)} is a fan-made party game. It is not affiliated with Krillion or its makers.</p>
<p>Drinking rules are optional and meant for people of legal drinking age. Know your limits, and never drink and drive.</p>
</footer>
</body>
</html>
`;

const faq = [
  ['Is it free?', `Yes. ${site.name} is free to play in your browser. There is nothing to download and no account to make.`],
  ['How many people can play?', 'One to ten on a single phone. Three to six is the sweet spot: enough people to make the puffer dangerous, few enough that your turn comes around quickly.'],
  ['Do we need more than one phone?', 'No. One phone sits in the middle of the table and listens to everybody. Type the names in the order you are sitting and the game works out whose turn it is.'],
  ['Does it work on iPhone?', 'Yes, in Safari. Tap Begin descent, then allow the microphone when Safari asks. It also works in Chrome on Android and on a laptop. If a browser cannot listen for speech, the game switches to typed answers by itself.'],
  ['What if the phone mishears an answer?', 'The host buttons are there for that. Type it lets you enter the answer by hand, Count it accepts a fair answer that is not on the list, and Undo takes back the last answer or the last pop.'],
  ['Do we have to drink?', 'No. Drinking rules are a switch on the setup screen. With Points only, the same game is played for lives and depth, with no drinks involved.'],
  ['How is rarity decided?', 'Every prompt has a list of accepted answers ordered from the ones most people say first down to the ones almost nobody says. The top of the list is Plankton and the last few are One in a drinkrillion. The order is an editorial judgement, not a measurement of what players say.'],
  ['Can I play alone?', 'Yes. With one player the game becomes a survival run: see how many rounds you last and how deep you get.'],
];

const howTo = `<h1>How to play ${esc(site.name)}</h1>
<p>${esc(site.name)} is a trivia party game for a group in the same room. One phone sits in the middle of the table and listens. On your turn you say an answer to the prompt out loud before the puffer pops. A good answer passes the puffer to the next player. The less obvious your answer, the deeper you sink, and depth is what wins bragging rights at the end.</p>

<h2>Set up</h2>
<ol>
<li>Open the game on one phone and put it where everybody can be heard.</li>
<li>Type the players' names in the order you are sitting.</li>
<li>Pick the prompts you want. They come in groups such as Drinks, Food, Screen and music, and Sports. Tap a group's name to turn the whole group on or off.</li>
<li>Choose <strong>Points only</strong> or <strong>Drinking rules</strong>.</li>
<li>Tap <strong>Begin descent</strong> and allow the microphone. The game asks you to say "ready" so it knows it can hear the table.</li>
</ol>

<h2>A round</h2>
<p>Each round shows one prompt, for example <strong>Name a cocktail</strong>, and starts a 30 second fuse. The player whose name fills the screen answers out loud. If the answer is on the list and has not been said yet, the puffer passes to the next player with whatever time was left on the fuse, but never less than 8 seconds. The round keeps going around the table until the fuse runs out on somebody.</p>
<p>When the puffer pops, that player loses a life and a new prompt begins. Lose all your lives and you are out. The last player afloat wins.</p>

<h2>The five tiers</h2>
<p>Every accepted answer belongs to a tier, from the answer everyone thinks of to the one almost nobody says. Each tier sinks you a set depth.</p>
<table>
<tr><th>Tier</th><th>Depth</th><th>What it means</th></tr>
<tr><td><b class="t1">Plankton</b></td><td>100m</td><td>The obvious answer. Paris for a capital city.</td></tr>
<tr><td><b class="t2">Schooler</b></td><td>300m</td><td>Respectable, but plenty of people would say it.</td></tr>
<tr><td><b class="t3">Rare</b></td><td>600m</td><td>A good one. The table nods.</td></tr>
<tr><td><b class="t4">Deep cut</b></td><td>850m</td><td>Wins back a life you lost.</td></tr>
<tr><td><b class="t5">One in a drinkrillion</b></td><td>1,000m</td><td>Almost nobody says it. Earns an extra life.</td></tr>
</table>

<h2>Drinking rules (optional)</h2>
<p>Switch on Drinking rules and the tiers come with drinks attached. Any drink works, water included, and anyone can skip a sip.</p>
<ul>
<li><b class="t1">Plankton</b>: you take a sip for being obvious.</li>
<li><b class="t4">Deep cut</b>: you hand a sip to somebody else.</li>
<li><b class="t5">One in a drinkrillion</b>: everyone else drinks.</li>
<li>Repeat an answer that has been said: sip.</li>
<li>The puffer pops on you: drink 2 and lose a life.</li>
<li>Out of lives: finish your drink.</li>
</ul>
<p class="dim">Drinking rules are meant for people of legal drinking age. Pace yourselves.</p>

<h2>Host buttons</h2>
<ul>
<li><strong>Undo</strong> takes back the last answer or the last pop, and pauses the game on the restored turn.</li>
<li><strong>Type it</strong> stops the fuse while you type an answer the microphone keeps mishearing.</li>
<li><strong>Count it</strong> appears when the game hears something that is not on the list. If the table agrees it is a fair answer, tap it and it counts as a Schooler.</li>
<li><strong>Pause</strong> freezes everything. The game also pauses by itself if the microphone stops or the screen is hidden.</li>
</ul>

<h2>Tips</h2>
<ul>
<li>Say only the answer. The game ignores table talk, but a clean answer is caught fastest.</li>
<li>The obvious answers go first, so the later you are in a round the deeper you have to dig.</li>
<li>If every answer on a list gets said, that is a clean sweep and nobody loses a life.</li>
<li>Shorter fuses (20 seconds) suit small groups. Longer ones (45 seconds) are kinder to big tables.</li>
<li>On iPhone, game sounds can interrupt the microphone, so they start switched off.</li>
</ul>

<h2>Questions</h2>
${faq.map(([q, a]) => `<h3>${esc(q)}</h3>\n<p>${esc(a)}</p>`).join('\n')}`;
const faqLd = `\n<script type="application/ld+json">${JSON.stringify({ '@context': 'https://schema.org', '@type': 'FAQPage', mainEntity: faq.map(([q, a]) => ({ '@type': 'Question', name: q, acceptedAnswer: { '@type': 'Answer', text: a } })) })}</script>`;

const about = `<h1>About ${esc(site.name)}</h1>
<p>${esc(site.name)} is a free browser game for a group of friends and one phone. It listens to the table, works out which answer was said, and passes a ticking pufferfish from player to player until it pops on somebody.</p>

<h2>Why it exists</h2>
<p>Most trivia games reward the answer everybody knows. This one rewards the answer nobody else thought of, and it does it out loud, around a table, with no typing and no passing the phone. It started as something to play with friends on a Friday night and grew from there.</p>

<h2>What is in it</h2>
<ul>
<li><strong>${CATEGORIES.length} prompts</strong> in ${Object.keys(GROUPS).length} groups, from cocktails and fast food chains to cricketers and countries that border China.</li>
<li><strong>${total.toLocaleString('en-US')} accepted answers</strong>, each with the nicknames and spellings people actually say.</li>
<li><strong>Voice play</strong> through your browser's own speech recognition, with typed answers as a fallback.</li>
<li><strong>Two ways to play</strong>: points only, or optional drinking rules.</li>
</ul>
<p>You can browse <a href="/prompts">every prompt</a> or read <a href="/how-to-play">how to play</a>.</p>

<h2>How answers are ranked</h2>
<p>Each prompt has a hand-written list of answers, ordered from the ones most people reach for first down to the ones almost nobody says. The game slices that order into five tiers. The order is a judgement call, so you will sometimes disagree with it. That is half the fun, and it is what the Count it and Undo buttons are for.</p>

<h2>Credit where it is due</h2>
<p>The rare-answers-sink-deeper idea, the ocean theme and the name are a nod to Krillion, a daily trivia game at krillion.io. ${esc(site.name)} is a fan-made party game. It is not affiliated with, endorsed by or connected to Krillion or its makers. If you like this, go play the original.</p>

<h2>Play responsibly</h2>
<p>The drinking rules are optional and are meant for people of legal drinking age where they live. Any drink works, water included. Skip a sip whenever you want, look after your friends, and never drink and drive.</p>${site.contact ? `

<h2>Contact</h2>
<p>Questions, a wrong answer on a list, or a prompt you would like to see: <a href="mailto:${esc(site.contact)}">${esc(site.contact)}</a>.</p>` : ''}`;

const privacy = `<h1>Privacy</h1>
<p class="dim">Last updated ${new Date(stamp).toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric', timeZone: 'America/New_York' })}</p>
<p>${esc(site.name)} is built to need as little about you as possible. There are no accounts, and the game does not have a server that stores what you say or type.</p>

<h2>Your microphone</h2>
<p>When you start a game with voice, your browser asks for permission to use the microphone. Speech is turned into text by your browser's own speech recognition service, which is run by the browser's maker (Apple for Safari, Google for Chrome) under its own privacy policy. ${esc(site.name)} only receives the resulting text inside your browser, uses it to find the answer, and discards it. We do not record, store or transmit audio or transcripts.</p>

<h2>What is saved on your device</h2>
<p>Player names and your settings (prompts, fuse length, lives, sound and play mode) are saved in your browser's local storage so they are there next time. They never leave your device, and clearing your browser data removes them.</p>

<h2>Advertising</h2>
<p>This site may show ads from Google AdSense. Third-party vendors, including Google, use cookies to serve ads based on your prior visits to this and other websites. Google's use of advertising cookies enables it and its partners to serve ads based on your visits to this site and other sites on the Internet.</p>
<ul>
<li>You can opt out of personalised advertising in <a href="https://adssettings.google.com/" rel="noopener">Google Ads Settings</a>.</li>
<li>You can opt out of some other vendors' use of cookies for personalised advertising at <a href="https://www.aboutads.info/choices/" rel="noopener">aboutads.info</a>.</li>
<li>Learn more about <a href="https://policies.google.com/technologies/partner-sites" rel="noopener">how Google uses information from sites that use its services</a>.</li>
</ul>
<p>Visitors in the European Economic Area, the United Kingdom and Switzerland are asked for consent before personalised ads are shown.</p>

<h2>Hosting and fonts</h2>
<p>The site is hosted by Vercel, which, like any web host, processes your IP address and basic request details to deliver pages and keep the service secure. Fonts are loaded from Google Fonts.${site.vercelAnalytics ? ' We use Vercel Web Analytics to count visits. It does not use cookies and does not identify individual visitors.' : ''}</p>

<h2>Children</h2>
<p>${esc(site.name)} is not directed at children under 13, and we do not knowingly collect personal information from them. The optional drinking rules are intended only for people of legal drinking age.</p>

<h2>Changes</h2>
<p>If this policy changes, the new version will be posted on this page with a new date.</p>${site.contact ? `

<h2>Contact</h2>
<p>Privacy questions: <a href="mailto:${esc(site.contact)}">${esc(site.contact)}</a>.</p>` : ''}`;

const prompts = `<h1>All ${CATEGORIES.length} prompts</h1>
<p>Every prompt in ${esc(site.name)}, by group, with how many answers the game accepts and a few of the most common ones. The rare answers are for you to find.</p>
${Object.entries(GROUPS).map(([group, ids]) => `<h2>${esc(group)}</h2>
<ul class="plist">
${ids.map((id) => { const c = CATEGORIES.find((x) => x.id === id); return `<li>${esc(ask(c.prompt))} <small>${c.answers.length} answers. Most common: ${esc(c.answers.slice(0, 3).map((a) => a.name).join(', '))}.</small></li>`; }).join('\n')}
</ul>`).join('\n')}`;

const pages = [
  ['how-to-play', `How to play ${site.name}: rules, tiers and drinking rules`, `The full rules for ${site.name}: how a round works, the five rarity tiers, the optional drinking rules, the host buttons and tips for your first game.`, howTo, faqLd],
  ['prompts', `All ${CATEGORIES.length} ${site.name} prompts`, `Browse every prompt in ${site.name}, from cocktails and fast food chains to cricketers and capital cities, with the most common answers for each.`, prompts, ''],
  ['about', `About ${site.name}`, `What ${site.name} is, what is in it, how answers are ranked, and how it relates to Krillion.`, about, ''],
  ['privacy', `Privacy policy | ${site.name}`, `How ${site.name} handles your microphone, saved settings, advertising cookies and hosting data.`, privacy, ''],
];
for (const [slug, title, description, html, extra] of pages) writeFileSync(`public/${slug}.html`, page(`/${slug}`, title, description, html, extra));

// ---------- files for search engines and ad networks ----------
writeFileSync('public/favicon.svg', ICON);
writeFileSync('public/robots.txt', `User-agent: *\nAllow: /\n\nSitemap: ${site.url}/sitemap.xml\n`);
writeFileSync('public/sitemap.xml', `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${['', ...pages.map((p) => `/${p[0]}`)].map((p) => `  <url><loc>${site.url}${p || '/'}</loc><lastmod>${stamp.slice(0, 10)}</lastmod></url>`).join('\n')}
</urlset>
`);
if (site.indexNowKey) writeFileSync(`public/${site.indexNowKey}.txt`, site.indexNowKey); // lets Bing and friends be told about new pages
if (ads) writeFileSync('public/ads.txt', `google.com, ${ads.client.replace(/^ca-/, '')}, DIRECT, f08c47fec0942fa0\n`);
writeFileSync('public/404.html', page('/404', `Page not found | ${site.name}`, 'That page sank without a trace.', '<h1>Lost at sea</h1>\n<p>That page sank without a trace. The game is still afloat.</p>'));
for (const f of ['og.png', 'icon.png']) if (existsSync(`assets/${f}`)) copyFileSync(`assets/${f}`, `public/${f}`);

const kb = (s) => `${(s.length / 1024).toFixed(0)} KB`;
console.log(`built docs/index.html (${kb(privateJs)} of script, private) and public/ (game + ${pages.length} pages${ads ? ', ads on' : ', ads off until site.config.json has a client id'})`);
