// "Qwen full power" T1: the EXECUTOR (command line).
//   node scripts/creative-autonomy-t1-run.mjs --simulate --frame F --meta M --cutout C --exam E --authorized-plan <id> --simulated-output <png> --out <dir>      (NO network, NO key, NO cost)
//   node scripts/creative-autonomy-t1-run.mjs --execute  --frame F --meta M --cutout C --exam E --authorized-plan <id> --authorization <json> --out <dir>      (REAL: refused unless every gate passes)
//   ARM C (option C, 2026-11-08): the same call with TWO input images, the frame then a quality REFERENCE image: add  --arm C --reference <png> [--composition <composition_*.json>]  (execute: also --reference-authorization <ACTIVE json naming the reference's SHA-256>); plan id starts with tc-.
//   ARM B of the A/B comparison (same call, same frame, same parameters, same negative, same restoration; ONLY the direction differs): add  --arm B --prepared <prepared.json> --request <b_request.json>
//   (b_request.json = decor_request.json of the text preparation; the plan id then starts with tb-).
// Gates for --execute, all checked BEFORE the one-attempt lock and before any byte leaves:
//   1 the plan id recomputed from the real files equals --authorized-plan AND NORDLA_TRIAL_AUTHORIZATION (the owner's authorisation names this exact plan);
//   2 NORDLA_PHOTO_RIGHTS=OWNER_CONFIRMED;  3 the media authorisation is ACTIVE (not a draft), names THIS frame's SHA-256, the Frankfurt lane and IMAGE_EDIT;
//   4 the key and workspace of the IMAGE lane are in the environment (never printed);  5 the output folder is outside any git work tree;
//   6 ONE attempt per plan on this machine (exclusive lock, never released by code; no automatic retry).  The free invocation probe (n = 99) is omitted by the owner's decision (2026-11-07).
// Every call outcome keeps BOTH versions of each variant: raw_vN.png (the raw Qwen output) and restored_vN.png (the authentic pixels put back), side by side in pair_vN.png.
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir, userInfo } from 'node:os';
import { dirname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runT1, T1_FRAME_ASSET_REF } from '../src/creative-autonomy/full-power-tower-run.js';
import { T1 } from '../src/creative-autonomy/full-power-tower.js';
import { runTb } from '../src/creative-autonomy/full-power-tower-b-run.js';
import { buildTbPlan } from '../src/creative-autonomy/full-power-tower-b.js';
import { runTc } from '../src/creative-autonomy/full-power-tower-c-run.js';
import { buildTcPlan, TC } from '../src/creative-autonomy/full-power-tower-c.js';
import { loadAlibabaCreativeConfig } from '../src/marketing-creative/alibaba/config.js';
import { JsonlCallJournal } from '../src/marketing-creative/alibaba/journal.js';
import { FileOutputStore, MemoryOutputStore } from '../src/marketing-creative/alibaba/output-store.js';
import { takeLiveCallLock } from '../src/marketing-creative/alibaba/live-call-lock.js';
import { IMAGE_EDIT_MODEL, IMAGE_EDIT_PROVIDER_ID } from '../src/marketing-creative/alibaba/qwen-image-edit.js';

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = resolve(HERE, '..');
const argv = process.argv.slice(2);
const flag = (k) => argv.includes(`--${k}`);
const arg = (k) => { const i = argv.indexOf(`--${k}`); return i >= 0 ? argv[i + 1] : null; };
const sha = (b) => createHash('sha256').update(b).digest('hex');
const fileSha = (p) => sha(readFileSync(p));
const refuse = (code, detail = {}) => { console.error(JSON.stringify({ refused: code, ...detail }, null, 1)); process.exit(2); };

const simulate = flag('simulate'); const execute = flag('execute');
if (simulate === execute) refuse('CHOOSE_EXACTLY_ONE_MODE', { usage: '--simulate or --execute' });
const need = (k) => arg(k) ?? refuse('MISSING_ARGUMENT', { argument: `--${k}` });
const ARM = arg('arm') ?? 'A'; if (!['A', 'B', 'C'].includes(ARM)) refuse('ARM_MUST_BE_A_B_OR_C');
const framePath = need('frame'); const metaPath = need('meta'); const cutoutPath = need('cutout'); const examPath = need('exam'); const outDir = resolve(need('out')); const authorizedPlanId = need('authorized-plan');
if (outDir === REPO || outDir.startsWith(REPO + sep)) refuse('OUTPUT_FOLDER_INSIDE_THE_REPOSITORY');
const frameBytes = readFileSync(framePath); const frameMeta = JSON.parse(readFileSync(metaPath, 'utf8'));
if (frameMeta.product_cutout_sha256 !== fileSha(cutoutPath)) refuse('CUTOUT_DOES_NOT_MATCH_THE_FRAME', { frame_says: frameMeta.product_cutout_sha256, cutout_is: fileSha(cutoutPath) });
const hashes = { builderSha256: fileSha(join(REPO, 'src/creative-autonomy/full-power-tower.js')), adapterSha256: fileSha(join(REPO, 'src/marketing-creative/alibaba/qwen-image-edit.js')), runnerSha256: fileSha(join(REPO, 'src/creative-autonomy/full-power-tower-run.js')) };
// ARM B: the builder id binds BOTH builders (arm A's and arm B's), the runner id both runners; the plan also binds the bytes of prepared.json (the text run that produced the direction) and the prepared prompt itself
let tbInput = null;
if (ARM === 'B') {
  const preparedPath = need('prepared'); const requestPath = need('request');
  const preparedBytes = readFileSync(preparedPath); const req = JSON.parse(readFileSync(requestPath, 'utf8'));
  if (typeof req.final_prompt !== 'string') refuse('REQUEST_FILE_HAS_NO_FINAL_PROMPT');
  const prepared = JSON.parse(preparedBytes.toString('utf8'));
  if (prepared.final_prompt_sha256 !== sha(req.final_prompt)) refuse('PREPARED_AND_REQUEST_DISAGREE', { prepared: prepared.final_prompt_sha256, request: sha(req.final_prompt) });
  tbInput = { prompt: req.final_prompt, preparedSha256: sha(preparedBytes) };
  hashes.tbBuilderSha256 = fileSha(join(REPO, 'src/creative-autonomy/full-power-tower-b.js'));
  hashes.runnerSha256 = sha(`${hashes.runnerSha256}:${fileSha(join(REPO, 'src/creative-autonomy/full-power-tower-b-run.js'))}`);
}
let tcInput = null;
if (ARM === 'C') {
  const referenceBytes = readFileSync(need('reference'));
  tcInput = { referenceBytes };
  if (arg('composition')) { const c = JSON.parse(readFileSync(need('composition'), 'utf8')); tcInput.composition = c.value ?? c; } // the composition chosen by Nordla (composition_*.json of the direction run)
  hashes.tcBuilderSha256 = fileSha(join(REPO, 'src/creative-autonomy/full-power-tower-c.js'));
  hashes.runnerSha256 = sha(`${hashes.runnerSha256}:${fileSha(join(REPO, 'src/creative-autonomy/full-power-tower-c-run.js'))}`);
}
mkdirSync(outDir, { recursive: true });
const PY = process.env.NORDLA_PYTHON || (process.platform === 'win32' ? 'python' : 'python3');

let config; let authorization; let outputStore; let fetchImpl; let journal = null;
if (simulate) {
  // a fake provider on a fake credential: it records what would leave the machine and answers with the given synthetic image twice
  const simOut = readFileSync(need('simulated-output'));
  config = loadAlibabaCreativeConfig({ ALIBABA_MODEL_STUDIO_API_KEY: 'sk-simulated-0123456789abcdef', ALIBABA_MODEL_STUDIO_WORKSPACE_ID: 'ws-simulated' });
  authorization = { kind: 'EXTERNAL_MEDIA_AUTHORIZATION', authorization_id: 'authz://simulated/t1', purpose_note: 'simulation', asset: { asset_ref: T1_FRAME_ASSET_REF, asset_sha256: sha(frameBytes), data_class: 'MERCHANT_PRIVATE_MEDIA', contains_personal_data: false, contains_face: false }, provider: { provider_id: IMAGE_EDIT_PROVIDER_ID, region: 'eu-central-1' }, purpose: T1.purpose, allowed_operations: ['IMAGE_EDIT'], transmissible: 'SIMULATION', retention: { standard_inference_retention_days_max: 30, zdr_status: 'NOT_CONFIRMED', zdr_claimed: false, zdr_evidence_ref: null, acknowledged: true }, authorization: { revoked: false }, state: { draft: false, activated_by: 'simulation' }, global_policy: { changed_by_this_record: false } };
  if (ARM === 'C') tcInput.referenceAuthorization = { ...authorization, authorization_id: 'authz://simulated/tc-reference', asset: { ...authorization.asset, asset_ref: TC.reference_asset_ref, asset_sha256: sha(tcInput.referenceBytes) } };
  outputStore = new MemoryOutputStore(); const sent = [];
  fetchImpl = async (url, init = {}) => {
    sent.push({ url, method: init.method, body: init.body });
    if (init.method === 'POST') return { ok: true, status: 200, headers: { get: () => 'application/json' }, async text() { return JSON.stringify({ output: { choices: [{ finish_reason: 'stop', message: { content: [{ image: 'https://sim.example.com/o1.png' }, { image: 'https://sim.example.com/o2.png' }] } }] }, usage: { output_image_count: 2 }, request_id: 'req-simulated' }); } };
    return { ok: true, status: 200, headers: { get: () => 'image/png' }, async arrayBuffer() { return new Uint8Array(simOut).buffer; } };
  };
  fetchImpl.sent = sent;
} else {
  const env = process.env;
  if (env.NORDLA_TRIAL_AUTHORIZATION !== authorizedPlanId) refuse('OWNER_AUTHORISATION_DOES_NOT_NAME_THIS_PLAN', { hint: 'set NORDLA_TRIAL_AUTHORIZATION to the plan id the owner authorised' });
  if (env.NORDLA_PHOTO_RIGHTS !== 'OWNER_CONFIRMED') refuse('PHOTO_RIGHTS_NOT_CONFIRMED');
  const authPath = need('authorization'); authorization = JSON.parse(readFileSync(authPath, 'utf8'));
  if (authorization?.state?.draft !== false || authorization?.state?.activated_by == null) refuse('MEDIA_AUTHORIZATION_IS_A_DRAFT');
  if (authorization?.asset?.asset_sha256 !== sha(frameBytes)) refuse('MEDIA_AUTHORIZATION_NAMES_ANOTHER_FRAME', { authorised: authorization?.asset?.asset_sha256, frame: sha(frameBytes) });
  if (ARM === 'C') {
    const refAuth = JSON.parse(readFileSync(need('reference-authorization'), 'utf8'));
    if (refAuth?.state?.draft !== false || refAuth?.state?.activated_by == null) refuse('REFERENCE_AUTHORIZATION_IS_A_DRAFT');
    if (refAuth?.asset?.asset_sha256 !== sha(tcInput.referenceBytes)) refuse('REFERENCE_AUTHORIZATION_NAMES_ANOTHER_IMAGE', { authorised: refAuth?.asset?.asset_sha256, reference: sha(tcInput.referenceBytes) });
    tcInput.referenceAuthorization = refAuth;
  }
  const imageEnv = { ...env, ALIBABA_MODEL_STUDIO_API_KEY: env.ALIBABA_MODEL_STUDIO_IMAGE_API_KEY || env.ALIBABA_MODEL_STUDIO_API_KEY, ALIBABA_MODEL_STUDIO_WORKSPACE_ID: env.ALIBABA_MODEL_STUDIO_IMAGE_WORKSPACE_ID || env.ALIBABA_MODEL_STUDIO_WORKSPACE_ID };
  try { config = loadAlibabaCreativeConfig(imageEnv); } catch (e) { refuse('IMAGE_LANE_CONFIG_MISSING', { detail: e.message.replace(/sk-[A-Za-z0-9-]+/g, '[redacted]') }); }
  outputStore = new FileOutputStore(join(outDir, 'provider-outputs')); fetchImpl = globalThis.fetch; journal = new JsonlCallJournal(join(outDir, `${authorizedPlanId}.calls.jsonl`));
}

const common = { frameBytes, frameMeta, authorizedPlanId, ...hashes, ...(tbInput ?? {}), ...(tcInput ?? {}), config, authorization, journal, outputStore, fetchImpl };
// gate 1 for BOTH modes, BEFORE the probe and the lock: the recomputed plan id must be the authorised one
const { buildT1Plan } = await import('../src/creative-autonomy/full-power-tower.js');
const recomputed = ARM === 'C' ? buildTcPlan({ frameBytes, frameMeta, referenceBytes: tcInput.referenceBytes, composition: tcInput.composition ?? null, ...hashes }).plan_id : ARM === 'B' ? buildTbPlan({ frameBytes, frameMeta, ...hashes, ...tbInput }).plan_id : buildT1Plan({ frameBytes, frameMeta, ...hashes }).plan_id;
if (recomputed !== authorizedPlanId) refuse('PLAN_ID_MISMATCH', { recomputed, authorised: authorizedPlanId, sent: 'nothing' });

if (execute) {
  // The free invocation probe (an invalid request, n = 99) is OMITTED by the owner's decision of 2026-11-07. Consequence, accepted: if the workspace cannot serve the model (Model.Unsupported), the attempt lock is already taken; delete it by hand after reviewing the failure.
  // 6 ONE attempt per plan, whatever --out is; the lock is never released by code
  const userHome = (() => { try { return userInfo().homedir || homedir(); } catch { return homedir(); } })();
  try { await takeLiveCallLock(join(userHome, '.nordla', 'attempt-locks', `${authorizedPlanId}.lock`)); } catch (e) { refuse(e.code ?? 'LOCK_FAILED', { detail: 'a live attempt of this plan already exists on this machine' }); }
}

const out = ARM === 'C' ? await runTc(common) : ARM === 'B' ? await runTb(common) : await runT1(common);
const report = { arm: ARM, mode: simulate ? 'SIMULATION (nothing left the machine)' : 'REAL', plan_id: out.plan.plan_id, money: { cost_eur_estimated: out.result.cost_eur_estimated, basis: out.result.cost_basis, max_authorised: out.plan.money.MAX_authorised_eur_ledger_basis, ceiling: out.plan.money.CEILING_application_eur }, request_id: out.result.request_id, usage: out.result.usage, variants: [] };
if (simulate) {
  const post = fetchImpl.sent.find((c) => c.method === 'POST'); const body = JSON.parse(post.body); const content = body.input.messages[0].content;
  if (ARM === 'C') report.input_order_sent = content.map((c) => (c.image ? (c.image === `data:image/png;base64,${frameBytes.toString('base64')}` ? 'image: the FRAME, byte for byte' : c.image === `data:image/png;base64,${tcInput.referenceBytes.toString('base64')}` ? 'image: the REFERENCE, byte for byte' : 'image: UNKNOWN') : 'text'));
  report.what_would_have_been_sent = { text_position_in_content: content.findIndex((c) => c.text !== undefined), host: new URL(post.url).host, model: body.model, parameters: body.parameters, image_is_the_frame_byte_for_byte: content[0].image === `data:image/png;base64,${frameBytes.toString('base64')}`, text_is_the_planned_prompt: content.find((c) => c.text !== undefined)?.text === out.plan.request.prompt, provider_calls: fetchImpl.sent.filter((c) => c.method === 'POST').length };
}
out.outputs.forEach((bytes, i) => {
  const tag = `v${i + 1}`; const rawPath = join(outDir, `qwen_raw_${tag}.png`); writeFileSync(rawPath, bytes);
  const r = execFileSync(PY, [join(HERE, 'creative-autonomy', 'restore_pair.py'), rawPath, metaPath, cutoutPath, examPath, outDir, tag], { encoding: 'utf8' });
  report.variants.push({ tag, raw_sha256: sha(bytes), restore: JSON.parse(r.trim().split('\n').pop()) });
});
writeFileSync(join(outDir, `t1_report_arm${ARM}_${simulate ? 'SIMULATION' : 'REAL'}.json`), JSON.stringify(report, null, 1));
console.log(JSON.stringify(report, null, 1));
