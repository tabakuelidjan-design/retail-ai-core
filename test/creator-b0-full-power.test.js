// "Qwen pleins pouvoirs" B0: the request, the plan, the cost and the plan id are checked OFFLINE. No network, no key, no Python.
import test from 'node:test';
import assert from 'node:assert/strict';
import { B0, B0_NEGATIVE, buildB0Plan, buildB0Prompt, buildB0Request } from '../src/creative-autonomy/full-power-b0.js';
import { buildProductEditPrompt, NEGATIVE_PROMPT_MAX_CHARS } from '../src/marketing-creative/alibaba/qwen-image-edit.js';
import { priceImagesEur } from '../src/marketing-creative/alibaba/budget.js';

const FRAME = Buffer.from('frame-bytes-for-the-test');
const META = { canvas: [1080, 1350], planned_body_lowest_point_y: 945, product_cutout_sha256: 'c'.repeat(64), placement: { x0: 276, y0: 362, w: 457, h: 662 }, background_grey: 118 };
const plan = (over = {}) => buildB0Plan({ frameBytes: FRAME, frameMeta: META, builderSha256: 'b'.repeat(64), adapterSha256: 'a'.repeat(64), runnerSha256: 'r'.repeat(64), ...over });

test('B0 sends the prompt exactly as built, and the adapter only checks its shape', () => {
  const req = buildB0Request({ canvas: META.canvas, baseTipY: 945 });
  const sent = buildProductEditPrompt(req);
  assert.equal(sent.prompt, req.prompt); assert.equal(sent.negative_prompt, B0_NEGATIVE); assert.deepEqual(sent.negative_dropped, []);
  assert.throws(() => buildProductEditPrompt({ ...req, prompt: ' ' }), TypeError);
  assert.throws(() => buildProductEditPrompt({ ...req, negative_prompt: 'x'.repeat(NEGATIVE_PROMPT_MAX_CHARS + 1) }), RangeError);
});

test('the prompt follows the corrected order and keeps what must stay', () => {
  const p = buildB0Prompt({ canvas: [1080, 1350], baseTipY: 945 });
  const at = (s) => { const i = p.indexOf(s); assert.ok(i >= 0, s); return i; };
  assert.ok(at('Idea:') < at('Keep the frame') && at('Keep the frame') < at('Materials:') && at('Materials:') < at('Image 1 is the only reference') && at('Image 1 is the only reference') < at('Add no brand marks'), 'idea, geometry, materials, invariants, prohibitions');
  for (const mark of ['"45W"', '"REMAX"', '"20000mAh"', 'FAST CHARGING POWER BANK 20000mAh', '"100%"', 'USB-C', 'orange USB-A', 'woven loop cable', 'hanging cable']) assert.ok(p.includes(mark), mark);
  assert.match(p, /Add no brand marks, inscriptions, letters, numbers or watermark beyond those already printed on the product/); assert.doesNotMatch(p, /No text\b|no text\b|logo/i); // "no text" / "logo" would contradict keeping the printed marks
  assert.doesNotMatch(p, /luxur|premium look|beige|sand|plant leaves|foliage/i);                // no empty words, no banned tones in the positive prompt
  assert.match(p, /about 72% of the frame height/); assert.match(p, /about 70%\)/);              // geometry derived from the frame: base tip 945/1350 = 70%, edge 72%
  assert.match(p, /from the left, the same direction and the same softness as the light already on the product/);
  assert.ok(!B0_NEGATIVE.split(', ').some((w) => ['text', 'logo', 'logos', 'brand', 'REMAX'].includes(w)), 'no bare text/logo/brand term'); assert.ok(!/logo/i.test(B0_NEGATIVE)); assert.match(B0_NEGATIVE, /extra inscriptions/); assert.match(B0_NEGATIVE, /added brand marks/);
});

test('parameters, size tier and cost: 2 images + 1 input image, no text call, under the ceiling', () => {
  const pl = plan();
  assert.deepEqual(pl.identity.parameters, { n: 2, size: '1080*1350', seed: 424242, prompt_extend: false, watermark: false });
  assert.equal(pl.money.image_call_usd, 0.07151); assert.equal(priceImagesEur({ n: 2, size: '1080x1350', usdToEur: 1, inputImages: 1 }), 0.03438 * 2 + 0.00275);
  assert.equal(pl.money.MAX_authorised_eur_ledger_basis, 0.0715); assert.equal(pl.money.ESTIMATE_eur_at_0_92, 0.0658);
  assert.equal(pl.money.text_calls, 0); assert.equal(pl.money.vision_calls, 0); assert.equal(pl.money.CEILING_fits, true); assert.ok(B0.ceiling_eur <= 0.6);
  assert.equal(pl.identity.region, 'eu-central-1'); assert.equal(pl.identity.scope, 'GLOBAL'); assert.match(B0.parameters_not_sent.enable_thinking, /REQUIRES prompt_extend=true/);
});

test('the plan id is stable for the same content and changes with anything that decides what is sent or what it costs', () => {
  const base = plan().plan_id; assert.match(base, /^b0-[0-9a-f]{16}$/); assert.equal(plan().plan_id, base);
  assert.notEqual(plan({ frameBytes: Buffer.from('another frame') }).plan_id, base, 'the frame bytes');
  assert.notEqual(plan({ frameMeta: { ...META, product_cutout_sha256: 'd'.repeat(64) } }).plan_id, base, 'the cut-out bytes');
  assert.notEqual(plan({ frameMeta: { ...META, planned_body_lowest_point_y: 900 } }).plan_id, base, 'the geometry in the prompt');
  assert.notEqual(plan({ builderSha256: 'e'.repeat(64) }).plan_id, base, 'the builder source');
  assert.notEqual(plan({ adapterSha256: 'f'.repeat(64) }).plan_id, base, 'the adapter source');
  assert.notEqual(plan({ runnerSha256: 'q'.repeat(64) }).plan_id, base, 'the executor source');
});

import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
const HERE = dirname(fileURLToPath(import.meta.url));
const PY = process.env.NORDLA_PYTHON && process.env.NORDLA_PYTHON !== 'none' ? process.env.NORDLA_PYTHON : (process.env.NORDLA_PYTHON === 'none' ? null : (process.platform === 'win32' ? 'python' : 'python3'));
const FIX = process.env.NORDLA_B0_FIXTURES; // the corrected cut-out, the exam and the frame live outside the repository (private product photo): the test runs only when they are given
const restore = (fixture, tag = 'v1') => {
  const out = mkdtempSync(join(tmpdir(), 'b0-restore-'));
  execFileSync(PY, [join(HERE, '..', 'scripts', 'creative-autonomy', 'restore_pair.py'), join(FIX, fixture), join(FIX, 'frame_b0.json'), join(FIX, 'produit_rgba_detourage_corrige.png'), join(FIX, 'examen.json'), out, tag], { encoding: 'utf8' });
  return { out, r: JSON.parse(readFileSync(join(out, `drift_${tag}.json`), 'utf8')) };
};
const SKIP_RESTORE = !PY || !FIX || !existsSync(join(FIX, 'frame_b0.json'));
test('restore_pair: raw and restored both kept; a product moved by a few pixels is found; authentic pixels exact', { skip: SKIP_RESTORE }, () => {
  const { out, r } = restore('synthetic_raw.png');
  assert.equal(r.status, 'RESTORED'); assert.ok(Math.abs(r.alignment.scale_vs_frame - 1) < 0.02); assert.ok(Math.abs(r.alignment.position_xy[0] - 279) <= 1 && Math.abs(r.alignment.position_xy[1] - 360) <= 1); assert.ok(r.alignment.ncc_best > 0.99);
  assert.equal(r.authentic_pixels_check.max_level_difference, 0);
  assert.deepEqual(readFileSync(join(out, 'raw_v1.png')), readFileSync(join(FIX, 'synthetic_raw.png')), 'the raw output is kept byte for byte');
  for (const f of ['restored_v1.png', 'pair_v1.png', 'crops_v1.png']) assert.ok(existsSync(join(out, f)), f);
});
test('restore_pair: a product RESCALED (0.90) and moved by the model is found at its real pose (the real B0 case: 0.88 and 0.92), no ghost position', { skip: SKIP_RESTORE }, () => {
  const { r } = restore('synthetic_raw_scaled.png');
  assert.equal(r.status, 'RESTORED'); assert.ok(Math.abs(r.alignment.scale_vs_frame - 0.9) < 0.02, `scale ${r.alignment.scale_vs_frame}`);
  assert.ok(Math.abs(r.alignment.position_xy[0] - 306) <= 2 && Math.abs(r.alignment.position_xy[1] - 422) <= 2, `position ${r.alignment.position_xy}`); assert.ok(r.alignment.ncc_best > 0.98);
  assert.equal(r.authentic_pixels_check.max_level_difference, 0);
});
test('restore_pair: an image without the product pastes nothing and says so', { skip: SKIP_RESTORE }, () => {
  const { out, r } = restore('synthetic_raw_noproduct.png');
  assert.equal(r.status, 'PRODUCT_NOT_FOUND_NOTHING_PASTED'); assert.ok(r.alignment.ncc_best < 0.85);
  assert.deepEqual(readFileSync(join(out, 'restored_v1.png')), readFileSync(join(FIX, 'synthetic_raw_noproduct.png')), 'nothing was pasted');
});

// ---- SIMULATED SEND: a fake provider records exactly what would leave the machine. No credential, no network.
import { createHash } from 'node:crypto';
import { runB0, B0_FRAME_ASSET_REF } from '../src/creative-autonomy/full-power-b0-run.js';
import { loadAlibabaCreativeConfig, MemoryCallJournal, MemoryOutputStore } from '../src/marketing-creative/alibaba/index.js';

const API_KEY = 'sk-test-0123456789abcdef-NEVER-LEAK'; const WORKSPACE = 'ws-test123';
const cfg = loadAlibabaCreativeConfig({ ALIBABA_MODEL_STUDIO_API_KEY: API_KEY, ALIBABA_MODEL_STUDIO_WORKSPACE_ID: WORKSPACE });
// a real PNG for the frame: the executor sends the bytes it is given, and the adapter reads the PNG header of the OUTPUTS only
const png = (w, h) => { const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]); const ihdr = Buffer.alloc(25); ihdr.writeUInt32BE(13, 0); ihdr.write('IHDR', 4); ihdr.writeUInt32BE(w, 8); ihdr.writeUInt32BE(h, 12); ihdr[16] = 8; ihdr[17] = 2; return Buffer.concat([sig, ihdr, Buffer.from('payload')]); };
const SIM_FRAME = Buffer.concat([png(1080, 1350), Buffer.from('frame-corrige')]);
const SIM_META = { ...META, product_cutout_sha256: createHash('sha256').update('cutout-corrige').digest('hex') };
const sha256 = (b) => createHash('sha256').update(b).digest('hex');
const authz = (frameBytes = SIM_FRAME) => ({
  kind: 'EXTERNAL_MEDIA_AUTHORIZATION', authorization_id: 'authz://habb/scene-b0/test', purpose_note: 'test',
  asset: { asset_ref: B0_FRAME_ASSET_REF, asset_sha256: sha256(frameBytes), data_class: 'MERCHANT_PRIVATE_MEDIA', contains_personal_data: false, contains_face: false },
  provider: { provider_id: 'alibaba-cloud-model-studio', region: 'eu-central-1' }, purpose: 'NORDLA_SCENE_PRODUCTION', allowed_operations: ['IMAGE_EDIT'],
  transmissible: 'THE_FRAME_NAMED_ABOVE_ONLY_FOR_THIS_PURPOSE', retention: { standard_inference_retention_days_max: 30, zdr_status: 'NOT_CONFIRMED', zdr_claimed: false, zdr_evidence_ref: null, acknowledged: true },
  authorization: { revoked: false }, state: { draft: false, activated_by: 'test' }, global_policy: { changed_by_this_record: false },
});
const SIGNED = 'https://dashscope-result-eu.example.com/out/b0.png?Expires=1&Signature=SIGNED-URL-SECRET';
function fakeProvider() {
  const calls = [];
  const fn = async (url, init = {}) => {
    calls.push({ url, method: init.method, headers: init.headers, body: init.body, redirect: init.redirect });
    if (init.method === 'POST') {
      return { ok: true, status: 200, headers: { get: () => 'application/json' }, async text() { return JSON.stringify({ output: { choices: [{ finish_reason: 'stop', message: { content: [{ image: `${SIGNED}&v=1` }, { image: `${SIGNED}&v=2` }] } }] }, usage: { output_image_count: 2, input_image_count: 1 }, request_id: 'req-b0-sim' }); } };
    }
    return { ok: true, status: 200, headers: { get: () => 'image/png' }, async arrayBuffer() { return new Uint8Array(png(1080, 1350)).buffer; } };
  };
  fn.calls = calls; return fn;
}
const hashes = { builderSha256: 'b'.repeat(64), adapterSha256: 'a'.repeat(64), runnerSha256: 'r'.repeat(64) };
const run = (over = {}) => { const fetchImpl = fakeProvider(); const journal = new MemoryCallJournal(); const outputStore = new MemoryOutputStore();
  const authorizedPlanId = buildB0Plan({ frameBytes: SIM_FRAME, frameMeta: SIM_META, ...hashes }).plan_id;
  return { fetchImpl, journal, promise: () => runB0({ frameBytes: SIM_FRAME, frameMeta: SIM_META, authorizedPlanId, ...hashes, config: cfg, authorization: authz(), journal, outputStore, fetchImpl, now: (() => { let t = 0; return () => (t += 1000); })(), ...over }) }; };

test('SIMULATED SEND: the request holds exactly the corrected frame, the text, the model and the planned parameters', async () => {
  const { fetchImpl, promise } = run(); const out = await promise();
  const posts = fetchImpl.calls.filter((c) => c.method === 'POST'); assert.equal(posts.length, 1, 'exactly ONE provider call');
  const post = posts[0]; const body = JSON.parse(post.body);
  assert.equal(new URL(post.url).host, `${WORKSPACE}.eu-central-1.maas.aliyuncs.com`); assert.equal(body.model, 'qwen-image-3.0-pro');
  const content = body.input.messages[0].content; assert.equal(body.input.messages.length, 1); assert.equal(content.length, 2, 'one image and one text');
  assert.equal(content[0].image, `data:image/png;base64,${SIM_FRAME.toString('base64')}`, 'the image sent is the frame, byte for byte');
  assert.equal(content[1].text, out.plan.request.prompt, 'the text sent is the planned prompt, unchanged');
  assert.deepEqual(body.parameters, { n: 2, size: '1080*1350', negative_prompt: B0_NEGATIVE, prompt_extend: false, watermark: false, seed: 424242 }, 'exactly the planned parameters, nothing else (no enable_thinking)');
  assert.ok(!('enable_thinking' in body.parameters)); assert.ok(!/logo/i.test(body.parameters.negative_prompt));
  assert.match(post.headers.Authorization ?? post.headers.authorization ?? '', /^Bearer /);
  assert.equal(out.outputs.length, 2, 'two variants'); assert.equal(out.result.cost_eur_estimated, 0.07151); assert.ok(out.result.cost_eur_estimated <= B0.ceiling_eur);
  assert.ok(!JSON.stringify(out.result).includes(API_KEY) && !JSON.stringify(out.result).includes('SIGNED-URL-SECRET'), 'no key and no signed URL in the result');
});

test('a DIFFERENT plan id blocks the call before anything is reserved or sent', async () => {
  for (const [label, over] of [
    ['wrong authorised id', { authorizedPlanId: 'b0-0000000000000000' }],
    ['no authorised id', { authorizedPlanId: undefined }],
    ['another frame under the same authorised id', { frameBytes: Buffer.concat([SIM_FRAME, Buffer.from('x')]) }],
    ['another cut-out under the same authorised id', { frameMeta: { ...SIM_META, product_cutout_sha256: 'e'.repeat(64) } }],
    ['another builder source', { builderSha256: 'c'.repeat(64) }],
  ]) {
    const { fetchImpl, journal, promise } = run(over);
    const error = await promise().then(() => null, (e) => e);
    assert.equal(error?.code, 'PLAN_ID_MISMATCH', label); assert.equal(fetchImpl.calls.length, 0, `${label}: nothing sent`); assert.equal(journal.entries?.length ?? 0, 0, `${label}: nothing journaled`);
  }
});

test('an authorisation that names another frame blocks the call before any byte leaves', async () => {
  const { fetchImpl, promise } = run({ authorization: authz(Buffer.from('another frame')) });
  const error = await promise().then(() => null, (e) => e);
  assert.ok(error, 'refused'); assert.match(`${error.code ?? ''} ${error.message}`, /EXTERNAL_MEDIA|ASSET|NOT_AUTHORIZED|SHA/i, `refused for the authorisation, not for another reason: ${error.code} ${error.message}`); assert.equal(fetchImpl.calls.length, 0, 'nothing sent');
});
