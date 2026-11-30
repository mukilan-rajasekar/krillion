// The puffer, as pixels. One character per pixel, facing right.
export const PUFFER_ROWS = [
  '....S...S...S...',
  '.....YYYYYYY....',
  '.S.YYYYOYYYYY.S.',
  '...YYOYYYYYYYY..',
  'O.YYYYYYYOYWKY..',
  'OOYYYYYYYYYWKYY.',
  'OOYYOYYYYYYYYYPP',
  'O.YYYYWWWWWWYYPP',
  '...YWWWWWWWWWY..',
  '.S.WWWWWWWWWW.S.',
  '.....WWWWWWW....',
  '....S...S...S...',
];
export const PUFFER_INK = { Y: '#f6c945', O: '#d98a1e', W: '#fff1c2', K: '#0a1428', S: '#ffffff', P: '#ff8fa3' };
export const PUFFER = `<svg viewBox="0 0 16 12" shape-rendering="crispEdges" aria-hidden="true">${PUFFER_ROWS.map((row, y) => [...row].map((c, x) => (PUFFER_INK[c] ? `<rect x="${x}" y="${y}" width="1" height="1" fill="${PUFFER_INK[c]}"/>` : '')).join('')).join('')}</svg>`;
