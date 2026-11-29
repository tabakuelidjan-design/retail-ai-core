// C2 (2026-11-06): the product is ANCHORED by its BODY, not by the tip of a hanging cable; the CONTACT with the decor is a separate, measured fact.
// Regression case: the ARCHIVED Remax FC-02 cut-out (run cr-91a98dda0c0e, 1234 x 1275): its examination has no ground_contact (the old rule only looked at dark pixels), the body ends at row 1059 and the cable tip at row 1268.
// OFFLINE: local Python engines only (no provider, no network). The Python tests are skipped, like the scene tests, when Python with numpy / Pillow / scipy is missing.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { decodePng } from '../src/creative-intelligence/png-pixels.js';
import { encodePng } from '../src/creative-intelligence/png-encode.js';
import { CONTACT_STATUS, OWNER_REVIEW_LABEL, contactReviewCrop, measureSupportContact } from '../src/creative-autonomy/support-contact.js';
import { D1 } from './fixtures/creator-c1/remax-directions.js';
import { buildSceneRequest } from '../src/creative-autonomy/scene-engine.js';
import { buildProductEditPrompt } from '../src/marketing-creative/alibaba/qwen-image-edit.js';
import { loadMerchantCreativeBrand, resolveBrandProfile } from '../src/creative-autonomy/brand-profile.js';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '..');
const FX = join(HERE, 'fixtures', 'creator-c2');
const PY = process.env.NORDLA_PYTHON || (process.platform === 'win32' ? 'python' : 'python3');
const pythonReady = (() => { try { execFileSync(PY, ['-c', 'import numpy, PIL, scipy'], { stdio: 'ignore' }); return true; } catch { return false; } })();
const PYTHON = { skip: !pythonReady && 'the local engines need Python with numpy, Pillow and scipy', timeout: 120_000 };
const SCRIPTS = join(ROOT, 'scripts', 'creative-autonomy');
const W = 1080; const H = 1350;

const work = pythonReady ? mkdtempSync(join(tmpdir(), 'c2-anchor-')) : null;
const stagePath = work && join(work, 'stage.json');
if (work) writeFileSync(stagePath, JSON.stringify({ ...D1.stage, camera: { height: 'HIGH', framing: 'MEDIUM', product_position: 'LEFT_THIRD' } }));
const plate = (examPath, rgbaPath, name) => JSON.parse(execFileSync(PY, [join(SCRIPTS, 'scene_plate.py'), examPath, rgbaPath, stagePath, String(W), String(H), join(work, `${name}.png`), '--empty'], { encoding: 'utf8' }).trim().split('\n').pop());

test('Remax archived mask: the plate anchors the BODY on the contact line; the box (with the cable) hangs below it, inside the frame', PYTHON, () => {
  const exam = JSON.parse(readFileSync(join(FX, 'remax-examen-archived.json'), 'utf8'));
  assert.equal(exam.ground_contact, null, 'the archived examination has no contact: the dark-pixel rule never fired for a pale body');
  const meta = plate(join(FX, 'remax-examen-archived.json'), join(FX, 'remax-produit_rgba.png'), 'remax');
  // the contact line is where the stage decided (BASE_Y 0.84 of 1350 = row 1134), at the slot of the LEFT_THIRD (0.29 of 1080 = 313)
  assert.deepEqual(meta.contact_front, [313, 1134]);
  assert.equal(meta.body_anchor.anchored, true); assert.equal(meta.body_anchor.source, 'BODY_WIDTH');
  // the body base (source row 1059 of the cut-out box that starts at row 6) lands on the contact line: difference 0 (+- 1 px of rounding)
  const scale = meta.box.h / exam.bbox.h; const bodyBase = meta.box.y0 + Math.round((1059 - exam.bbox.y + 1) * scale);
  assert.ok(Math.abs(bodyBase - meta.contact_front[1]) <= 1, `body base ${bodyBase} vs contact ${meta.contact_front[1]}`);
  // the hanging part: 209 px of 1263 in the source = about 110 px here; the cable tip (the box bottom) is BELOW the contact line, and visible (inside the canvas)
  assert.ok(Math.abs(meta.body_anchor.drop_px - 110) <= 2, `drop ${meta.body_anchor.drop_px}`);
  assert.equal(meta.bottom_front[1], meta.contact_front[1] + meta.body_anchor.drop_px, 'bottom_front stays the BOX bottom (the compositor and the checks are unchanged)');
  assert.ok(meta.box.y0 + meta.box.h <= H - 4, 'the cable tip stays inside the frame');
  assert.ok(Math.abs(meta.body_anchor.base_w_px - 323) <= 4, `base width ${meta.body_anchor.base_w_px}`);
  // the body (not the box) is on the slot: the box is shifted left of the slot by the loop of cable on the left
  assert.ok(meta.box.x0 + meta.box.w / 2 < meta.contact_front[0]);
});

test('a product with NOTHING hanging keeps the placement by its box: nothing changes for it', PYTHON, () => {
  const rgba = join(work, 'plain.png'); const exam = join(work, 'plain.json');
  execFileSync(PY, ['-c', `from PIL import Image; im = Image.new('RGBA', (200, 300), (0, 0, 0, 0)); im.paste((40, 60, 90, 255), (20, 20, 180, 280)); im.save(r'${rgba}')`]);
  writeFileSync(exam, JSON.stringify({ status: 'CUT_OUT', bbox: { x: 20, y: 20, w: 160, h: 260 }, ground_contact: null }));
  const meta = plate(exam, rgba, 'plain');
  assert.equal(meta.body_anchor.anchored, false); assert.equal(meta.body_anchor.drop_px, 0);
  assert.deepEqual(meta.bottom_front, meta.contact_front, 'the box bottom IS the contact line');
});

test('the compositor on the new geometry: every opaque pixel of the product is preserved (difference 0), the cable included, and NO support block is drawn', PYTHON, () => {
  const meta = plate(join(FX, 'remax-examen-archived.json'), join(FX, 'remax-produit_rgba.png'), 'remax2');
  const set = join(work, 'remax2.png');
  writeFileSync(`${set}.json`, JSON.stringify({ ...meta, render_backend: 'SCENE_AROUND_PRODUCT', productless: true, contact_shadow: true, product_level: 1.0 }));
  const facts = join(work, 'facts.json'); writeFileSync(facts, readFileSync(join(HERE, 'fixtures', 'creator-c1', 'remax-archived-facts.json')));
  const report = JSON.parse(execFileSync(PY, [join(SCRIPTS, 'compose_stage.py'), stagePath, set, join(FX, 'remax-produit_rgba.png'), join(FX, 'remax-examen-archived.json'), facts, join(work, 'composed.png')], { encoding: 'utf8' }).trim().split('\n').pop());
  assert.equal(report.fidelity.max_level_difference_after_removing_layers, 0);
  assert.equal(report.fidelity.checked_pixels, report.fidelity.opaque_pixels, 'every opaque pixel was checked, none occluded');
  assert.ok(report.fidelity.opaque_pixels > 150_000);
  assert.equal(report.support, null, 'no block is added under the body');
  // the cable stays visible: the cable tip rows (below the contact line) of the product are inside the frame
  assert.ok(meta.box.y0 + meta.box.h < H);
});

// ---- the CONTACT with the decor: measured on the decor image, separate from the anchoring ----
const decor = (rows) => { const px = new Uint8Array(W * H * 4); for (let y = 0; y < H; y += 1) { const v = rows(y); for (let x = 0; x < W; x += 1) { const i = (y * W + x) * 4; px[i] = v; px[i + 1] = v; px[i + 2] = v; px[i + 3] = 255; } } return Buffer.from(encodePng({ width: W, height: H, pixels: px })); };
const contact = (drop) => ({ x: 313, y: 1134, base_w_px: 323, drop_px: drop, anchored: drop > 0, source: 'BODY_WIDTH' });

test('a requested LEDGE is CONFIRMED only when its front edge is drawn where the base rests', () => {
  const ok = measureSupportContact({ decorPng: decor((y) => (y < 1134 ? 70 : 140)), contact: contact(110), supportSurface: 'LEDGE' });
  assert.equal(ok.status, CONTACT_STATUS.CONFIRMED); assert.deepEqual(ok.missing, []); assert.equal(ok.verified_in_image, true); assert.equal(ok.status_label, null);
  assert.equal(ok.anchoring.detected_on, 'BODY_WIDTH', 'the anchoring is reported separately from the contact');
});

test('a LEDGE edge drawn 40 px away, or no edge at all: UNCONFIRMED, "À vérifier par le propriétaire", with what is missing', () => {
  const far = measureSupportContact({ decorPng: decor((y) => (y < 1094 ? 70 : 140)), contact: contact(110), supportSurface: 'LEDGE' });
  assert.equal(far.status, CONTACT_STATUS.UNCONFIRMED); assert.equal(far.status_label, OWNER_REVIEW_LABEL); assert.equal(far.verified_in_image, false);
  assert.match(far.missing[0], /NO_SUPPORT_EDGE_AT_CONTACT: the LEDGE requested is not drawn where the base rests/);
  assert.equal(far.anchoring.anchored, true, 'the anchoring is still detected: only the contact is unconfirmed');
  const none = measureSupportContact({ decorPng: decor(() => 90), contact: contact(110), supportSurface: 'LEDGE' });
  assert.equal(none.status, CONTACT_STATUS.UNCONFIRMED); assert.match(none.missing[0], /NO_SUPPORT_EDGE_AT_CONTACT/);
});

test('a plain FLOOR with a part hanging below the body is UNCONFIRMED (the 3D relation cannot be measured); without a hanging part it is CONFIRMED; without any floor line it is UNCONFIRMED', () => {
  const room = decor((y) => (y < 1075 ? 60 : 110)); // a wall/floor line well above the contact line
  const hang = measureSupportContact({ decorPng: room, contact: contact(110), supportSurface: 'FLOOR' });
  assert.equal(hang.status, CONTACT_STATUS.UNCONFIRMED); assert.equal(hang.missing.length, 1); assert.match(hang.missing[0], /HANGING_PART_ON_A_PLANE: a part hangs 110 px below the contact line/);
  assert.ok(hang.measurements.horizon_above_contact, 'the floor plane itself was found');
  assert.equal(measureSupportContact({ decorPng: room, contact: contact(0), supportSurface: 'FLOOR' }).status, CONTACT_STATUS.CONFIRMED);
  const flat = measureSupportContact({ decorPng: decor(() => 90), contact: contact(0), supportSurface: 'FLOOR' });
  assert.equal(flat.status, CONTACT_STATUS.UNCONFIRMED); assert.match(flat.missing[0], /NO_FLOOR_PLANE_FOUND/);
});

test('the review crop shows the base, the contact line and the hanging part, enlarged with hard pixels, inside the frame', () => {
  const composite = decor(() => 100);
  const meta = { box: { x0: 44, y0: 582, w: 457, h: 662 } };
  const { png, rect, scale } = contactReviewCrop({ compositePng: composite, contact: contact(110), box: meta.box });
  const img = decodePng(png);
  assert.equal(scale, 3); assert.equal(img.width, rect.width * 3); assert.equal(img.height, rect.height * 3);
  assert.ok(rect.x >= 0 && rect.y >= 0 && rect.x + rect.width <= W && rect.y + rect.height <= H);
  assert.ok(rect.y <= 1134 - 150 && rect.y + rect.height >= 582 + 662, 'it spans from above the contact line to below the cable tip');
  const ly = (1134 - rect.y) * 3; const i = (ly * img.width + 10) * 4;
  assert.deepEqual([img.pixels[i], img.pixels[i + 1], img.pixels[i + 2]], [0, 220, 255], 'the contact line is drawn');
});

test('the Support sentence of the scene request is geometrically true when something hangs: the front edge is at the CONTACT line, the reserved area goes below it', () => {
  const profile = resolveBrandProfile(loadMerchantCreativeBrand('habb'));
  const zone = { canvas: [W, H], box: { x0: 44, y0: 582, w: 457, h: 662 }, contact: [313, 1134] }; // the archived Remax plate after C2: the box bottom (1244) is 110 px below the contact line (1134)
  const { prompt } = buildProductEditPrompt(buildSceneRequest({ concept: D1.concept, artDirection: D1.art, stage: D1.stage, width: W, height: H, n: 2, profile, productless: true, zone }));
  assert.match(prompt, /its straight front edge at about 84% of the frame height, where the base of the object will rest, and the face under that edge stays plain down to the bottom of the reserved area/);
  assert.doesNotMatch(prompt, /just below the reserved area/);
  // without a contact (an older plate) the former wording stays
  const legacy = buildProductEditPrompt(buildSceneRequest({ concept: D1.concept, artDirection: D1.art, stage: D1.stage, width: W, height: H, n: 2, profile, productless: true, zone: { ...zone, contact: null } })).prompt;
  assert.match(legacy, /just below the reserved area/);
});
