// Nordla Créateur — the LIVE_LOCAL world: the real production route wired for the HABB administrator, on this computer only.
// NDR-D02 is lifted by the owner for THIS mode only (2026-11-05): local loopback, HABB, administrator, 0,60 EUR for the WHOLE attempt, every paid phase shown and authorised first.
//
// What is real here: the Shopify read-only catalog and photo resolution (or the administrator's own uploaded photo), the standing media policy (accepted ONCE, in a file the
// administrator created by running the launcher with --accept-policy), the durable file ledger (per-run ceiling, monthly limit, reservations that survive a restart), the Alibaba
// text / vision / image providers (keys read from a private env file by THIS process, never sent to the browser), the creative brain, the local engines and the fidelity proofs.
// What gates every paid phase: the Creator app (app.js) refuses to start a run before the CONCEPT phase is authorised, and this world blocks the IMAGE call until the administrator
// authorises it. One SpendGuard serves the whole attempt: its ceiling is the concept cap until the image phase is authorised, then the attempt cap (0,60 EUR).
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, writeFileSync } from 'node:fs';
import { createIntegration } from '../../integration/index.js';
import { createFileCreativeLedger } from '../creative-ledger.js';
import { connectProviders } from '../providers.js';
import { localEngines, runAutonomous } from '../run.js';
import { createSceneEngine } from '../scene-engine.js';
import { loadAlibabaCreativeConfig } from '../../marketing-creative/alibaba/config.js';
import { SpendGuard, priceImagesEur } from '../../marketing-creative/alibaba/budget.js';
import { FileOutputStore } from '../../marketing-creative/alibaba/output-store.js';
import { IMAGE_EDIT_MODEL } from '../../marketing-creative/alibaba/qwen-image-edit.js';
import { resolveBrandProfile, loadMerchantCreativeBrand } from '../brand-profile.js';
import { createRevisionService } from '../revision-planner.js';
import { CATALOG_ORIGIN, ADMIN_UPLOAD_ORIGIN } from '../media-processing-policy.js';
import { createShopifyCatalog } from './shopify-catalog.js';
import { stageAdminUpload, inspectUpload } from '../uploaded-media.js';
import { stageVerifiedShopifyMedia } from '../product-media.js';
import { createMediaConfirmations } from '../media-confirmations.js';
import { TRIAL_LIMITS, RECOMMENDED } from '../trial.js';
import { loadAdProducts } from '../ad-products.js';
import { AD_ROUTE_ID } from '../ad-route.js';

// concept_eur: the ceiling of the TEXT phase. The guard refuses a call whose WORST case (every output at its cap) does not fit under the ceiling, not its expected cost: 0,075 EUR was too
// tight for the 5th text call (first real attempt, 2026-11-05: settled 0,0221 + worst case 0,0549 of the selection call). 0,20 EUR lets every text call pass; the expected text cost stays about 0,02-0,06.
// attempt_eur: the WHOLE attempt (text + critique + image). The offline plan of a full attempt proves a worst case of 0,5906 EUR (ledger prices) under this 0,60 EUR.
export const LIVE_CAPS = Object.freeze({ concept_eur: 0.2, attempt_eur: 0.6 });
const r4 = (x) => Math.round(x * 10000) / 10000;
const IMAGE_VARIANTS = 2;
const TARGET = Object.freeze({ provider_id: 'alibaba-cloud-model-studio', region: 'eu-central-1' });
export const POLICY_ID = 'policy://habb/creative-media-live-local';

/**
 * REPLAY of paid TEXT answers: a text call whose request (system + user) is byte-identical to one that was already answered AND PAID returns the stored answer for free, before the budget
 * check and without a provider request. The pipeline re-validates every answer exactly as if it were fresh, so a reused answer can never skip a rule. Only text calls are replayed (no media).
 */
export function createTextReplay({ dir, now = () => new Date(), store = false, blockOnMiss = false }) {
  const fileFor = (instruction) => join(dir, `${createHash('sha256').update(`${instruction.system}\u0000${instruction.user}`).digest('hex')}.json`);
  return (text) => Object.assign(async (instruction) => {
    const f = fileFor(instruction);
    if (existsSync(f)) { try { const c = JSON.parse(readFileSync(f, 'utf8')); if (typeof c.text === 'string') return { text: c.text, model: c.model ?? null, request_id: `replay:${c.request_id ?? 'stored'}`, cost_eur: 0 }; } catch { /* unreadable: ask the provider */ } }
    // a replay world has no network: a miss stops HERE, before the provider port reserves any budget for a call that can never leave the process (otherwise the replay ledger shows a held reservation as spend)
    if (blockOnMiss) throw Object.assign(new Error('REPLAY_NO_NETWORK: this answer was never paid for; nothing is sent'), { code: 'REPLAY_NO_NETWORK' });
    const r = await text(instruction);
    // read-only by default: an answer is only ever replayed when someone SEEDED it after the pipeline accepted it (an auto-stored answer of a stage that then failed would fail again, for free, forever)
    if (store) try { mkdirSync(dir, { recursive: true }); writeFileSync(`${f}.tmp`, JSON.stringify({ text: r.text, model: r.model ?? null, request_id: r.request_id ?? null, stored_at: now().toISOString() }), { mode: 0o600 }); renameSync(`${f}.tmp`, f); } catch { /* the cache is a convenience */ }
    return r;
  }, { calls: text.calls, max_calls: text.max_calls });
}

/** The standing policy the administrator accepts ONCE (rights of the HABB product photos, no people, retention acknowledged, spend limits). */
export function buildStandingPolicy({ merchantId, at, monthlyMaxEur = 5 }) {
  return {
    kind: 'TENANT_MEDIA_PROCESSING_POLICY', policy_id: POLICY_ID, version: 1, tenant: { merchant_id: merchantId }, accepted_by: { role: 'TENANT_OWNER', at },
    valid_from: at, valid_until: null, revoked: false,
    sources: { allowed_origins: [CATALOG_ORIGIN, ADMIN_UPLOAD_ORIGIN], tenant_attests_catalog_product_images_show_no_people: true, tenant_attests_admin_uploaded_product_photos_are_owned_and_show_no_people: true },
    processing: [
      { provider_id: TARGET.provider_id, region: TARGET.region, scope: 'EU', cross_border_possible: false, purpose: 'NORDLA_CREATIVE_CRITIQUE', operations: ['VISION_CRITIQUE'] },
      { provider_id: TARGET.provider_id, region: TARGET.region, scope: 'GLOBAL', cross_border_possible: true, purpose: 'NORDLA_SCENE_PRODUCTION', operations: ['IMAGE_EDIT'] },
    ],
    retention: { standard_inference_retention_days_max: 30, zdr_status: 'NOT_CONFIRMED', zdr_claimed: false, zdr_evidence_ref: null, acknowledged: true },
    spend: { currency: 'EUR', per_run_max: LIVE_CAPS.attempt_eur, monthly_max: monthlyMaxEur }, audit: { journal_required: true },
  };
}

/** The accepted policy file: created once by `--accept-policy`, read at every start (its timestamp is fixed so the ledger sees the SAME policy, not a new version). */
export function readAcceptedPolicy(file) {
  if (!existsSync(file)) return null;
  try { return JSON.parse(readFileSync(file, 'utf8')); } catch { return null; }
}
export function writeAcceptedPolicy(file, policy) { mkdirSync(join(file, '..'), { recursive: true }); writeFileSync(file, JSON.stringify(policy, null, 2), { mode: 0o600 }); }

/**
 * @param {object} o { merchantId, adminId, dataDir, policy, shopify, env, now? }
 *   env: the process environment WITH the Alibaba variables (text key/workspace, image key/workspace). It is read here, server side, and nowhere else.
 */
export async function createLiveWorld({ merchantId, adminId, dataDir, policy, shopify, env, now = () => new Date(), brandKey = 'habb', python = process.env.NORDLA_PYTHON || (process.platform === 'win32' ? 'python' : 'python3'), simulatedProviders = false, adRoute = false, catalogFn = null, cdnFetch = null, replay = null }) {
  if (!policy) throw new Error('POLICY_NOT_ACCEPTED: run the launcher once with --accept-policy');
  mkdirSync(dataDir, { recursive: true });
  // a REPLAY has its OWN ledger: the guard counts the calls it blocked, and those phantom amounts must never reach the real monthly ledger
  const ledger = createFileCreativeLedger({ file: join(dataDir, replay?.runDir ? 'ledger-replay.json' : 'ledger.json'), members: new Map([[merchantId, new Map([[adminId, 'OWNER']])]]) });
  const accepted = await ledger.acceptPolicy({ merchantId, actorId: adminId, policy, now: now() });
  if (!['ACCEPTED', 'ALREADY_ACCEPTED'].includes(accepted?.status)) throw new Error(`POLICY_REFUSED_BY_LEDGER: ${accepted?.reason ?? accepted?.status}`);

  const BRAND = { ...loadMerchantCreativeBrand(brandKey), merchant_id: merchantId };
  const profile = resolveBrandProfile(BRAND);
  // AD route (explicit, opt-in: --route ad): the products that have a validated product sheet, and the brand palette kit the composition speaks in
  const adProducts = adRoute ? loadAdProducts() : null;
  const adKit = adRoute ? JSON.parse(readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', 'config', 'creator', `palette-${brandKey}.json`), 'utf8')) : null;
  const local = localEngines({ renderScale: TRIAL_LIMITS.render.scale, samples: TRIAL_LIMITS.render.samples });
  const textEnv = { ...env, ALIBABA_QWEN_TEXT_MODEL: env.ALIBABA_QWEN_TEXT_MODEL || RECOMMENDED.model, NORDLA_ALIBABA_SCOPE: env.NORDLA_ALIBABA_SCOPE || RECOMMENDED.scope };
  const imageEnv = { ...textEnv, ALIBABA_MODEL_STUDIO_API_KEY: env.ALIBABA_MODEL_STUDIO_IMAGE_API_KEY ?? env.ALIBABA_MODEL_STUDIO_API_KEY,
    ALIBABA_MODEL_STUDIO_WORKSPACE_ID: env.ALIBABA_MODEL_STUDIO_IMAGE_WORKSPACE_ID ?? env.ALIBABA_MODEL_STUDIO_WORKSPACE_ID, ALIBABA_QWEN_IMAGE_MODEL: IMAGE_EDIT_MODEL };

  // ---- the attempt context: ONE guard, ONE gate, one creation at a time (the Creator app queues them)
  let runGuard = null; let ctx = null;
  const spent = () => { const s = runGuard?.snapshot?.(); return s ? r4(s.settled_eur + s.reserved_eur) : 0; };
  const imageCost = () => priceImagesEur({ n: IMAGE_VARIANTS, size: '1080x1350', usdToEur: 1, inputImages: 1 }) * 0.92;
  const estimate = (phase, { spent_eur = 0 } = {}) => phase === 'CONCEPT'
    ? { phase, label: adRoute ? 'Propositions, choix et composition (texte seul, aucune image)' : 'Concept créatif (texte seul, aucune image)', expected_eur: 0.06, max_eur: LIVE_CAPS.concept_eur, attempt_cap_eur: LIVE_CAPS.attempt_eur, spent_eur: 0 }
    : { phase, label: `Génération du visuel (${IMAGE_VARIANTS} décors), contrôle visuel et recomposition du produit authentique`, expected_eur: r4(imageCost() + 0.04), max_eur: r4(LIVE_CAPS.attempt_eur - spent_eur), attempt_cap_eur: LIVE_CAPS.attempt_eur, spent_eur: r4(spent_eur) };

  // REPLAY OF A PAID RUN (owner decision 2026-11-06): the text answers and the generated rooms of an earlier run are replayed through the WHOLE pipeline (the real gates, the real compositor) with NO network at all
  // (every provider call throws before leaving the process) and no spend: the way to judge an already-paid result with the current rules. replay: { runDir } where runDir holds brain-calls/ and the cnc_*/scene_vN.provider.png files.
  let blockedFetch = null; let sceneReplay = null;
  if (replay?.runDir) {
    blockedFetch = async () => { throw Object.assign(new Error('REPLAY_NO_NETWORK: this world cannot reach any provider'), { code: 'REPLAY_NO_NETWORK' }); };
    const seedDir = join(dataDir, 'replay-run'); mkdirSync(seedDir, { recursive: true });
    const bc = join(replay.runDir, 'brain-calls');
    for (const f of readdirSync(bc).filter((x) => x.endsWith('.request.json'))) {
      const base = f.replace(/\.request\.json$/, ''); const resp = join(bc, `${base}.response.txt`); if (!existsSync(resp)) continue;
      const req = JSON.parse(readFileSync(join(bc, f), 'utf8')); const key = createHash('sha256').update(`${req.system}\u0000${req.user}`).digest('hex');
      writeFileSync(join(seedDir, `${key}.json`), JSON.stringify({ text: readFileSync(resp, 'utf8'), model: 'qwen3-vl-plus', request_id: `seed:${base}` }));
    }
    const cnc = readdirSync(replay.runDir).find((x) => x.startsWith('cnc_')); const rooms = cnc ? [1, 2, 3].map((i) => join(replay.runDir, cnc, `scene_v${i}.provider.png`)).filter((p) => existsSync(p)) : []; // a run that stopped before any image has no rooms: its text answers are still replayable
    sceneReplay = { rooms, store: { readBytes: async (id) => readFileSync(rooms[Number(String(id).split(':')[1]) - 1]), storeUrl: async () => { throw new Error('REPLAY_NO_NETWORK'); } },
      edit: async () => ({ outputs: rooms.map((_, i) => `replay:${i + 1}`), output_infos: rooms.map(() => ({ media_type: 'image/png' })), model: 'replay', request_id: 'replay', cost_eur_estimated: 0, clearance_id: null }) };
  }
  const withReplay = createTextReplay({ dir: replay?.runDir ? join(dataDir, 'replay-run') : join(dataDir, 'replay'), now, blockOnMiss: Boolean(replay?.runDir) });

  const providers = {
    simulated: simulatedProviders, live_local: true, critic: TARGET, scene: TARGET,
    portsFor: ({ photoBytes, authorization, journal }) => {
      runGuard = new SpendGuard({ maxSpendEur: LIVE_CAPS.concept_eur, maxImages: IMAGE_VARIANTS, maxVideoSeconds: 0 });
      const ports = connectProviders({ env: { ...textEnv, NORDLA_MEDIA_AUTHORIZATION_FILE: '' }, journal, budget: runGuard, sourcePhotoBytes: photoBytes, mediaAuthorization: authorization, trialAuthorized: true, maxTextCalls: 10, maxVisionCalls: 1, ...(blockedFetch ? { fetchImpl: blockedFetch } : {}) });
      return ports.text ? { ...ports, text: withReplay(ports.text) } : ports;
    },
    enginesFor: ({ sha256, authorization, journal }) => {
      const adEntry = adRoute && ctx?.product_id ? adProducts.find(ctx.product_id) : null; // the AD lane needs the product's validated sheet; the default lane is unchanged
      if (adRoute && !adEntry) throw Object.assign(new Error('AD_ROUTE_PRODUCT_NOT_PREPARED: this product has no validated product sheet'), { code: 'AD_ROUTE_PRODUCT_NOT_PREPARED' });
      const base = createSceneEngine({ baseEngines: local, config: loadAlibabaCreativeConfig(imageEnv), authorization, photoSha256: sha256, budget: runGuard, journal,
        outputStore: sceneReplay ? sceneReplay.store : new FileOutputStore(join(dataDir, 'provider-outputs')), variants: IMAGE_VARIANTS, maxImageCalls: 1, profile, python,
        ...(adEntry ? { productless: false, productVisible: { definition: adEntry.definition, snapshots: adEntry.snapshots }, kit: adKit } : { productless: true }), ...(sceneReplay ? { edit: sceneReplay.edit, fetchImpl: blockedFetch } : {}) });
      let authorised = false;
      // THE GATE: the first (paid) image call waits for the administrator. Until then the guard's ceiling is the concept cap, so nothing else can be spent.
      const render = async (a) => {
        if (!authorised) {
          if (!ctx?.hooks?.requestImageAuthorization) throw Object.assign(new Error('NO_AUTHORISATION_CHANNEL'), { code: 'NO_AUTHORISATION_CHANNEL' });
          // AD route: BEFORE the payment is asked, the plate, the request and its proof of transmission are built (free): the administrator sees exactly what will be sent, and a request that cannot be proven or that depicts an unconfirmed claim is refused HERE, before any spend
          const preview = a.composition && base.prepare ? await base.prepare(a) : null;
          if (preview && !preview.proof.ok) throw Object.assign(new Error(`PRODUCT_VISIBLE_TRANSMISSION_NOT_PROVEN: ${preview.proof.failures.length} excerpt(s) not found in the prompt`), { code: 'PRODUCT_VISIBLE_TRANSMISSION_NOT_PROVEN' });
          const grant = await ctx.hooks.requestImageAuthorization({ stage: a.stage, concept: a.concept, artDirection: a.artDirection,
            ...(preview ? { ad: { proposals: a.adContext?.concepts ?? [], selection: a.adContext?.selection ?? null, composition: a.composition, request: { request_id: preview.request_id, prompt: preview.prompt, negative_prompt: preview.negative_prompt, prompt_sha256: preview.prompt_sha256, proof: preview.proof, sent_fields: preview.transmission.map((t) => t.field), not_sent: preview.not_transmitted.map((t) => ({ field: t.field, reason: t.reason })), warnings: preview.warnings, unconfirmed_invariants: preview.unconfirmed_invariants } } } : {}) });
          runGuard.maxSpendEur = r4(Math.min(LIVE_CAPS.attempt_eur, spent() + Number(grant?.ceiling_eur ?? 0)));
          authorised = true;
        }
        return base.render(a);
      };
      return Object.freeze({ ...base, render });
    },
  };
  const paidRun = (args) => runAutonomous({ ...args, maxRepairCalls: 4, reservedRepairs: { STAGE: 1 }, repairsPerStage: { STAGE: 2 }, maxHeadlineCalls: 1 });

  const mediaConfirmations = createMediaConfirmations({ file: join(dataDir, 'media-confirmations.json'), now });
  const integration = createIntegration({ tenant_id: merchantId, creativeProduction: {
    shopify, mediaConfirmations, ledger, policyId: POLICY_ID, runCeilingEur: LIVE_CAPS.attempt_eur, brand: BRAND, live_local: true, nonProduction: false, run: paidRun, ...(cdnFetch ? { fetchImpl: cdnFetch } : {}),
    workdirFor: (runId) => join(dataDir, 'runs', runId), providers } });
  const revisions = createRevisionService({ engines: local, profile, ceilingEur: LIVE_CAPS.attempt_eur });

  // FREE preflight, before any paid phase is offered: the verified photo is staged (Shopify read + CDN download, or the uploaded file) and examined by the LOCAL cut-out engine.
  // A photo without a plain or transparent background cannot become a faithful visual: the administrator is told now, instead of paying for a concept that could never be finished.
  const preflight = async ({ product_id, variant_id, variant_title = null, staged = null }) => {
    const st = staged ?? await stageVerifiedShopifyMedia({ shopify, request: { merchantId, productId: product_id, variantId: variant_id, expectedVariantTitle: variant_title, ownerMediaConfirmation: mediaConfirmations.find(product_id, variant_id) }, workdir: join(dataDir, 'preflight', `${product_id}`.split('/').pop()), fetchImpl: cdnFetch ?? fetch, now });
    const outDir = join(dataDir, 'preflight', st.sha256.slice(0, 16)); mkdirSync(outDir, { recursive: true });
    const r = await local.examine({ photoPath: st.photoPath, outDir });
    return { ok: r.status === 'CUT_OUT', status: r.status, reasons: r.reasons ?? [], sha256_prefix: st.sha256.slice(0, 12), width_px: st.photoMeta?.width_px ?? null, height_px: st.photoMeta?.height_px ?? null };
  };

  const live = {
    caps: LIVE_CAPS, preflight, estimate, spent, simulated: simulatedProviders === true, route: adRoute ? AD_ROUTE_ID : null, adProducts,
    begin: (creationId, hooks, meta = {}) => { ctx = { creationId, hooks, ...meta }; runGuard = null; },
    end: (creationId) => { if (ctx?.creationId === creationId) ctx = null; },
    stageUpload: ({ bytes, facts }) => {
      const { sha256 } = inspectUpload({ bytes });
      // a replay reads the SAME facts timestamp as the replayed run (it is part of the text requests: a different one would be a different request)
      const readAt = replay?.runDir ? JSON.parse(readFileSync(join(replay.runDir, 'faits.json'), 'utf8')).source?.read_at : null;
      return stageAdminUpload({ bytes, facts, workdir: join(dataDir, 'uploads', sha256.slice(0, 16)), ...(readAt ? { now: () => new Date(readAt) } : {}) });
    },
  };
  return { integration, catalog: catalogFn ?? createShopifyCatalog({ shopify }), live, revisions, ledger, profile, OWNER: adminId };
}
