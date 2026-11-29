#!/usr/bin/env node
// REHEARSAL of the advertisement route (AD_V1) on a REAL product photograph, with NO network and NO cost: the real pipeline (examination, frame, request with proof of transmission, edit lane, restoration checks, compositor, review pack, phone preview)
// against TEST DOUBLES for the text model and the image provider. It proves the PATH on the real photographs; the text and the decor are mechanical placeholders (test/fixtures/creative-autonomy/ad-text-double.mjs and scene_fixtures.py), NEVER art.
//   node scripts/ad-route-rehearsal.mjs --product remax-fc02|gourde-tyeso|mini-noire --photo <png> --out <dir outside the repository>
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, statSync, copyFileSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname, resolve, sep } from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { runAutonomous, localEngines } from '../src/creative-autonomy/run.js';
import { createSceneEngine, SCENE_PURPOSE } from '../src/creative-autonomy/scene-engine.js';
import { PROVIDER_STATE } from '../src/creative-autonomy/providers.js';
import { loadAlibabaCreativeConfig } from '../src/marketing-creative/alibaba/config.js';
import { SpendGuard } from '../src/marketing-creative/alibaba/budget.js';
import { MemoryOutputStore } from '../src/marketing-creative/alibaba/output-store.js';
import { loadMerchantCreativeBrand, resolveBrandProfile } from '../src/creative-autonomy/brand-profile.js';
import { AD_ROUTE_ID } from '../src/creative-autonomy/ad-route.js';
import { loadAdProducts } from '../src/creative-autonomy/ad-products.js';
import { adAnswerFor } from '../test/fixtures/creative-autonomy/ad-text-double.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const PY = process.env.NORDLA_PYTHON || (process.platform === 'win32' ? 'python' : 'python3');
const argv = process.argv.slice(2); const arg = (k) => { const i = argv.indexOf(`--${k}`); return i >= 0 ? argv[i + 1] : null; };
const refuse = (m) => { console.error(m); process.exit(2); };
const key = arg('product') ?? refuse('--product is required'); const photoPath = resolve(arg('photo') ?? refuse('--photo is required')); const out = resolve(arg('out') ?? refuse('--out is required'));
if (out === ROOT || out.startsWith(ROOT + sep)) refuse('OUTPUT_FOLDER_INSIDE_THE_REPOSITORY');
const sha = (b) => createHash('sha256').update(b).digest('hex');
const brand = loadMerchantCreativeBrand('habb'); const profile = resolveBrandProfile(brand); const kit = JSON.parse(readFileSync(join(ROOT, 'config', 'creator', 'palette-habb.json'), 'utf8'));
const reg = loadAdProducts(); const entry = reg.list().map((e) => reg.find(e.shopify_product_id)).find((e) => e.key === key) ?? refuse(`unknown product ${key}`);
const snapshot = Object.values(entry.snapshots).find((s) => s.product?.id === entry.shopify_product_id) ?? refuse('snapshot not found');
const VARIANT = { 'remax-fc02': 'Bleu', 'gourde-tyeso': 'Noir', 'mini-noire': 'Noir / 10000mAh' }[key];
const CAMPAIGN = { 'remax-fc02': { objective: 'Donner envie d\'acheter cette batterie chez HABB, à Namur, en valorisant son utilité en mobilité et son design.', audience: 'Personnes qui utilisent beaucoup leur smartphone et passent une grande partie de leur journée en déplacement, entre travail, études et sorties.', occasion: 'Campagne quotidienne, sans fête particulière.' } }[key]
  ?? { objective: 'RÉPÉTITION — campagne non approuvée.', audience: 'RÉPÉTITION — public non approuvé.', occasion: null };

const mkdir = (d) => mkdirSync(d, { recursive: true }); mkdir(out);
const photo = readFileSync(photoPath); const workdir = join(out, 'run'); mkdir(workdir);
const FIX = join(ROOT, 'test', 'helpers', 'scene_fixtures.py');
const posts = []; const files = new Map();
const find = (dir) => { for (const e of readdirSync(dir)) { const p = join(dir, e); if (statSync(p).isDirectory()) { const f = find(p); if (f) return f; } else if (e === 'scene_plate.png.json') return p; } return null; };
const fetchImpl = async (url, init = {}) => {
  if (init.method === 'POST' || init.body) {
    const body = JSON.parse(init.body); posts.push({ url, body });
    const metaPath = find(workdir); const platePath = metaPath.replace(/\.json$/, '');
    const tmp = mkdtempSync(join(tmpdir(), 'ad-reh-')); execFileSync(PY, [FIX, 'scenes', platePath, metaPath, tmp]);
    const urls = ['good', 'moved'].map((name, i) => { const u = `https://dashscope-result-test.oss-eu-central-1.aliyuncs.com/ad/${i}-${name}.png`; files.set(u, readFileSync(join(tmp, `${name}.png`))); return u; });
    return { ok: true, status: 200, text: async () => JSON.stringify({ request_id: 'req-rehearsal', output: { choices: [{ finish_reason: 'stop', message: { role: 'assistant', content: urls.map((image) => ({ image })) } }] }, usage: { image_count: urls.length, width: 1080, height: 1350 } }) };
  }
  const bytes = files.get(url); return { ok: true, status: 200, headers: { get: (h) => (h.toLowerCase() === 'content-type' ? 'image/png' : null) }, arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) };
};
const media = { kind: 'EXTERNAL_MEDIA_AUTHORIZATION', authorization_id: 'authz://rehearsal/ad', purpose_note: 'REHEARSAL on doubles: nothing leaves the machine', asset: { asset_ref: `asset://rehearsal/${key}`, asset_sha256: sha(photo), data_class: 'MERCHANT_PRIVATE_MEDIA', contains_personal_data: false, contains_face: false },
  provider: { provider_id: 'alibaba-cloud-model-studio', region: 'eu-central-1' }, purpose: SCENE_PURPOSE, allowed_operations: ['IMAGE_EDIT'], transmissible: 'THE_SOURCE_ASSET_AND_IMAGES_DERIVED_FROM_IT_FOR_THIS_PURPOSE_ONLY',
  retention: { standard_inference_retention_days_max: 30, zdr_status: 'NOT_CONFIRMED', zdr_claimed: false, zdr_evidence_ref: null, acknowledged: true }, authorization: { revoked: false }, state: {}, global_policy: { changed_by_this_record: false } };
const budget = new SpendGuard({ maxSpendEur: 0.5, maxImages: 2, maxVideoSeconds: 0 });
const engines = createSceneEngine({ profile, baseEngines: localEngines({ python: PY }), config: loadAlibabaCreativeConfig({ ALIBABA_MODEL_STUDIO_API_KEY: 'sk-rehearsal-0000000000', ALIBABA_MODEL_STUDIO_WORKSPACE_ID: 'ws-rehearsal-0001', ALIBABA_MODEL_STUDIO_REGION: 'eu-central-1' }), authorization: media, photoSha256: sha(photo), budget,
  journal: { append: async () => {} }, outputStore: new MemoryOutputStore(), fetchImpl, variants: 2, python: PY, productVisible: { definition: entry.definition, snapshots: entry.snapshots }, kit });
const calls = [];
const complete = async ({ system, user }) => { const a = adAnswerFor(system, JSON.parse(user)); if (!a) throw new Error('unknown stage'); calls.push(a.stage); return { text: JSON.stringify(a.body), model: 'TEST_DOUBLE', request_id: `td-${calls.length}`, cost_eur: 0 }; };
const input = { product: snapshot.product, variantTitle: VARIANT, readAt: snapshot.read_at, ...CAMPAIGN, brand, format: 'INSTAGRAM_FEED_4_5', photoPath, photoMeta: { media_type: 'image/png', width_px: null, height_px: null, origin: 'MERCHANT_UPLOAD', rights_class: 'LICENSED' }, route: AD_ROUTE_ID };
const r = await runAutonomous({ input, ports: { text: complete, vision: null, state: { text: PROVIDER_STATE.TEST_DOUBLE, vision: PROVIDER_STATE.NOT_CONNECTED } }, engines, workdir, produce: 'SELECTED', maxRepairCalls: 4 });
const p = r.proposals?.[0];
const summary = { mode: 'REHEARSAL — test doubles, no network, no cost', product: key, status: r.status, text_calls: calls, trace: r.trace.filter((t) => t.step.startsWith('AD_')).map((t) => `${t.step}:${t.outcome}`),
  headline: p?.text_for_owner_approval?.headline ?? null, product_fidelity: p?.technical_quality?.product_fidelity?.pass ?? null, chosen_variant: p?.scene?.chosen_variant ?? null, image_calls: posts.length, mobile_preview: Boolean(p?.mobile_preview), review_flags: p?.review ? Object.keys(p.review).length : 0, error: r.error ?? null };
if (p) { copyFileSync(p.image, join(out, `${key}-final.png`)); if (p.mobile_preview) copyFileSync(p.mobile_preview, join(out, `${key}-mobile.png`)); }
writeFileSync(join(out, `${key}-rehearsal-summary.json`), JSON.stringify(summary, null, 1)); console.log(JSON.stringify(summary, null, 1)); process.exit(r.status === 'PROPOSALS_READY_FOR_OWNER' ? 0 : 1);
