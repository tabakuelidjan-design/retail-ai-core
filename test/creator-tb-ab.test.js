// A/B comparison, ARM B: the same call as arm A, differing by the photographic direction ONLY. OFFLINE: no network, no key, no Python.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { T1, buildT1Plan } from '../src/creative-autonomy/full-power-tower.js';
import { B0_NEGATIVE } from '../src/creative-autonomy/full-power-b0.js';
import { buildTbPlan, buildTbRequest } from '../src/creative-autonomy/full-power-tower-b.js';
import { runTb } from '../src/creative-autonomy/full-power-tower-b-run.js';
import { T1_FRAME_ASSET_REF } from '../src/creative-autonomy/full-power-tower-run.js';
import { loadAlibabaCreativeConfig, MemoryCallJournal, MemoryOutputStore } from '../src/marketing-creative/alibaba/index.js';

const sha256 = (b) => createHash('sha256').update(b).digest('hex');
const png = (w, h) => { const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]); const ihdr = Buffer.alloc(25); ihdr.writeUInt32BE(13, 0); ihdr.write('IHDR', 4); ihdr.writeUInt32BE(w, 8); ihdr.writeUInt32BE(h, 12); return Buffer.concat([sig, ihdr]); };
const FRAME = Buffer.concat([png(1080, 1350), Buffer.from('frame-t1')]);
const META = { canvas: [1080, 1350], planned_body_lowest_point_y: 837, product_cutout_sha256: sha256('cutout'), placement: { x0: 336, y0: 380, w: 354, h: 513 }, background_grey: 118 };
const H = { builderSha256: 'b'.repeat(64), tbBuilderSha256: 't'.repeat(64), adapterSha256: 'a'.repeat(64), runnerSha256: 'r'.repeat(64) };
const PROMPT = `Premium advertising photograph, 4:5 portrait. Idea: ${'a decision of the art director, '.repeat(12)}Keep the frame, the proportions, and the exact position and size of the product in image 1.`;
const PREPARED = sha256('prepared.json bytes');
const planB = (over = {}) => buildTbPlan({ frameBytes: FRAME, frameMeta: META, prompt: PROMPT, preparedSha256: PREPARED, ...H, ...over });
const planA = () => buildT1Plan({ frameBytes: FRAME, frameMeta: META, builderSha256: H.builderSha256, adapterSha256: H.adapterSha256, runnerSha256: H.runnerSha256 });

test('ARM B differs from arm A by the direction ONLY: same frame, cut-out, parameters, model, region, scope, ceiling, negative prompt and cost', () => {
  const a = planA(); const b = planB();
  assert.deepEqual(b.identity.parameters, a.identity.parameters); assert.deepEqual(b.money, a.money); assert.deepEqual(b.frame, a.frame);
  for (const k of ['model', 'provider', 'region', 'scope', 'operation', 'purpose', 'input_image_sha256', 'product_cutout_sha256', 'ceiling_eur', 'negative_prompt_sha256', 'adapter_sha256', 'runner_sha256']) assert.equal(b.identity[k], a.identity[k], k);
  assert.equal(b.request.negative_prompt, B0_NEGATIVE); assert.equal(b.request.negative_prompt, a.request.negative_prompt);
  for (const k of ['size', 'n', 'seed', 'capability', 'purpose', 'kind', 'text_policy']) assert.equal(b.request[k], a.request[k], k);
  assert.notEqual(b.request.prompt, a.request.prompt); assert.notEqual(b.identity.prompt_sha256, a.identity.prompt_sha256);
  assert.equal(b.money.image_call_usd, 0.07151); assert.equal(b.money.text_calls, 0); assert.equal(T1.n, 2);
  assert.match(b.plan_id, /^tb-[0-9a-f]{16}$/); assert.notEqual(b.plan_id.slice(3), a.plan_id.slice(3));
});

test('ARM B plan id: stable, and changed by the prompt, the prepared text run, the frame, the cut-out, and the sources of both builders, the adapter and the runner', () => {
  const base = planB().plan_id; assert.equal(planB().plan_id, base);
  assert.notEqual(planB({ prompt: `${PROMPT} x` }).plan_id, base); assert.notEqual(planB({ preparedSha256: sha256('another') }).plan_id, base);
  assert.notEqual(planB({ frameBytes: Buffer.from('other frame') }).plan_id, base); assert.notEqual(planB({ frameMeta: { ...META, product_cutout_sha256: sha256('other') } }).plan_id, base);
  for (const k of ['builderSha256', 'tbBuilderSha256', 'adapterSha256', 'runnerSha256']) assert.notEqual(planB({ [k]: 'z'.repeat(64) }).plan_id, base, k);
});

test('ARM B refuses to exist without the prepared text run, or with an empty prompt', () => {
  assert.throws(() => planB({ preparedSha256: null }), /preparedSha256/); assert.throws(() => buildTbRequest({ prompt: 'short' }), /prepared prompt/);
});

const cfg = loadAlibabaCreativeConfig({ ALIBABA_MODEL_STUDIO_API_KEY: 'sk-test-0123456789abcdef-NEVER-LEAK', ALIBABA_MODEL_STUDIO_WORKSPACE_ID: 'ws-test123' });
const authz = (bytes = FRAME) => ({ kind: 'EXTERNAL_MEDIA_AUTHORIZATION', authorization_id: 'authz://habb/scene-tb/test', purpose_note: 'test', asset: { asset_ref: T1_FRAME_ASSET_REF, asset_sha256: sha256(bytes), data_class: 'MERCHANT_PRIVATE_MEDIA', contains_personal_data: false, contains_face: false }, provider: { provider_id: 'alibaba-cloud-model-studio', region: 'eu-central-1' }, purpose: 'NORDLA_SCENE_PRODUCTION', allowed_operations: ['IMAGE_EDIT'], transmissible: 'THE_FRAME_NAMED_ABOVE_ONLY_FOR_THIS_PURPOSE', retention: { standard_inference_retention_days_max: 30, zdr_status: 'NOT_CONFIRMED', zdr_claimed: false, zdr_evidence_ref: null, acknowledged: true }, authorization: { revoked: false }, state: { draft: false, activated_by: 'test' }, global_policy: { changed_by_this_record: false } });
function fakeProvider() {
  const calls = [];
  const fn = async (url, init = {}) => {
    calls.push({ url, method: init.method, body: init.body });
    if (init.method === 'POST') return { ok: true, status: 200, headers: { get: () => 'application/json' }, async text() { return JSON.stringify({ request_id: 'r', output: { choices: [{ finish_reason: 'stop', message: { content: [{ image: 'https://r.example.com/a.png?x=1' }, { image: 'https://r.example.com/b.png?x=1' }] } }] }, usage: { output_image_count: 2, input_image_count: 1 } }); } };
    return { ok: true, status: 200, headers: { get: () => 'image/png' }, async arrayBuffer() { return new Uint8Array(png(1080, 1350)).buffer; } };
  };
  fn.calls = calls; return fn;
}
const run = (over = {}) => {
  const fetchImpl = fakeProvider(); const journal = new MemoryCallJournal();
  return { fetchImpl, journal, promise: () => runTb({ frameBytes: FRAME, frameMeta: META, prompt: PROMPT, preparedSha256: PREPARED, authorizedPlanId: planB().plan_id, ...H, config: cfg, authorization: authz(), journal, outputStore: new MemoryOutputStore(), fetchImpl, now: (() => { let t = 0; return () => (t += 1000); })(), ...over }) };
};

test('ARM B SIMULATED SEND: the frame, the prepared text, arm A\'s negative prompt and arm A\'s parameters, exactly; cost under the ceiling', async () => {
  const { fetchImpl, promise } = run(); const out = await promise();
  const posts = fetchImpl.calls.filter((c) => c.method === 'POST'); assert.equal(posts.length, 1); const body = JSON.parse(posts[0].body); const content = body.input.messages[0].content;
  assert.equal(body.model, 'qwen-image-3.0-pro'); assert.equal(content[0].image, `data:image/png;base64,${FRAME.toString('base64')}`); assert.equal(content[1].text, PROMPT);
  assert.deepEqual(body.parameters, { n: 2, size: '1080*1350', negative_prompt: B0_NEGATIVE, prompt_extend: false, watermark: false, seed: 424242 });
  assert.equal(out.outputs.length, 2); assert.ok(out.result.cost_eur_estimated <= T1.ceiling_eur);
});

test('ARM B: another plan id, another prompt, another prepared run or another frame blocks the call before anything is sent', async () => {
  for (const over of [{ authorizedPlanId: 'tb-0000000000000000' }, { authorizedPlanId: undefined }, { prompt: `${PROMPT} edited` }, { preparedSha256: sha256('x') }, { frameBytes: Buffer.concat([FRAME, Buffer.from('x')]) }, { runnerSha256: 'c'.repeat(64) }]) {
    const { fetchImpl, journal, promise } = run(over); const e = await promise().then(() => null, (x) => x);
    assert.equal(e?.code, 'PLAN_ID_MISMATCH'); assert.equal(fetchImpl.calls.length, 0); assert.equal(journal.entries?.length ?? 0, 0);
  }
});

// ---- the TEXT preparation of arm B: the request is built from Nordla's decisions on the FIXED frame of arm A; nothing is sent
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createProductVisiblePrepareEngines } from '../src/creative-autonomy/product-visible-preparation.js';
import { PREPARED_CODE } from '../src/creative-autonomy/decor-preparation.js';
import { loadMerchantCreativeBrand, resolveBrandProfile } from '../src/creative-autonomy/brand-profile.js';
import { D3 } from './fixtures/creator-c1/remax-directions.js';
import { buildProductVisibleRequest, verifyTransmission } from '../src/creative-autonomy/product-visible-request.js';
import { buildProductSheet } from '../src/creative-autonomy/product-sheet.js';
import { abInvariantsText } from '../src/creative-autonomy/full-power-tower-b.js';
import { buildT1Prompt } from '../src/creative-autonomy/full-power-tower.js';
import { nonEnglishProblems } from '../src/creative-autonomy/generator-language.js';

const FXD = new URL('./fixtures/creative-autonomy/', import.meta.url);
const J = (f) => JSON.parse(readFileSync(new URL(f, FXD), 'utf8'));
test('ARM B TEXT PREPARATION: decisions + the fixed frame of arm A -> the final request, written, nothing sent; negative prompt is arm A\'s; 38% and 62% come from the frame', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'tb-prep-')); const examPath = join(dir, 'examen.json');
  writeFileSync(examPath, JSON.stringify({ tonal_class: 'CLAIR', luminance: { mean: 0.73 }, lit_side: { lr: 0.104, side: 'LEFT' }, ground_contact: { drop: 0.1655 } }));
  const eng = createProductVisiblePrepareEngines({ local: { name: {} }, profile: resolveBrandProfile(loadMerchantCreativeBrand('habb')), frameMeta: META,
    productVisible: { definition: J('product-sheets/remax-fc02.json'), snapshots: { 'shopify-remax-fc02-20261107.json': J('shopify-remax-fc02-20261107.json') } } });
  assert.equal(eng.productless, false); assert.ok(eng.productVisible?.definition);
  // French decisions (as the model wrote them before this change) are refused BEFORE any request is built: the generator-bound texts must be English, written by the model
  const refused = await eng.render({ stage: D3.stage, concept: D3.concept, artDirection: D3.art, examPath, outPath: join(dir, 'x.png') }).then(() => null, (x) => x);
  assert.equal(refused?.code, 'GENERATOR_TEXT_NOT_ENGLISH');
  const art = { ...D3.art, atmosphere: 'A calm, graphic stage where one soft beam of light carries the whole picture.', material_language: 'Matte graphite stone, brushed steel edges and a smooth plaster wall.',
    lighting_intent: 'A single wide soft source from the left, a little haze in the air, the wall behind the product kept darker so the pale outline reads.', rationale: 'The power bank stands alone on a stone ledge in a beam of light, calm and precise, the way a precious tool is shown.',
    narrative_elements: D3.art.narrative_elements.map((n) => ({ ...n, element: 'a long raking streak of light across the stone floor' })), permitted_secondary_elements: ['a faint haze in the air'] };
  const e = await eng.render({ stage: D3.stage, concept: D3.concept, artDirection: art, examPath, outPath: join(dir, 'x.png') }).then(() => null, (x) => x);
  assert.equal(e?.code, PREPARED_CODE);
  const req = JSON.parse(readFileSync(join(dir, 'decor_request.json'), 'utf8'));
  assert.equal(req.final_negative_prompt, B0_NEGATIVE); assert.equal(req.negative_sha256, sha256(B0_NEGATIVE)); assert.equal(req.prompt_sha256, sha256(req.final_prompt));
  assert.match(req.final_prompt, /about 38% of the frame height/); assert.match(req.final_prompt, /about 62%/); assert.equal(req.proof_of_transmission.ok, true);
  assert.ok(req.proof_of_transmission.checked >= 12); assert.notEqual(req.negative_prompt_of_the_decisions_not_sent, undefined);
  // the idea sentence is the model's own English rationale (not the French concept); the invariants and prohibitions are arm A's, byte for byte
  assert.ok(req.final_prompt.includes(art.rationale.replace(/\.$/, ''))); assert.ok(!req.final_prompt.includes(D3.concept.central_idea.slice(0, 30)));
  assert.ok(req.final_prompt.endsWith(abInvariantsText())); assert.ok(buildT1Prompt({ canvas: [1080, 1350], baseTipY: 837 }).endsWith(abInvariantsText()));
  assert.match(req.final_prompt, /"45W", "REMAX" and "20000mAh"/); assert.equal(nonEnglishProblems(art).length, 0);
  // and it is a valid arm B request: the plan accepts it
  assert.match(buildTbPlan({ frameBytes: FRAME, frameMeta: META, prompt: req.final_prompt, preparedSha256: PREPARED, ...H }).plan_id, /^tb-/);
});

const HABB_PROFILE = resolveBrandProfile(loadMerchantCreativeBrand('habb'));
test('the request builder: default unchanged; ideaFromRationale and invariantsText replace exactly their sections and are recorded in the proof', () => {
  const FX = new URL('./fixtures/creative-autonomy/', import.meta.url); const J = (f) => JSON.parse(readFileSync(new URL(f, FX), 'utf8'));
  const sheet = buildProductSheet({ definition: J('product-sheets/remax-fc02.json'), snapshots: { 'shopify-remax-fc02-20261107.json': J('shopify-remax-fc02-20261107.json') }, exam: { tonal_class: 'CLAIR', luminance: { mean: 0.73 }, lit_side: { lr: 0.104, side: 'LEFT' }, ground_contact: { drop: 0.1655 } } });
  const FRAME = { canvas: [1080, 1350], planned_body_lowest_point_y: 837, placement: { h: 513 } };
  const art = { ...D3.art, rationale: 'The power bank stands alone on a stone ledge in a beam of light.' };
  const base = buildProductVisibleRequest({ concept: D3.concept, artDirection: art, stage: D3.stage, sheet, frame: FRAME, brief: { format: 'INSTAGRAM_FEED_4_5' }, profile: HABB_PROFILE });
  assert.ok(base.prompt.includes(D3.concept.central_idea.replace(/[.\s]+$/, ''))); assert.ok(!base.prompt.includes('stone ledge'));
  const TAIL = 'Image 1 is the only reference for the product. Keep the product exactly as in image 1: its shape and "45W". Add no brand marks.';
  const ab = buildProductVisibleRequest({ concept: D3.concept, artDirection: art, stage: D3.stage, sheet, frame: FRAME, brief: { format: 'INSTAGRAM_FEED_4_5' }, profile: HABB_PROFILE, ideaFromRationale: true, invariantsText: TAIL });
  assert.ok(ab.prompt.includes('Idea: The power bank stands alone on a stone ledge in a beam of light.')); assert.ok(!ab.prompt.includes(D3.concept.central_idea.slice(0, 30)));
  assert.ok(ab.prompt.endsWith(TAIL)); assert.ok(!ab.prompt.includes('every printed mark, port, socket and cable it carries'));
  assert.ok(ab.transmission.some((t) => t.field === 'art_direction.rationale' && t.kind === 'VERBATIM')); assert.equal(verifyTransmission(ab).ok, true);
  assert.throws(() => buildProductVisibleRequest({ concept: D3.concept, artDirection: { ...D3.art, rationale: '' }, stage: D3.stage, sheet, frame: FRAME, profile: HABB_PROFILE, ideaFromRationale: true }), /rationale/);
});
