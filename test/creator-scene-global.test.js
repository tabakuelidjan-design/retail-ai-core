// GLOBAL scene completion (A/B B2, final attempt): the model decides TOGETHER the place of the product, the structure, the light and a compact text reserve, and restates every section they touch.
// The answers below are TEST DOUBLES (mechanical placeholders), not artistic results. OFFLINE (the script test needs Python, like the other scene tests).
import { materializeArchiveRun } from './helpers/archive-b2-y-run.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { sceneGlobalViolations, sceneGlobalInstruction, runGlobalClarification } from '../src/creative-autonomy/scene-clarify.js';
import { buildProductVisibleRequest, verifyTransmission } from '../src/creative-autonomy/product-visible-request.js';
import { buildProductSheet } from '../src/creative-autonomy/product-sheet.js';
import { loadMerchantCreativeBrand, resolveBrandProfile } from '../src/creative-autonomy/brand-profile.js';

const HERE = dirname(fileURLToPath(import.meta.url)); const FXD = new URL('./fixtures/creative-autonomy/archive-b2-y/', import.meta.url); const J = (f) => JSON.parse(readFileSync(new URL(f, FXD), 'utf8'));
const concept = J('concept.json'); const art = J('art_direction.json'); const stage = J('stage.json'); const FRAME_Y = J('frame_y.json');
const OPTIONS = { canvas_px: [1080, 1350], options: [
  { product_position: 'CENTER', product_framing: 'MEDIUM', box_share_of_frame: { left: 26, right: 68, top: 41, bottom: 90, width: 42, height: 49 }, free_left_share_of_width: 26, free_right_share_of_width: 32, fits_in_frame: true },
  { product_position: 'LEFT_THIRD', product_framing: 'CLOSE', box_share_of_frame: { left: -1, right: 51, top: 31, bottom: 92, width: 52, height: 61 }, free_left_share_of_width: -1, free_right_share_of_width: 49, fits_in_frame: false }] };
const GOOD = { idea: 'A bare weaving frame stands in an empty workshop and the battery rests beside it, carrying everything that is needed.', product_position: 'CENTER', product_framing: 'MEDIUM',
  structure: 'Five slender pale ash uprights, about twice as tall as the product and evenly spaced, stand behind the product and to its right, joined by two horizontal bars.', setting: 'A bare workshop with a smooth pale plaster floor and a plain plaster wall.',
  materials: 'Pale ash wood and smooth pale plaster, nothing else.', atmosphere: 'A cleared workshop, calm and ready.', light: 'Soft light from the left rakes across the uprights and the floor; the far right recedes into gentle shadow while the product stays lit.',
  text_reserve: { zone: 'TOP_LEFT', description: 'A compact corner at the top left of the frame, bare plaster wall under soft light.' }, elements: [{ zone: 'BACKGROUND', element: 'Five slender pale ash uprights' }, { zone: 'MIDGROUND', element: 'Two horizontal ash bars between the uprights' }, { zone: 'FOREGROUND', element: 'Faint dust motes in the left light' }],
  resolution: 'The foreground cord is dropped: it would read as a second cable.' };
const productFacts = { verified_references: ['20 000 mAh', '45W', 'FC-02'], lit_side_of_the_photograph: 'LEFT' };
const ask = (answers) => { const sent = []; const complete = async (instr) => { sent.push(instr); const a = answers[Math.min(sent.length - 1, answers.length - 1)]; return { text: typeof a === 'string' ? a : JSON.stringify(a), model: 'test-double', request_id: null, cost_eur: 0 }; }; complete.sent = sent; return complete; };
const run = (answers) => { const complete = ask(answers); return { complete, promise: runGlobalClarification({ complete, concept, artDirection: art, stage, placementOptions: OPTIONS, productFacts, sceneProhibitions: ['extra cable'] }) }; };

test('the instruction fixes ONLY the perspective and the side of the light (facts of the photograph); the position and the text zone are the model\'s, with MEASURED options as facts', () => {
  const i = sceneGlobalInstruction({ concept, artDirection: art, stage, placementOptions: OPTIONS, productFacts, sceneProhibitions: ['extra cable'] });
  assert.match(i.system, /WHAT IS FIXED/); assert.match(i.system, /no position of the product and no place of the text is imposed/); assert.match(i.system, /COMPACT \(a corner or a short band, not a full column\)/); assert.match(i.system, /fits_in_frame is false is not allowed/);
  for (const w of ['idea', 'light', 'atmosphere', 'materials', 'setting', 'elements', 'resolution', 'REPLACE']) assert.ok(i.system.includes(w), w);
  const u = JSON.parse(i.user); assert.deepEqual(Object.keys(u.stage), ['camera', 'key_light']); assert.deepEqual(u.stage.camera, { height: 'HIGH' }); assert.equal(u.placement_options.options.length, 2);
  assert.equal(u.art_direction.idea, art.rationale); assert.equal(u.contradictions_to_resolve.length, 1);
  assert.doesNotMatch(i.system + i.user.replace(/"art_direction".*?"depth_model"/s, ''), /left column|right third/i, 'no imposed position or zone is written by the code');
});

test('a coherent answer passes; the generic checks and ONE geometric fact catch what is plainly wrong, with no rule specific to a scene', () => {
  const v = (c) => sceneGlobalViolations(c, { placementOptions: OPTIONS }).map((x) => x.rule);
  assert.deepEqual(v(GOOD), []);
  assert.ok(v({ ...GOOD, elements: [...GOOD.elements, { zone: 'FOREGROUND', element: 'A short length of woven cord' }] }).includes('CABLE_LIKE_OBJECT_IN_SCENE'));
  assert.ok(v({ ...GOOD, materials: 'Pale ash wood and a woven cord.' }).includes('CABLE_LIKE_OBJECT_IN_SCENE'));
  assert.ok(v({ ...GOOD, structure: 'Five slender uprights stand behind the product.' }).includes('STRUCTURE_SCALE_MISSING'));
  assert.ok(v({ ...GOOD, text_reserve: { zone: 'TOP_RIGHT', description: 'A compact corner at the top left of the frame.' } }).includes('RESERVE_NOT_ON_ITS_OWN_SIDE'));
  assert.ok(v({ ...GOOD, product_position: 'LEFT_THIRD', product_framing: 'CLOSE' }).includes('PLACEMENT_DOES_NOT_FIT'));
  assert.ok(v({ ...GOOD, light: 'Une lumière douce venue de la gauche éclaire le sol.' }).includes('NOT_ENGLISH'));
  assert.deepEqual(v({ ...GOOD, idea: 'The frame proves that no extra cords are needed.' }), [], 'the IDEA of the concept may talk about cords: only the scene texts are checked');
});

test('ONE ask when coherent; at most ONE repair that names the refusals; two refusals stop with the evidence', async () => {
  const ok = run([GOOD]); await ok.promise; assert.equal(ok.complete.sent.length, 1);
  const bad = { ...GOOD, text_reserve: { zone: 'TOP_RIGHT', description: 'A corner at the top left.' } };
  const fixed = run([bad, GOOD]); const r = await fixed.promise; assert.equal(fixed.complete.sent.length, 2); assert.equal(r.history[0].violations[0].rule, 'RESERVE_NOT_ON_ITS_OWN_SIDE'); assert.match(fixed.complete.sent[1].system, /A previous answer was refused for these reasons/);
  const e = await run([bad, bad]).promise.then(() => null, (x) => x); assert.equal(e?.code, 'SCENE_GLOBAL_REFUSED'); assert.equal(e.history.length, 2);
});

test('the builder replaces EVERY concerned section by the answer: idea, light, atmosphere, materials, setting, framing, text reserve, elements once; STAGE accents and AD secondary elements are superseded and recorded', () => {
  const J2 = (f) => JSON.parse(readFileSync(join(HERE, 'fixtures', 'creative-autonomy', f), 'utf8'));
  const sheet = buildProductSheet({ definition: J2('product-sheets/remax-fc02.json'), snapshots: { 'shopify-remax-fc02-20261107.json': J2('shopify-remax-fc02-20261107.json') }, exam: J('examen.json') });
  const frame = { ...FRAME_Y, placement: { x0: 281, y0: 551, w: 457, h: 662 }, planned_body_center_x: 540 }; // a CENTER / MEDIUM frame
  const r = buildProductVisibleRequest({ concept, artDirection: art, stage, sheet, frame, brief: { format: 'INSTAGRAM_FEED_4_5' }, profile: resolveBrandProfile(loadMerchantCreativeBrand('habb')), freeDecisionsFirst: true, clarification: GOOD }); const p = r.prompt;
  for (const t of ['Idea: A bare weaving frame stands in an empty workshop', 'Light: Soft light from the left rakes across the uprights', 'Atmosphere: A cleared workshop, calm and ready', 'Materials: Pale ash wood and smooth pale plaster, nothing else', 'Setting: A bare workshop with a smooth pale plaster floor',
    'Calm area: A compact corner at the top left', 'Keep the upper left part of the frame calm', 'The product is at the centre of the frame', 'In the foreground: Faint dust motes in the left light']) assert.ok(p.includes(t), t);
  assert.equal((p.match(/dust motes/gi) ?? []).length, 1, 'the dust once'); assert.doesNotMatch(p, /woven cord|An accent:|hard, focused spot|cool grey|plinth|left column/i);
  assert.match(p, /Camera slightly above the product, medium framing/);
  const nt = r.not_transmitted.map((x) => x.field); for (const f of ['art_direction.rationale', 'art_direction.lighting_intent', 'art_direction.atmosphere', 'art_direction.material_language', 'stage.backdrop', 'stage.text_placement', 'stage.accent_lights[0]', 'stage.accent_lights[1]', 'art_direction.permitted_secondary_elements[0]', 'art_direction.permitted_secondary_elements[1]']) assert.ok(nt.includes(f), f);
  assert.equal(verifyTransmission(r).ok, true);
});

test('the script: --global --plan needs no frame, binds the placement options, the cut-out and the model in the id; --answer BUILDS the frame from the final composition and the request from the frame', () => {
  const base = join(HERE, 'fixtures', 'creative-autonomy', 'archive-b2-y'); const dir = mkdtempSync(join(tmpdir(), 'global-'));
  const env = { ...process.env }; for (const k of Object.keys(env)) if (/^(ALIBABA_|NORDLA_)/.test(k)) delete env[k]; delete env.NODE_OPTIONS;
  const rgba = process.env.NORDLA_TEST_RGBA; // the cut-out is a private merchant image: the end-to-end part runs only where it is available
  const args = (out, extra) => ['scripts/creative-autonomy-clarify.mjs', ...extra, '--global', '--run', materializeArchiveRun(base, dir), '--rgba', rgba ?? join(base, 'examen.json'), '--examen', join(base, 'examen.json'), '--product', 'remax-fc02', '--out', out];
  if (!rgba) { const r = spawnSync(process.execPath, ['scripts/creative-autonomy-clarify.mjs', '--plan', '--global', '--run', materializeArchiveRun(base, dir), '--examen', join(base, 'examen.json'), '--product', 'remax-fc02', '--out', join(dir, 'x')], { cwd: join(HERE, '..'), env, encoding: 'utf8' }); assert.equal(r.status, 2); assert.match(r.stderr, /MISSING_ARGUMENT.*rgba/s); return; }
  const sp = (a, e = env) => spawnSync(process.execPath, a, { cwd: join(HERE, '..'), env: e, encoding: 'utf8', timeout: 180_000 });
  const p1 = JSON.parse(sp(args(join(dir, 'p1'), ['--plan'])).stdout); const p2 = JSON.parse(sp(args(join(dir, 'p2'), ['--plan', '--max-spend-eur', '0.10'])).stdout);
  assert.match(p1.plan_id, /^cl-/); assert.notEqual(p1.plan_id, p2.plan_id); assert.equal(p1.placement_options_count, 9);
  const ans = join(dir, 'answer.json'); writeFileSync(ans, JSON.stringify(GOOD));
  const r = sp(args(join(dir, 'a'), ['--answer', ans])); assert.equal(r.status, 0, r.stderr.slice(0, 400)); assert.ok(existsSync(join(dir, 'a', 'frame', 'frame_final.png')));
  const meta = JSON.parse(readFileSync(join(dir, 'a', 'frame', 'frame_final.json'), 'utf8')); assert.equal(meta.built_from_stage.product_position, 'CENTER'); assert.equal(meta.built_from_stage.framing, 'MEDIUM');
});
