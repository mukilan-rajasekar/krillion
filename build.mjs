// Bundles everything into single self-contained pages:
//   docs/index.html    – the full page, served by GitHub Pages from the /docs folder
//   dist/artifact.html – the same game as a page fragment for a Claude artifact preview
import { build } from 'esbuild';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';

const out = await build({ entryPoints: ['src/app.js'], bundle: true, format: 'iife', target: ['safari15', 'chrome100'], minify: true, write: false, legalComments: 'none', define: { BUILD: JSON.stringify(new Date().toISOString().slice(0, 16).replace('T', ' ') + ' UTC') } });
const js = out.outputFiles[0].text.replace(/<\/script/gi, '<\\/script');
const css = readFileSync('src/styles.css', 'utf8');
const body = readFileSync('src/page.html', 'utf8');

const FONTS = 'https://fonts.googleapis.com/css2?family=Jersey+15&family=Silkscreen:wght@400;700&display=swap';
const TITLE = 'Krillion: Drinking Edition';
const RESET = ':root{padding-top:env(safe-area-inset-top,0px);padding-bottom:env(safe-area-inset-bottom,0px)}body{margin:0}[hidden]{display:none!important}';

const full = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<meta name="theme-color" content="#5aa9e6">
<meta name="description" content="A fan-made drinking-game take on Krillion. One phone, everyone answers out loud, rare answers sink deeper.">
<title>${TITLE}</title>
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="${FONTS}">
<style>${RESET}
${css}</style>
</head>
<body>
${body}
<script>${js}</script>
</body>
</html>
`;

const fragment = `<title>${TITLE}</title>
<meta name="claude:viewport-fit-sides" content="cover">
<link rel="stylesheet" href="${FONTS}">
<style>
${css}</style>
${body}
<script>${js}</script>
`;

mkdirSync('dist', { recursive: true });
mkdirSync('docs', { recursive: true });
writeFileSync('docs/index.html', full);
writeFileSync('docs/.nojekyll', '');
writeFileSync('dist/artifact.html', fragment);
console.log(`built docs/index.html (${(full.length / 1024).toFixed(0)} KB) and dist/artifact.html`);
