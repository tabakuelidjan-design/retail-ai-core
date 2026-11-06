// C3 (2026-11-06): the zone is the USEFUL FOOTPRINT of the product; architecture compatible with the hanging part is accepted, a compact object is never dodged by a move,
// and every retained move is re-checked (support, cable visibility, title space). Synthetic decors, pure JS: no Python, no provider, no network.
import test from 'node:test';
import assert from 'node:assert/strict';
import { encodePng } from '../src/creative-intelligence/png-encode.js';
import { assessEnvironment } from '../src/creative-runtime/environment-suitability.js';
import { decodePng } from '../src/creative-intelligence/png-pixels.js';
import { CONTACT_STATUS, measureSupportContact } from '../src/creative-autonomy/support-contact.js';
import { chooseFootprint, structureComponents, titleZoneFree, FOOTPRINT } from '../src/creative-autonomy/footprint-zone.js';

const W = 1080; const H = 1350;
// the product: a body 280 px wide (x 396-676) from y 500 to the contact line 1134, and a thin cable hanging below it to y 1200 (the box bottom)
const BODY = { x0: 396, x1: 676, y0: 500, y1: 1134 };
function productMask({ cableX = 400 } = {}) {
  const alpha = new Uint8Array(W * H);
  for (let y = BODY.y0; y < BODY.y1; y += 1) for (let x = BODY.x0; x < BODY.x1; x += 1) alpha[y * W + x] = 255;
  for (let y = BODY.y1; y < 1200; y += 1) for (let x = cableX; x < cableX + 24; x += 1) alpha[y * W + x] = 255;
  return { width: W, height: H, alpha };
}
const plateOf = (box = { x0: 396, y0: 500, w: 280, h: 700 }) => ({ canvas: [W, H], box, contact_front: [536, 1134], body_anchor: { x: 536, y: 1134, base_w_px: 280, drop_px: 66, anchored: true } });
function decor(draw) {
  const pixels = new Uint8Array(W * H * 4);
  for (let y = 0; y < H; y += 1) for (let x = 0; x < W; x += 1) { const v = 120 + Math.round(y / 90); const i = (y * W + x) * 4; pixels[i] = v; pixels[i + 1] = v; pixels[i + 2] = v; pixels[i + 3] = 255; }
  const fill = (x0, y0, x1, y1, v) => { for (let y = Math.max(0, y0); y < Math.min(H, y1); y += 1) for (let x = Math.max(0, x0); x < Math.min(W, x1); x += 1) { const i = (y * W + x) * 4; pixels[i] = v; pixels[i + 1] = v; pixels[i + 2] = v; } };
  draw?.(fill); return Buffer.from(encodePng({ width: W, height: H, pixels }));
}
const STAGE = { support_surface: 'FLOOR', text_placement: 'RIGHT_COLUMN' };
const run = (png, o = {}) => chooseFootprint({ decorPng: png, mask: o.mask ?? productMask(), plate: o.plate ?? plateOf(), stage: o.stage ?? STAGE });

test('a calm room is admissible at the stage slot, with no move', () => {
  const r = run(decor()); assert.equal(r.admissible, true); assert.equal(r.dx, 0); assert.equal(r.rejection, null);
});

test('ARCHITECTURE compatible with the hanging part is ACCEPTED: a full-height frame beside the cable loop refused the old rectangle, not the footprint', () => {
  const png = decor((fill) => fill(300, 0, 340, H, 40)); // a dark vertical jamb touching the top and bottom of the frame, left of the body (x 396), inside the box of the product
  const box = { x0: 290, y0: 500, w: 386, h: 700 };
  const rectangle = assessEnvironment({ environment: decodePng(png), productBox: { x: box.x0, y: box.y0, width: box.w, height: box.h }, ignoreHorizon: true });
  assert.equal(rectangle.suitable, false, 'the old rule refused it: the jamb is inside the rectangle of the box');
  const g = structureComponents(decodePng(png)); assert.ok(g.comps.some((c) => c.kind === 'ARCHITECTURE'), JSON.stringify(g.comps.map((c) => c.kind)));
  assert.ok(!g.comps.some((c) => c.kind === 'OBJECT'), 'a jamb that spans the frame is never an object');
  const r = run(png, { plate: plateOf(box), mask: productMask({ cableX: 296 }) });
  assert.equal(r.admissible, true, JSON.stringify(r.reasons)); assert.equal(r.dx, 0);
});

test('a compact PARASITE OBJECT in the body zone is refused', () => {
  const r = run(decor((fill) => fill(470, 800, 570, 920, 30)));
  assert.equal(r.admissible, false); assert.equal(r.rejection, 'PARASITE_OBJECT_NEAR_PRODUCT');
});

test('NO BYPASS: an object that a 40 px move would dodge is still refused (the move may dodge architecture, never an object)', () => {
  const png = decor((fill) => fill(690, 560, 800, 1100, 30)); // enters the right edge of the body (x < 676) but is outside the body columns once the product moves 40 px left
  const moved = run(png, { stage: STAGE });
  assert.equal(moved.admissible, false, 'refused: the move must not make the object disappear'); assert.equal(moved.rejection, 'PARASITE_OBJECT_NEAR_PRODUCT');
  // the same room measured WITHOUT the object guard would have been admissible after a move: prove the move would have worked, so the guard is what refuses
  const shifted = assessEnvironment({ environment: decodePng(png), productBox: { x: 396 - 40, y: 500, width: 280, height: 634 + FOOTPRINT.strip_px }, ignoreHorizon: true });
  assert.equal(shifted.suitable, true, 'at -40 px the body zone itself is calm: only the object guard stops the move');
});

test('architecture that CROSSES the body is refused like any structure (and no move helps beyond 5 % of the width)', () => {
  const r = run(decor((fill) => fill(500, 0, 560, H, 40)));
  assert.equal(r.admissible, false); assert.equal(r.rejection, 'PRODUCT_ZONE_NOT_EMPTY');
  assert.ok(r.reasons.some((x) => /move -?40 px/.test(x)), JSON.stringify(r.reasons));
});

test('a move is bounded to 5 % of the width, by 40 px steps', () => {
  const r = run(decor((fill) => fill(500, 0, 560, H, 40))); assert.equal(r.checks.max_shift_px, Math.round(0.05 * W));
  assert.deepEqual(r.checks.tried.map((t) => t.dx), [0, 40, -40]);
});

test('a RETAINED move is re-checked: body zone calm, support not worse, cable inside the frame, title zone free', () => {
  const png = decor((fill) => fill(690, 0, 730, H, 40)); // architecture at the right edge of the body: moving 40 px left dodges it
  const r = run(png);
  assert.equal(r.admissible, true, JSON.stringify(r.reasons)); assert.equal(r.dx, -40);
  const c = r.checks.chosen; assert.equal(c.core.suitable, true); assert.equal(c.cable.inside_frame, true); assert.equal(c.title.free, true);
  assert.ok(r.reasons[0].includes('support not worse, cable visible, title zone free'));
});

test('a move that pushes the CABLE out of the frame margin is refused', () => {
  const png = decor((fill) => fill(690, 0, 730, H, 40));
  const r = run(png, { plate: plateOf({ x0: 50, y0: 500, w: 626, h: 700 }), mask: productMask({ cableX: 50 }) });
  assert.equal(r.admissible, false, JSON.stringify(r.reasons)); assert.ok(r.reasons.some((x) => /MOVE_BREAKS_CABLE_VISIBILITY/.test(x)), JSON.stringify(r.reasons));
});

test('a move that makes the product invade the TITLE zone is refused', () => {
  const png = decor((fill) => fill(690, 0, 730, H, 40));
  const r = run(png, { stage: { ...STAGE, text_placement: 'LEFT_COLUMN' }, mask: (() => { const m = productMask({ cableX: 396 }); return m; })() });
  assert.equal(r.checks.tried[0].title.free, true, 'at the slot the title zone is free');
  assert.equal(r.admissible, false, JSON.stringify(r.reasons)); assert.ok(r.reasons.some((x) => /MOVE_BREAKS_TITLE_SPACE/.test(x)), JSON.stringify(r.reasons));
});

test('a move that loses a CONFIRMED support is refused', () => {
  // a ledge edge at the contact line from x 400 to the right: confirmed for the base at the slot, not after moving 40 px left
  const png = decor((fill) => { fill(690, 0, 730, H, 40); fill(400, 1134, W, H, 70); });
  const at = (dx) => measureSupportContact({ decorPng: png, contact: { x: 536 + dx, y: 1134, base_w_px: 280 }, supportSurface: 'LEDGE' }).status;
  const stage = { ...STAGE, support_surface: 'LEDGE' };
  assert.equal(at(0), CONTACT_STATUS.CONFIRMED, 'precondition: confirmed at the slot'); assert.equal(at(-40), CONTACT_STATUS.UNCONFIRMED, 'precondition: not confirmed after the move');
  const r = run(png, { stage }); assert.equal(r.admissible, false, JSON.stringify(r.reasons)); assert.ok(r.reasons.some((x) => /MOVE_BREAKS_SUPPORT/.test(x)), JSON.stringify(r.reasons));
});

test('the old emptiest-variant ranking is gone: the engine no longer scores variants by structure', async () => {
  const { readFileSync } = await import('node:fs'); const src = readFileSync(new URL('../src/creative-autonomy/scene-engine.js', import.meta.url), 'utf8');
  assert.ok(!/-\(r\.zone_suitability\?\.structure_share/.test(src), 'the productless score no longer rewards the lowest structure'); assert.ok(!/repositionZone/.test(src));
});

test('DEFECT found on D3-like layouts (product CENTER, text in a column): a move may not WORSEN a title zone the product already touches at the slot', () => {
  // body x 450-730: its right edge already touches the padded RIGHT_COLUMN (x 754, pad 32); architecture just left of the body makes moving 40 px RIGHT the only way to dodge it, which eats more of the column
  const alpha = new Uint8Array(W * H); for (let y = 500; y < 1134; y += 1) for (let x = 450; x < 730; x += 1) alpha[y * W + x] = 255;
  const png = decor((fill) => fill(400, 0, 440, H, 40));
  const plate = { canvas: [W, H], box: { x0: 450, y0: 500, w: 280, h: 634 }, contact_front: [590, 1134], body_anchor: { x: 590, y: 1134, base_w_px: 280, drop_px: 0, anchored: false } };
  const r = chooseFootprint({ decorPng: png, mask: { width: W, height: H, alpha }, plate, stage: { ...STAGE, text_placement: 'RIGHT_COLUMN' } });
  assert.equal(r.checks.tried[0].title.free, false, 'precondition: the title column is already touched at the slot');
  assert.ok(r.checks.tried.some((t) => t.dx === 40 && t.core.suitable), 'precondition: moving 40 px right dodges the architecture');
  assert.equal(r.admissible, false, `a move toward the title must be refused: ${JSON.stringify(r.reasons)}`); assert.ok(r.reasons.some((x) => /MOVE_BREAKS_TITLE_SPACE/.test(x)));
});

test('D3 (product CENTER, text TOP_RIGHT): no move within 5 % can reach a title zone that ends above the product', () => {
  const stage = { ...STAGE, text_placement: 'TOP_RIGHT' };
  const mask = productMask(); const plate = plateOf({ x0: 396, y0: 582, w: 280, h: 620 });
  const m2 = { ...mask, alpha: mask.alpha };
  for (const dx of [-54, -40, 0, 40, 54]) assert.equal(titleZoneFree({ stage, canvas: [W, H], box: plate.box, mask: m2, dx }).free, true, `dx ${dx}`);
});
