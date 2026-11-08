// DIRECTION BY REFERENCES, path A: the multimodal art director READS approved references and COMPOSES a scene for each product. Deliverable: the reading, and one composition per product, with the reasons. No render, no image sent to the generator.
//   node scripts/creative-autonomy-direct.mjs --plan    --prepared <prepared.json> --kit <palette.json> --products <products.json> --out <dir> [--max-spend-eur 0.20]     (OFFLINE: no network, no key, no cost; writes the consent DRAFTS)
//   node scripts/creative-autonomy-direct.mjs --execute (same arguments) --consent-dir <dir of ACTIVE consent records>                                                      (REAL: refused unless every gate passes)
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
import { JsonlCallJournal } from '../src/marketing-creative/alibaba/journal.js';
import { takeLiveCallLock } from '../src/marketing-creative/alibaba/live-call-lock.js';

const HERE = dirname(fileURLToPath(import.meta.url)); const REPO = resolve(HERE, '..');
const argv = process.argv.slice(2); const flag = (k) => argv.includes(`--${k}`); const arg = (k) => { const i = argv.indexOf(`--${k}`); return i >= 0 ? argv[i + 1] : null; };
const sha = (v) => createHash('sha256').update(v).digest('hex'); const fileSha = (p) => sha(readFileSync(p));
const refuse = (code, detail = {}) => { console.error(JSON.stringify({ refused: code, ...detail }, null, 1)); process.exit(2); };
const need = (k) => arg(k) ?? refuse('MISSING_ARGUMENT', { argument: `--${k}` });
const mode = flag('plan') ? 'plan' : flag('execute') ? 'execute' : arg('answers') ? 'answers' : refuse('CHOOSE_ONE_MODE', { usage: '--plan | --execute | --answers <dir>' });
const outDir = resolve(need('out')); if (outDir === REPO || outDir.startsWith(REPO + sep)) refuse('OUTPUT_FOLDER_INSIDE_THE_REPOSITORY');
const cap = arg('max-spend-eur') == null ? 0.20 : Number(arg('max-spend-eur')); if (!(cap > 0 && cap <= 0.6)) refuse('CEILING_OUT_OF_RANGE', { value: arg('max-spend-eur') });
const PURPOSE = 'NORDLA_DIRECTION_READING'; const PROVIDER = 'alibaba-cloud-model-studio'; const REGION = 'eu-central-1'; const MODEL = 'qwen3-vl-plus'; const SCOPE = 'EU';
const PY = process.env.NORDLA_PYTHON || (process.platform === 'win32' ? 'python' : 'python3');

// ---- inputs
const preparedPath = resolve(need('prepared')); const kit = JSON.parse(readFileSync(resolve(need('kit')), 'utf8')); const productsPath = resolve(need('products'));
const prepared = JSON.parse(readFileSync(preparedPath, 'utf8')).images; const byId = new Map(prepared.map((i) => [i.id, { ...i, bytes_buffer: readFileSync(i.file) }]));
for (const i of byId.values()) if (sha(i.bytes_buffer) !== i.sha256) refuse('PREPARED_IMAGE_CHANGED', { id: i.id });
const references = prepared.filter((i) => i.kind !== 'PRODUCT').map((i) => ({ ref_id: i.id, kind: i.kind, owner_note: i.owner_note, measured_colours: i.measured_colours }));
const positives = references.filter((r) => r.kind === 'POSITIVE');
const products = JSON.parse(readFileSync(productsPath, 'utf8')).products;
const FX = join(REPO, 'test/fixtures/creative-autonomy/'); const J = (f) => JSON.parse(readFileSync(FX + f, 'utf8'));
const snaps = Object.fromEntries(['shopify-remax-fc02-20261107.json', 'shopify-batterie-mini-noir-20261105.json', 'shopify-batterie-mini-noir.json', 'shopify-gourde-tyeso.json'].map((f) => [f, J(f)]));
const brand = loadMerchantCreativeBrand('habb'); const profile = resolveBrandProfile(brand);
const sceneProhibitions = B0_NEGATIVE.split(',').map((t) => t.trim()).filter(Boolean);

const perProduct = products.map((p) => {
  const examen = JSON.parse(readFileSync(p.examen, 'utf8'));
  const sheet = buildProductSheet({ definition: J(`product-sheets/${p.sheet}.json`), snapshots: snaps, exam: examen });
  const snap = snaps[p.snap];
  const { facts } = buildAutonomousBrief({ product: snap.product, variantTitle: p.variant, readAt: snap.read_at, objective: p.objective, brand, format: 'INSTAGRAM_FEED_4_5', photo: { bytes: Buffer.alloc(8), media_type: 'image/png', width_px: null, height_px: null, origin: 'SUPPLIER_IMAGE_OR_UNKNOWN', rights_class: 'LICENSED' } });
  const placementOptions = JSON.parse(execFileSync(PY, [join(HERE, 'creative-autonomy', 'placement_options.py'), p.rgba, p.examen], { encoding: 'utf8' }));
  const refs = verifiedReferencesOf(`${snap.product.title ?? ''} . ${verifiedTextOf(facts)} . ${(facts.features ?? []).filter((f) => typeof f === 'string').join(' . ')}`);
  const ownCables = [...(sheet.invariants?.confirmed ?? []), ...(sheet.invariants?.pending ?? [])].some((i) => i.kind === 'CABLE');
  const productFacts = { product: sheet.title ?? snap.product.title, variant: p.variant, verified_references: refs.map((r) => r.display), lit_side_of_the_photograph: sheet.measured?.lit_side?.side ?? null, tonal_class: sheet.measured?.tonal_class ?? null, hanging_part_share_of_height: sheet.measured?.hanging_part_share_of_height ?? null, product_carries_its_own_cables: ownCables };
  return { ...p, sheet, facts, placementOptions, productFacts, image: byId.get(p.image_id) };
});

// ---- the instructions (the READ one is exact; the COMPOSE system and facts are exact, the stored reading is added at run time)
const readInstr = readingInstruction({ references });
const composeInstrFor = (pp, reading = '<<THE STORED READING GOES HERE>>') => compositionInstruction({ kit, reading, referencesShown: positives, productImageLabel: 'PRODUCT', objective: pp.objective, productFacts: pp.productFacts, placementOptions: pp.placementOptions, sceneProhibitions });
const imgTokens = (i) => Math.ceil(i.sent_size[0] / 28) * Math.ceil(i.sent_size[1] / 28) + 64;
const calls = [{ name: 'READ', instr: readInstr, images: references.map((r) => byId.get(r.ref_id)), out_cap: DIRECTION_MAX_OUTPUT_TOKENS.read, expected_out: 1900, reading_assumed_chars: 0 },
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
const codeFiles = ['src/creative-autonomy/reference-direction.js', 'src/creative-autonomy/scene-clarify.js', 'src/marketing-creative/alibaba/qwen-vision.js', 'scripts/creative-autonomy-direct.mjs'];
const identity = { kind: 'DIRECTION_BY_REFERENCES', model: MODEL, scope: SCOPE, region: REGION, purpose: PURPOSE, ceiling_eur: cap, max_calls: calls.length * 4, kit_sha256: sha(JSON.stringify(kit)), images: distinctImages.map((i) => [i.id, i.sha256]), read_system_sha256: sha(readInstr.system), read_user_sha256: sha(readInstr.user),
  products: perProduct.map((pp) => ({ key: pp.key, compose_system_sha256: sha(composeInstrFor(pp).system), facts_sha256: sha(JSON.stringify([pp.productFacts, pp.placementOptions, pp.objective])) })), code_sha256: sha(codeFiles.map((f) => fileSha(join(REPO, f))).join(':')) };
const planId = `dr-${sha(JSON.stringify(identity)).slice(0, 16)}`;
const plan = { plan_id: planId, what: 'ONE vision call that READS the references, then ONE vision call per product that composes its scene; at most one repair each. Output: the reading and one composition per product, with the reasons. No render; nothing is sent to the generator.', model: MODEL, scope: SCOPE, region: REGION, purpose: PURPOSE,
  money: { expected_eur_list_price: sum('expected_eur'), worst_case_eur_every_call_repaired_at_output_caps: sum('worst_with_repair_eur'), settlement_guard_reserve_sum_one_call_each_eur: sum('guard_reserve_one_call_eur'), CEILING_application_eur: cap, rows: costRows.map((r) => ({ ...r, expected_eur: r4(r.expected_eur), worst_one_call_eur: r4(r.worst_one_call_eur), worst_with_repair_eur: r4(r.worst_with_repair_eur), guard_reserve_one_call_eur: r4(r.guard_reserve_one_call_eur) })) },
  consent: distinctImages.map((i) => ({ image: i.id, kind: i.kind, sent_size: i.sent_size, kilobytes: Math.round(i.bytes / 1024), sha256: i.sha256, source: i.source_path, sent_in_calls: calls.filter((c) => c.images.some((x) => x.id === i.id)).map((c) => c.name) })),
  identity };
mkdirSync(outDir, { recursive: true }); writeFileSync(join(outDir, `${planId}.plan.json`), JSON.stringify(plan, null, 1));
writeFileSync(join(outDir, 'read.instruction.system.txt'), readInstr.system); writeFileSync(join(outDir, 'read.instruction.user.json'), JSON.stringify(JSON.parse(readInstr.user), null, 1));
for (const pp of perProduct) writeFileSync(join(outDir, `compose_${pp.key}.instruction.system.txt`), composeInstrFor(pp).system);

// ---- the consent DRAFTS: one record per image that leaves the machine, naming its exact bytes; NONE is active until the owner activates it
const draftDir = join(outDir, 'consent-drafts'); mkdirSync(draftDir, { recursive: true });
const assetRef = (i) => `asset://habb/direction/${i.id}/${i.sha256.slice(0, 12)}`;
const draft = (i) => ({ kind: 'EXTERNAL_MEDIA_AUTHORIZATION', authorization_id: `authz://habb/direction/${i.id}`, purpose_note: `BROUILLON NON ACTIVE. Direction by references: this image (${i.kind}: ${i.id}) is sent to Alibaba Model Studio, Frankfurt, EU scope, to a vision model that READS references and composes scenes. Plan ${planId}. No face, no personal data.`,
  asset: { asset_ref: assetRef(i), asset_sha256: i.sha256, data_class: 'MERCHANT_PRIVATE_MEDIA', contains_personal_data: false, contains_face: false }, provider: { provider_id: PROVIDER, region: REGION }, purpose: PURPOSE, allowed_operations: ['VISION_CRITIQUE'],
  transmissible: 'THE_SOURCE_ASSET_AND_IMAGES_DERIVED_FROM_IT_FOR_THIS_PURPOSE_ONLY', retention: { standard_inference_retention_days_max: 30, zdr_status: 'NOT_CONFIRMED', zdr_claimed: false, zdr_evidence_ref: null, acknowledged: false }, authorization: { revoked: false }, state: { draft: true, activated_by: null }, global_policy: { changed_by_this_record: false } });
for (const i of distinctImages) writeFileSync(join(draftDir, `${i.id}.DRAFT-NON-ACTIVE.json`), JSON.stringify(draft(i), null, 1));
if (mode === 'plan') { console.log(JSON.stringify({ plan_id: planId, model: MODEL, scope: SCOPE, money: { ...plan.money, rows: plan.money.rows.map((r) => ({ call: r.call, images: r.images, input_tokens: r.input_tokens, expected_eur: r.expected_eur, worst_with_repair_eur: r.worst_with_repair_eur })) }, consent: plan.consent, consent_drafts: draftDir }, null, 1)); process.exit(0); }

// ---- the calls
const logCalls = []; let budget = null; let makeComplete;
const record = (tag, instr, reply) => { const i = logCalls.length + 1; logCalls.push({ n: i, tag, request_sha256: sha(JSON.stringify(instr)), response_sha256: sha(String(reply?.text ?? '')), request_id: reply?.request_id ?? null, model: reply?.model ?? null, usage: reply?.usage ?? null });
  mkdirSync(join(outDir, 'brain-calls'), { recursive: true }); writeFileSync(join(outDir, 'brain-calls', `${String(i).padStart(2, '0')}-${tag}.request.json`), JSON.stringify(instr, null, 1)); writeFileSync(join(outDir, 'brain-calls', `${String(i).padStart(2, '0')}-${tag}.response.txt`), String(reply?.text ?? '')); return reply; };
if (mode === 'answers') {
  const dir = resolve(arg('answers')); makeComplete = (tag, images, maxTokens, productKey) => async (instr) => { const f = tag === 'READ' ? 'reading.json' : `composition_${productKey}.json`; return record(tag, instr, { text: readFileSync(join(dir, f), 'utf8'), model: 'GIVEN_ANSWER_OFFLINE', request_id: null }); };
} else {
  const env = { ...process.env, ALIBABA_QWEN_TEXT_MODEL: MODEL, NORDLA_ALIBABA_SCOPE: SCOPE };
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
const stopped = (e, where) => { writeFileSync(join(outDir, 'direction.STOPPED.json'), JSON.stringify({ plan_id: planId, where, code: e.code ?? null, message: String(e.message).slice(0, 500), history: e.history ?? null, calls: logCalls }, null, 1)); console.error(JSON.stringify({ stopped: e.code ?? 'ERROR', where, message: String(e.message).slice(0, 300), kept: join(outDir, 'brain-calls'), ledger: budget?.snapshot() ?? null }, null, 1)); process.exit(4); };
let reading; try { reading = await runReading({ complete: makeComplete('READ', calls[0].images, DIRECTION_MAX_OUTPUT_TOKENS.read), references }); } catch (e) { stopped(e, 'READ'); }
writeFileSync(join(outDir, 'reading.json'), JSON.stringify(reading, null, 1));
const compositions = {};
for (const pp of perProduct) {
  const c = calls.find((x) => x.product === pp.key);
  try { compositions[pp.key] = await runComposition({ complete: makeComplete(`COMPOSE_${pp.key}`, c.images, DIRECTION_MAX_OUTPUT_TOKENS.compose, pp.key), kit, reading: reading.value, referencesShown: positives, productImageLabel: 'PRODUCT', objective: pp.objective, productFacts: pp.productFacts, placementOptions: pp.placementOptions, sceneProhibitions, facts: pp.facts, profile, sheet: pp.sheet }); }
  catch (e) { stopped(e, `COMPOSE ${pp.key}`); }
  writeFileSync(join(outDir, `composition_${pp.key}.json`), JSON.stringify(compositions[pp.key], null, 1));
}

// ---- the owner's reading document
const md = ['# Lecture des références et deux compositions', '', `Plan ${planId} · modèle ${MODEL} (${SCOPE}) · ${logCalls.length} appels`, '', '## Lecture des références', ''];
for (const r of reading.value.references) { const ref = references.find((x) => x.ref_id === r.ref_id); md.push(`### ${r.ref_id} (${ref?.kind ?? '?'})`, `- plans : ${r.planes}`, `- lumière : ${r.light}`, `- matières : ${r.materials}`, `- retenue : ${r.restraint}`, `- rôle du produit : ${r.product_role}`, `- palette : ${r.palette_reading}`, `- à retenir : ${r.transferable}`, `- à ignorer : ${r.to_ignore}`, `- cause de l'échec : ${r.why_it_fails}`, ''); }
md.push('### Synthèse', reading.value.synthesis, '');
for (const pp of perProduct) { const c = compositions[pp.key].value;
  md.push(`## Composition : ${pp.key}`, '', `**Le produit** : ${c.product_reading}`, '', `**Référence utilisée** : ${c.reference_used.ref_id}`, `- emprunté : ${c.reference_used.borrowed}`, `- adapté à ce produit : ${c.reference_used.adapted}`, `- écarté : ${c.reference_used.rejected}`, '',
    `**Idée** : ${c.idea}`, '', `**Produit** : ${c.product_position} / ${c.product_framing}`, `**Structure** : ${c.structure}`, `**Décor** : ${c.setting}`, `**Matières** : ${c.materials}`, `**Atmosphère** : ${c.atmosphere}`, `**Lumière** : ${c.light}`, `**Réserve de texte** : ${c.text_reserve.zone} — ${c.text_reserve.description}`,
    `**Éléments** : ${c.elements.map((e) => `[${e.zone}] ${e.element}`).join(' | ')}`, `**Résolution** : ${c.resolution}`, '', '**Palette (rôles libres dans le kit HABB)** :', ...c.palette_roles.map((p) => `- ${p.colour} (${kit.colours[p.colour]?.hex}) : ${p.role} — ${p.surfaces}`), '', '**Choix expliqués** :', ...c.choices.map((x) => `- ${x.decision} : ${x.why}`), ''); }
writeFileSync(join(outDir, 'lecture_et_compositions.md'), md.join('\n'));
console.log(JSON.stringify({ plan_id: planId, status: 'DIRECTED', calls: logCalls.length, ledger: budget?.snapshot() ?? null, outputs: ['reading.json', ...perProduct.map((p) => `composition_${p.key}.json`), 'lecture_et_compositions.md'].map((f) => join(outDir, f)) }, null, 1));
