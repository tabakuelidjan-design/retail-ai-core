// DIRECTION BY REFERENCES, path A: the multimodal art director READS approved references and COMPOSES a scene for each product. Deliverable: the reading, and one composition per product, with the reasons. No render, no image sent to the generator.
//   node scripts/creative-autonomy-direct.mjs --plan    --prepared <prepared.json> --kit <palette.json> --products <products.json> --out <dir> [--max-spend-eur 0.20]     (OFFLINE: no network, no key, no cost; writes the consent DRAFTS)
//   node scripts/creative-autonomy-direct.mjs --execute (same arguments) --consent-dir <dir of ACTIVE consent records>                                                      (REAL: refused unless every gate passes)
//   node scripts/creative-autonomy-direct.mjs --rehearse <nominal|repair|worst> (same arguments; no consent record is read or written)                                              (OFFLINE: the REAL port and the REAL SpendGuard against a SIMULATED provider; nothing leaves the machine)
//   FAMILY TEST (no reference image, no reading): add  --families <style-families.json> --family-ids A,B --product-key <key>   (one composition call per family, the product photograph only)
//   CONCEPTS (creative stage alone): add  --concepts --product-key <key> --campaign <json>  : ONE call (the photograph only) in which Nordla invents three concepts for the campaign and chooses one; no composition, no placement, no image
//   AD (one advertisement, one decision): add  --ad --product-key <key>  : ONE composition call (the photograph only) in which Nordla decides the idea, the setting, the light, the place of the product (any measured placement) and the headline with its reserve
//   SERIES (option C batch): add  --series <N> --avoid <json list of contents to avoid> --fix-placement <POSITION:FRAMING>  with ONE free family id: N sequential composition calls on the same photograph, each seeing the earlier scenes
//   node scripts/creative-autonomy-direct.mjs --answers <dir holding reading.json and composition_<key>.json> (same arguments)                                              (OFFLINE: given answers instead of the model, for tests)
// Gates for --execute: NORDLA_TRIAL_AUTHORIZATION equal to the plan id; the vision model served in the EU scope; the key and workspace in the environment (never printed); the output folder outside any git work tree; one ACTIVE consent record
// per image that leaves the machine, naming its exact bytes; the free model-list check BEFORE the one-attempt lock; ONE attempt per plan (the lock is never released by code); a ceiling for this run; a journal of every call.
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync, readdirSync } from 'node:fs';
import { homedir, userInfo } from 'node:os';
import { dirname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildProductSheet } from '../src/creative-autonomy/product-sheet.js';
import { buildAutonomousBrief } from '../src/creative-autonomy/brief.js';
import { loadMerchantCreativeBrand, resolveBrandProfile } from '../src/creative-autonomy/brand-profile.js';
import { B0_NEGATIVE } from '../src/creative-autonomy/full-power-b0.js';
import { verifiedReferencesOf } from '../src/creative-autonomy/verified-references.js';
import { verifiedTextOf } from '../src/creative-autonomy/brand-guard.js';
import { readingInstruction, compositionInstruction, runReading, runComposition, DIRECTION_MAX_OUTPUT_TOKENS } from '../src/creative-autonomy/reference-direction.js';
import { FRANKFURT_CATALOGUE, modelAllowedInScope, modelListUrl, providerConfirmsModel } from '../src/creative-autonomy/trial.js';
import { worstCaseCallEur } from '../src/creative-autonomy/providers.js';
import { createQwenVisionPort } from '../src/marketing-creative/alibaba/qwen-vision.js';
import { loadAlibabaCreativeConfig } from '../src/marketing-creative/alibaba/config.js';
import { SpendGuard } from '../src/marketing-creative/alibaba/budget.js';
import { adInstruction, runAdComposition, AD_MAX_OUTPUT_TOKENS } from '../src/creative-autonomy/ad-composition.js';
import { conceptInstruction, runConceptCreation, CONCEPT_MAX_OUTPUT_TOKENS } from '../src/creative-autonomy/concept-creation.js';
import { JsonlCallJournal } from '../src/marketing-creative/alibaba/journal.js';
import { takeLiveCallLock } from '../src/marketing-creative/alibaba/live-call-lock.js';

const HERE = dirname(fileURLToPath(import.meta.url)); const REPO = resolve(HERE, '..');
const argv = process.argv.slice(2); const flag = (k) => argv.includes(`--${k}`); const arg = (k) => { const i = argv.indexOf(`--${k}`); return i >= 0 ? argv[i + 1] : null; };
const sha = (v) => createHash('sha256').update(v).digest('hex'); const fileSha = (p) => sha(readFileSync(p));
const refuse = (code, detail = {}) => { console.error(JSON.stringify({ refused: code, ...detail }, null, 1)); process.exit(2); };
const need = (k) => arg(k) ?? refuse('MISSING_ARGUMENT', { argument: `--${k}` });
const mode = flag('plan') ? 'plan' : flag('execute') ? 'execute' : arg('answers') ? 'answers' : arg('rehearse') ? 'rehearse' : refuse('CHOOSE_ONE_MODE', { usage: '--plan | --execute | --answers <dir> | --rehearse <nominal|repair|worst>' });
const outDir = resolve(need('out')); if (outDir === REPO || outDir.startsWith(REPO + sep)) refuse('OUTPUT_FOLDER_INSIDE_THE_REPOSITORY');
const cap = arg('max-spend-eur') == null ? 0.20 : Number(arg('max-spend-eur')); if (!(cap > 0 && cap <= 0.6)) refuse('CEILING_OUT_OF_RANGE', { value: arg('max-spend-eur') });
const PURPOSE = 'NORDLA_DIRECTION_READING'; const PROVIDER = 'alibaba-cloud-model-studio'; const REGION = 'eu-central-1'; const MODEL = 'qwen3-vl-plus'; const SCOPE = 'EU';
const PY = process.env.NORDLA_PYTHON || (process.platform === 'win32' ? 'python' : 'python3');

// ---- inputs
const preparedPath = resolve(need('prepared')); const kit = JSON.parse(readFileSync(resolve(need('kit')), 'utf8')); const productsPath = resolve(need('products'));
const prepared = JSON.parse(readFileSync(preparedPath, 'utf8')).images; const byId = new Map(prepared.map((i) => [i.id, { ...i, bytes_buffer: readFileSync(i.file) }]));
for (const i of byId.values()) if (sha(i.bytes_buffer) !== i.sha256) refuse('PREPARED_IMAGE_CHANGED', { id: i.id });
const adMode = flag('ad'); const conceptMode = flag('concepts');
const famMode = Boolean(arg('families')); const famLib = famMode ? JSON.parse(readFileSync(resolve(arg('families')), 'utf8')).families : null;
const families = famMode ? need('family-ids').split(',').map((id) => { const f = famLib[id]; if (!f) refuse('UNKNOWN_FAMILY', { id }); const { name, ...principles } = f; return { id, name, principles }; }) : [];
const seriesN = famMode && arg('series') ? Number(arg('series')) : 0; if (seriesN && (!Number.isInteger(seriesN) || seriesN < 2 || seriesN > 5)) refuse('SERIES_OUT_OF_RANGE');
if (seriesN && families.length !== 1) refuse('SERIES_NEEDS_ONE_FAMILY_ID');
const seriesFamilies = seriesN ? Array.from({ length: seriesN }, (_, i) => ({ ...families[0], slot: `${families[0].id}_${i + 1}`, series: { index: i + 1, of: seriesN } })) : families;
const avoid = arg('avoid') ? JSON.parse(readFileSync(resolve(arg('avoid')), 'utf8')) : [];
const slotOf = (f) => f.slot ?? f.id;
const references = (famMode || adMode || conceptMode ? [] : prepared).filter((i) => i.kind !== 'PRODUCT').map((i) => ({ ref_id: i.id, kind: i.kind, owner_note: i.owner_note, measured_colours: i.measured_colours }));
const positives = references.filter((r) => r.kind === 'POSITIVE');
// DURABLE data of a product (its facts, its appearance, its photograph) live in the product file and the product sheet. CAMPAIGN data (the public, the occasion, the objective and the offer) belong to a campaign or a promotion, never to the product:
// they come from --campaign <json>, into the fields the brief already has (audience, occasion, objective). The brief has no field for an offer: it is written into the objective, as the merchant's own words (a headline still rests on the verified facts).
const AD_OBJECTIVE = "Donner envie d'acheter ce produit chez HABB, à Namur.";
const CAMPAIGN_KEYS = ['audience', 'occasion', 'objective', 'offer'];
const campaign = arg('campaign') ? JSON.parse(readFileSync(resolve(arg('campaign')), 'utf8')) : {};
for (const k of Object.keys(campaign)) if (!CAMPAIGN_KEYS.includes(k) || (campaign[k] != null && typeof campaign[k] !== 'string')) refuse('CAMPAIGN_FIELD_NOT_ALLOWED', { field: k, allowed: CAMPAIGN_KEYS });
const campaignObjective = () => `${campaign.objective ?? AD_OBJECTIVE}${campaign.offer ? ` Offre de la campagne : ${String(campaign.offer).trim().replace(/[.\s]+$/, '')}.` : ''}`;
const products = JSON.parse(readFileSync(productsPath, 'utf8')).products.filter((p) => !(famMode || adMode || conceptMode) || p.key === need('product-key'));
const FX = join(REPO, 'test/fixtures/creative-autonomy/'); const J = (f) => JSON.parse(readFileSync(FX + f, 'utf8'));
const snaps = Object.fromEntries(['shopify-remax-fc02-20261107.json', 'shopify-batterie-mini-noir-20261105.json', 'shopify-batterie-mini-noir.json', 'shopify-gourde-tyeso.json'].map((f) => [f, J(f)]));
const brand = loadMerchantCreativeBrand('habb'); const profile = resolveBrandProfile(brand);
const sceneProhibitions = B0_NEGATIVE.split(',').map((t) => t.trim()).filter(Boolean);

const perProduct = products.map((p) => {
  const examen = JSON.parse(readFileSync(p.examen, 'utf8'));
  const sheet = buildProductSheet({ definition: J(`product-sheets/${p.sheet}.json`), snapshots: snaps, exam: examen });
  const snap = snaps[p.snap];
  const { facts, brief } = buildAutonomousBrief({ product: snap.product, variantTitle: p.variant, readAt: snap.read_at, objective: (adMode || conceptMode) ? campaignObjective() : p.objective, audience: (adMode || conceptMode) ? (campaign.audience ?? null) : null, occasion: (adMode || conceptMode) ? (campaign.occasion ?? null) : null, brand, format: 'INSTAGRAM_FEED_4_5', photo: { bytes: Buffer.alloc(8), media_type: 'image/png', width_px: null, height_px: null, origin: 'SUPPLIER_IMAGE_OR_UNKNOWN', rights_class: 'LICENSED' } });
  const placementOptions = JSON.parse(execFileSync(PY, [join(HERE, 'creative-autonomy', 'placement_options.py'), p.rgba, p.examen], { encoding: 'utf8' }));
  if (arg('fix-placement')) { const [pos, fr] = arg('fix-placement').split(':'); placementOptions.options = placementOptions.options.filter((o) => o.product_position === pos && o.product_framing === fr && o.fits_in_frame); if (placementOptions.options.length !== 1) refuse('FIXED_PLACEMENT_NOT_AVAILABLE', { wanted: arg('fix-placement') }); } // the frame is fixed (the same photograph, the same consent): the model is given that single measured option
  const refs = verifiedReferencesOf(`${snap.product.title ?? ''} . ${verifiedTextOf(facts)} . ${(facts.features ?? []).filter((f) => typeof f === 'string').join(' . ')}`);
  const ownCables = [...(sheet.invariants?.confirmed ?? []), ...(sheet.invariants?.pending ?? [])].some((i) => i.kind === 'CABLE');
  const productFacts = { product: sheet.title ?? snap.product.title, variant: p.variant, verified_references: refs.map((r) => r.display), lit_side_of_the_photograph: sheet.measured?.lit_side?.side ?? null, tonal_class: sheet.measured?.tonal_class ?? null, hanging_part_share_of_height: sheet.measured?.hanging_part_share_of_height ?? null, product_carries_its_own_cables: ownCables };
  // what Nordla is given about the NATURE of the product (AD mode): the verified facts with their ids, the measured appearance, what the photograph shows
  const hex = (rgb) => `#${rgb.map((v) => Number(v).toString(16).padStart(2, '0')).join('')}`;
  const ad = (adMode || conceptMode) ? {
    verifiedFacts: (sheet.facts ?? []).filter((f) => ['SHOPIFY_READ', 'OWNER_CONFIRMED'].includes(f.status)).map((f) => ({ id: f.id, claim: f.claim })),
    productFacts: { ...productFacts, hanging_part_share_of_height: undefined, pendant_cable_below_the_body_share_of_height: sheet.measured?.hanging_part_share_of_height ?? null, appearance: { dominant_colours: (examen.dominant_colours ?? []).map((c) => ({ hex: hex(c.rgb), share: c.share })), aspect_width_over_height: examen.aspect_w_over_h ?? null, tonal_class: examen.tonal_class ?? null },
      visible_on_the_photograph: [...(sheet.invariants?.confirmed ?? []).map((i) => ({ item: i.item, kind: i.kind, owner_confirmed: true })), ...(sheet.invariants?.pending ?? []).map((i) => ({ item: i.item, kind: i.kind, owner_confirmed: false }))], held_wordings: sheet.promises?.held_wordings ?? [] },
  } : null;
  // what the BRIEF already carries (brief.js) and reaches the advertisement call: the brand, its voice, the verified selling points (with the real appearance) and, when the merchant gave them, the public and the occasion. Nothing is invented here: audience and occasion stay null when the brief has none.
  const pf = brief.public_facts; const adBrief = (adMode || conceptMode) ? { ...(conceptMode ? { visual_prohibitions: pf.visual_prohibitions } : {}), merchant: pf.merchant, objective: pf.objective, audience: pf.audience ?? null, occasion: pf.occasion ?? null, merchant_identity: pf.merchant_identity, merchant_voice: pf.merchant_voice, facts_rule: pf.facts_rule, verified_selling_points: pf.verified_selling_points } : null;
  return { ...p, sheet, facts, placementOptions, productFacts, ad, adBrief, image: byId.get(p.image_id) };
});

// ---- the instructions (the READ one is exact; the COMPOSE system and facts are exact, the stored reading is added at run time)
const readInstr = readingInstruction({ references });
const composeInstrFor = (pp, reading = '<<THE STORED READING GOES HERE>>', family = null, previous = []) => compositionInstruction({ kit, reading, referencesShown: positives, productImageLabel: 'PRODUCT', objective: pp.objective, productFacts: pp.productFacts, placementOptions: pp.placementOptions, sceneProhibitions, family, previous, avoid });
const imgTokens = (i) => Math.ceil(i.sent_size[0] / 28) * Math.ceil(i.sent_size[1] / 28) + 64;
const adInstrFor = (pp) => adInstruction({ kit, brief: pp.adBrief, productFacts: pp.ad.productFacts, verifiedFacts: pp.ad.verifiedFacts, placementOptions: pp.placementOptions, sceneProhibitions });
const conceptInstrFor = (pp) => conceptInstruction({ brief: pp.adBrief, productFacts: pp.ad.productFacts, verifiedFacts: pp.ad.verifiedFacts, sceneProhibitions });
const calls = conceptMode ? perProduct.map((pp) => ({ name: `CONCEPTS ${pp.key}`, instr: conceptInstrFor(pp), images: [pp.image], out_cap: CONCEPT_MAX_OUTPUT_TOKENS, expected_out: 2200, reading_assumed_chars: 0, product: pp.key })) : adMode ? perProduct.map((pp) => ({ name: `AD ${pp.key}`, instr: adInstrFor(pp), images: [pp.image], out_cap: AD_MAX_OUTPUT_TOKENS, expected_out: 3000, reading_assumed_chars: 0, product: pp.key })) : famMode ? perProduct.flatMap((pp) => seriesFamilies.map((f) => ({ name: `COMPOSE ${pp.key}__${slotOf(f)}`, instr: composeInstrFor(pp, null, f), images: [pp.image], out_cap: DIRECTION_MAX_OUTPUT_TOKENS.compose, expected_out: 2000, reading_assumed_chars: f.series ? 900 * (f.series.index - 1) : 0, product: pp.key, family: f })))
  : [{ name: 'READ', instr: readInstr, images: references.map((r) => byId.get(r.ref_id)), out_cap: DIRECTION_MAX_OUTPUT_TOKENS.read, expected_out: 1900, reading_assumed_chars: 0 },
  ...perProduct.map((pp) => ({ name: `COMPOSE ${pp.key}`, instr: composeInstrFor(pp), images: [pp.image, ...positives.map((r) => byId.get(r.ref_id))], out_cap: DIRECTION_MAX_OUTPUT_TOKENS.compose, expected_out: 2300, reading_assumed_chars: 6000, product: pp.key }))];
const PRICE = FRANKFURT_CATALOGUE.models[MODEL]; const EUR = 0.92;
const money = (inTok, outTok) => ((inTok * PRICE.usd_in + outTok * PRICE.usd_out) / 1e6) * EUR;
const costRows = calls.map((c) => {
  const textTok = Math.ceil((c.instr.system.length + c.instr.user.length + c.reading_assumed_chars) / 4); const imgTok = c.images.reduce((n, i) => n + imgTokens(i), 0); const inTok = textTok + imgTok;
  const guard = worstCaseCallEur({ texts: [c.instr.system, c.instr.user, 'x'.repeat(c.reading_assumed_chars)], images: c.images.map((i) => i.bytes_buffer), maxOutputTokens: c.out_cap }).eur;
  return { call: c.name, images: c.images.map((i) => i.id), input_tokens: inTok, image_tokens: imgTok, expected_eur: money(inTok, c.expected_out), worst_one_call_eur: money(inTok, c.out_cap), worst_with_repair_eur: money(inTok, c.out_cap) + money(inTok + 250, c.out_cap), guard_reserve_one_call_eur: guard };
});
const r4 = (v) => Math.round(v * 10000) / 10000; const sum = (k) => r4(costRows.reduce((n, r) => n + r[k], 0));
const distinctImages = [...new Map(calls.flatMap((c) => c.images).map((i) => [i.id, i])).values()];
const codeFiles = ['src/creative-autonomy/reference-direction.js', 'src/creative-autonomy/scene-clarify.js', 'src/creative-autonomy/visible-scene-check.js', 'src/creative-autonomy/ad-composition.js', 'src/creative-autonomy/concept-creation.js', 'src/marketing-creative/alibaba/qwen-vision.js', 'scripts/creative-autonomy-direct.mjs'];
const identity = { ...((adMode || conceptMode) ? { brief_sha256: sha(JSON.stringify(perProduct[0].adBrief)), audience_unknown_accepted: flag('audience-unknown') } : {}), kind: conceptMode ? 'DIRECTION_CONCEPTS' : adMode ? 'DIRECTION_AD' : seriesN ? 'DIRECTION_SERIES' : famMode ? 'DIRECTION_BY_FAMILIES' : 'DIRECTION_BY_REFERENCES', ...(famMode ? { families: families.map((f) => [f.id, sha(JSON.stringify(f.principles))]) } : {}), ...(seriesN ? { series: seriesN, sequential_each_sees_the_earlier_scenes: true, avoid_sha256: sha(JSON.stringify(avoid)), fixed_placement: arg('fix-placement') ?? null } : {}), model: MODEL, scope: SCOPE, region: REGION, purpose: PURPOSE, ceiling_eur: cap, max_calls: calls.length * 4, kit_sha256: sha(JSON.stringify(kit)), images: distinctImages.map((i) => [i.id, i.sha256]), read_system_sha256: sha(readInstr.system), read_user_sha256: sha(readInstr.user),
  products: perProduct.map((pp) => ({ key: pp.key, compose_system_sha256: famMode ? sha(seriesFamilies.map((f) => composeInstrFor(pp, null, f).system).join(':')) : sha(composeInstrFor(pp).system), facts_sha256: sha(JSON.stringify([pp.productFacts, pp.placementOptions, pp.objective])) })), code_sha256: sha(codeFiles.map((f) => fileSha(join(REPO, f))).join(':')) };
const planId = `dr-${sha(JSON.stringify(identity)).slice(0, 16)}`;
const plan = { plan_id: planId, what: 'ONE vision call that READS the references, then ONE vision call per product that composes its scene; at most one repair each. Output: the reading and one composition per product, with the reasons. No render; nothing is sent to the generator.', model: MODEL, scope: SCOPE, region: REGION, purpose: PURPOSE,
  money: { expected_eur_list_price: sum('expected_eur'), worst_case_eur_every_call_repaired_at_output_caps: sum('worst_with_repair_eur'), settlement_guard_reserve_sum_one_call_each_eur: sum('guard_reserve_one_call_eur'), CEILING_application_eur: cap, rows: costRows.map((r) => ({ ...r, expected_eur: r4(r.expected_eur), worst_one_call_eur: r4(r.worst_one_call_eur), worst_with_repair_eur: r4(r.worst_with_repair_eur), guard_reserve_one_call_eur: r4(r.guard_reserve_one_call_eur) })) },
  consent: distinctImages.map((i) => ({ image: i.id, kind: i.kind, sent_size: i.sent_size, kilobytes: Math.round(i.bytes / 1024), sha256: i.sha256, source: i.source_path, sent_in_calls: calls.filter((c) => c.images.some((x) => x.id === i.id)).map((c) => c.name) })),
  identity };
mkdirSync(outDir, { recursive: true }); writeFileSync(join(outDir, `${planId}.plan.json`), JSON.stringify(plan, null, 1));
writeFileSync(join(outDir, 'read.instruction.system.txt'), readInstr.system); writeFileSync(join(outDir, 'read.instruction.user.json'), JSON.stringify(JSON.parse(readInstr.user), null, 1));
if (conceptMode) for (const pp of perProduct) { writeFileSync(join(outDir, `concepts_${pp.key}.instruction.system.txt`), conceptInstrFor(pp).system); writeFileSync(join(outDir, `concepts_${pp.key}.instruction.user.json`), JSON.stringify(JSON.parse(conceptInstrFor(pp).user), null, 1)); }
else if (adMode) for (const pp of perProduct) { writeFileSync(join(outDir, `ad_${pp.key}.instruction.system.txt`), adInstrFor(pp).system); writeFileSync(join(outDir, `ad_${pp.key}.instruction.user.json`), JSON.stringify(JSON.parse(adInstrFor(pp).user), null, 1)); }
else if (famMode) for (const pp of perProduct) for (const f of seriesFamilies) writeFileSync(join(outDir, `compose_${pp.key}__${slotOf(f)}.instruction.system.txt`), composeInstrFor(pp, null, f).system);
else for (const pp of perProduct) writeFileSync(join(outDir, `compose_${pp.key}.instruction.system.txt`), composeInstrFor(pp).system);

// ---- the consent DRAFTS: one record per image that leaves the machine, naming its exact bytes; NONE is active until the owner activates it
const draftDir = join(outDir, 'consent-drafts'); mkdirSync(draftDir, { recursive: true });
const assetRef = (i) => `asset://habb/direction/${i.id}/${i.sha256.slice(0, 12)}`;
const draft = (i) => ({ kind: 'EXTERNAL_MEDIA_AUTHORIZATION', authorization_id: `authz://habb/direction/${i.id}`, purpose_note: `BROUILLON NON ACTIVE. Direction by references: this image (${i.kind}: ${i.id}) is sent to Alibaba Model Studio, Frankfurt, EU scope, to a vision model that READS references and composes scenes. Plan ${planId}. No face, no personal data.`,
  asset: { asset_ref: assetRef(i), asset_sha256: i.sha256, data_class: 'MERCHANT_PRIVATE_MEDIA', contains_personal_data: false, contains_face: false }, provider: { provider_id: PROVIDER, region: REGION }, purpose: PURPOSE, allowed_operations: ['VISION_CRITIQUE'],
  transmissible: 'THE_SOURCE_ASSET_AND_IMAGES_DERIVED_FROM_IT_FOR_THIS_PURPOSE_ONLY', retention: { standard_inference_retention_days_max: 30, zdr_status: 'NOT_CONFIRMED', zdr_claimed: false, zdr_evidence_ref: null, acknowledged: false }, authorization: { revoked: false }, state: { draft: true, activated_by: null }, global_policy: { changed_by_this_record: false } });
for (const i of distinctImages) writeFileSync(join(draftDir, `${i.id}.DRAFT-NON-ACTIVE.json`), JSON.stringify(draft(i), null, 1));
if (mode === 'plan') { console.log(JSON.stringify({ plan_id: planId, model: MODEL, scope: SCOPE, ...((adMode || conceptMode) ? { campaign_in_the_brief: { audience: perProduct[0].adBrief.audience ?? 'NOT_PROVIDED', occasion: perProduct[0].adBrief.occasion ?? 'NOT_PROVIDED', objective: perProduct[0].adBrief.objective, offer: campaign.offer ?? 'NOT_PROVIDED' } } : {}), money: { ...plan.money, rows: plan.money.rows.map((r) => ({ call: r.call, images: r.images, input_tokens: r.input_tokens, expected_eur: r.expected_eur, worst_with_repair_eur: r.worst_with_repair_eur })) }, consent: plan.consent, consent_drafts: draftDir }, null, 1)); process.exit(0); }

// ---- the calls
const logCalls = []; let budget = null; let makeComplete;
const record = (tag, instr, reply) => { const i = logCalls.length + 1; logCalls.push({ n: i, tag, request_sha256: sha(JSON.stringify(instr)), response_sha256: sha(String(reply?.text ?? '')), request_id: reply?.request_id ?? null, model: reply?.model ?? null, usage: reply?.usage ?? null });
  mkdirSync(join(outDir, 'brain-calls'), { recursive: true }); writeFileSync(join(outDir, 'brain-calls', `${String(i).padStart(2, '0')}-${tag}.request.json`), JSON.stringify(instr, null, 1)); writeFileSync(join(outDir, 'brain-calls', `${String(i).padStart(2, '0')}-${tag}.response.txt`), String(reply?.text ?? '')); return reply; };
if (mode === 'answers') {
  const dir = resolve(arg('answers')); makeComplete = (tag, images, maxTokens, productKey) => async (instr) => { const f = tag === 'READ' ? 'reading.json' : `composition_${productKey}.json`; return record(tag, instr, { text: readFileSync(join(dir, f), 'utf8'), model: 'GIVEN_ANSWER_OFFLINE', request_id: null }); };
} else if (mode === 'rehearse') {
  // the REAL vision port and the REAL SpendGuard (same ceiling, same reservation formula), a SIMULATED provider. The simulated answers are test doubles built from the real references and the real placement options: they prove the PATH and the MONEY, never the art.
  const scenario = arg('rehearse'); if (!['nominal', 'repair', 'worst'].includes(scenario)) refuse('UNKNOWN_SCENARIO', { scenario });
  const cfg = loadAlibabaCreativeConfig({ ALIBABA_MODEL_STUDIO_API_KEY: 'sk-rehearsal-0123456789abcdef-SIMULATED', ALIBABA_MODEL_STUDIO_WORKSPACE_ID: 'ws-rehearsal', ALIBABA_QWEN_TEXT_MODEL: MODEL, NORDLA_ALIBABA_SCOPE: SCOPE });
  // the consent records of the rehearsal are the DRAFTS activated IN MEMORY only: no record on disk is touched and nothing is activated
  const records = distinctImages.map((i) => { const d = JSON.parse(readFileSync(join(draftDir, `${i.id}.DRAFT-NON-ACTIVE.json`), 'utf8')); return { ...d, state: { draft: false, activated_by: 'REHEARSAL_IN_MEMORY' }, retention: { ...d.retention, acknowledged: true } }; });
  budget = new SpendGuard({ maxSpendEur: cap, maxImages: 0, maxVideoSeconds: 0 }); const reserves = []; const realReserve = budget.reserveText.bind(budget); let tagNow = null; let curKey = null;
  budget.reserveText = (a) => { try { const t = realReserve(a); reserves.push({ call: tagNow, reserved_eur: r4(t.reserved_eur), settled_before: r4(budget.snapshot().settled_eur) }); return t; } catch (e) { reserves.push({ call: tagNow, refused: e.message, settled_before: r4(budget.snapshot().settled_eur), reserved_before: r4(budget.snapshot().reserved_eur) }); throw e; } };
  globalThis.__rehearsalReserves = reserves;
  const pad = (n, w) => (w + ' ').repeat(Math.ceil(n / (w.length + 1))).slice(0, n).trim();
  const readingAnswer = { references: references.map((r) => ({ ref_id: r.ref_id, planes: pad(390, 'Simulated reading of the planes of this reference.'), light: pad(390, 'Simulated reading of its light.'), materials: pad(390, 'Simulated reading of its materials.'), restraint: pad(340, 'Simulated reading of its restraint.'), product_role: pad(340, 'Simulated reading of the role of the subject.'), palette_reading: pad(340, 'Simulated reading of its palette.'), transferable: r.kind === 'POSITIVE' ? pad(390, 'Simulated transferable qualities.') : 'not applicable', to_ignore: pad(340, 'Simulated content to ignore.'), why_it_fails: r.kind === 'NEGATIVE' ? pad(390, 'Simulated visual cause of the refusal.') : 'not applicable' })), synthesis: pad(690, 'Simulated synthesis of what the references share.') };
  const compositionAnswer = (pp, fam = null) => { const o = pp.placementOptions.options.find((x) => x.fits_in_frame) ?? pp.placementOptions.options[0]; return { idea: 'A compact precious object stands alone in a calm hall lit from one side.', product_position: o.product_position, product_framing: o.product_framing, structure: 'Three tall slabs rise behind the product, about twice as tall, evenly spaced.', setting: 'A bare hall with a polished floor and a tall back wall.', materials: 'Matte stone and polished floor.', atmosphere: 'A calm, deep hall.', light: `Raking light from the ${pp.productFacts.lit_side_of_the_photograph === 'RIGHT' ? 'right' : 'left'} reveals the slabs and the floor.`,
    text_reserve: { zone: 'TOP_RIGHT', description: 'A compact corner at the top right of the frame, bare wall.' }, elements: [{ zone: 'BACKGROUND', element: 'Three tall stone slabs' }, { zone: 'FOREGROUND', element: 'A polished floor catching the light' }], resolution: 'Nothing to resolve.', product_reading: pad(340, 'Simulated reading of the product.'),
    ...(fam ? { family_used: { family_id: fam.id, kept: pad(340, 'Simulated kept principle.'), departed: pad(340, 'Simulated departure.'), why_not_the_same_scene_for_another_product: pad(280, 'Simulated product-specific reason.') } } : { reference_used: { ref_id: positives[0].ref_id, borrowed: pad(340, 'Simulated borrowed quality.'), adapted: pad(340, 'Simulated adaptation.'), rejected: pad(280, 'Simulated rejected content.') } }), palette_roles: [{ colour: 'STEEL_NAVY', role: 'DOMINANT', surfaces: 'back wall and slabs' }, { colour: 'TERRACOTTA', role: 'ACCENT', surfaces: 'a narrow band of light on the floor' }],
    choices: ['COMPOSITION', 'PRODUCT_PLACEMENT', 'LIGHT', 'PALETTE', 'TEXT_RESERVE'].map((d) => ({ decision: d, why: pad(340, `Simulated reason for ${d}.`) })) }; };
  const tokensOf = (t) => Math.ceil(t.length / 4.4); const counters = {}; const rcv = [];
  const famOfTag = (tag) => families.find((f) => tag.includes(`__${f.id}`)) ?? null;
  const adAnswer = (pp) => { const o = pp.placementOptions.options.find((x) => x.fits_in_frame) ?? pp.placementOptions.options[0]; const ids = pp.ad.verifiedFacts.map((f) => f.id).slice(0, 1);
    return { ideas_considered: ['First simulated intention.', 'Second simulated intention.', 'Third simulated intention.'], starting_point: 'PRODUCT_NATURE', relation: 'VISUAL', intention: pad(300, 'Simulated intention.'), visible_link: pad(300, 'Simulated link.'), reason_to_care: pad(250, 'Simulated reason.'), audience_use: pad(250, 'Simulated use of the public.'), supported_by: ids, product_nature: pad(340, 'Simulated reading of the nature of the product.'), idea: 'A compact precious object stands in a calm place lit from one side.', product_position: o.product_position, product_framing: o.product_framing,
      structure: 'Two tall planes rise behind the product.', setting: 'A bare hall with a smooth floor.', materials: 'Matte plaster and a smooth stone support.', atmosphere: 'A calm hall.', light: 'A wide soft light from the left.', text_reserve: { zone: 'TOP_RIGHT', description: 'A calm bare wall surface at the top right, a muted tone.' },
      elements: [{ zone: 'BACKGROUND', element: 'A tall plane' }, { zone: 'MIDGROUND', element: 'A low stone support' }], resolution: 'Nothing to resolve.', placement_why: pad(250, 'Simulated placement reason.'), headline: 'Pensée pour partir léger.', headline_role: pad(250, 'Simulated role.'), headline_lines: 'TWO',
      palette_roles: [{ colour: 'STEEL_NAVY', role: 'DOMINANT', surfaces: 'back planes' }, { colour: 'TERRACOTTA', role: 'ACCENT', surfaces: 'a narrow band' }], choices: ['COMPOSITION', 'PRODUCT_PLACEMENT', 'LIGHT', 'PALETTE', 'TEXT_RESERVE'].map((d) => ({ decision: d, why: pad(300, `Simulated reason for ${d}.`) })) }; };
  const conceptAnswer = () => ({ concepts: [1, 2, 3].map((i) => ({ name: `Concept ${i}`, starting_point: 'PRODUCT_NATURE', product_trait: pad(180, `Simulated trait ${i}.`), idea: pad(420, `Simulated idea ${i}.`), link_to_product: pad(220, `Simulated link ${i}.`), speaks_to_the_public: pad(220, `Simulated public ${i}.`), headline: `Titre simulé ${i}`, supported_by: [] })), how_they_differ: pad(220, 'Simulated difference.'), choice: 'ONE', why_this_one: pad(260, 'Simulated reason.') });
  const simulate = (tag, key) => { counters[tag] = (counters[tag] ?? 0) + 1; const n = counters[tag]; const full = JSON.stringify(tag === 'READ' ? readingAnswer : tag.startsWith('CONCEPTS_') ? conceptAnswer() : tag.startsWith('AD_') ? adAnswer(perProduct.find((p) => p.key === key)) : compositionAnswer(perProduct.find((p) => p.key === key), famOfTag(tag)), null, 1);
    const cut = (t, tok) => t.slice(0, Math.floor(tok * 4.4));
    if (scenario === 'worst') { const cap2 = tag === 'READ' ? DIRECTION_MAX_OUTPUT_TOKENS.read : DIRECTION_MAX_OUTPUT_TOKENS.compose; return { text: cut(full.repeat(4), cap2), completion: cap2 }; } // every completion runs to its cap and is cut: the whole chain of repairs is spent
    if (scenario === 'repair' && n === 1) { const t2 = cut(full, 2600).slice(0, Math.floor(full.length * 0.7)); return { text: t2, completion: Math.min(2600, tokensOf(t2)) }; } // the first answer of every call is cut (the very failure of the first real run); the repair is whole
    return { text: full, completion: tokensOf(full) }; };
  const fetchImpl = async (_url, init) => { const body = JSON.parse(init.body); const out = simulate(tagNow, curKey); const promptTok = (costRows.find((r) => r.call.replace(' ', '_') === tagNow) ?? costRows[costRows.length - 1]).input_tokens; rcv.push({ call: tagNow, text_chars: out.text.length, completion_tokens: out.completion, requested_max_tokens: body.max_tokens });
    return { ok: true, status: 200, headers: { get: () => 'application/json' }, async text() { return JSON.stringify({ id: 'sim-' + rcv.length, choices: [{ message: { content: out.text } }], usage: { prompt_tokens: promptTok, completion_tokens: out.completion } }); } }; };
  const refOf = new Map(distinctImages.map((i) => [i.sha256, assetRef(i)]));
  makeComplete = (tag, images, maxTokens, productKey) => { const port = createQwenVisionPort({ config: cfg, budget, authorization: records, purpose: PURPOSE, assetRefFor: (h) => refOf.get(h), fetchImpl, maxCalls: 4, maxTokens });
    return async (instr) => { tagNow = tag; curKey = productKey ?? null; return record(tag, instr, await port.invoke({ system: instr.system, user: instr.user, images: images.map((i) => ({ bytes: i.bytes_buffer, media_type: 'image/png', label: i.label ?? i.id })) })); }; };
  globalThis.__rehearsalReceived = rcv;
} else {
  const env = { ...process.env, ALIBABA_QWEN_TEXT_MODEL: MODEL, NORDLA_ALIBABA_SCOPE: SCOPE };
  if ((adMode || conceptMode) && !perProduct[0].adBrief.audience && !flag('audience-unknown')) refuse('AUDIENCE_NOT_PROVIDED', { detail: 'the campaign gives no public: give it in the campaign file (--campaign, field audience), or pass --audience-unknown to accept an advertisement written for the brand\'s customers in general' });
  if (process.env.NORDLA_TRIAL_AUTHORIZATION !== planId) refuse('OWNER_AUTHORISATION_DOES_NOT_NAME_THIS_PLAN', { plan_id: planId });
  if (!modelAllowedInScope(MODEL, SCOPE)) refuse('MODEL_NOT_SERVED_IN_THIS_SCOPE');
  if (!env.ALIBABA_MODEL_STUDIO_API_KEY || !env.ALIBABA_MODEL_STUDIO_WORKSPACE_ID) refuse('CREDENTIALS_MISSING');
  const consentDir = resolve(need('consent-dir')); const records = [];
  for (const i of distinctImages) { const f = join(consentDir, `${i.id}.ACTIVE.json`); if (!existsSync(f)) refuse('CONSENT_RECORD_MISSING', { image: i.id }); const r = JSON.parse(readFileSync(f, 'utf8'));
    if (r.state?.draft !== false || !r.state?.activated_by || r.asset?.asset_sha256 !== i.sha256 || r.purpose !== PURPOSE) refuse('CONSENT_RECORD_NOT_ACTIVE_OR_NOT_THIS_IMAGE', { image: i.id }); records.push(r); }
  const cfg = loadAlibabaCreativeConfig(env);
  const listed = await fetch(modelListUrl(cfg.workspaceId, MODEL), { headers: { Authorization: `Bearer ${cfg.apiKey}` } }).then(async (r) => ({ status: r.status, body: await r.json().catch(() => null) })).catch(() => ({ status: 0, body: null }));
  if (!(listed.status === 200 && providerConfirmsModel(listed.body, MODEL).confirmed)) refuse('MODEL_NOT_CONFIRMED_BY_THE_PROVIDER', { http: listed.status });
  const home = (() => { try { return userInfo().homedir || homedir(); } catch { return homedir(); } })();
  try { await takeLiveCallLock(join(home, '.nordla', 'attempt-locks', `${planId}.lock`)); } catch (e) { refuse(e.code ?? 'LOCK_FAILED', { detail: 'a live attempt of this plan already exists on this machine' }); }
  const journal = new JsonlCallJournal(join(outDir, `${planId}.calls.jsonl`)); budget = new SpendGuard({ maxSpendEur: cap, maxImages: 0, maxVideoSeconds: 0 });
  const refOf = new Map(distinctImages.map((i) => [i.sha256, assetRef(i)]));
  makeComplete = (tag, images, maxTokens) => { const port = createQwenVisionPort({ config: cfg, budget, journal, authorization: records, purpose: PURPOSE, assetRefFor: (h) => refOf.get(h), maxCalls: 4, maxTokens }); // one ask, a protocol repair of a malformed answer, and the one repair that names the refusals (each may need its own protocol repair)
    return async (instr) => record(tag, instr, await port.invoke({ system: instr.system, user: instr.user, images: images.map((i) => ({ bytes: i.bytes_buffer, media_type: 'image/png', label: i.label ?? i.id })) })); };
}
const rehearsalReport = (outcome, extra = {}) => { console.log(JSON.stringify({ rehearsal: arg('rehearse'), plan_id: planId, ceiling_eur: cap, outcome, ...extra, received_by_the_port: globalThis.__rehearsalReceived, reservations: globalThis.__rehearsalReserves, ledger_final: budget.snapshot() }, null, 1)); };
const stopped = (e, where) => { if (mode === 'rehearse') { rehearsalReport('STOPPED', { where, code: e.code ?? null, message: String(e.message).slice(0, 200) }); process.exit(0); } writeFileSync(join(outDir, 'direction.STOPPED.json'), JSON.stringify({ plan_id: planId, where, code: e.code ?? null, message: String(e.message).slice(0, 500), history: e.history ?? null, calls: logCalls }, null, 1)); console.error(JSON.stringify({ stopped: e.code ?? 'ERROR', where, message: String(e.message).slice(0, 300), kept: join(outDir, 'brain-calls'), ledger: budget?.snapshot() ?? null }, null, 1)); process.exit(4); };
if (conceptMode) {
  const pp = perProduct[0]; const c = calls[0]; let result;
  try { result = await runConceptCreation({ complete: makeComplete(`CONCEPTS_${pp.key}`, c.images, CONCEPT_MAX_OUTPUT_TOKENS, pp.key), brief: pp.adBrief, productFacts: pp.ad.productFacts, verifiedFacts: pp.ad.verifiedFacts, sceneProhibitions }); } catch (e) { stopped(e, `CONCEPTS ${pp.key}`); }
  writeFileSync(join(outDir, `concepts_${pp.key}.json`), JSON.stringify(result, null, 1));
  const v = result.value; const refus = result.history.flatMap((h) => h.violations.map((x) => `${x.field} ${x.rule}`));
  if (mode === 'rehearse') { rehearsalReport('COMPLETE', { concepts: v.concepts.length, choice: v.choice, repairs: result.history.length - 1 }); process.exit(0); }
  const num = { ONE: 1, TWO: 2, THREE: 3 };
  const md = [`# Trois concepts de Nordla et son choix (${pp.key})`, '', `Plan ${planId} · modèle ${MODEL} (${SCOPE}) · ${logCalls.length} appels · aucun placement, aucune composition, aucune image`, '', ...v.concepts.flatMap((x, i) => [`## Concept ${i + 1} — ${x.name}`, `- point de départ : ${x.starting_point}`, `- trait du produit d'où il part : ${x.product_trait}`, `- idée : ${x.idea}`, `- lien avec le produit : ${x.link_to_product}`, `- pourquoi cela parle au public : ${x.speaks_to_the_public}`, `- accroche imaginée : ${x.headline}`, `- faits invoqués : ${x.supported_by.join(', ') || 'aucune promesse'}`, '']), `**En quoi ils diffèrent** : ${v.how_they_differ}`, '', `**Concept retenu** : ${num[v.choice]} — ${v.why_this_one}`, '', refus.length ? `Refus avant la réponse retenue : ${refus.join('; ')}` : ''];
  writeFileSync(join(outDir, 'concepts_decisions.md'), md.join('\n'));
  console.log(JSON.stringify({ plan_id: planId, status: 'CONCEPTS_CREATED', calls: logCalls.length, ledger: budget?.snapshot() ?? null, outputs: [`concepts_${pp.key}.json`, 'concepts_decisions.md'].map((f) => join(outDir, f)) }, null, 1)); process.exit(0);
}
if (adMode) {
  const pp = perProduct[0]; const c = calls[0]; let result;
  try { result = await runAdComposition({ complete: makeComplete(`AD_${pp.key}`, c.images, AD_MAX_OUTPUT_TOKENS, pp.key), kit, brief: pp.adBrief, productFacts: pp.ad.productFacts, verifiedFacts: pp.ad.verifiedFacts, placementOptions: pp.placementOptions, sceneProhibitions, facts: pp.facts, profile, sheet: pp.sheet }); } catch (e) { stopped(e, `AD ${pp.key}`); }
  writeFileSync(join(outDir, `ad_${pp.key}.json`), JSON.stringify(result, null, 1));
  const v = result.value; const refus = result.history.flatMap((h) => h.violations.map((x) => `${x.field} ${x.rule}`));
  if (mode === 'rehearse') { rehearsalReport('COMPLETE', { headline: v.headline, position: `${v.product_position}/${v.product_framing}`, repairs: result.history.length - 1 }); process.exit(0); }
  const md = [`# Annonce : décisions de Nordla (${pp.key})`, '', `Plan ${planId} · modèle ${MODEL} (${SCOPE}) · ${logCalls.length} appels`, '', '**Trois intentions envisagées** :', ...v.ideas_considered.map((x, i) => `${i + 1}. ${x}`), '', `**Point de départ** : ${v.starting_point} · **relation** : ${v.relation}`, `**Intention retenue et pourquoi** : ${v.intention}`, `**Ce que le spectateur voit qui vient du produit** : ${v.visible_link}`, `**Raison de s'y intéresser** : ${v.reason_to_care}`, `**Public : ce sur quoi Nordla s'est appuyé et ce qui manque** : ${v.audience_use}`, `**Appuyé par les faits** : ${v.supported_by.join(', ') || 'aucune promesse'}`, '', `**Nature du produit lue** : ${v.product_nature}`, '', `**Idée** : ${v.idea}`, '', `**Placement** : ${v.product_position} / ${v.product_framing} — ${v.placement_why}`, `**Structure** : ${v.structure}`, `**Décor** : ${v.setting}`, `**Matières** : ${v.materials}`, `**Atmosphère** : ${v.atmosphere}`, `**Lumière** : ${v.light}`,
    `**Éléments** : ${v.elements.map((e) => `[${e.zone}] ${e.element}`).join(' | ')}`, '', `**Accroche** : « ${v.headline} » (${v.headline_lines}) — ${v.headline_role}`, `**Réserve** : ${v.text_reserve.zone} — ${v.text_reserve.description}`, `**Résolution** : ${v.resolution}`, '', '**Palette** :', ...v.palette_roles.map((x) => `- ${x.colour} (${kit.colours[x.colour]?.hex}) : ${x.role} — ${x.surfaces}`), '', '**Choix expliqués** :', ...v.choices.map((x) => `- ${x.decision} : ${x.why}`), '', refus.length ? `Refus avant la réponse retenue : ${refus.join('; ')}` : ''];
  writeFileSync(join(outDir, 'annonce_decisions.md'), md.join('\n'));
  console.log(JSON.stringify({ plan_id: planId, status: 'AD_COMPOSED', calls: logCalls.length, ledger: budget?.snapshot() ?? null, outputs: [`ad_${pp.key}.json`, 'annonce_decisions.md'].map((f) => join(outDir, f)) }, null, 1)); process.exit(0);
}
let reading = { value: { references: [], synthesis: '' } }; if (!famMode) { try { reading = await runReading({ complete: makeComplete('READ', calls[0].images, DIRECTION_MAX_OUTPUT_TOKENS.read, null), references }); } catch (e) { stopped(e, 'READ'); }
writeFileSync(join(outDir, 'reading.json'), JSON.stringify(reading, null, 1)); }
const compositions = {};
const jobs = famMode ? calls.map((c) => ({ pp: perProduct.find((p) => p.key === c.product), c, family: c.family, key: `${c.product}__${slotOf(c.family)}`, tag: `COMPOSE_${c.product}__${slotOf(c.family)}` })) : perProduct.map((pp) => ({ pp, c: calls.find((x) => x.product === pp.key), family: null, key: pp.key, tag: `COMPOSE_${pp.key}` }));
for (const { pp, c, family, key, tag } of jobs) {
  const previous = Object.values(compositions).map((x) => x.value); // a series: each scene sees the earlier ones
  try { compositions[key] = await runComposition({ family, previous, avoid, complete: makeComplete(tag, c.images, DIRECTION_MAX_OUTPUT_TOKENS.compose, pp.key), kit, reading: reading.value, referencesShown: positives, productImageLabel: 'PRODUCT', objective: pp.objective, productFacts: pp.productFacts, placementOptions: pp.placementOptions, sceneProhibitions, facts: pp.facts, profile, sheet: pp.sheet }); }
  catch (e) { stopped(e, `COMPOSE ${key}`); }
  writeFileSync(join(outDir, `composition_${key}.json`), JSON.stringify(compositions[key], null, 1));
}

// ---- the owner's reading document
if (mode === 'rehearse') { rehearsalReport('COMPLETE', { reading_references: reading.value.references.length, synthesis_chars: reading.value.synthesis.length, compositions: Object.keys(compositions) }); process.exit(0); }
if (famMode) { const fm = ['# Test de familles : compositions', '', `Plan ${planId} · modèle ${MODEL} (${SCOPE}) · ${logCalls.length} appels · aucune image de référence, aucun rendu`, '']; for (const { key, family } of jobs) { const c = compositions[key].value; fm.push(`## ${key}`, '', `**Le produit** : ${c.product_reading}`, `**Famille** : ${c.family_used.family_id} — gardé : ${c.family_used.kept} — écart : ${c.family_used.departed} — propre à ce produit : ${c.family_used.why_not_the_same_scene_for_another_product}`, '', `**Idée** : ${c.idea}`, `**Produit** : ${c.product_position} / ${c.product_framing}`, `**Structure** : ${c.structure}`, `**Décor** : ${c.setting}`, `**Matières** : ${c.materials}`, `**Atmosphère** : ${c.atmosphere}`, `**Lumière** : ${c.light}`, `**Réserve de texte** : ${c.text_reserve.zone} — ${c.text_reserve.description}`, `**Éléments** : ${c.elements.map((e) => `[${e.zone}] ${e.element}`).join(' | ')}`, `**Résolution** : ${c.resolution}`, '', '**Palette** :', ...c.palette_roles.map((p) => `- ${p.colour} (${kit.colours[p.colour]?.hex}) : ${p.role} — ${p.surfaces}`), '', '**Choix expliqués** :', ...c.choices.map((x) => `- ${x.decision} : ${x.why}`), ''); }
  writeFileSync(join(outDir, 'compositions_familles.md'), fm.join('\n')); console.log(JSON.stringify({ plan_id: planId, status: 'DIRECTED', calls: logCalls.length, ledger: budget?.snapshot() ?? null, outputs: ['compositions_familles.md', ...jobs.map((j) => `composition_${j.key}.json`)].map((f) => join(outDir, f)) }, null, 1)); process.exit(0); }
const md = ['# Lecture des références et deux compositions', '', `Plan ${planId} · modèle ${MODEL} (${SCOPE}) · ${logCalls.length} appels`, '', '## Lecture des références', ''];
for (const r of reading.value.references) { const ref = references.find((x) => x.ref_id === r.ref_id); md.push(`### ${r.ref_id} (${ref?.kind ?? '?'})`, `- plans : ${r.planes}`, `- lumière : ${r.light}`, `- matières : ${r.materials}`, `- retenue : ${r.restraint}`, `- rôle du produit : ${r.product_role}`, `- palette : ${r.palette_reading}`, `- à retenir : ${r.transferable}`, `- à ignorer : ${r.to_ignore}`, `- cause de l'échec : ${r.why_it_fails}`, ''); }
md.push('### Synthèse', reading.value.synthesis, '');
for (const pp of perProduct) { const c = compositions[pp.key].value;
  md.push(`## Composition : ${pp.key}`, '', `**Le produit** : ${c.product_reading}`, '', `**Référence utilisée** : ${c.reference_used.ref_id}`, `- emprunté : ${c.reference_used.borrowed}`, `- adapté à ce produit : ${c.reference_used.adapted}`, `- écarté : ${c.reference_used.rejected}`, '',
    `**Idée** : ${c.idea}`, '', `**Produit** : ${c.product_position} / ${c.product_framing}`, `**Structure** : ${c.structure}`, `**Décor** : ${c.setting}`, `**Matières** : ${c.materials}`, `**Atmosphère** : ${c.atmosphere}`, `**Lumière** : ${c.light}`, `**Réserve de texte** : ${c.text_reserve.zone} — ${c.text_reserve.description}`,
    `**Éléments** : ${c.elements.map((e) => `[${e.zone}] ${e.element}`).join(' | ')}`, `**Résolution** : ${c.resolution}`, '', '**Palette (rôles libres dans le kit HABB)** :', ...c.palette_roles.map((p) => `- ${p.colour} (${kit.colours[p.colour]?.hex}) : ${p.role} — ${p.surfaces}`), '', '**Choix expliqués** :', ...c.choices.map((x) => `- ${x.decision} : ${x.why}`), ''); }
writeFileSync(join(outDir, 'lecture_et_compositions.md'), md.join('\n'));
console.log(JSON.stringify({ plan_id: planId, status: 'DIRECTED', calls: logCalls.length, ledger: budget?.snapshot() ?? null, outputs: ['reading.json', ...perProduct.map((p) => `composition_${p.key}.json`), 'lecture_et_compositions.md'].map((f) => join(outDir, f)) }, null, 1));
