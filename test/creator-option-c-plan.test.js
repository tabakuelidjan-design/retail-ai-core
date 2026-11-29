// OPTION C: the plan of the call with TWO input images (the frame, then a quality reference). OFFLINE.
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildTcPlan, buildTcPrompt, TC } from '../src/creative-autonomy/full-power-tower-c.js';
import { T1 } from '../src/creative-autonomy/full-power-tower.js';

const meta = { canvas: [1080, 1350], placement: { x0: 504, y0: 551, w: 457, h: 662 }, planned_body_lowest_point_y: 1134, planned_body_center_x: 767, product_cutout_sha256: 'c'.repeat(64) };
const frame = Buffer.from('frame-bytes'); const ref = Buffer.from('reference-bytes');
const plan = (over = {}) => buildTcPlan({ frameBytes: frame, frameMeta: meta, referenceBytes: ref, builderSha256: 'a'.repeat(64), tcBuilderSha256: 'b'.repeat(64), adapterSha256: 'd'.repeat(64), runnerSha256: 'e'.repeat(64), ...over });

test('TC-1 the plan id is content-addressed over BOTH images, their order and the prompt; the reference is required', () => {
  const p = plan(); assert.match(p.plan_id, /^tc-[0-9a-f]{16}$/);
  assert.equal(plan().plan_id, p.plan_id, 'deterministic');
  assert.notEqual(plan({ referenceBytes: Buffer.from('another-reference') }).plan_id, p.plan_id, 'the reference bytes are in the identity');
  assert.notEqual(plan({ frameBytes: Buffer.from('another-frame') }).plan_id, p.plan_id, 'the frame bytes are in the identity');
  assert.notEqual(plan({ adapterSha256: 'f'.repeat(64) }).plan_id, p.plan_id, 'the adapter source is in the identity');
  assert.deepEqual(p.identity.input_images.map((i) => i.role), ['PRODUCT_FRAME', 'QUALITY_REFERENCE']); assert.equal(p.reference.asset_ref, TC.reference_asset_ref);
  assert.throws(() => plan({ referenceBytes: null }), /referenceBytes is required/);
});

test('TC-2 the money counts TWO input images and fits the ceiling; same output parameters as the A/B arms', () => {
  const p = plan(); assert.equal(p.money.input_images, 2); assert.equal(p.money.MAX_authorised_eur_ledger_basis, 0.0743); assert.equal(p.money.CEILING_application_eur, 0.1); assert.equal(p.money.CEILING_fits, true);
  assert.deepEqual(p.identity.parameters, { n: T1.n, size: T1.size, seed: T1.seed, prompt_extend: false, watermark: false });
  assert.equal(p.request.n, 2); assert.match(p.request.negative_prompt, /second product/);
});

test('TC-3 the text gives the role of each image, the geometry of the frame, the palette and the product invariants; the reference is never a scene to copy', () => {
  const t = buildTcPrompt({ frameMeta: meta });
  for (const w of ['Image 1 is the product photograph', 'Image 2 is a visual reference for the quality of the photograph', 'on the right third of the frame', 'about 49% of the frame height', 'about 84% of the frame height', 'Do not copy its objects, its architecture or its layout', 'Design the setting and the lighting yourself', 'deep navy, terracotta, cool greys, white and near-black', 'no beige, cream or sand', 'the woven loop cable at the top left and the hanging cable with its USB-C connector', 'Do not redraw, recolour, relight, move or retouch the product']) assert.ok(t.includes(w), w);
  assert.doesNotMatch(t, /perfume|concrete|aperture|stacked|blocks|shaft/i, 'no content of the reference is named or requested');
});

test('TC-4 a composition chosen by Nordla goes into the prompt verbatim (idea, setting, layout, materials, atmosphere, light, elements by zone, calm area); the plan id binds it; without a composition the text is unchanged', () => {
  const comp = { idea: 'A graphic still life.', setting: 'A bare hall.', structure: 'Two tall planes and a low block.', materials: 'Matte plaster and ceramic.', atmosphere: 'Calm.', light: 'A wide soft light from the left.', text_reserve: { zone: 'TOP_LEFT', description: 'A compact corner.' }, elements: [{ zone: 'BACKGROUND', element: 'A tall plane.' }, { zone: 'MIDGROUND', element: 'A low block.' }] };
  const t = buildTcPrompt({ frameMeta: meta, composition: comp });
  for (const w of ['Idea: A graphic still life.', 'Setting: A bare hall.', 'Layout: Two tall planes and a low block.', 'Materials: Matte plaster and ceramic.', 'Light: A wide soft light from the left.', 'In the middle ground: A low block.', 'In the background: A tall plane.', 'Calm area: A compact corner.', 'upper left part of the frame calm', 'Image 2: use it only as a reference']) assert.ok(t.includes(w), w);
  assert.ok(t.indexOf('In the middle ground') < t.indexOf('In the background'), 'zones in the builder order');
  assert.ok(!t.includes('Design the setting and the lighting yourself'));
  assert.notEqual(plan({ composition: comp }).plan_id, plan().plan_id); assert.equal(plan({ composition: comp }).identity.composition_sha256.length, 64);
  assert.notEqual(plan({ composition: { ...comp, light: 'A hard light.' } }).plan_id, plan({ composition: comp }).plan_id);
  assert.ok(buildTcPrompt({ frameMeta: meta }).includes('Design the setting and the lighting yourself'));
});
