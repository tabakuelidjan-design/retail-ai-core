// DIAGNOSTIC OF THE PROVIDER API, SEPARATE FROM THE CREATIVE ROUTE (2026-11-09). It answers ONE question: why does qwen3.8-max answer Model.Unsupported to a request carrying an image?
// At most THREE tiny calls, no merchant photograph (a SYNTHETIC gradient generated here), no repair, no retry, a cumulative ceiling of 0.02 EUR, the same request body as the creative route (src/marketing-creative/alibaba/qwen-vision.js).
//   A  image workspace (dedicated, GLOBAL by design), enable_thinking=false          the corrected configuration
//   B  text workspace  (main),                        enable_thinking=false          the configuration of the refused run, with the synthetic image
//   C  image workspace, enable_thinking OMITTED                                        made ONLY when A did not answer 200 with content (separates the thinking parameter from the image)
// Results are CLUES that narrow the hypotheses, not proofs. The record keeps, for each call: HTTP status, error code and message (credentials redacted), request id when the provider gives one, and the non-sensitive parameters.
//   node scripts/alibaba-api-probe.mjs --plan --out <dir>                    (OFFLINE)
//   node scripts/alibaba-api-probe.mjs --rehearse <pass|scope|allfail> --out <dir>   (OFFLINE: real budget guard, simulated provider)
//   node scripts/alibaba-api-probe.mjs --execute --out <dir>                 (REAL: NORDLA_TRIAL_AUTHORIZATION must equal the plan id; credentials from the environment, never printed)
import { createHash } from 'node:crypto';
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir, userInfo } from 'node:os';
import { dirname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { encodePng } from '../src/creative-intelligence/png-encode.js';
import { loadAlibabaCreativeConfig, alibabaCreativeEndpoints } from '../src/marketing-creative/alibaba/config.js';
import { SpendGuard, priceTextEur } from '../src/marketing-creative/alibaba/budget.js';
import { takeLiveCallLock } from '../src/marketing-creative/alibaba/live-call-lock.js';

const HERE = dirname(fileURLToPath(import.meta.url)); const REPO = resolve(HERE, '..');
const argv = process.argv.slice(2); const flag = (k) => argv.includes(`--${k}`); const arg = (k) => { const i = argv.indexOf(`--${k}`); return i >= 0 ? argv[i + 1] : null; };
const sha = (v) => createHash('sha256').update(v).digest('hex');
const refuse = (code, detail = {}) => { console.error(JSON.stringify({ refused: code, ...detail }, null, 1)); process.exit(2); };
const mode = flag('plan') ? 'plan' : flag('execute') ? 'execute' : arg('rehearse') ? 'rehearse' : refuse('CHOOSE_ONE_MODE', { usage: '--plan | --execute | --rehearse <pass|scope|allfail>' });
const outDir = resolve(arg('out') ?? refuse('MISSING_ARGUMENT', { argument: '--out' })); if (outDir === REPO || outDir.startsWith(REPO + sep)) refuse('OUTPUT_FOLDER_INSIDE_THE_REPOSITORY');

const MODEL = 'qwen3.8-max'; const CEILING_EUR = 0.02; const MAX_CALLS = 3; const MAX_TOKENS = 16; const TEMPERATURE = 0.2; const TIMEOUT_MS = 60_000;
const SYSTEM = 'Answer with one word.'; const USER = 'What is the dominant colour of this image?';
// a synthetic 256x256 gradient: no merchant data, no face, no personal data
const W = 256; const H = 256; const pixels = new Uint8Array(W * H * 4);
for (let y = 0; y < H; y += 1) for (let x = 0; x < W; x += 1) { const o = (y * W + x) * 4; pixels[o] = 40 + (x >> 2); pixels[o + 1] = 90 + (y >> 2); pixels[o + 2] = 180; pixels[o + 3] = 255; }
const png = Buffer.from(encodePng({ width: W, height: H, pixels }));
const CALLS = [
  { label: 'A', role: 'IMAGE_WORKSPACE', thinking: 'FALSE', conditional: false },
  { label: 'B', role: 'TEXT_WORKSPACE', thinking: 'FALSE', conditional: false },
  { label: 'C', role: 'IMAGE_WORKSPACE', thinking: 'OMITTED', conditional: true },
];
const bodyOf = (call) => ({ model: MODEL, messages: [{ role: 'system', content: SYSTEM }, { role: 'user', content: [{ type: 'image_url', image_url: { url: `data:image/png;base64,${png.toString('base64')}` } }, { type: 'text', text: USER }] }], temperature: TEMPERATURE, max_tokens: MAX_TOKENS, ...(call.thinking === 'FALSE' ? { enable_thinking: false } : {}) });
const estimatedInputTokens = Math.ceil((SYSTEM.length + USER.length) / 4) + 3000; // the creative route's own generous estimate for one image
const reserveEur = priceTextEur({ inputTokens: estimatedInputTokens, outputTokens: MAX_TOKENS, usdToEur: 1 });
const planBody = { kind: 'ALIBABA_API_PROBE', model: MODEL, ceiling_eur: CEILING_EUR, max_calls: MAX_CALLS, no_repair: true, no_retry: true, endpoint_path: '/compatible-mode/v1/chat/completions', image: { origin: 'SYNTHETIC_GRADIENT', width: W, height: H, bytes: png.length, sha256: sha(png) }, system_sha256: sha(SYSTEM), user_sha256: sha(USER), max_tokens: MAX_TOKENS, temperature: TEMPERATURE, calls: CALLS, script_sha256: sha(readFileSync(fileURLToPath(import.meta.url), 'utf8').replace(/\r\n/g, '\n')) };
const planId = `probe-${sha(JSON.stringify(planBody)).slice(0, 16)}`;
const plan = { plan_id: planId, ...planBody, money: { guard_reserve_per_call_eur_at_ledger_rate: Math.round(reserveEur * 10000) / 10000, worst_case_three_failed_calls_held_eur: Math.round(reserveEur * 3 * 10000) / 10000, CEILING_application_eur: CEILING_EUR, expected_real_eur_per_call: '< 0.001 (about 250 input tokens, at most 16 output tokens at 1.65 / 4.951 USD per million tokens)' } };
mkdirSync(outDir, { recursive: true }); writeFileSync(join(outDir, `${planId}.plan.json`), JSON.stringify(plan, null, 1)); writeFileSync(join(outDir, 'synthetic-image.png'), png);
if (mode === 'plan') { console.log(JSON.stringify(plan, null, 1)); process.exit(0); }

const masked = (id) => (typeof id === 'string' && id.length > 4 ? `${id.slice(0, 4)}…(${id.length} characters)` : null);
const redact = (text, secrets) => { let t = String(text ?? ''); for (const s of secrets) if (s) t = t.split(s).join('<redacted>'); return t.replace(/sk-[A-Za-z0-9_-]{6,}/g, 'sk-<redacted>').slice(0, 300); };
let credentials; let fetchImpl = globalThis.fetch; let budget;
if (mode === 'rehearse') {
  const scenario = arg('rehearse'); if (!['pass', 'scope', 'allfail'].includes(scenario)) refuse('UNKNOWN_SCENARIO', { scenario });
  credentials = { IMAGE_WORKSPACE: { key: 'sk-rehearsal-0123456789abcdef-SIMULATED', ws: 'ws-rehearsal-image' }, TEXT_WORKSPACE: { key: 'sk-rehearsal-0123456789abcdef-SIMULATED', ws: 'ws-rehearsal-text' } };
  fetchImpl = async (url, init) => { const imageWs = String(url).includes('ws-rehearsal-image'); const ok = scenario === 'pass' || (scenario === 'scope' && imageWs);
    const body = ok ? { id: 'chatcmpl-sim', choices: [{ message: { content: 'Blue' } }], usage: { prompt_tokens: 260, completion_tokens: 2 } } : { code: 'Model.Unsupported', message: 'simulated refusal', request_id: 'sim-request-id' };
    return { ok, status: ok ? 200 : 400, headers: { get: () => null, forEach: () => {} }, async text() { return JSON.stringify(body); } }; };
  budget = new SpendGuard({ maxSpendEur: CEILING_EUR, maxImages: 0, maxVideoSeconds: 0 });
} else {
  if (process.env.NORDLA_TRIAL_AUTHORIZATION !== planId) refuse('OWNER_AUTHORISATION_DOES_NOT_NAME_THIS_PLAN', { plan_id: planId });
  const e = process.env; const t = { key: e.ALIBABA_MODEL_STUDIO_API_KEY, ws: e.ALIBABA_MODEL_STUDIO_WORKSPACE_ID }; const i = { key: e.ALIBABA_MODEL_STUDIO_IMAGE_API_KEY, ws: e.ALIBABA_MODEL_STUDIO_IMAGE_WORKSPACE_ID };
  if (!t.key || !t.ws) refuse('TEXT_WORKSPACE_CREDENTIALS_MISSING'); if (!i.key || !i.ws) refuse('IMAGE_WORKSPACE_CREDENTIALS_MISSING', { detail: 'no fallback to the text workspace: the comparison needs the two workspaces' });
  if (i.ws === t.ws) refuse('THE_TWO_WORKSPACES_ARE_THE_SAME', { detail: 'the comparison A / B would compare nothing' });
  credentials = { IMAGE_WORKSPACE: i, TEXT_WORKSPACE: t };
  const home = (() => { try { return userInfo().homedir || homedir(); } catch { return homedir(); } })();
  try { await takeLiveCallLock(join(home, '.nordla', 'attempt-locks', `${planId}.lock`)); } catch (err) { refuse(err.code ?? 'LOCK_FAILED', { detail: 'a live attempt of this plan already exists on this machine' }); }
  budget = new SpendGuard({ maxSpendEur: CEILING_EUR, maxImages: 0, maxVideoSeconds: 0 });
}

const resultsPath = join(outDir, 'probe.results.jsonl'); const results = [];
async function run(call, n) {
  const cred = credentials[call.role]; const secrets = [cred.key, cred.ws];
  const cfg = loadAlibabaCreativeConfig({ ALIBABA_MODEL_STUDIO_API_KEY: cred.key, ALIBABA_MODEL_STUDIO_WORKSPACE_ID: cred.ws, ALIBABA_QWEN_TEXT_MODEL: MODEL, NORDLA_ALIBABA_SCOPE: 'GLOBAL' });
  const url = alibabaCreativeEndpoints(cfg).chatCompletions; const body = bodyOf(call); const id = `probe-${call.label}`;
  const record = { n, label: call.label, role: call.role, workspace: masked(cred.ws), endpoint: 'https://<workspace>.eu-central-1.maas.aliyuncs.com/compatible-mode/v1/chat/completions', model: MODEL,
    params: { max_tokens: MAX_TOKENS, temperature: TEMPERATURE, enable_thinking: call.thinking === 'FALSE' ? false : 'OMITTED', stream: 'OMITTED', response_format: 'OMITTED' }, message_shape: ['system:text', 'user:image_url(data:image/png;base64)+text'], image: planBody.image };
  let reservation = null; const started = Date.now();
  try { reservation = budget.reserveText({ id, estimatedInputTokens, maxOutputTokens: MAX_TOKENS }); } catch (err) { Object.assign(record, { not_sent: true, reason: redact(err.message, secrets) }); appendFileSync(resultsPath, `${JSON.stringify(record)}\n`); results.push(record); return record; }
  const controller = new AbortController(); const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const response = await fetchImpl(url, { method: 'POST', headers: { Authorization: `Bearer ${cred.key}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: controller.signal, redirect: 'error' });
    const raw = await response.text(); let payload = {}; try { payload = raw ? JSON.parse(raw) : {}; } catch { payload = {}; }
    const headerIds = {}; try { response.headers?.forEach?.((v, k) => { if (/request-?id/i.test(k)) headerIds[k] = String(v).slice(0, 80); }); } catch { /* headers are optional */ }
    const text = payload?.choices?.[0]?.message?.content; const answered = response.ok && typeof text === 'string' && text.trim().length > 0;
    Object.assign(record, { http_status: response.status, answered, error_code: payload?.code ?? payload?.error?.code ?? null, error_message: redact(payload?.message ?? payload?.error?.message ?? '', secrets) || null, request_id: payload?.request_id ?? payload?.id ?? payload?.requestId ?? headerIds['x-request-id'] ?? null, response_header_ids: headerIds, answer: answered ? redact(text, secrets).slice(0, 40) : null, usage: payload?.usage ?? null });
    if (answered) { const eur = priceTextEur({ inputTokens: payload?.usage?.prompt_tokens ?? estimatedInputTokens, outputTokens: payload?.usage?.completion_tokens ?? MAX_TOKENS, usdToEur: budget.usdToEur }); budget.settle(reservation, eur); record.settled_eur = eur; } else { budget.hold(reservation); record.settled_eur = 0; record.held_eur = reservation.reserved_eur; }
  } catch (err) { budget.hold(reservation); Object.assign(record, { http_status: null, answered: false, error_code: err?.name === 'AbortError' ? 'TIMEOUT' : (err?.code ?? err?.name ?? 'NETWORK'), error_message: redact(err?.message, secrets), settled_eur: 0, held_eur: reservation.reserved_eur }); }
  finally { clearTimeout(timer); }
  record.latency_ms = Date.now() - started; appendFileSync(resultsPath, `${JSON.stringify(record)}\n`); results.push(record); return record;
}

let n = 0; const done = {};
for (const call of CALLS) {
  if (call.label === 'C' && done.A?.answered) { results.push({ label: 'C', not_made: true, reason: 'A answered: C is made only when A did not answer' }); continue; }
  n += 1; done[call.label] = await run(call, n);
}
const summary = { plan_id: planId, mode, calls_made: results.filter((r) => !r.not_made && !r.not_sent).length, ceiling_eur: CEILING_EUR, ledger: budget.snapshot(), results: results.map((r) => ({ label: r.label, role: r.role, workspace: r.workspace, enable_thinking: r.params?.enable_thinking, http_status: r.http_status ?? null, answered: r.answered ?? false, error_code: r.error_code ?? null, request_id: r.request_id ?? null, settled_eur: r.settled_eur ?? 0, not_made: r.not_made ?? false })),
  note: 'Clues, not proofs: a success with a synthetic image does not show a problem specific to the Remax photograph; a change of workspace does not separate scope, rights and model availability.' };
writeFileSync(join(outDir, 'probe.summary.json'), JSON.stringify(summary, null, 1)); console.log(JSON.stringify(summary, null, 1)); process.exit(0);
