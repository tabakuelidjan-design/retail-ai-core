// HABB ad studio (MVP): a real product photograph + an approved French copy brief -> publishable PNG slides (Instagram / TikTok photo carousel).
//   node scripts/habb-ad-studio.mjs --brief <brief.json> --out <dir>          builds the next version folder v1, v2... (never overwrites)
//   node scripts/habb-ad-studio.mjs --approve <version-dir>                    marks a version as approved by the owner (writes APPROVED.txt)
// No provider, no network, no cost. The real product pixels are cut out locally and placed UNCHANGED (no relight, no regeneration); the background is a flat brand-token plate;
// text is drawn from real font outlines (Playfair Display / Montserrat). A slide is refused, not adjusted, when a gate fails (matte, placement, artifacts, contrast, glyphs, text fit).
import { createHash } from 'node:crypto';
import {
  existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync,
} from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { createRealFont } from '../src/creative-intelligence/production-typography.js';
import { createResvgRasterizer, pngDimensions, rasterizeToPixels } from '../src/creative-intelligence/production-render.js';
import { integrateProduct, pngOf, segmentProduct } from '../src/creative-integration/index.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const sha = (b) => createHash('sha256').update(b).digest('hex');
const FORMATS = { FEED_4_5: [1080, 1350], STORY_9_16: [1080, 1920], SQUARE: [1080, 1080] };
const PALETTES = {
  CREME: { wall: '#fbf8f3', floor: '#efe9e1', ink: '#0f2a52', accent: '#c0392b' },
  NAVY: { wall: '#0f2a52', floor: '#183247', ink: '#fbf8f3', accent: '#e8a58f' },
};
const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const lum = (h) => { const [r, g, b] = hex(h).map((v) => { const c = v / 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
const contrast = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');

function loadFont(file, variations) {
  const bytes = readFileSync(path.join(ROOT, 'resources/fonts/habb-benchmark', file));
  return createRealFont({ font_ref: `habb-${file.split("[")[0].toLowerCase()}-w${variations.wght}`, bytes, metadata: { family: file, content_hash: sha(bytes) }, variations });
}
const FONTS = { serif: loadFont('PlayfairDisplay[wght].ttf', { wght: 600 }), sans: loadFont('Montserrat[wght].ttf', { wght: 500 }), sansBold: loadFont('Montserrat[wght].ttf', { wght: 600 }) };

/** Fit text (largest size down to min that gives <= maxLines inside maxWidth); returns svg group, bounds and the glyph check. Refuses on a missing glyph or if nothing fits. */
function drawText({ font, text, color, anchor, x, y, maxWidth, size, minSize, maxLines, tracking = 0, lineHeight = 1.18 }) {
  const miss = font.engine.missingChars(text);
  if (miss.length) throw new Error(`MISSING_GLYPH ${JSON.stringify(miss)} in "${text}"`);
  for (let s = size; s >= minSize; s -= 2) {
    const lay = font.engine.layout(text, { fontSize: s, tracking, maxWidth });
    if (lay.lines.length > maxLines || lay.too_wide.length) continue;
    const scale = s / font.units_per_em; const uses = [];
    lay.lines.forEach((line, i) => {
      const ox = anchor === 'middle' ? x - line.width / 2 : x; const base = y + s * 0.8 + i * s * lineHeight;
      for (const run of line.runs) for (const g of run.glyphs) {
        const d = font.engine.glyphPath(g.gid); if (!d) continue;
        uses.push(`<path d="${d}" transform="translate(${(ox + run.x + g.x + g.ox).toFixed(2)} ${(base - g.y).toFixed(2)}) scale(${scale.toFixed(6)} ${(-scale).toFixed(6)})"/>`);
      }
    });
    return { svg: `<g fill="${color}" role="img" aria-label="${esc(text)}">${uses.join('')}</g>`, height: s * lineHeight * lay.lines.length, size: s, lines: lay.lines.map((l) => l.text) };
  }
  throw new Error(`TEXT_DOES_NOT_FIT "${text}" (min size ${minSize}, ${maxLines} lines, width ${maxWidth})`);
}

function flatPlate(w, h, horizon, p) {
  const px = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y += 1) { const c = hex(y < horizon ? p.wall : p.floor); for (let x = 0; x < w; x += 1) { const i = (y * w + x) * 4; px[i] = c[0]; px[i + 1] = c[1]; px[i + 2] = c[2]; px[i + 3] = 255; } }
  return { width: w, height: h, pixels: px };
}

const productCache = new Map();
function loadProduct(file) {
  if (productCache.has(file)) return productCache.get(file);
  const bytes = readFileSync(file); const d = pngDimensions(bytes); const k = Math.min(1, 1400 / Math.max(d.width, d.height));
  const w = Math.round(d.width * k); const h = Math.round(d.height * k);
  const rgba = rasterizeToPixels(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><rect width="${w}" height="${h}" fill="#ffffff"/><image width="${w}" height="${h}" preserveAspectRatio="none" href="data:image/png;base64,${bytes.toString('base64')}"/></svg>`);
  const seg = segmentProduct({ rgba });
  const entry = { rgba, seg, source_sha256: sha(bytes) }; productCache.set(file, entry); return entry;
}

function buildSlide(slide, brief, [W, H]) {
  const p = PALETTES[slide.palette ?? brief.palette ?? 'CREME']; const margin = 90; const innerW = W - 2 * margin;
  const report = { type: slide.type, checks: [] };
  const check = (name, ok, detail) => { report.checks.push({ name, ok, detail }); if (!ok) throw new Error(`${name}: ${detail}`); };
  const horizon = Math.round(H * (slide.type === 'HERO' ? 0.6 : 2));
  let plate = flatPlate(W, H, horizon, p); let body = '';
  if (slide.type === 'HERO') {
    const prod = loadProduct(path.resolve(brief.product.image));
    check('SEGMENTATION', prod.seg.accepted === true, prod.seg.failure_reason ?? `confidence ${prod.seg.confidence}`);
    const contactY = Math.round(H * 0.7); const targetH = Math.round(H * (slide.product_height_share ?? 0.42));
    const scale = targetH / (prod.seg.bounds.y1 - prod.seg.bounds.y0 + 1);
    const scene = {
      plate, horizon_y: horizon, support: { kind: 'HORIZONTAL_PLANE', polygon: [[0, horizon + 10], [W, horizon + 10], [W, H], [0, H]] }, light: { angle_deg: 120, elevation_deg: 40, softness: 0.6 },
    };
    const r = integrateProduct({ source: prod.rgba, segmentation: prod.seg, scene, placement: { x: W / 2, y: contactY, scale }, shadow_kind: 'SOFT', grade: null });
    // The photo-realism colour/texture match (COLOR_*) compares the product with a photographed plate; a flat brand-token plate has no texture to match, so ONLY that family is waived (and recorded). Shadow, matte, placement and artifact gates stay blocking.
    const waived = r.state === 'INTEGRATION_ARTIFACT' && r.composite && r.reasons.length > 0 && r.reasons.every((x) => x.startsWith('COLOR_'));
    check('PRODUCT_INTEGRATION', r.state === 'READY_FOR_COMPOSITE' || waived, `${r.state} ${r.reasons.join(',')}`);
    if (waived) report.waived_gates = [...r.reasons];
    const outPng = r.png ?? pngOf(r.composite); const hashes = r.hashes ?? { composite: sha(outPng) };
    report.product = { source_sha256: prod.source_sha256, product_pixels: 'UNCHANGED (no relight, no regeneration)', hashes, scale };
    const b64 = Buffer.from(outPng).toString('base64');
    body += `<image width="${W}" height="${H}" href="data:image/png;base64,${b64}"/>`;
  } else {
    body += `<rect width="${W}" height="${H}" fill="${p.wall}"/>`;
  }
  const texts = []; report.text = [];
  const put = (id, spec, bg, min) => {
    const t = drawText({ ...spec, anchor: 'middle', x: W / 2, maxWidth: innerW });
    const c = contrast(spec.color, bg); check(`CONTRAST_${id}`, c >= min, `${c.toFixed(2)}:1 (min ${min})`);
    texts.push(t.svg); report.text.push({ id, lines: t.lines, size: t.size, contrast: Number(c.toFixed(2)) }); return t;
  };
  if (slide.type === 'HERO') {
    put('HEADLINE', { font: FONTS.serif, text: slide.headline, color: p.ink, y: 110, size: 84, minSize: 56, maxLines: 2, lineHeight: 1.12 }, p.wall, 4.5);
    let y = Math.round(H * 0.7) + 70;
    if (slide.subline) { const t = put('SUBLINE', { font: FONTS.sans, text: slide.subline, color: p.ink, y, size: 38, minSize: 30, maxLines: 2 }, p.floor, 4.5); y += t.height + 24; }
    if (slide.price) put('PRICE', { font: FONTS.sansBold, text: slide.price, color: p.accent, y, size: 64, minSize: 44, maxLines: 1, tracking: 0.02 }, p.floor, 3);
  } else {
    put('HEADLINE', { font: FONTS.serif, text: slide.headline, color: p.ink, y: Math.round(H * 0.3), size: 92, minSize: 60, maxLines: 4, lineHeight: 1.14 }, p.wall, 4.5);
    if (slide.subline) put('SUBLINE', { font: FONTS.sans, text: slide.subline, color: p.ink, y: Math.round(H * 0.62), size: 42, minSize: 30, maxLines: 4 }, p.wall, 4.5);
  }
  if (brief.footer) put('FOOTER', { font: FONTS.sans, text: brief.footer, color: p.ink, y: H - 110, size: 28, minSize: 22, maxLines: 1, tracking: 0.04 }, slide.type === 'HERO' ? p.floor : p.wall, 4.5);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">${body}${texts.join('')}</svg>`;
  const png = createResvgRasterizer()(svg, { width: W, height: H });
  return { png, report };
}

const args = process.argv.slice(2); const flag = (n) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : null; };
if (flag('--approve')) {
  const dir = path.resolve(flag('--approve')); if (!existsSync(path.join(dir, 'manifest.json'))) throw new Error('not a version folder');
  writeFileSync(path.join(dir, 'APPROVED.txt'), `Approved by the owner on ${new Date().toISOString()}\n`); console.log('APPROVED', dir);
} else {
  const brief = JSON.parse(readFileSync(path.resolve(flag('--brief')), 'utf8')); const out = path.resolve(flag('--out'));
  mkdirSync(out, { recursive: true });
  const n = readdirSync(out).filter((d) => /^v\d+$/.test(d)).length + 1; const dir = path.join(out, `v${n}`); mkdirSync(dir);
  const fmts = brief.formats ?? ['FEED_4_5']; const manifest = { version: n, created: new Date().toISOString(), brief, slides: [], status: 'PENDING_OWNER_REVIEW' };
  let failed = false;
  for (const f of fmts) {
    brief.slides.forEach((s, i) => {
      const name = `${String(i + 1).padStart(2, '0')}-${f.toLowerCase()}.png`;
      try {
        const { png, report } = buildSlide(s, brief, FORMATS[f]); writeFileSync(path.join(dir, name), png);
        manifest.slides.push({ file: name, format: f, sha256: sha(png), ...report }); console.log('OK     ', name);
      } catch (e) { failed = true; manifest.slides.push({ file: name, format: f, refused: e.message }); console.log('REFUSED', name, '-', e.message); }
    });
  }
  writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify(manifest, null, 2)); console.log('->', dir);
  process.exitCode = failed ? 1 : 0;
}
