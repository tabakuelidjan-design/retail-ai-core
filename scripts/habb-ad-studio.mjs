// HABB ad studio (MVP): a real product photograph + an approved French copy brief -> publishable PNG slides (Instagram / TikTok photo carousel).
//   node scripts/habb-ad-studio.mjs --brief <brief.json> --out <dir>          builds the next version folder v1, v2... (never overwrites)
//   node scripts/habb-ad-studio.mjs --approve <version-dir>                    marks a version as approved by the owner (writes APPROVED.txt)
// No provider, no network, no cost. The real product pixels are cut out locally and placed UNCHANGED (no relight, no regeneration); the background is a flat brand-token plate;
// text is drawn from real font outlines (Playfair Display / Montserrat). A slide is refused, not adjusted, when a gate fails (matte, placement, artifacts, contrast, glyphs, text fit).
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import {
  existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync,
} from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { createRealFont } from '../src/creative-intelligence/production-typography.js';
import { createResvgRasterizer, pngDimensions, rasterizeToPixels } from '../src/creative-intelligence/production-render.js';
import {
  hasMeaningfulAlpha, integrateProduct, pngOf, segmentNativeAlpha, segmentProduct,
} from '../src/creative-integration/index.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const sha = (b) => createHash('sha256').update(b).digest('hex');
const FORMATS = { FEED_4_5: [1080, 1350], STORY_9_16: [1080, 1920], SQUARE: [1080, 1080] };
const PALETTES = {
  BLANC: { wall: '#ffffff', floor: '#e9edf2', ink: '#0f2a52', accent: '#c0392b' },
  CREME: { wall: '#fbf8f3', floor: '#efe9e1', ink: '#0f2a52', accent: '#c0392b' },
  NAVY: { wall: '#0f2a52', floor: '#183247', ink: '#ffffff', accent: '#c56e54' },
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

const PREP = path.join(path.dirname(fileURLToPath(import.meta.url)), 'habb_prep.py');
const py = (...a) => {
  const r = spawnSync('python', [PREP, ...a], { encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`IMAGE_HELPER_FAILED ${a[0]}: ${(r.stderr || '').trim().split('\n').pop()}`);
  return r.stdout;
};
const tmp = mkdtempSync(path.join(tmpdir(), 'habb-ad-'));
let tmpN = 0;
/** Any readable format (PNG/JPG/WebP/AVIF...) -> lossless PNG bytes (alpha kept, nothing resampled). */
function toPng(file) { const out = path.join(tmp, `in${tmpN++}.png`); py('convert', file, out); return readFileSync(out); }

const productCache = new Map();
/** The product as RGBA at <= 1400 px plus its segmentation: NATIVE_ALPHA when the file has a real alpha (validated, never repainted), else the local plain-ground segmenter. */
function loadProduct(file) {
  if (productCache.has(file)) return productCache.get(file);
  const bytes = toPng(file); const d = pngDimensions(bytes); const k = Math.min(1, 1400 / Math.max(d.width, d.height));
  const w = Math.round(d.width * k); const h = Math.round(d.height * k);
  const svg = (bg) => `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${bg ? `<rect width="${w}" height="${h}" fill="#ffffff"/>` : ''}<image width="${w}" height="${h}" preserveAspectRatio="none" href="data:image/png;base64,${bytes.toString('base64')}"/></svg>`;
  const withAlpha = rasterizeToPixels(svg(false));
  const native = hasMeaningfulAlpha(withAlpha);
  const rgba = native ? withAlpha : rasterizeToPixels(svg(true));
  const seg = native ? segmentNativeAlpha(rgba) : segmentProduct({ rgba });
  const entry = { rgba, seg, native, source_sha256: sha(readFileSync(file)) }; productCache.set(file, entry); return entry;
}

/** Campaign layouts that go beyond "photo + title + price": EDITORIAL (large product, left-aligned magazine typography) and CARD (navy poster: huge word behind a rounded photo card, price pill, invitation).
 *  Both use a WHOLE studio photo (flat ground): the product is only scaled uniformly; the photo is never cut out, relit or repainted. */
function buildCampaign(slide, brief, [W, H]) {
  const p = { ...PALETTES[slide.palette ?? brief.palette ?? 'NAVY'] }; const report = { type: slide.type, checks: [] }; const texts = []; report.text = [];
  const check = (name, ok, detail) => { report.checks.push({ name, ok, detail }); if (!ok) throw new Error(`${name}: ${detail}`); };
  const photoFile = path.resolve((slide.product ?? brief.product).image); const png = toPng(photoFile); const info = JSON.parse(py('bbox', photoFile));
  check('GROUND_UNIFORM', info.ring_std <= 2.5 && info.ring_range <= 8, `ground ${info.ground.join(',')} std ${info.ring_std.toFixed(2)} range ${info.ring_range.toFixed(0)}`);
  const [bx0, by0, bx1, by1] = info.bbox; const bh = by1 - by0 + 1; const ground = `#${info.ground.map((v) => v.toString(16).padStart(2, '0')).join('')}`;
  const b64 = png.toString('base64'); let body; let region; let photoRect;
  const text = (id, spec, bg, min, tx = 0, ty = 0) => {
    const t = drawText({ ...spec }); const c = contrast(spec.color, bg); check(`CONTRAST_${id}`, c >= min, `${c.toFixed(2)}:1 (min ${min})`);
    texts.push(tx || ty ? `<g transform="translate(${tx} ${ty})">${t.svg}</g>` : t.svg); report.text.push({ id, lines: t.lines, size: t.size, contrast: Number(c.toFixed(2)) }); return t;
  };
  if (slide.type === 'EDITORIAL') {
    const s0 = (H * slide.product_height_share) / bh; const cx = W * slide.product_cx; const contactY = Math.round(H * slide.contact); const x = Math.round(cx - ((bx0 + bx1) / 2) * s0); const y = Math.round(contactY - (by1 + 1) * s0);
    const pw = Math.round(info.width * s0); const ph = Math.round(info.height * s0);
    check('PRODUCT_INSIDE_CANVAS', x + bx0 * s0 >= 20 && x + bx1 * s0 <= W - 20 && y + by0 * s0 >= 20, `product spans ${Math.round(x + bx0 * s0)}..${Math.round(x + bx1 * s0)} x, top ${Math.round(y + by0 * s0)}`);
    photoRect = { x, y, w: pw, h: ph }; region = [Math.round(x + bx0 * s0) + 4, Math.round(y + by0 * s0) + 4, Math.round((bx1 - bx0) * s0) - 8, Math.round((by1 - by0) * s0) - 8];
    p.wall = ground; p.floor = ground; body = `<rect width="${W}" height="${H}" fill="${ground}"/><image x="${x}" y="${y}" width="${pw}" height="${ph}" preserveAspectRatio="none" href="data:image/png;base64,${b64}"/>`;
    const L = 90; const colW = Math.round(x + bx0 * s0 - L - 40); const left = { anchor: 'start', x: L, maxWidth: colW };
    text('LABEL', { ...left, font: FONTS.sans, text: slide.label, color: p.ink, y: 170, size: 24, minSize: 20, maxLines: 1, tracking: 0.16 }, ground, 4.5);
    const big = text('WORD', { ...left, font: FONTS.serif, text: slide.word, color: p.ink, y: 215, size: 230, minSize: 120, maxLines: 1, lineHeight: 1 }, ground, 4.5);
    const ry = 215 + big.height + 24; texts.push(`<rect x="${L}" y="${ry}" width="84" height="4" fill="${p.accent}"/>`);
    const sub = text('SUBLINE', { ...left, font: FONTS.sans, text: slide.subline, color: p.ink, y: ry + 36, size: 36, minSize: 28, maxLines: 3 }, ground, 4.5);
    text('PRICE', { ...left, font: FONTS.sansBold, text: slide.price, color: p.accent, y: ry + 36 + sub.height + 30, size: 76, minSize: 52, maxLines: 1, tracking: 0.01 }, ground, 3);
    text('FOOTER', { ...left, font: FONTS.sans, text: brief.footer, color: p.ink, y: H - 110, size: 24, minSize: 20, maxLines: 2, tracking: 0.04 }, ground, 4.5);
  } else {
    // CARD: navy poster
    const navy = PALETTES.NAVY; const cardW = slide.card_w; const cardH = slide.card_h; const cardX = Math.round((W - cardW) / 2); const cardY = slide.card_y; const rad = 36;
    const ch = bh / slide.product_in_card; const cw = ch * cardW / cardH; const cxs = (bx0 + bx1) / 2; const cys = (by0 + by1) / 2;
    const sc = cardH / ch; const x = Math.round(cardX - (cxs - cw / 2) * sc); const y = Math.round(cardY - (cys - ch / 2) * sc); const pw = Math.round(info.width * sc); const ph = Math.round(info.height * sc);
    check('CROP_INSIDE_PHOTO', cxs - cw / 2 >= 0 && cxs + cw / 2 <= info.width && cys - ch / 2 >= 0 && cys + ch / 2 <= info.height, `crop ${Math.round(cw)}x${Math.round(ch)} around the product in ${info.width}x${info.height}`);
    check('WHOLE_PRODUCT_IN_CARD', bx0 >= cxs - cw / 2 && bx1 <= cxs + cw / 2 && by0 >= cys - ch / 2 && by1 <= cys + ch / 2, 'the product is never cropped');
    photoRect = { x, y, w: pw, h: ph }; region = [Math.round(x + bx0 * sc) + 4, Math.round(y + by0 * sc) + 4, Math.round((bx1 - bx0) * sc) - 8, Math.round((by1 - by0) * sc) - 8];
    body = `<rect width="${W}" height="${H}" fill="${navy.wall}"/>`;
    const word = drawText({ font: FONTS.serif, text: slide.word, color: navy.ink, anchor: 'middle', x: W / 2, y: slide.word_y, maxWidth: W - 60, size: slide.word_size, minSize: 200, maxLines: 1, lineHeight: 1 });
    const cw0 = contrast(navy.ink, navy.wall); check('CONTRAST_WORD', cw0 >= 4.5, cw0.toFixed(2)); report.text.push({ id: 'WORD', lines: word.lines, size: word.size, contrast: Number(cw0.toFixed(2)) });
    body += word.svg;
    body += `<clipPath id="card"><rect x="${cardX}" y="${cardY}" width="${cardW}" height="${cardH}" rx="${rad}"/></clipPath><g clip-path="url(#card)"><rect x="${cardX}" y="${cardY}" width="${cardW}" height="${cardH}" fill="${ground}"/><image x="${x}" y="${y}" width="${pw}" height="${ph}" preserveAspectRatio="none" href="data:image/png;base64,${b64}"/></g>`;
    // price pill overlapping the card's lower-right corner (over the photo ground, never over the product)
    const pillW = 300; const pillH = 104; const pillX = cardX + cardW - pillW + 30; const pillY = cardY + cardH - pillH / 2 - 10;
    check('PILL_CLEAR_OF_PRODUCT', pillX > x + bx1 * sc + 8 || pillY > y + by1 * sc + 8, 'the price pill does not cover the product');
    texts.push(`<rect x="${pillX}" y="${pillY}" width="${pillW}" height="${pillH}" rx="${pillH / 2}" fill="${navy.accent}"/>`);
    text('PRICE', { font: FONTS.sansBold, text: slide.price, color: '#ffffff', anchor: 'middle', x: pillX + pillW / 2, y: pillY + 20, maxWidth: pillW - 40, size: 60, minSize: 40, maxLines: 1 }, navy.accent, 3);
    text('INVITATION', { font: FONTS.serif, text: slide.invitation, color: navy.ink, anchor: 'middle', x: W / 2, y: cardY + cardH + 80, maxWidth: W - 160, size: 52, minSize: 36, maxLines: 2, lineHeight: 1.12 }, navy.wall, 4.5);
    text('FOOTER', { font: FONTS.sans, text: brief.footer, color: navy.ink, anchor: 'middle', x: W / 2, y: H - 70, maxWidth: W - 160, size: 26, minSize: 20, maxLines: 1, tracking: 0.04 }, navy.wall, 4.5);
  }
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">${body}${texts.join('')}</svg>`;
  const out = createResvgRasterizer()(svg, { width: W, height: H }); const f = path.join(tmp, `final${tmpN++}.png`); writeFileSync(f, out);
  const d = JSON.parse(py('diff2', photoFile, f, String(photoRect.x), String(photoRect.y), String(photoRect.w), String(photoRect.h), ...region.map(String)));
  check('PHOTO_PIXEL_FIDELITY', d.mean_abs_diff <= 2.5 && d.p99_abs_diff <= 24, `mean ${d.mean_abs_diff.toFixed(2)} p99 ${d.p99_abs_diff.toFixed(1)} on the product region vs the source resized`);
  report.fidelity = d; report.product = { source_sha256: sha(readFileSync(photoFile)), product_pixels: 'WHOLE PHOTO, uniform scale only (no cut-out, no relight, never cropped through the product)' };
  return { png: out, report };
}

function buildSlide(slide, brief, [W, H]) {
  if (slide.type === 'EDITORIAL' || slide.type === 'CARD') return buildCampaign(slide, brief, [W, H]);
  const p = { ...PALETTES[slide.palette ?? brief.palette ?? 'NAVY'] }; const margin = 90; const innerW = W - 2 * margin;
  const report = { type: slide.type, checks: [] };
  const check = (name, ok, detail) => { report.checks.push({ name, ok, detail }); if (!ok) throw new Error(`${name}: ${detail}`); };
  const horizon = Math.round(H * (slide.type === 'HERO' ? 0.6 : 2));
  let plate = flatPlate(W, H, horizon, p); let body = ''; let photo = null;
  if (slide.type === 'HERO') {
    const prod = loadProduct(path.resolve((slide.product ?? brief.product).image));
    const why = prod.seg.native ? prod.seg.native.findings.filter((f) => !f.ok).map((f) => f.code).join(',') : '';
    check('SEGMENTATION', prod.seg.accepted === true, `${prod.seg.failure_reason ?? 'ok'} ${why} [${prod.seg.source?.kind ?? 'LOCAL'}] - use type PHOTO to publish the full photograph without cut-out`);
    report.cutout_source = prod.seg.source?.kind ?? 'LOCAL_PLAIN_GROUND';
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
    report.product = { cutout_source: report.cutout_source, source_sha256: prod.source_sha256, product_pixels: 'UNCHANGED (no relight, no regeneration)', hashes, scale };
    const b64 = Buffer.from(outPng).toString('base64');
    body += `<image width="${W}" height="${H}" href="data:image/png;base64,${b64}"/>`;
  } else if (slide.type === 'PHOTO' && slide.fit !== 'BLEND') {
    // FULL PHOTOGRAPH, NO CUT-OUT: the whole photo is only scaled uniformly (no crop, no filter, no relight) and framed by flat brand-colour panels that carry the text.
    const photoFile = path.resolve((slide.product ?? brief.product).image); const png = toPng(photoFile); const dm = pngDimensions(png);
    const pw = W; const ph = Math.round(W * dm.height / dm.width); const free = H - ph;
    check('PHOTO_FITS', free >= (slide.align === 'BOTTOM' ? 250 : 420), `canvas ${W}x${H} leaves ${free}px for text around a ${pw}x${ph} photo`);
    photo = { y: slide.align === 'BOTTOM' ? (H > 1500 ? Math.round(free * 0.3) : 0) : Math.round(free * 0.5), w: pw, h: ph, file: photoFile };
    body += `<rect width="${W}" height="${H}" fill="${p.wall}"/><image x="0" y="${photo.y}" width="${pw}" height="${ph}" preserveAspectRatio="none" href="data:image/png;base64,${png.toString('base64')}"/>`;
    report.product = { source_sha256: sha(readFileSync(photoFile)), product_pixels: 'WHOLE PHOTO, uniform scale only (no crop, no cut-out, no relight)', scale: pw / dm.width };
  } else if (slide.type === 'PHOTO' && slide.fit === 'BLEND') {
    // FULL PHOTOGRAPH ON ITS OWN GROUND: the studio photo (flat ground) is only scaled uniformly and the canvas takes the ground colour measured on the photo border, so the photo has no visible edge. No cut-out, no relight, no pixel edited.
    const photoFile = path.resolve((slide.product ?? brief.product).image); const png = toPng(photoFile); const info = JSON.parse(py('bbox', photoFile));
    check('GROUND_UNIFORM', info.ring_std <= 2.5 && info.ring_range <= 8, `ground ${info.ground.join(',')} std ${info.ring_std.toFixed(2)} range ${info.ring_range.toFixed(0)} (a ground that is not flat would show a seam)`);
    const [bx0, by0, bx1, by1] = info.bbox; const s0 = (H * (slide.product_height_share ?? 0.5)) / (by1 - by0 + 1); const contactY = Math.round(H * 0.7);
    const x = Math.round(W / 2 - ((bx0 + bx1) / 2) * s0); const y = Math.round(contactY - (by1 + 1) * s0); const pw = Math.round(info.width * s0); const ph = Math.round(info.height * s0);
    check('PRODUCT_INSIDE_CANVAS', x + bx0 * s0 >= 20 && x + bx1 * s0 <= W - 20 && y + by0 * s0 >= 0, `photo ${pw}x${ph} at ${x},${y}`);
    const g = `#${info.ground.map((v) => v.toString(16).padStart(2, '0')).join('')}`; p.wall = g; p.floor = g;
    photo = { x, y, w: pw, h: ph, file: photoFile, blend: true, region: [Math.round(x + bx0 * s0) + 4, Math.round(y + by0 * s0) + 4, Math.round((bx1 - bx0) * s0) - 8, Math.round((by1 - by0) * s0) - 8] };
    body += `<rect width="${W}" height="${H}" fill="${g}"/><image x="${x}" y="${y}" width="${pw}" height="${ph}" preserveAspectRatio="none" href="data:image/png;base64,${png.toString('base64')}"/>`;
    report.product = { source_sha256: sha(readFileSync(photoFile)), product_pixels: 'WHOLE PHOTO on a canvas of its own ground colour, uniform scale only (no cut-out, no relight)', scale: s0, ground: g };
  } else {
    body += `<rect width="${W}" height="${H}" fill="${p.wall}"/>`;
  }
  const texts = []; report.text = [];
  const put = (id, spec, bg, min) => {
    const t = drawText({ ...spec, anchor: 'middle', x: W / 2, maxWidth: innerW });
    const c = contrast(spec.color, bg); check(`CONTRAST_${id}`, c >= min, `${c.toFixed(2)}:1 (min ${min})`);
    texts.push(t.svg); report.text.push({ id, lines: t.lines, size: t.size, contrast: Number(c.toFixed(2)) }); return t;
  };
  if (slide.type === 'HERO' || (slide.type === 'PHOTO' && slide.fit === 'BLEND')) {
    put('HEADLINE', { font: FONTS.serif, text: slide.headline, color: p.ink, y: 110, size: 84, minSize: 56, maxLines: 2, lineHeight: 1.12 }, p.wall, 4.5);
    let y = Math.round(H * 0.7) + 70;
    if (slide.subline) { const t = put('SUBLINE', { font: FONTS.sans, text: slide.subline, color: p.ink, y, size: 38, minSize: 30, maxLines: 2 }, p.floor, 4.5); y += t.height + 24; }
    if (slide.price) put('PRICE', { font: FONTS.sansBold, text: slide.price, color: p.accent, y, size: 64, minSize: 44, maxLines: 1, tracking: 0.02 }, p.floor, 3);
  } else if (slide.type === 'PHOTO') {
    const topH = photo.y; const botTop = photo.y + photo.h; const botH = H - botTop; const bottom = slide.align === 'BOTTOM'; const k = bottom && H > 1500 ? 1.3 : 1;
    const parts = [];
    if (bottom) {
      parts.push({ ...drawText({ font: FONTS.serif, text: slide.headline, color: p.ink, anchor: 'middle', x: W / 2, maxWidth: innerW, y: 0, size: Math.round(58 * k), minSize: 36, maxLines: 1, lineHeight: 1.1 }), id: 'HEADLINE', colour: p.ink });
    } else {
      const head = drawText({ font: FONTS.serif, text: slide.headline, color: p.ink, anchor: 'middle', x: W / 2, maxWidth: innerW, y: 0, size: 84, minSize: 52, maxLines: 2, lineHeight: 1.12 });
      const ch = contrast(p.ink, p.wall); check('CONTRAST_HEADLINE', ch >= 4.5, ch.toFixed(2));
      texts.push(`<g transform="translate(0 ${Math.round((topH - head.height) / 2)})">${head.svg}</g>`); report.text.push({ id: 'HEADLINE', lines: head.lines, size: head.size, contrast: Number(ch.toFixed(2)) });
    }
    if (slide.subline) parts.push({ ...drawText({ font: FONTS.sans, text: slide.subline, color: p.ink, anchor: 'middle', x: W / 2, maxWidth: innerW, y: 0, size: Math.round((bottom ? 30 : 38) * k), minSize: 22, maxLines: bottom ? 1 : 2 }), id: 'SUBLINE', colour: p.ink });
    if (slide.price) parts.push({ ...drawText({ font: FONTS.sansBold, text: slide.price, color: p.accent, anchor: 'middle', x: W / 2, maxWidth: innerW, y: 0, size: Math.round((bottom ? 46 : 64) * k), minSize: 36, maxLines: 1, tracking: 0.02 }), id: 'PRICE', colour: p.accent });
    const gap = bottom ? 14 : 22; const total = parts.reduce((n, t) => n + t.height, 0) + gap * Math.max(0, parts.length - 1);
    let yy = botTop + Math.max(bottom ? 14 : 24, Math.round((botH - (brief.footer && slide.footer !== false ? 90 : 0) - total) / 2));
    parts.forEach((t) => {
      const c = contrast(t.colour, p.wall); check(`CONTRAST_${t.id}`, c >= (t.id === 'PRICE' ? 3 : 4.5), `${c.toFixed(2)}:1`);
      texts.push(`<g transform="translate(0 ${yy})">${t.svg}</g>`); report.text.push({ id: t.id, lines: t.lines, size: t.size, contrast: Number(c.toFixed(2)) }); yy += t.height + gap;
    });
    if (brief.footer && slide.footer !== false) put('FOOTER', { font: FONTS.sans, text: brief.footer, color: p.ink, y: H - 84, size: 26, minSize: 22, maxLines: 1, tracking: 0.04 }, p.wall, 4.5);
  } else {
    put('HEADLINE', { font: FONTS.serif, text: slide.headline, color: p.ink, y: Math.round(H * 0.3), size: 92, minSize: 60, maxLines: 4, lineHeight: 1.14 }, p.wall, 4.5);
    if (slide.subline) put('SUBLINE', { font: FONTS.sans, text: slide.subline, color: p.ink, y: Math.round(H * 0.62), size: 42, minSize: 30, maxLines: 4 }, p.wall, 4.5);
  }
  if (brief.footer && (slide.type !== 'PHOTO' || slide.fit === 'BLEND') && slide.footer !== false) put('FOOTER', { font: FONTS.sans, text: brief.footer, color: p.ink, y: H - 110, size: 28, minSize: 22, maxLines: 1, tracking: 0.04 }, slide.type === 'HERO' || slide.fit === 'BLEND' ? p.floor : p.wall, 4.5);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">${body}${texts.join('')}</svg>`;
  const png = createResvgRasterizer()(svg, { width: W, height: H });
  if (photo) {
    const f = path.join(tmp, `final${tmpN++}.png`); writeFileSync(f, png);
    const d = JSON.parse(py(photo.blend ? 'diff2' : 'diff', photo.file, f, String(photo.x ?? 0), String(photo.y), String(photo.w), String(photo.h), ...(photo.region ?? []).map(String)));
    check('PHOTO_PIXEL_FIDELITY', d.mean_abs_diff <= 2.5 && d.p99_abs_diff <= 24, `mean ${d.mean_abs_diff.toFixed(2)} p99 ${d.p99_abs_diff.toFixed(1)} vs the source resized`);
    report.fidelity = d;
  }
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
        const { png, report } = buildSlide({ ...s, ...(s.by_format?.[f] ?? {}) }, brief, FORMATS[f]); writeFileSync(path.join(dir, name), png);
        manifest.slides.push({ file: name, format: f, sha256: sha(png), ...report }); console.log('OK     ', name);
      } catch (e) { failed = true; manifest.slides.push({ file: name, format: f, refused: e.message }); console.log('REFUSED', name, '-', e.message); }
    });
  }
  writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify(manifest, null, 2)); console.log('->', dir);
  process.exitCode = failed ? 1 : 0;
}
