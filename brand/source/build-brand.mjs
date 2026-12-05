// Pilot brand asset generator — rebuilds every file in brand/logo and brand/icons.
//
//   cd brand/source && npm install && node build-brand.mjs
//
// Why generate instead of hand-drawing in a design tool? The wordmarks are
// the Unbounded / Alexandria glyph outlines converted to paths, so the SVGs
// render identically everywhere without the fonts installed, and a colour or
// spacing tweak is a one-line change followed by a re-run.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import opentype from 'opentype.js';
import sharp from 'sharp';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.resolve(HERE, '..');
fs.mkdirSync(path.join(OUT, 'logo'), { recursive: true });
fs.mkdirSync(path.join(OUT, 'icons'), { recursive: true });

// Fonts (SIL Open Font License) are fetched from Google Fonts on first run
// into source/fonts/ (git-ignored). Without a browser User-Agent the CSS API
// answers with static .ttf files, which is what opentype.js needs.
const FONTS = { 'Unbounded-800': 'Unbounded:wght@800', 'Alexandria-800': 'Alexandria:wght@800' };
fs.mkdirSync(path.join(HERE, 'fonts'), { recursive: true });
for (const [file, spec] of Object.entries(FONTS)) {
  const dest = path.join(HERE, 'fonts', `${file}.ttf`);
  if (fs.existsSync(dest)) continue;
  const css = await (await fetch(`https://fonts.googleapis.com/css2?family=${spec}`)).text();
  const url = css.match(/https:[^)]+\.ttf/)?.[0];
  if (!url) throw new Error(`no .ttf found for ${spec}`);
  fs.writeFileSync(dest, Buffer.from(await (await fetch(url)).arrayBuffer()));
}
const F = n => opentype.loadSync(path.join(HERE, 'fonts', `${n}.ttf`));

// Lime + black carry the brand. Pink is an accent for the UI only, so it
// never appears in the logo itself.
const C = { lime: '#C9EF35', black: '#111111', pink: '#FF2E93', white: '#FFFFFF' };

// ── The mark: a navigation arrow ────────────────────────────────────────────
// One solid shape on a 512 grid: the pointer a pilot follows. The same-colour
// round stroke softens the corners so it still reads at 16 px.
const ARROW = 'M376 136 L136 240 L240 272 L272 376 Z';
const arrow = (fill) =>
  `<path d="${ARROW}" fill="${fill}" stroke="${fill}" stroke-width="44" stroke-linejoin="round"/>`;
const tile = (inner, bg = C.black) => `<rect width="512" height="512" rx="116" fill="${bg}"/>${inner}`;
const svg = (w, h, body) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${body}</svg>\n`;

// ── Text → outlined paths (so the SVGs never depend on installed fonts) ─────
function outline(font, text, size, opts = {}) {
  const p = font.getPath(text, 0, 0, size, opts);
  return { d: p.toPathData(2), bb: p.getBoundingBox() };
}
const en = outline(F('Unbounded-800'), 'pilot', 200, { letterSpacing: -0.02 });
const ar = outline(F('Alexandria-800'), 'بيلوت', 230);

function wordmarkSvg(word, color) {
  const pad = 8, { bb, d } = word;
  const w = Math.ceil(bb.x2 - bb.x1 + pad * 2), h = Math.ceil(bb.y2 - bb.y1 + pad * 2);
  return svg(w, h, `<path transform="translate(${(pad - bb.x1).toFixed(2)} ${(pad - bb.y1).toFixed(2)})" d="${d}" fill="${color}"/>`);
}

// ── Horizontal lockup: tile + "pilot" + «بيلوت» right-aligned under it ──────
function lockupSvg({ bg, word, tileBg = C.black, mark = C.lime }) {
  const H = 512, gap = 64, enS = 1.25, arS = 0.7;
  const enW = (en.bb.x2 - en.bb.x1) * enS;
  const textX = 512 + gap;
  const W = Math.ceil(textX + enW + 40);
  const enG = `<path transform="translate(${(textX - en.bb.x1 * enS).toFixed(2)} 230) scale(${enS})" d="${en.d}" fill="${word}"/>`;
  const arG = `<path transform="translate(${(textX + enW - ar.bb.x2 * arS).toFixed(2)} 430) scale(${arS})" d="${ar.d}" fill="${word}"/>`;
  const bgRect = bg ? `<rect width="${W}" height="${H}" fill="${bg}"/>` : '';
  return svg(W, H, `${bgRect}${tile(arrow(mark), tileBg)}${enG}${arG}`);
}

const files = {
  'pilot-mark.svg'          : svg(512, 512, tile(arrow(C.lime))),
  // Without the tile: lime arrow on dark surfaces, black arrow on lime or white.
  'pilot-mark-flat.svg'     : svg(512, 512, arrow(C.lime)),
  'pilot-mark-flat-dark.svg': svg(512, 512, arrow(C.black)),
  'pilot-wordmark-en.svg'      : wordmarkSvg(en, C.lime),
  'pilot-wordmark-en-dark.svg' : wordmarkSvg(en, C.black),
  'pilot-wordmark-ar.svg'      : wordmarkSvg(ar, C.lime),
  'pilot-wordmark-ar-dark.svg' : wordmarkSvg(ar, C.black),
  'pilot-lockup-dark.svg'   : lockupSvg({ bg: C.black, word: C.lime }),
  'pilot-lockup-lime.svg'   : lockupSvg({ bg: C.lime, word: C.black }),
  'pilot-lockup-light.svg'  : lockupSvg({ bg: C.white, word: C.black }),
};
for (const [name, body] of Object.entries(files)) fs.writeFileSync(path.join(OUT, 'logo', name), body);

for (const n of [16, 32, 48, 128, 256, 512, 1024]) {
  await sharp(Buffer.from(files['pilot-mark.svg']), { density: Math.max(72, (72 * n) / 512 * 4) })
    .resize(n, n).png().toFile(path.join(OUT, 'icons', `icon${n}.png`));
}
for (const name of ['pilot-lockup-dark', 'pilot-lockup-lime', 'pilot-lockup-light']) {
  await sharp(Buffer.from(files[`${name}.svg`]), { density: 144 }).png().toFile(path.join(OUT, 'logo', `${name}.png`));
}
console.log('wrote', Object.keys(files).length, 'svgs + icons to', OUT);
