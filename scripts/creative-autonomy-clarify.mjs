// SCENE CLARIFICATION of a prepared text run (A/B B2). ONE text call (plus at most one repair) in which Nordla's own model completes the scene of the chosen concept; then the request is rebuilt with the free-decisions-first mode.
//   node scripts/creative-autonomy-clarify.mjs --plan    --run <prepared run> --frame <frame.png> --frame-meta <json> --examen <json> --product remax-fc02 --out <dir> [--max-spend-eur 0.20]     (OFFLINE: no network, no key, no cost)
//   node scripts/creative-autonomy-clarify.mjs --execute (same arguments)                                                                                                                    (REAL: refused unless every gate passes)
//   ... --global --rgba <cut-out.png> (no --frame): the GLOBAL completion. The model decides together the place and scale of the product, the structure, the light and a compact text reserve, and restates the idea, the light,
//       the atmosphere, the setting, the materials and the elements; the frame is then BUILT from that final composition (frame_from_stage.py) and the request from the frame.
//   node scripts/creative-autonomy-clarify.mjs --answer <json> (same arguments, no --plan)                                                                                                    (OFFLINE: a given answer instead of the model, for tests)
// Gates for --execute: NORDLA_TRIAL_AUTHORIZATION equal to the plan id (which binds the model, the scope, the instruction, the decisions, the frame, the ceiling and the code); the model and scope allowed together; the key and workspace in the
// environment (never printed); the output folder outside any git work tree; the free model-list check BEFORE the one-attempt lock; ONE attempt per plan on this machine (the lock is never released by code); a ceiling for THIS run.
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir, userInfo } from 'node:os';
import { dirname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildProductSheet } from '../src/creative-autonomy/product-sheet.js';
import { buildProductVisibleRequest, verifyTransmission } from '../src/creative-autonomy/product-visible-request.js';
import { loadMerchantCreativeBrand, resolveBrandProfile } from '../src/creative-autonomy/brand-profile.js';
import { abInvariantsText } from '../src/creative-autonomy/full-power-tower-b.js';
import { B0_NEGATIVE } from '../src/creative-autonomy/full-power-b0.js';
import { verifiedReferencesOf } from '../src/creative-autonomy/verified-references.js';
import { sceneClarificationInstruction, frameFactsOf, runClarification, CLARIFY_MAX_OUTPUT_TOKENS, sceneGlobalInstruction, runGlobalClarification } from '../src/creative-autonomy/scene-clarify.js';
import { FRANKFURT_CATALOGUE, RECOMMENDED, forecastCost, modelAllowedInScope, modelListUrl, providerConfirmsModel } from '../src/creative-autonomy/trial.js';
import { connectProviders, worstCaseCallEur } from '../src/creative-autonomy/providers.js';
import { brainOutputCap } from '../src/marketing-creative/alibaba/qwen-brain-port.js';
import { loadAlibabaCreativeConfig } from '../src/marketing-creative/alibaba/config.js';
import { SpendGuard } from '../src/marketing-creative/alibaba/budget.js';
import { JsonlCallJournal } from '../src/marketing-creative/alibaba/journal.js';
import { takeLiveCallLock } from '../src/marketing-creative/alibaba/live-call-lock.js';

const HERE = dirname(fileURLToPath(import.meta.url)); const REPO = resolve(HERE, '..');
const argv = process.argv.slice(2); const flag = (k) => argv.includes(`--${k}`); const arg = (k) => { const i = argv.indexOf(`--${k}`); return i >= 0 ? argv[i + 1] : null; };
const sha = (v) => createHash('sha256').update(v).digest('hex'); const fileSha = (p) => sha(readFileSync(p));
const refuse = (code, detail = {}) => { console.error(JSON.stringify({ refused: code, ...detail }, null, 1)); process.exit(2); };
const need = (k) => arg(k) ?? refuse('MISSING_ARGUMENT', { argument: `--${k}` });

const mode = flag('plan') ? 'plan' : flag('execute') ? 'execute' : arg('answer') ? 'answer' : refuse('CHOOSE_ONE_MODE', { usage: '--plan | --execute | --answer <json>' });
const isGlobal = flag('global');
const run = resolve(need('run')); const framePath = isGlobal ? null : resolve(need('frame')); const frameMetaPath = isGlobal ? null : resolve(need('frame-meta')); const rgbaPath = isGlobal ? resolve(need('rgba')) : null; const examenPath = resolve(need('examen')); const product = need('product'); const outDir = resolve(need('out'));
const cap = arg('max-spend-eur') == null ? 0.20 : Number(arg('max-spend-eur'));
if (!(cap > 0 && cap <= 0.6)) refuse('CEILING_OUT_OF_RANGE', { value: arg('max-spend-eur') });
if (outDir === REPO || outDir.startsWith(REPO + sep)) refuse('OUTPUT_FOLDER_INSIDE_THE_REPOSITORY');

// ---- the decisions and the facts (all archived or measured; nothing written here)
const FX = join(REPO, 'test/fixtures/creative-autonomy/'); const J = (f) => JSON.parse(readFileSync(FX + f, 'utf8'));
const trace = JSON.parse(readFileSync(join(run, product, 'trace.json'), 'utf8'));
const cid = Object.keys(trace.art_directions)[0];
const concept = trace.concepts.find((c) => c.concept_id === cid); const artDirection = trace.art_directions[cid]; const stage = trace.stages[cid];
const frame = isGlobal ? null : JSON.parse(readFileSync(frameMetaPath, 'utf8'));
const PY = process.env.NORDLA_PYTHON || (process.platform === 'win32' ? 'python' : 'python3');
const placementOptions = isGlobal ? JSON.parse(execFileSync(PY, [join(HERE, 'creative-autonomy', 'placement_options.py'), rgbaPath, examenPath], { encoding: 'utf8' })) : null;
const snaps = Object.fromEntries(['shopify-remax-fc02-20261107.json', 'shopify-batterie-mini-noir-20261105.json', 'shopify-batterie-mini-noir.json', 'shopify-gourde-tyeso.json'].map((f) => [f, J(f)]));
const sheet = buildProductSheet({ definition: J(`product-sheets/${product}.json`), snapshots: snaps, exam: JSON.parse(readFileSync(examenPath, 'utf8')) });
const frameReq = JSON.parse(readFileSync(join(run, product, 'brain-calls', '01-FRAME.request.json'), 'utf8')); const observation = JSON.parse(frameReq.user).observation;
const refs = verifiedReferencesOf(`${observation.public_facts.product} . ${(snaps['shopify-remax-fc02-20261107.json']?.product?.title ?? '')}`);
const ownCables = [...(sheet.invariants?.confirmed ?? []), ...(sheet.invariants?.pending ?? [])].some((i) => i.kind === 'CABLE');
const productFacts = { product: sheet.title ?? null, verified_references: refs.map((r) => r.display), lit_side_of_the_photograph: sheet.measured?.lit_side?.side ?? null, hanging_part_share_of_height: sheet.measured?.hanging_part_share_of_height ?? null, product_carries_its_own_braided_cables: ownCables };
const sceneProhibitions = B0_NEGATIVE.split(',').map((t) => t.trim()).filter(Boolean);
const frameFacts = isGlobal ? null : frameFactsOf(frame);
const instruction = isGlobal ? sceneGlobalInstruction({ concept, artDirection, stage, placementOptions, productFacts, sceneProhibitions }) : sceneClarificationInstruction({ concept, artDirection, stage, frameFacts, productFacts, sceneProhibitions });

// ---- model and scope (the same two environment variables as the other trials)
const env = { ...process.env, ALIBABA_QWEN_TEXT_MODEL: process.env.ALIBABA_QWEN_TEXT_MODEL || RECOMMENDED.model, NORDLA_ALIBABA_SCOPE: process.env.NORDLA_ALIBABA_SCOPE || RECOMMENDED.scope };
const model = env.ALIBABA_QWEN_TEXT_MODEL; const scope = env.NORDLA_ALIBABA_SCOPE;
if (!modelAllowedInScope(model, scope)) refuse('MODEL_NOT_SERVED_IN_THIS_SCOPE', { model, scope });

// ---- cost (list price, and the settlement guard's worst case)
const inChars = instruction.system.length + instruction.user.length;
const outCap = instruction.max_output_tokens ?? CLARIFY_MAX_OUTPUT_TOKENS;
const call = (extra = 0) => ({ kind: 'TEXT', input_chars: inChars + extra, expected_output_chars: isGlobal ? 3600 : 2400, max_output_tokens: outCap });
const one = forecastCost({ calls: [call()], model }); const two = forecastCost({ calls: [call(), call(900)], model });
const reserve = worstCaseCallEur({ texts: [instruction.system, instruction.user], maxOutputTokens: brainOutputCap(outCap) }).eur;
const codeFiles = ['src/creative-autonomy/scene-clarify.js', 'src/creative-autonomy/product-visible-request.js', 'src/creative-autonomy/generator-language.js', 'scripts/creative-autonomy-clarify.mjs', ...(isGlobal ? ['scripts/creative-autonomy/placement_options.py', 'scripts/creative-autonomy/frame_from_stage.py', 'scripts/creative-autonomy/make_b0_frame.py', 'scripts/creative-autonomy/scene_plate.py'] : [])];
const identity = {
  kind: isGlobal ? 'SCENE_GLOBAL_COMPLETION' : 'SCENE_CLARIFICATION', model, scope, region: 'eu-central-1', system_sha256: sha(instruction.system), user_sha256: sha(instruction.user), max_output_tokens: outCap, max_calls: 2, ceiling_eur: cap,
  decisions_sha256: sha(JSON.stringify({ concept, artDirection, stage })), ...(isGlobal ? { placement_options_sha256: sha(JSON.stringify(placementOptions)), rgba_sha256: fileSha(rgbaPath), examen_sha256: fileSha(examenPath), frame: 'BUILT_FROM_THE_FINAL_COMPOSITION' } : { frame_sha256: fileSha(framePath), frame_meta_sha256: fileSha(frameMetaPath), product_cutout_sha256: frame.product_cutout_sha256 ?? null }), code_sha256: sha(codeFiles.map((f) => fileSha(join(REPO, f))).join(':')),
};
const planId = `cl-${sha(JSON.stringify(identity)).slice(0, 16)}`;
const plan = {
    what: isGlobal ? 'ONE text call (plus at most one repair) in which Nordla\'s model decides TOGETHER the place and scale of the product, the structure, the light and a compact text reserve, and restates the idea, light, atmosphere, setting, materials and elements. The frame is built from the result. NO image, NO photo is sent.' : 'ONE text call (plus at most one repair) in which Nordla\'s model completes the scene of the chosen concept: setting, scale and layout of the structure, calm area, scene elements, the resolution of the contradictions found. NO image, NO photo is sent.',
  model, scope, region: 'eu-central-1', concept_kept: { concept_id: cid, central_idea: concept.central_idea }, identity,
  money: { ESTIMATE_expected_eur_one_call: one.expected_eur, ESTIMATE_worst_case_eur_with_one_repair: two.worst_case_eur, SPENDGUARD_reserved_one_call_eur: Math.round(reserve * 10000) / 10000, SPENDGUARD_reserved_two_calls_eur: two.spendguard_reserved_eur, CEILING_application_eur: cap, tokens_in_per_call: two.tokens_in / 2 },
  ...(isGlobal ? { placement_options: placementOptions } : { frame_facts: frameFacts }), product_facts: productFacts, instruction_chars: inChars,
};

function writeOutputs(clarification, history, calls) {
  const profile = resolveBrandProfile(loadMerchantCreativeBrand('habb'));
  let frameMeta = frame; let frameSha = identity.frame_sha256 ?? null;
  if (isGlobal) { // the frame is BUILT from the final composition (the position and scale the model chose), with the scene plate's own constants
    mkdirSync(join(outDir, 'frame'), { recursive: true });
    const stagePath = join(outDir, 'frame', 'stage_final.json'); writeFileSync(stagePath, JSON.stringify({ camera: { height: stage.camera.height, framing: clarification.product_framing, product_position: clarification.product_position } }));
    execFileSync(PY, [join(HERE, 'creative-autonomy', 'frame_from_stage.py'), stagePath, rgbaPath, examenPath, join(outDir, 'frame', 'frame_final.png'), join(outDir, 'frame', 'frame_final.json')], { encoding: 'utf8' });
    frameMeta = JSON.parse(readFileSync(join(outDir, 'frame', 'frame_final.json'), 'utf8')); frameSha = frameMeta.frame_sha256;
  }
  const built = buildProductVisibleRequest({ concept, artDirection, stage, sheet, profile, brief: { format: 'INSTAGRAM_FEED_4_5' }, frame: { canvas: frameMeta.canvas, planned_body_lowest_point_y: frameMeta.planned_body_lowest_point_y, planned_body_center_x: frameMeta.planned_body_center_x, placement: frameMeta.placement }, ideaFromRationale: true, invariantsText: abInvariantsText(), freeDecisionsFirst: true, clarification });
  const proof = verifyTransmission(built);
  writeFileSync(join(outDir, 'clarification.json'), JSON.stringify({ plan_id: planId, clarification, history, calls }, null, 1));
  const record = { mode: 'SCENE_CLARIFIED_FREE_DECISIONS_FIRST', final_prompt: built.prompt, final_negative_prompt: B0_NEGATIVE, prompt_sha256: sha(built.prompt), negative_sha256: sha(B0_NEGATIVE), transmission: built.transmission, not_transmitted: built.not_transmitted, warnings: built.warnings, proof_of_transmission: { checked: proof.checked, ok: proof.ok }, frame: frameMeta, concept, art_direction: artDirection, stage, clarification };
  writeFileSync(join(outDir, 'b_request.json'), JSON.stringify(record, null, 1));
  writeFileSync(join(outDir, 'prepared.json'), JSON.stringify({ kind: 'NORDLA_PREPARED_CLARIFIED_SCENE', clarify_plan_id: planId, final_prompt_sha256: record.prompt_sha256, negative_sha256: record.negative_sha256, frame_sha256: frameSha, answers_sha256: sha(JSON.stringify(calls.map((c) => [c.request_sha256, c.response_sha256]))) }, null, 1));
  return { prompt_sha256: record.prompt_sha256, proof: record.proof_of_transmission, warnings: built.warnings };
}

mkdirSync(outDir, { recursive: true });
writeFileSync(join(outDir, `${planId}.plan.json`), JSON.stringify(plan, null, 1));
writeFileSync(join(outDir, 'instruction.system.txt'), instruction.system); writeFileSync(join(outDir, 'instruction.user.json'), JSON.stringify(JSON.parse(instruction.user), null, 1));
if (mode === 'plan') { console.log(JSON.stringify({ plan_id: planId, model, scope, money: plan.money, ...(isGlobal ? { placement_options_count: placementOptions.options.length } : { frame_facts: frameFacts }), files: { plan: join(outDir, `${planId}.plan.json`), instruction: join(outDir, 'instruction.system.txt'), facts: join(outDir, 'instruction.user.json') } }, null, 1)); process.exit(0); }

// ---- the call: a given answer (offline) or the model (gated)
const calls = []; let complete; let budget = null;
const record = (instr, reply) => { const i = calls.length + 1; calls.push({ n: i, request_sha256: sha(JSON.stringify(instr)), response_sha256: sha(String(reply?.text ?? '')), request_id: reply?.request_id ?? null, model: reply?.model ?? null }); mkdirSync(join(outDir, 'brain-calls'), { recursive: true }); writeFileSync(join(outDir, 'brain-calls', `${String(i).padStart(2, '0')}-SCENE_CLARIFY.request.json`), JSON.stringify(instr, null, 1)); writeFileSync(join(outDir, 'brain-calls', `${String(i).padStart(2, '0')}-SCENE_CLARIFY.response.txt`), String(reply?.text ?? '')); return reply; };
if (mode === 'answer') {
  const given = readFileSync(resolve(arg('answer')), 'utf8'); complete = async (instr) => record(instr, { text: given, model: 'GIVEN_ANSWER_OFFLINE', request_id: null, cost_eur: 0 });
} else {
  const authorized = process.env.NORDLA_TRIAL_AUTHORIZATION;
  if (authorized !== planId) refuse('OWNER_AUTHORISATION_DOES_NOT_NAME_THIS_PLAN', { plan_id: planId });
  if (!env.ALIBABA_MODEL_STUDIO_API_KEY || !env.ALIBABA_MODEL_STUDIO_WORKSPACE_ID) refuse('CREDENTIALS_MISSING');
  const cfg = loadAlibabaCreativeConfig(env);
  const listed = await fetch(modelListUrl(cfg.workspaceId, model), { headers: { Authorization: `Bearer ${cfg.apiKey}` } }).then(async (r) => ({ status: r.status, body: await r.json().catch(() => null) })).catch(() => ({ status: 0, body: null }));
  const confirmation = providerConfirmsModel(listed.body, model);
  if (!(listed.status === 200 && confirmation.confirmed)) refuse('MODEL_NOT_CONFIRMED_BY_THE_PROVIDER', { http: listed.status });
  const userHome = (() => { try { return userInfo().homedir || homedir(); } catch { return homedir(); } })();
  try { await takeLiveCallLock(join(userHome, '.nordla', 'attempt-locks', `${planId}.lock`)); } catch (e) { refuse(e.code ?? 'LOCK_FAILED', { detail: 'a live attempt of this plan already exists on this machine' }); }
  const journal = new JsonlCallJournal(join(outDir, `${planId}.calls.jsonl`));
  budget = new SpendGuard({ maxSpendEur: cap, maxImages: 0, maxVideoSeconds: 0 });
  const ports = connectProviders({ env, journal, budget, trialAuthorized: true, maxTextCalls: 2, maxVisionCalls: 0 });
  if (!ports.text) refuse('TEXT_PORT_NOT_READY', { missing: ports.missing ?? null });
  complete = async (instr) => record(instr, await ports.text(instr));
}
let result;
try { result = isGlobal ? await runGlobalClarification({ complete, concept, artDirection, stage, placementOptions, productFacts, sceneProhibitions, sheet, maxRepairs: 1 }) : await runClarification({ complete, concept, artDirection, stage, frameFacts, productFacts, sceneProhibitions, sheet, maxRepairs: 1 }); } catch (e) {
  writeFileSync(join(outDir, 'clarification.STOPPED.json'), JSON.stringify({ plan_id: planId, code: e.code ?? null, message: String(e.message).slice(0, 400), history: e.history ?? null, calls }, null, 1));
  console.error(JSON.stringify({ stopped: e.code ?? 'ERROR', message: String(e.message).slice(0, 300), kept: join(outDir, 'brain-calls'), ledger: budget?.snapshot() ?? null }, null, 1)); process.exit(4);
}
const out = writeOutputs(result.clarification, result.history, calls);
console.log(JSON.stringify({ plan_id: planId, status: 'CLARIFIED', calls: calls.length, ...out, ledger: budget?.snapshot() ?? null, outputs: ['clarification.json', 'b_request.json', 'prepared.json'].map((f) => join(outDir, f)) }, null, 1));
