// C4 (2026-11-06): the manual artistic review pack. Offline: local Python compositor + pure JS, no provider, no network, no cost.
// Proves: the composite WITHOUT the title is saved by the compositor; the pack keeps the ANCHORING of the case (on the planned line) apart from the CONTACT with the decor ("À vérifier" when uncertain, with the useful action);
// a hanging cable on a plain floor is never confirmed; nothing is ranked; the two verdicts are separate and empty; every defect names the step to redo.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { encodePng } from '../src/creative-intelligence/png-encode.js';
import { decodePng } from '../src/creative-intelligence/png-pixels.js';
import { buildReviewPack, DEFECT_STEPS, REVIEW_STEPS } from '../src/creative-autonomy/review-pack.js';
import { CONTACT_STATUS, OWNER_REVIEW_LABEL } from '../src/creative-autonomy/support-contact.js';

const HERE = dirname(fileURLToPath(import.meta.url)); const ROOT = join(HERE, '..'); const FX = join(HERE, 'fixtures');
const PY = process.env.NORDLA_PYTHON || (process.platform === 'win32' ? 'python' : 'python3');
const pythonReady = (() => { try { execFileSync(PY, ['-c', 'import numpy, PIL, scipy'], { stdio: 'ignore' }); return true; } catch { return false; } })();
const PYTHON = { skip: !pythonReady && 'the local engines need Python with numpy, Pillow and scipy', timeout: 180_000 };
const W = 1080; const H = 1350;
const png = (fn) => { const pixels = new Uint8Array(W * H * 4); for (let y = 0; y < H; y += 1) for (let x = 0; x < W; x += 1) { const v = fn(x, y); const i = (y * W + x) * 4; pixels[i] = v; pixels[i + 1] = v; pixels[i + 2] = v; pixels[i + 3] = 255; } return Buffer.from(encodePng({ width: W, height: H, pixels })); };
const stage = { support_surface: 'LEDGE', headline: 'Tout est déjà là', text_placement: 'RIGHT_COLUMN', camera: { product_position: 'LEFT_THIRD' } };

function pack({ decorFn, anchor, surface = 'LEDGE' }) {
  const dir = mkdtempSync(join(tmpdir(), 'c4-')); const decor = join(dir, 'decor.png'); const fin = join(dir, 'final.png'); const nt = join(dir, 'final.png.notitle.png');
  writeFileSync(decor, png(decorFn)); writeFileSync(fin, png(() => 100)); writeFileSync(nt, png(() => 90));
  const plate = { contact_front: [313, 1134], bottom_front: [313, 1134 + anchor.drop_px], top_front: [313, 582], body_anchor: { x: 313, y: 1134, base_w_px: 323, ...anchor } };
  return buildReviewPack({ outDir: join(dir, 'revue'), finalPath: fin, noTitlePath: nt, decorPath: decor, plate, box: [44, 582, 457, 662], canvas: [W, H], stage: { ...stage, support_surface: surface }, facts: { facts_lines: ['Batterie 20 000 mAh', '49,00 €'] } });
}

test('uncertain contact (cable hanging on a plain floor): status "À vérifier par le propriétaire", anchoring and contact are TWO separate blocks, the useful action is given', () => {
  const p = pack({ decorFn: (x, y) => (y < 1075 ? 70 : 130), anchor: { anchored: true, drop_px: 110, source: 'BODY_WIDTH' }, surface: 'FLOOR' });
  assert.equal(p.contact_decor.status, CONTACT_STATUS.UNCONFIRMED); assert.equal(p.contact_decor.label, OWNER_REVIEW_LABEL);
  assert.ok(p.contact_decor.missing.some((m) => /^HANGING_PART_ON_A_PLANE/.test(m)), 'the hanging cable is never ignored: this is the false confirmation the first version of the pack produced');
  assert.equal(p.contact_decor.verified_in_image, false);
  assert.ok(p.contact_decor.owner_actions.length >= 2 && p.contact_decor.owner_actions.some((a) => /pointe du câble/.test(a)));
  assert.equal(p.ancrage_boitier.status, 'BOITIER_POSE_SUR_LA_LIGNE_PREVUE'); assert.equal(p.ancrage_boitier.contact_line_y, 1134); assert.equal(p.ancrage_boitier.detected_on, 'BODY_WIDTH');
  assert.equal(p.ancrage_boitier.cable_visible, true); assert.equal(p.ancrage_boitier.hanging_part_px, 110);
  assert.notEqual(p.ancrage_boitier.FACT, p.contact_decor.FACT, 'two different facts, never merged');
});

test('confirmed contact (a real edge at the contact line, nothing hanging): "Contact confirmé", no owner action', () => {
  const p = pack({ decorFn: (x, y) => (y < 1134 ? 70 : 140), anchor: { anchored: false, drop_px: 0, source: 'BOX' } });
  assert.equal(p.contact_decor.status, CONTACT_STATUS.CONFIRMED); assert.equal(p.contact_decor.label, 'Contact confirmé'); assert.deepEqual(p.contact_decor.owner_actions, []);
});

test('the pieces: composite without title, crop at 100 % and 300 % (3x the pixels), final with title; the 300 % crop shows the cable tip', () => {
  const p = pack({ decorFn: (x, y) => (y < 1134 ? 70 : 140), anchor: { anchored: true, drop_px: 110, source: 'BODY_WIDTH' } });
  assert.deepEqual(Object.keys(p.pieces), ['sans_titre', 'appui_100', 'appui_300', 'avec_titre']);
  const c100 = p.contact_decor.crop_rect; assert.ok(c100.y + c100.height >= 582 + 662 - 40 - 1, 'the crop reaches below the cable tip');
});

test('nothing is ranked or accepted: the verdicts are manual, separate and EMPTY; every defect row names an existing step to redo', () => {
  const p = pack({ decorFn: () => 100, anchor: { anchored: true, drop_px: 110, source: 'BODY_WIDTH' } });
  assert.equal(p.automatic_ranking, false);
  assert.deepEqual(Object.keys(p.verdicts).filter((k) => k !== 'rule'), ['impact_visuel', 'decision_publication']);
  assert.equal(p.verdicts.impact_visuel.jugement, null); assert.equal(p.verdicts.decision_publication.decision, null);
  assert.equal(DEFECT_STEPS.length, 9); /* 8 + the readability row (lot A, 2026-11-07) */ const ids = new Set(REVIEW_STEPS.map((s) => s.id));
  for (const d of DEFECT_STEPS) { assert.ok(ids.has(d.step), d.defect); assert.ok(d.redo.length > 10); }
  assert.deepEqual(REVIEW_STEPS.map((s) => s.id), ['SANS_TITRE', 'TAILLE_REELLE', 'AVEC_TITRE'], 'the order of judgement: without title, at full size, then with the title');
});

test('the owner page: order of the steps, the "À vérifier" status and the action, the two facts side by side, the two verdict boxes', () => {
  const dir = mkdtempSync(join(tmpdir(), 'c4h-')); const decor = join(dir, 'd.png'); const fin = join(dir, 'f.png'); const nt = join(dir, 'n.png');
  writeFileSync(decor, png((x, y) => (y < 1075 ? 70 : 130))); writeFileSync(fin, png(() => 100)); writeFileSync(nt, png(() => 90));
  buildReviewPack({ outDir: join(dir, 'revue'), finalPath: fin, noTitlePath: nt, decorPath: decor, plate: { contact_front: [313, 1134], body_anchor: { x: 313, y: 1134, base_w_px: 323, anchored: true, drop_px: 110, source: 'BODY_WIDTH' } }, box: [44, 582, 457, 662], canvas: [W, H], stage: { ...stage, support_surface: 'FLOOR' } });
  const html = readFileSync(join(dir, 'revue', 'revue.html'), 'utf8');
  const at = (s) => { const i = html.indexOf(s); assert.ok(i >= 0, s); return i; };
  assert.ok(at('1. Sans titre') < at('2. À taille réelle') && at('2. À taille réelle') < at('3. Avec le titre'));
  assert.ok(html.includes('À vérifier par le propriétaire') && html.includes('Ce que vous pouvez faire') && html.includes('Boîtier posé sur la ligne prévue'));
  assert.ok(at('Ancrage du boîtier') < at('Contact avec le décor')); assert.ok(html.includes('Impact visuel') && html.includes('Décision de publication'));
  for (const f of ['1-sans-titre.png', '2-appui-100.png', '3-appui-300.png', '4-avec-titre.png']) { assert.ok(html.includes(f)); assert.ok(existsSync(join(dir, 'revue', f)), f); }
  assert.ok(decodePng(readFileSync(join(dir, 'revue', '3-appui-300.png'))).width === 3 * decodePng(readFileSync(join(dir, 'revue', '2-appui-100.png'))).width, 'the 300 % crop is three times the 100 % crop');
});

test('the compositor writes the composite WITHOUT the title: same size, the product pixels identical, the text only in the final image', PYTHON, () => {
  const dir = mkdtempSync(join(tmpdir(), 'c4c-')); const decor = join(dir, 'decor.png'); const fin = join(dir, 'final.png');
  writeFileSync(decor, png((x, y) => 70 + Math.round(y / 40)));
  const st = JSON.parse(readFileSync(join(FX, 'creator-c1', 'remax-archived-stage.json'), 'utf8')); const stp = join(dir, 'stage.json'); writeFileSync(stp, JSON.stringify(st));
  const SC = join(ROOT, 'scripts', 'creative-autonomy'); const ex = join(FX, 'creator-c2', 'remax-examen-archived.json'); const rg = join(FX, 'creator-c2', 'remax-produit_rgba.png');
  const plate = JSON.parse(execFileSync(PY, [join(SC, 'scene_plate.py'), ex, rg, stp, String(W), String(H), join(dir, 'plate.png'), '--empty'], { encoding: 'utf8' }).trim().split('\n').pop());
  writeFileSync(`${decor}.json`, JSON.stringify({ bottom_front: plate.bottom_front, top_front: plate.top_front, contact_front: plate.contact_front, body_anchor: plate.body_anchor, render_backend: 'SCENE_AROUND_PRODUCT', resolution: [W, H], product_level: 1.0, contact_shadow: true, foreground_mask: null, slit_y: null, foreground_props: 0, blender_capabilities_used: [], product_photo_untouched: true }));
  const rep = JSON.parse(execFileSync(PY, [join(SC, 'compose_stage.py'), stp, decor, rg, ex, join(FX, 'creator-c1', 'remax-archived-facts.json'), fin], { encoding: 'utf8', maxBuffer: 1 << 26 }).trim().split('\n').pop());
  const nt = `${fin}.notitle.png`; assert.ok(existsSync(nt), 'the compositor saves the composite before the text');
  const a = decodePng(readFileSync(fin)); const b = decodePng(readFileSync(nt)); assert.deepEqual([a.width, a.height], [b.width, b.height]);
  assert.deepEqual(rep.placement.canvas, [W, H]); assert.equal(rep.placement.box.length, 4);
  let diff = 0; for (let i = 0; i < a.pixels.length; i += 4) if (a.pixels[i] !== b.pixels[i] || a.pixels[i + 1] !== b.pixels[i + 1]) diff += 1;
  assert.ok(diff > 2000, `the final image has text that the review composite does not (${diff} px differ)`);
  // the product is not touched by the title layer: its centre pixels are identical in both
  const [bx, by, bw, bh] = rep.placement.box; let same = 0; let n = 0;
  for (let y = by + Math.round(bh * 0.3); y < by + Math.round(bh * 0.7); y += 3) for (let x = bx + Math.round(bw * 0.3); x < bx + Math.round(bw * 0.7); x += 3) { const i = (y * W + x) * 4; n += 1; if (a.pixels[i] === b.pixels[i] && a.pixels[i + 1] === b.pixels[i + 1] && a.pixels[i + 2] === b.pixels[i + 2]) same += 1; }
  assert.ok(same / n > 0.99, `product pixels identical with and without the title (${same}/${n})`);
});
