// Lot B, OFFLINE verification on ARCHIVES (no network, no key, no spend): Creator's PRODUCT_VISIBLE path run on a REAL photograph with ARCHIVED decisions and ARCHIVED provider outputs.
//   - the REAL examination (examine_product.py) of the photograph  -> the corrected cut-out
//   - the ARCHIVED concept / art direction / STAGE of a run (trace.json)  -> the request is built from them, every excerpt re-read from the prompt
//   - a provider DOUBLE that serves two ARCHIVED raw outputs of the real B0 call (the product redrawn by the model at its own scale and place)
//   - the REAL scene check (pose search) and the REAL compositor (authentic pixels restored at the measured pose), the readability measure and the review pack
// usage: node scripts/creative-autonomy/verify-lotB-archive.mjs --photo <png> --trace <trace.json> --concept <suffix> --raw <png> [--raw <png>] --product remax-fc02|mini-noire --out <dir outside the repo> [--text-json <facts.json>]
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { localEngines } from '../../src/creative-autonomy/run.js';
import { createSceneEngine, SCENE_PURPOSE } from '../../src/creative-autonomy/scene-engine.js';
import { loadAlibabaCreativeConfig } from '../../src/marketing-creative/alibaba/config.js';
import { SpendGuard } from '../../src/marketing-creative/alibaba/budget.js';
import { loadMerchantCreativeBrand, resolveBrandProfile } from '../../src/creative-autonomy/brand-profile.js';
import { buildReviewPack } from '../../src/creative-autonomy/review-pack.js';

const argv = process.argv.slice(2); const all = (k) => argv.flatMap((a, i) => (a === `--${k}` ? [argv[i + 1]] : []));
const one = (k) => all(k)[0] ?? null;
const photo = one('photo'); const traceP = one('trace'); const suffix = one('concept'); const raws = all('raw'); const product = one('product'); const out = one('out'); const factsP = one('facts');
if (!photo || !traceP || !suffix || !raws.length || !product || !out) throw new Error('usage: --photo --trace --concept --raw (x1..n) --product --out [--facts]');
const sha = (b) => createHash('sha256').update(b).digest('hex');
const FX = fileURLToPath(new URL('../../test/fixtures/creative-autonomy/', import.meta.url)); const J = (f) => JSON.parse(readFileSync(FX + f, 'utf8'));
mkdirSync(out, { recursive: true });
const trace = JSON.parse(readFileSync(traceP, 'utf8'));
const cid = Object.keys(trace.art_directions).find((k) => k.endsWith(suffix)); if (!cid) throw new Error('concept not found');
const concept = trace.concepts.find((c) => c.concept_id === cid); const art = trace.art_directions[cid]; const stage = trace.stages[cid];
const photoBytes = readFileSync(photo); const photoSha = sha(photoBytes);
const SNAPS = Object.fromEntries(['shopify-remax-fc02-20261107.json', 'shopify-batterie-mini-noir-20261105.json', 'shopify-batterie-mini-noir.json', 'shopify-gourde-tyeso.json'].map((f) => [f, J(f)]));
const profile = resolveBrandProfile(loadMerchantCreativeBrand('habb'));
const base = localEngines();

// 1. the real examination
const examDir = join(out, 'examen'); mkdirSync(examDir, { recursive: true });
const exam = await base.examine({ photoPath: photo, outDir: examDir });
const rgbaPath = join(examDir, 'produit_rgba.png'); const examPath = join(examDir, 'examen.json');
const report = { photo_sha256: photoSha, cutout_sha256: sha(readFileSync(rgbaPath)), exam_status: exam.status, opaque_pixels: exam.opaque_pixels, rules_applied: exam.rules_applied };

// 2. the engine: PRODUCT_VISIBLE, with a provider double (an archived raw output per variant); `edit` stands for the paid call and records what it would send
const sent = []; const store = new Map();
const edit = async ({ asset, request }) => {
  sent.push({ request_id: request.request_id, kind: request.kind, prompt_chars: request.prompt?.length, negative: request.negative_prompt, plate_sha256: sha(asset.bytes), size: request.size, n: request.n });
  const outputs = raws.map((p, i) => { const k = `archived-${i + 1}`; store.set(k, readFileSync(p)); return k; });
  return { outputs, output_infos: outputs.map(() => ({ media_type: 'image/png' })), model: 'qwen-image-3.0-pro', request_id: 'ARCHIVED-B0-OUTPUTS', cost_eur_estimated: 0, clearance_id: 'offline-archive' };
};
const authorization = { kind: 'EXTERNAL_MEDIA_AUTHORIZATION', authorization_id: 'authz://offline/archive', asset: { asset_ref: 'asset://offline/photo', asset_sha256: photoSha, data_class: 'MERCHANT_PRIVATE_MEDIA', contains_personal_data: false, contains_face: false },
  provider: { provider_id: 'alibaba-cloud-model-studio', region: 'eu-central-1' }, purpose: SCENE_PURPOSE, allowed_operations: ['IMAGE_EDIT'], transmissible: 'THE_SOURCE_ASSET_AND_IMAGES_DERIVED_FROM_IT_FOR_THIS_PURPOSE_ONLY',
  retention: { standard_inference_retention_days_max: 30, zdr_status: 'NOT_CONFIRMED', zdr_claimed: false, zdr_evidence_ref: null, acknowledged: true }, authorization: { revoked: false }, state: {}, global_policy: { changed_by_this_record: false } };
const engine = createSceneEngine({ baseEngines: base, profile, config: loadAlibabaCreativeConfig({ ALIBABA_MODEL_STUDIO_API_KEY: 'sk-offline-0000000000', ALIBABA_MODEL_STUDIO_WORKSPACE_ID: 'ws-offline-0001', ALIBABA_MODEL_STUDIO_REGION: 'eu-central-1' }),
  authorization, photoSha256: photoSha, budget: new SpendGuard({ maxSpendEur: 0.5, maxImages: raws.length, maxVideoSeconds: 0 }), outputStore: { readBytes: async (k) => store.get(k), storeUrl: async () => null }, edit, variants: raws.length,
  productVisible: { definition: J(`product-sheets/${product}.json`), snapshots: SNAPS } });

const dir = join(out, 'run'); mkdirSync(dir, { recursive: true });
const stagePath = join(dir, 'stage.json'); writeFileSync(stagePath, JSON.stringify(stage, null, 1));
const canvas = { width: 1080, height: 1350 }; const setPath = join(dir, 'decor.png'); const imagePath = join(dir, 'proposition.png');
const info = await engine.render({ stage, concept, artDirection: art, canvas, stagePath, examPath, rgbaPath, outPath: setPath });
report.sent = sent; report.product_visible = info.product_visible; report.chosen_variant = info.chosen_variant;
report.variants = info.variants.map((v) => ({ variant: v.variant, pass: v.pass, rejections: v.rejections, warnings: v.warnings, alignment: v.alignment, ghost: v.ghost?.share ?? null, duplicate: v.duplicate?.found ?? null, contact_shadow: v.contact_shadow?.present ?? null, light: v.light }));

// 3. the real compositor, readability on the result, the review pack
const factsPath = factsP ?? join(out, 'facts.json');
if (!factsP) throw new Error('--facts <faits.json> is required (the verified facts of the run)');
const comp = await base.compose({ stagePath, setPath, rgbaPath, examPath, factsPath, outPath: imagePath });
report.compose = { defects: comp.technical.defects, fidelity_max_levels: comp.fidelity.max_level_difference_after_removing_layers, product_fidelity_pass: comp.fidelity.pass ?? null, placement: comp.placement };
const readability = await base.readability({ noTitlePath: `${imagePath}.notitle.png`, rgbaPath, examPath, box: comp.placement.box });
report.readability = readability;
const plate = JSON.parse(readFileSync(`${setPath}.json`, 'utf8'));
const review = buildReviewPack({ outDir: join(dir, 'revue'), finalPath: imagePath, noTitlePath: `${imagePath}.notitle.png`, decorPath: setPath, plate, box: comp.placement.box, canvas: comp.placement.canvas, stage, concept, facts: comp.text_used, readability });
report.review = { contact: review.statut_contact ?? review.contact_decor ?? null, readability: review.lisibilite_contour, defect_to_step_rows: review.defect_to_step?.length ?? null };
writeFileSync(join(out, 'VERIFICATION-LOT-B.json'), JSON.stringify(report, null, 1));
console.log(JSON.stringify(report, null, 1));
