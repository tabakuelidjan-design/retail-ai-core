// PRODUCT_VISIBLE request, free-decisions-first mode (opt-in): the free decisions of the art director are authoritative; STAGE's closed tables only fill what the free text does not state.
// Real case: the B2 text run "Y" (the empty loom), archived. OFFLINE.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildProductVisibleRequest, verifyTransmission, positionOfFrame, roomWordsInFreeText } from '../src/creative-autonomy/product-visible-request.js';
import { buildProductSheet } from '../src/creative-autonomy/product-sheet.js';
import { loadMerchantCreativeBrand, resolveBrandProfile } from '../src/creative-autonomy/brand-profile.js';

const FX = new URL('./fixtures/creative-autonomy/', import.meta.url); const J = (f) => JSON.parse(readFileSync(new URL(f, FX), 'utf8'));
const concept = J('archive-b2-y/concept.json'); const art = J('archive-b2-y/art_direction.json'); const stage = J('archive-b2-y/stage.json');
const sheet = buildProductSheet({ definition: J('product-sheets/remax-fc02.json'), snapshots: { 'shopify-remax-fc02-20261107.json': J('shopify-remax-fc02-20261107.json') }, exam: { tonal_class: 'CLAIR', luminance: { mean: 0.73 }, lit_side: { lr: 0.104, side: 'LEFT' }, ground_contact: { drop: 0.1655 } } });
const profile = resolveBrandProfile(loadMerchantCreativeBrand('habb'));
// the FIXED frame of the A/B comparison: the product is at the centre (box 336..690 of 1080)
const FRAME = { canvas: [1080, 1350], planned_body_lowest_point_y: 837, placement: { x0: 336, y0: 380, w: 354, h: 513 } };
const build = (over = {}, a = art, s = stage) => buildProductVisibleRequest({ concept, artDirection: a, stage: s, sheet, frame: FRAME, brief: { format: 'INSTAGRAM_FEED_4_5' }, profile, ...over });

test('DEFAULT unchanged: the closed props, the table Setting sentence and STAGE\'s position are all sent (what the B2 run produced)', () => {
  const r = build(); const p = r.prompt;
  assert.equal(r.free_decisions_first, false);
  assert.match(p, /The product is on the right third of the frame/); assert.match(p, /A low-scale concrete plinth beneath the product/); assert.match(p, /A high-scale paper white panel behind the product/);
  assert.match(p, /A low-scale navy cylinder in the foreground on the left/); assert.match(p, /Setting: a wall meeting the floor behind it in cool grey, a matte surface underfoot/);
  assert.match(p, /The product stands on a continuous floor/);
});

test('FREE FIRST: the substitutes, the contradicting Setting sentence and the wrong position are gone; the free decisions are all still there, verbatim', () => {
  const r = build({ freeDecisionsFirst: true }); const p = r.prompt;
  for (const gone of [/plinth/i, /paper white/i, /navy cylinder/i, /Setting:/, /right third/, /cool grey/]) assert.doesNotMatch(p, gone, String(gone));
  assert.match(p, /The product is at the centre of the frame/); assert.equal((p.match(/The product stands on/g) ?? []).length, 1, 'ONE support sentence');
  for (const kept of ['Tall pale ash wood uprights forming a rhythmic skeletal frame in the background', 'Horizontal ash wood tension bars crossing between the uprights', 'A single short length of matte woven cord resting on the lowest wooden beam', 'Smooth pale plaster floor extending under the wooden frame', 'A cleared artisan workshop where the weaving frame stands stripped of every thread', 'Pale ash wood with visible grain, smooth plaster floor']) assert.ok(p.includes(kept), kept);
  assert.equal(verifyTransmission(r).ok, true); assert.equal(r.free_decisions_first, true);
});

test('every omission is recorded with its provenance, and STAGE\'s own "wanted but not available" is attached to the dropped props', () => {
  const nt = build({ freeDecisionsFirst: true }).not_transmitted;
  const pos = nt.find((x) => x.field === 'stage.camera.product_position'); assert.match(pos.reason, /RIGHT_THIRD.*48%.*CENTER/);
  const props = nt.filter((x) => x.field.startsWith('stage.props[')); assert.equal(props.length, 4);
  for (const x of props) { assert.match(x.reason, /describe the scene a second time/); assert.ok(x.stage_wanted_but_not_available.some((w) => /ash wood/.test(w)), 'the substitution is explained by STAGE itself'); }
  assert.match(props[0].reason, /PLINTH is never a second support/);
  const bd = nt.find((x) => x.field === 'stage.backdrop'); assert.match(bd.reason, /workshop, plaster, floor/); assert.match(bd.reason, /WALL_AND_FLOOR.*COOL_GREY.*MATTE/);
});

test('the tables still FILL what the free text does not state: no room words keeps the Setting sentence; no scene elements keeps the props; a missing frame box keeps STAGE\'s position', () => {
  const quiet = { ...art, atmosphere: 'A calm mood of readiness.', material_language: 'Honest craft texture.', permitted_secondary_elements: [], narrative_elements: art.narrative_elements.map((e) => ({ ...e, element: 'Tall pale uprights forming a rhythmic frame' })) };
  assert.deepEqual(roomWordsInFreeText(quiet), []); assert.match(build({ freeDecisionsFirst: true }, quiet).prompt, /Setting: a wall meeting the floor behind it in cool grey/);
  const noElements = { ...art, narrative_elements: [] };
  assert.match(build({ freeDecisionsFirst: true }, noElements).prompt, /A low-scale concrete plinth beneath the product/);
  assert.match(build({ freeDecisionsFirst: true, frame: { ...FRAME, placement: { h: 513 } } }).prompt, /The product is on the right third of the frame/);
});

test('position of the frame: thirds by the centre of the planned box', () => {
  const at = (x0, w) => positionOfFrame({ canvas: [1000, 1000], placement: { x0, w } });
  assert.deepEqual([at(0, 300).third, at(350, 300).third, at(700, 300).third], ['LEFT_THIRD', 'CENTER', 'RIGHT_THIRD']);
  assert.equal(at(336, 354).centre_x_share, 0.513); assert.equal(positionOfFrame({ canvas: [1000, 1000], placement: { h: 1 } }), null);
  assert.deepEqual(roomWordsInFreeText(art).sort(), ['floor', 'plaster', 'workshop']);
});
