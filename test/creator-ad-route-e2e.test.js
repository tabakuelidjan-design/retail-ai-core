// AD ROUTE end to end, OFFLINE: the REAL pipeline (examine, frame/plate, request builder, edit lane, restoration checks, compositor, review pack) with TEST DOUBLES for the text model and the image provider.
// The doubles answer with mechanical placeholders: this proves the PATH (the chosen proposal reaches the composition, the composition reaches the request, the request is proven, the headline and the mobile preview exist), NEVER the art.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync, statSync, existsSync, copyFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { runAutonomous, RUN_STATUS, localEngines } from '../src/creative-autonomy/run.js';
import { createSceneEngine, SCENE_PURPOSE } from '../src/creative-autonomy/scene-engine.js';
import { PROVIDER_STATE } from '../src/creative-autonomy/providers.js';
import { loadAlibabaCreativeConfig } from '../src/marketing-creative/alibaba/config.js';
import { SpendGuard } from '../src/marketing-creative/alibaba/budget.js';
import { MemoryOutputStore } from '../src/marketing-creative/alibaba/output-store.js';
import { loadMerchantCreativeBrand, resolveBrandProfile } from '../src/creative-autonomy/brand-profile.js';
import { AD_ROUTE_ID, decisionRecordsOf } from '../src/creative-autonomy/ad-route.js';
import { loadAdProducts } from '../src/creative-autonomy/ad-products.js';
import { adAnswerFor } from './fixtures/creative-autonomy/ad-text-double.mjs';

const HERE = dirname(fileURLToPath(import.meta.url)); const ROOT = join(HERE, '..');
const PY = process.env.NORDLA_PYTHON || (process.platform === 'win32' ? 'python' : 'python3');
const FIX = join(HERE, 'helpers', 'scene_fixtures.py');
const sha = (b) => createHash('sha256').update(b).digest('hex');
const pythonReady = (() => { try { execFileSync(PY, ['-c', 'import numpy, PIL, scipy'], { stdio: 'ignore' }); return true; } catch { return false; } })();
const SLOW = { skip: !pythonReady && 'the local engines need Python with numpy, Pillow and scipy', timeout: 300_000 };
const HABB_BRAND = loadMerchantCreativeBrand('habb'); const HABB = resolveBrandProfile(HABB_BRAND);
const KIT = JSON.parse(readFileSync(join(ROOT, 'config', 'creator', 'palette-habb.json'), 'utf8'));
const PRODUCTS = loadAdProducts();
const GOURDE_ID = 'gid://shopify/Product/15514012254556';
const GOURDE = JSON.parse(readFileSync(join(ROOT, 'config', 'creator', 'ad-products', 'snapshots', 'shopify-gourde-tyeso.json'), 'utf8'));
const ENV = { ALIBABA_MODEL_STUDIO_API_KEY: 'sk-test-ad-0000000000', ALIBABA_MODEL_STUDIO_WORKSPACE_ID: 'ws-test-ad-0001', ALIBABA_MODEL_STUDIO_REGION: 'eu-central-1' };
const mediaRecord = (photoSha) => ({ kind: 'EXTERNAL_MEDIA_AUTHORIZATION', authorization_id: 'authz://test/ad', purpose_note: 'offline ad route test', asset: { asset_ref: 'asset://test/gourde', asset_sha256: photoSha, data_class: 'MERCHANT_PRIVATE_MEDIA', contains_personal_data: false, contains_face: false },
  provider: { provider_id: 'alibaba-cloud-model-studio', region: 'eu-central-1' }, purpose: SCENE_PURPOSE, allowed_operations: ['IMAGE_EDIT'], transmissible: 'THE_SOURCE_ASSET_AND_IMAGES_DERIVED_FROM_IT_FOR_THIS_PURPOSE_ONLY',
  retention: { standard_inference_retention_days_max: 30, zdr_status: 'NOT_CONFIRMED', zdr_claimed: false, zdr_evidence_ref: null, acknowledged: true }, authorization: { revoked: false }, state: {}, global_policy: { changed_by_this_record: false } });

/** The text-model double (test/fixtures/creative-autonomy/ad-text-double.mjs): a valid placeholder per stage; it records what it received so the test can show inputs and outputs. */
function adTextDouble() {
  const calls = [];
  const complete = async ({ system, user }) => {
    const u = JSON.parse(user); const a = adAnswerFor(system, u); if (!a) throw new Error('unknown stage');
    calls.push({ stage: a.stage, user: u, system });
    return { text: JSON.stringify(a.body), model: 'TEST_DOUBLE', request_id: `td-${calls.length}`, cost_eur: 0 };
  };
  return { complete, calls };
}

function simulatedProvider(workdir, answer) {
  const posts = []; const files = new Map();
  const find = (dir) => { for (const e of readdirSync(dir)) { const p = join(dir, e); if (statSync(p).isDirectory()) { const f = find(p); if (f) return f; } else if (e === 'scene_plate.png.json') return p; } return null; };
  const fetchImpl = async (url, init = {}) => {
    if (init.method === 'POST' || init.body) {
      const body = JSON.parse(init.body); posts.push({ url, body });
      const metaPath = find(workdir); const platePath = metaPath.replace(/\.json$/, '');
      const sent = Buffer.from(body.input.messages[0].content[0].image.split(',')[1], 'base64'); assert.deepEqual(sent, readFileSync(platePath), 'the request carries exactly the plate');
      const out = mkdtempSync(join(tmpdir(), 'ad-provider-')); execFileSync(PY, [FIX, 'scenes', platePath, metaPath, out]);
      const urls = answer.map((name, i) => { const u = `https://dashscope-result-test.oss-eu-central-1.aliyuncs.com/ad/${i}-${name}.png`; files.set(u, readFileSync(join(out, `${name}.png`))); return u; });
      return { ok: true, status: 200, text: async () => JSON.stringify({ request_id: 'req-ad-sim-1', output: { choices: [{ finish_reason: 'stop', message: { role: 'assistant', content: urls.map((image) => ({ image })) } }] }, usage: { image_count: urls.length, width: 1080, height: 1350 } }) };
    }
    const bytes = files.get(url); return { ok: true, status: 200, headers: { get: (h) => (h.toLowerCase() === 'content-type' ? 'image/png' : null) }, arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) };
  };
  return { fetchImpl, posts };
}

test('AD-E2E the chosen proposal reaches the composition, the composition reaches the request (proved), and a finished advertisement with its headline and a mobile preview exists', SLOW, async () => {
  const dir = mkdtempSync(join(tmpdir(), 'ad-photo-')); const photoPath = join(dir, 'gourde.jpg'); execFileSync(PY, [FIX, 'photo', photoPath]); const photo = readFileSync(photoPath);
  const workdir = mkdtempSync(join(tmpdir(), 'ad-run-')); const provider = simulatedProvider(workdir, ['good', 'moved']); const budget = new SpendGuard({ maxSpendEur: 0.5, maxImages: 2, maxVideoSeconds: 0 });
  const entry = PRODUCTS.find(GOURDE_ID); assert.ok(entry, 'the gourde is in the AD product registry');
  const engines = createSceneEngine({ profile: HABB, baseEngines: localEngines({ python: PY }), config: loadAlibabaCreativeConfig(ENV), authorization: mediaRecord(sha(photo)), photoSha256: sha(photo), budget, journal: { append: async () => {} }, outputStore: new MemoryOutputStore(),
    fetchImpl: provider.fetchImpl, variants: 2, python: PY, productVisible: { definition: entry.definition, snapshots: entry.snapshots }, kit: KIT });
  const text = adTextDouble();
  const input = { product: GOURDE.product, variantTitle: 'Noir', readAt: GOURDE.read_at, objective: 'Donner envie aux habitants de Namur de découvrir la gourde TYESO noire chez HABB', audience: 'Personnes actives qui emportent une boisson partout.', occasion: null, brand: HABB_BRAND, format: 'INSTAGRAM_FEED_4_5', photoPath,
    photoMeta: { media_type: 'image/jpeg', width_px: null, height_px: null, origin: 'MERCHANT_UPLOAD', rights_class: 'LICENSED' }, route: AD_ROUTE_ID };
  const r = await runAutonomous({ input, ports: { text: text.complete, vision: null, state: { text: PROVIDER_STATE.TEST_DOUBLE, vision: PROVIDER_STATE.NOT_CONNECTED } }, engines, workdir, produce: 'SELECTED', maxRepairCalls: 4 });
  assert.equal(r.status, RUN_STATUS.PROPOSALS_READY_FOR_OWNER, JSON.stringify(r.error ?? r.trace.filter((t) => t.outcome === 'ERROR')));
  assert.deepEqual(text.calls.map((c) => c.stage), ['UNDERSTAND', 'DEVELOP', 'COMPARE', 'COMPOSE'], 'four text calls, no repair, none of the old stages');
  assert.deepEqual(r.trace.filter((t) => t.step.startsWith('AD_')).map((t) => t.step), ['AD_UNDERSTAND', 'AD_DEVELOP', 'AD_COMPARE', 'AD_COMPOSE']);
  // 1. the model's choice is the one produced, and it reaches the composition call word for word
  const dec = JSON.parse(readFileSync(join(workdir, 'ad_decisions.json'), 'utf8'));
  assert.equal(r.concepts.length, 4); assert.equal(r.selection.selection.concept_id, dec.chosen_concept_id); assert.equal(r.proposals.length, 1); assert.equal(r.proposals[0].concept.concept_id, dec.chosen_concept_id);
  assert.deepEqual(text.calls.find((c) => c.stage === 'COMPOSE').user.concept, dec.chosen_proposal, 'the concept in the composition call is the retained proposal, verbatim');
  assert.ok(text.calls.every((c) => c.system.includes('You are NOT shown a photograph')), 'the delivered text-only route never claims to show a photograph');
  // 2. the composition reaches the request that is SENT, and the proof of transmission holds
  assert.equal(provider.posts.length, 1); const sentPrompt = provider.posts[0].body.input.messages[0].content[1].text;
  const c = dec.composition;
  for (const field of [c.idea, c.setting, c.structure, c.materials, c.atmosphere, c.light, c.text_reserve.description, ...c.elements.map((e) => e.element)]) assert.ok(sentPrompt.includes(field.replace(/[.\s]+$/, '')), `sent verbatim: ${field}`);
  assert.ok(!sentPrompt.includes(c.headline), 'the generator is never given the headline to draw');
  const pvRecord = JSON.parse(readFileSync(join(readdirSync(workdir).map((d) => join(workdir, d)).find((d) => existsSync(join(d, 'product_visible_request.json'))), 'product_visible_request.json'), 'utf8'));
  assert.equal(pvRecord.transmission_ok, true); assert.ok(pvRecord.transmission_checked >= 8); assert.equal(pvRecord.prompt, sentPrompt, 'the recorded request is the sent request');
  assert.ok(pvRecord.not_transmitted.some((x) => x.field === 'composition.headline'));
  // 3. the pipeline's own gates ran: one variant chosen, authentic pixels proven, the headline of the composition is the one composited, a phone-size preview exists
  const p = r.proposals[0]; assert.equal(p.scene.chosen_variant, 1); assert.equal(p.technical_quality.product_fidelity.pass, true, JSON.stringify(p.technical_quality));
  assert.equal(p.text_for_owner_approval.headline, c.headline); assert.deepEqual(p.stage.text_placement, c.text_reserve.zone);
  assert.ok(p.mobile_preview && existsSync(p.mobile_preview), 'a mobile preview exists');
  assert.equal(r.published, false);
  if (process.env.NORDLA_AD_E2E_OUT) { mkdirSync(process.env.NORDLA_AD_E2E_OUT, { recursive: true }); copyFileSync(p.image, join(process.env.NORDLA_AD_E2E_OUT, 'ad-e2e-final.png')); copyFileSync(p.mobile_preview, join(process.env.NORDLA_AD_E2E_OUT, 'ad-e2e-mobile.png')); }
});

test('AD-E2E-2 (scenario 1) the request is built and PROVED before any payment: a clean composition passes, a composition that depicts an unconfirmed claim of the product sheet is refused by prepare() with nothing sent', SLOW, async () => {
  const dir = mkdtempSync(join(tmpdir(), 'ad-prep-')); const photoPath = join(dir, 'p.jpg'); execFileSync(PY, [FIX, 'photo', photoPath]); const photo = readFileSync(photoPath);
  const entry = PRODUCTS.list().map((e) => PRODUCTS.find(e.shopify_product_id)).find((e) => e.key === 'mini-noire'); // its sheet holds uncertain wordings (neck cord, LED display, ...)
  const base = localEngines({ python: PY }); const examDir = join(dir, 'exam'); mkdirSync(examDir);
  assert.equal((await base.examine({ photoPath, outDir: examDir })).status, 'CUT_OUT');
  const posts = []; const engines = createSceneEngine({ profile: HABB, baseEngines: base, config: loadAlibabaCreativeConfig(ENV), authorization: mediaRecord(sha(photo)), photoSha256: sha(photo), budget: new SpendGuard({ maxSpendEur: 0.5, maxImages: 2, maxVideoSeconds: 0 }), journal: { append: async () => {} }, outputStore: new MemoryOutputStore(),
    fetchImpl: async (u, i) => { posts.push([u, i]); throw new Error('nothing may be sent by prepare'); }, variants: 2, python: PY, productVisible: { definition: entry.definition, snapshots: entry.snapshots }, kit: KIT });
  const clean = adAnswerFor('You compose ONE advertisement', { placement_options: { options: [{ product_position: 'CENTER', product_framing: 'MEDIUM', fits_in_frame: true }] } }).body;
  const prepare = (composition) => { const { stage } = decisionRecordsOf(composition, { litSide: 'LEFT' }); const stagePath = join(dir, 'stage.json'); writeFileSync(stagePath, JSON.stringify(stage));
    return engines.prepare({ stage, canvas: { width: 1080, height: 1350 }, stagePath, examPath: join(examDir, 'examen.json'), rgbaPath: join(examDir, 'produit_rgba.png'), outPath: join(dir, 'decor_r0.png'), composition }); };
  const ok = await prepare(clean); assert.equal(ok.proof.ok, true); assert.ok(ok.prompt.includes(clean.setting.replace(/[.\s]+$/, ''))); assert.deepEqual(ok.warnings, []);
  await assert.rejects(() => prepare({ ...clean, idea: 'The product hangs from a cordon tour de cou in a calm place.' }), (e) => e.code === 'HELD_CLAIM_DEPICTED' && /tour de cou/.test(e.message));
  assert.equal(posts.length, 0, 'nothing was sent');
});
