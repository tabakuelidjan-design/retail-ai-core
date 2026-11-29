// Decor preparation (2026-11-07): the request of the decor keeps Nordla's free decisions, says the product's generic mentions as the reserved area, keeps the negatives compatible with the decided light,
// reports what cannot be transmitted; the text-only step stops before the image call; the replay serves the same answers and refuses any other prompt. Offline, no network, no cost.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, readFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildSceneRequest, verifySceneTransmission } from '../src/creative-autonomy/scene-engine.js';
import { reformulateProductMentions } from '../src/creative-autonomy/product-free-screen.js';
import { buildProductEditPrompt } from '../src/marketing-creative/alibaba/qwen-image-edit.js';
import { createPrepareEngines, writePrepared, createReplayTextPort, guardEditAgainstPrepared, PREPARED_CODE, REPLAY_DIVERGED } from '../src/creative-autonomy/decor-preparation.js';
import { resolveBrandProfile, loadMerchantCreativeBrand } from '../src/creative-autonomy/brand-profile.js';

const stage = { camera: { height: 'LOW', framing: 'MEDIUM', product_position: 'CENTER' }, key_light: { kind: 'SOFTBOX', side: 'LEFT', intensity: 'MEDIUM', temperature: 'COOL' }, backdrop: 'WALL_AND_FLOOR', backdrop_tone: 'CHARCOAL', floor_finish: 'MATTE' };
const concept = { central_idea: 'a calm concrete hall', visual_metaphor: 'light through haze' };
const art = {
  atmosphere: 'Quiet concrete hall with volumetric haze; the product stands calm',
  material_language: 'raw concrete blocks, brushed steel',
  lighting_intent: 'Shafts of light through haze falling on the product, soft glow on the floor',
  narrative_elements: [{ element: 'stacked concrete blocks', zone: 'BACKGROUND' }, { element: 'a cable coiled in front', zone: 'FOREGROUND' }],
  forbidden_decorative_noise: ['lens flare', 'plants'],
};
const build = (a = art) => buildSceneRequest({ concept, artDirection: a, stage, width: 1080, height: 1350, n: 2, productless: true, profile: resolveBrandProfile(loadMerchantCreativeBrand('habb')), zone: null });

test('a generic mention of the product is said as the reserved area, a part of the product is still dropped and reported', () => {
  assert.equal(reformulateProductMentions('the light grazes the product'), 'the light grazes the reserved area');
  assert.equal(reformulateProductMentions("l'objet reste calme"), 'the reserved area reste calme');
  const r = build(); const rep = r.execution.transmission_report;
  assert.match(r.scene, /falling on the reserved area/);
  assert.ok(rep.reformulated.some((x) => x.field === 'art_direction.lighting_intent'));
  assert.ok(rep.essential_not_transmitted.some((x) => x.field === 'art_direction.narrative_elements[1]' && x.reason === 'NAMES_A_PART_OF_THE_PRODUCT_OR_A_PERSON'), 'the cable element cannot be transmitted and is reported');
  assert.doesNotMatch(r.scene, /cable/i);
});

test('the free choices of composition, materials and light reach the generator whole, and the proof re-reads them', () => {
  const r = build();
  for (const text of ['volumetric haze', 'raw concrete blocks, brushed steel', 'Shafts of light through haze', 'stacked concrete blocks']) assert.ok(r.scene.includes(text), text);
  const proof = verifySceneTransmission(r);
  assert.ok(proof.ok); assert.ok(proof.checked >= 4);
  const long = build({ ...art, atmosphere: `${'Quiet hall. '.repeat(60)}end` });
  assert.ok(long.execution.transmission_report.truncated.some((x) => x.field === 'art_direction.atmosphere'), 'a cut is reported, never silent');
});

test('the negatives stay compatible with the decided light, and the tenant exclusions are never dropped', () => {
  const r = build();
  assert.ok(!r.forbid.includes('artificial glow') && !r.forbid.includes('lens flare'));
  assert.ok(r.execution.transmission_report.negatives_dropped_for_light.some((x) => x.term === 'artificial glow'));
  for (const t of resolveBrandProfile(loadMerchantCreativeBrand('habb')).scene_negative_terms) assert.ok(r.forbid.includes(t), `${t} kept`);
  const calm = build({ ...art, atmosphere: 'Quiet concrete hall', lighting_intent: 'Soft even light on the floor' });
  assert.ok(calm.forbid.includes('artificial glow') && calm.forbid.includes('lens flare'), 'without a decided light effect the universal negatives stay');
});

test('the preparation stops before the image call and writes the final request; the replay serves the same answers and guards the prompt', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'decor-prep-'));
  const plate = { canvas: [1080, 1350], box: { x0: 380, y0: 700, w: 320, h: 420 }, contact_front: [540, 1120] };
  const engines = createPrepareEngines({ local: { name: {} }, profile: resolveBrandProfile(loadMerchantCreativeBrand('habb')), variants: 2, python: 'python', scriptsDir: 'scripts', run: () => `noise\n${JSON.stringify(plate)}` });
  assert.equal(engines.productless, true);
  await assert.rejects(engines.render({ stage, concept, artDirection: art, canvas: { width: 1080, height: 1350 }, stagePath: 's', examPath: 'e', rgbaPath: 'r', outPath: join(dir, 'decor.png') }), (e) => e.code === PREPARED_CODE);
  const req = JSON.parse(readFileSync(join(dir, 'decor_request.json'), 'utf8'));
  assert.ok(req.final_prompt.includes('Shafts of light through haze') && req.proof_of_transmission.ok);
  assert.match(req.image_call.sent_to_the_model, /no product pixel/);
  // archived text answers
  const brain = join(dir, 'brain-calls'); mkdirSync(brain);
  writeFileSync(join(brain, '01-FRAME.request.json'), JSON.stringify({ system: 'S1', user: 'U1' })); writeFileSync(join(brain, '01-FRAME.response.txt'), '{"a":1}');
  writeFileSync(join(brain, '02-IDEATE.request.json'), JSON.stringify({ system: 'S2', user: 'U2' })); writeFileSync(join(brain, '02-IDEATE.response.txt'), '{"b":2}');
  const out = join(dir, 'out'); mkdirSync(out);
  const prepared = writePrepared({ brainCallsDir: brain, decorRequestPath: join(dir, 'decor_request.json'), outDir: out, preparedPlanId: 'trial-x', product: 'remax-fc02' });
  assert.equal(prepared.text_calls.length, 2);
  const port = createReplayTextPort(out);
  assert.equal((await port.text({ system: 'S1', user: 'U1' })).text, '{"a":1}');
  assert.equal((await port.text({ system: 'S1', user: 'CHANGED' }).catch((e) => e.code)), REPLAY_DIVERGED);
  // the guard: the very same request passes, another one is refused before any call
  let sent = 0; const guarded = guardEditAgainstPrepared(async () => { sent += 1; return 'ok'; }, prepared);
  const same = JSON.parse(JSON.stringify(req.structured_request));
  assert.equal(buildProductEditPrompt(same).prompt, req.final_prompt);
  assert.equal(await guarded({ request: same }), 'ok'); assert.equal(sent, 1);
  await assert.rejects(guarded({ request: { ...same, scene: `${same.scene}. A different sentence` } }), (e) => e.code === REPLAY_DIVERGED);
  assert.equal(sent, 1, 'no image call for a prompt that was not read');
});
