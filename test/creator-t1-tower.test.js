// "Qwen full power" T1 (direction A, Pierre bleue): request, cost, plan id and simulated send, OFFLINE. No network, no key, no Python.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { T1, buildT1Plan, buildT1Prompt, buildT1Request } from '../src/creative-autonomy/full-power-tower.js';
import { B0_NEGATIVE } from '../src/creative-autonomy/full-power-b0.js';
import { runT1, T1_FRAME_ASSET_REF } from '../src/creative-autonomy/full-power-tower-run.js';
import { buildProductEditPrompt } from '../src/marketing-creative/alibaba/qwen-image-edit.js';
import { loadAlibabaCreativeConfig, MemoryCallJournal, MemoryOutputStore } from '../src/marketing-creative/alibaba/index.js';

const sha256 = (b) => createHash('sha256').update(b).digest('hex');
const png = (w, h) => { const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]); const ihdr = Buffer.alloc(25); ihdr.writeUInt32BE(13, 0); ihdr.write('IHDR', 4); ihdr.writeUInt32BE(w, 8); ihdr.writeUInt32BE(h, 12); ihdr[16] = 8; ihdr[17] = 2; return Buffer.concat([sig, ihdr, Buffer.from('payload')]); };
const FRAME = Buffer.concat([png(1080, 1350), Buffer.from('frame-t1')]);
const META = { canvas: [1080, 1350], planned_body_lowest_point_y: 837, product_cutout_sha256: sha256('cutout'), placement: { x0: 336, y0: 380, w: 354, h: 513 }, background_grey: 118 };
const hashes = { builderSha256: 'b'.repeat(64), adapterSha256: 'a'.repeat(64), runnerSha256: 'r'.repeat(64) };
const plan = (over = {}) => buildT1Plan({ frameBytes: FRAME, frameMeta: META, ...hashes, ...over });

test('T1 prompt: reference-grade scene, derived geometry, invariants kept, no banned wording', () => {
  const p = buildT1Prompt({ canvas: [1080, 1350], baseTipY: 837 });
  const at = (s) => { const i = p.indexOf(s); assert.ok(i >= 0, s); return i; };
  assert.ok(at('Idea:') < at('Keep the frame') && at('Keep the frame') < at('Light:') && at('Light:') < at('Materials:') && at('Materials:') < at('Image 1 is the only reference') && at('Image 1 is the only reference') < at('Add no brand marks'), 'idea, geometry, light and depth, materials, invariants, prohibitions');
  for (const w of ['stacked stone pedestal', 'shafts of light', 'upper left', 'wall directly behind the product stays in deep shadow', 'Belgian limestone', 'circular opening', 'terracotta', 'Depth in three planes', 'about 38% of the frame height']) assert.ok(p.includes(w), w);
  for (const mark of ['"45W"', '"REMAX"', '"20000mAh"', 'FAST CHARGING POWER BANK 20000mAh', '"100%"', 'orange USB-A', 'woven loop cable', 'hanging cable']) assert.ok(p.includes(mark), mark);
  assert.match(p, /about 64% of the frame height/); assert.match(p, /about 62%\)/); assert.match(p, /about 74%/); assert.match(p, /about 84%/); // 837/1350 = 62 %: edge 64 %, cube face 74 %, block face 84 %
  assert.doesNotMatch(p, /luxur|beige|\bsand\b|\bgold\b|foliage|heart/i); assert.doesNotMatch(p, /logo|No text|no text/);
  assert.match(p, /Add no brand marks, inscriptions, letters, numbers or watermark beyond those already printed on the product/);
  assert.ok(p.length < 4500, `prompt length ${p.length}`);
});

test('T1 is sent as built, with the planned parameters; cost 2 images + 1 input image, no text call, under the ceiling', () => {
  const req = buildT1Request({ canvas: META.canvas, baseTipY: 837 }); const sent = buildProductEditPrompt(req);
  assert.equal(sent.prompt, req.prompt); assert.equal(sent.negative_prompt, B0_NEGATIVE); assert.ok(!/logo/i.test(sent.negative_prompt));
  const pl = plan(); assert.deepEqual(pl.identity.parameters, { n: 2, size: '1080*1350', seed: 424242, prompt_extend: false, watermark: false });
  assert.equal(pl.money.image_call_usd, 0.07151); assert.equal(pl.money.MAX_authorised_eur_ledger_basis, 0.0715); assert.equal(pl.money.text_calls, 0); assert.equal(pl.money.CEILING_fits, true); assert.ok(T1.ceiling_eur <= 0.6);
});

test('T1 plan id: stable, and changed by anything that decides what is sent or what it costs', () => {
  const base = plan().plan_id; assert.match(base, /^t1-[0-9a-f]{16}$/); assert.equal(plan().plan_id, base);
  assert.notEqual(plan({ frameBytes: Buffer.from('other frame') }).plan_id, base); assert.notEqual(plan({ frameMeta: { ...META, planned_body_lowest_point_y: 800 } }).plan_id, base);
  assert.notEqual(plan({ frameMeta: { ...META, product_cutout_sha256: sha256('other') } }).plan_id, base);
  for (const k of ['builderSha256', 'adapterSha256', 'runnerSha256']) assert.notEqual(plan({ [k]: 'z'.repeat(64) }).plan_id, base, k);
});

const cfg = loadAlibabaCreativeConfig({ ALIBABA_MODEL_STUDIO_API_KEY: 'sk-test-0123456789abcdef-NEVER-LEAK', ALIBABA_MODEL_STUDIO_WORKSPACE_ID: 'ws-test123' });
const authz = (bytes = FRAME) => ({ kind: 'EXTERNAL_MEDIA_AUTHORIZATION', authorization_id: 'authz://habb/scene-t1/test', purpose_note: 'test', asset: { asset_ref: T1_FRAME_ASSET_REF, asset_sha256: sha256(bytes), data_class: 'MERCHANT_PRIVATE_MEDIA', contains_personal_data: false, contains_face: false }, provider: { provider_id: 'alibaba-cloud-model-studio', region: 'eu-central-1' }, purpose: 'NORDLA_SCENE_PRODUCTION', allowed_operations: ['IMAGE_EDIT'], transmissible: 'THE_FRAME_NAMED_ABOVE_ONLY_FOR_THIS_PURPOSE', retention: { standard_inference_retention_days_max: 30, zdr_status: 'NOT_CONFIRMED', zdr_claimed: false, zdr_evidence_ref: null, acknowledged: true }, authorization: { revoked: false }, state: { draft: false, activated_by: 'test' }, global_policy: { changed_by_this_record: false } });
function fakeProvider() {
  const calls = [];
  const fn = async (url, init = {}) => {
    calls.push({ url, method: init.method, headers: init.headers, body: init.body });
    if (init.method === 'POST') return { ok: true, status: 200, headers: { get: () => 'application/json' }, async text() { return JSON.stringify({ output: { choices: [{ finish_reason: 'stop', message: { content: [{ image: 'https://r.example.com/a.png?x=1' }, { image: 'https://r.example.com/a.png?x=2' }] } }] }, usage: { output_image_count: 2 }, request_id: 'req-t1-sim' }); } };
    return { ok: true, status: 200, headers: { get: () => 'image/png' }, async arrayBuffer() { return new Uint8Array(png(1080, 1350)).buffer; } };
  };
  fn.calls = calls; return fn;
}
const run = (over = {}) => {
  const fetchImpl = fakeProvider(); const journal = new MemoryCallJournal();
  return { fetchImpl, journal, promise: () => runT1({ frameBytes: FRAME, frameMeta: META, authorizedPlanId: plan().plan_id, ...hashes, config: cfg, authorization: authz(), journal, outputStore: new MemoryOutputStore(), fetchImpl, now: (() => { let t = 0; return () => (t += 1000); })(), ...over }) };
};

test('T1 SIMULATED SEND: the frame, the text, the model and the planned parameters, exactly', async () => {
  const { fetchImpl, promise } = run(); const out = await promise();
  const posts = fetchImpl.calls.filter((c) => c.method === 'POST'); assert.equal(posts.length, 1); const body = JSON.parse(posts[0].body); const content = body.input.messages[0].content;
  assert.equal(body.model, 'qwen-image-3.0-pro'); assert.equal(content.length, 2); assert.equal(content[0].image, `data:image/png;base64,${FRAME.toString('base64')}`); assert.equal(content[1].text, out.plan.request.prompt);
  assert.deepEqual(body.parameters, { n: 2, size: '1080*1350', negative_prompt: B0_NEGATIVE, prompt_extend: false, watermark: false, seed: 424242 });
  assert.equal(out.outputs.length, 2); assert.equal(out.result.cost_eur_estimated, 0.07151); assert.ok(out.result.cost_eur_estimated <= T1.ceiling_eur);
});

test('T1: a different plan id, or an authorisation naming another frame, blocks the call before anything is sent', async () => {
  for (const over of [{ authorizedPlanId: 't1-0000000000000000' }, { authorizedPlanId: undefined }, { frameBytes: Buffer.concat([FRAME, Buffer.from('x')]) }, { runnerSha256: 'c'.repeat(64) }]) {
    const { fetchImpl, journal, promise } = run(over); const e = await promise().then(() => null, (x) => x);
    assert.equal(e?.code, 'PLAN_ID_MISMATCH'); assert.equal(fetchImpl.calls.length, 0); assert.equal(journal.entries?.length ?? 0, 0);
  }
  const { fetchImpl, promise } = run({ authorization: authz(Buffer.from('another frame')) }); const e = await promise().then(() => null, (x) => x);
  assert.ok(e); assert.match(`${e.code ?? ''} ${e.message}`, /EXTERNAL_MEDIA|ASSET|NOT_AUTHORIZED|SHA/i); assert.equal(fetchImpl.calls.length, 0);
});
