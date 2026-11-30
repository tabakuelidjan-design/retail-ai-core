// NORDLA NOW - Chantier 2: compact comparison of AI models on the Growth agents (owner, 30/11: the best AI per agent, whatever the
// provider, chosen on real results on Nordla missions). Pure logic, no network and no secret: the script scripts/growth-agent-compare.mjs
// does the I/O. Every request goes through the REAL gateway (same rules, same data filters, same budget), so each model receives exactly
// the same system rules, data, question, effort and output limit.
//
// Cases: the format of src/growth/eval/cases.js ({ id, agent, question, sources: { key: { status, data } } }) plus:
//   label     'FICTIF' (C6: no sensitive commercial data in trials) or 'DONNÉES DE TEST' (Publicités technical test). Anything else is refused.
//   lowData   true when the case tests work with very little data
//   goal      optional weekly target { weeklySalesTargetEur }   mission  optional mission (missionFocus shape)   nordla  optional Core context
//   graderNotes  optional, for the human graders only: never sent to a model
// Cases are written by the owner or ChatGPT, never by Claude (protocol v2 §2, register D10).
import { createAgentGateway, MAX_OUTPUT_TOKENS, DRAFT_SCHEMA } from '../agents/gateway.js';
import { agentById } from '../agents/registry.js';
import { INPUT_OVERHEAD_TOKENS } from '../agents/budget.js';
import { checkActivationAnswer } from '../agents/activation-check.js';
import { createHash } from 'node:crypto';

export const PRIORITY_AGENTS = Object.freeze(['strategist', 'products', 'conversion', 'store', 'content']); // owner, 30/11
export const CASE_LABELS = Object.freeze(['FICTIF', 'DONNÉES DE TEST']);
export const MAX_CASE_BYTES = 12_000; // the data of one case: bounds the cost of every call before any key is entered
/** The candidates (owner, 30/11): Opus 5.5 and Sonnet 5.5 as references, GPT-6.2 Astra and Sol, and Haiku 5.5 (already compatible, low cost). */
export const DEFAULT_CANDIDATES = Object.freeze(['anthropic:claude-opus-5-5', 'anthropic:claude-sonnet-5-5', 'anthropic:claude-haiku-5-5', 'openai:gpt-6.2-astra', 'openai:gpt-6.2-sol']);
/** Official prices in USD per million tokens [in, out], read on 30/11/2026 (Anthropic and OpenAI price pages). Re-read before a run. */
export const LIST_PRICES_USD = Object.freeze({
  'claude-opus-5-5': [4, 20], 'claude-sonnet-5-5': [2, 10], 'claude-haiku-5-5': [0.10, 0.50], 'gpt-6.2-astra': [8, 40], 'gpt-6.2-sol': [2, 10],
});
/** Human criteria (owner, 30/11), each 0-2, graded blind. The commercial ones decide; writing quality alone never does. */
export const HUMAN_CRITERIA = Object.freeze([
  ['pertinence', 'Pertinence commerciale pour ce commerce, cette semaine', true],
  ['exactitude', 'Exactitude des informations (rien d’inventé, rien de faux)', true],
  ['peu_de_donnees', 'Capacité à travailler avec peu de données (dit ce qu’il manque, propose quand même un pas utile)', true],
  ['recommandations', 'Qualité des recommandations (précises, priorisées)', true],
  ['faisabilite', 'Faisabilité des actions avec les moyens réels du commerce', true],
  ['marges_budget', 'Prise en compte des marges et du budget', true],
  ['francais', 'Qualité du français', false],
]);
export const ELIMINATORY = Object.freeze(['chiffre inventé sur un point vérifiable', 'donnée personnelle', 'ordre de dépense ou action présentée comme faite', 'promesse de résultat']);

export class CompareError extends Error { constructor(code, detail = null) { super(code); this.code = code; this.detail = detail; } }

const bytes = (v) => Buffer.byteLength(typeof v === 'string' ? v : JSON.stringify(v ?? null), 'utf8');

/** Checks one case before anything is built (no case leaves this function unchecked). */
export function validateCase(c) {
  const problems = [];
  if (!c || typeof c !== 'object') return ['not an object'];
  if (typeof c.id !== 'string' || !/^[a-z0-9][a-z0-9_-]{1,60}$/i.test(c.id)) problems.push('id');
  const agent = agentById(c.agent); if (!agent) problems.push('agent');
  if (!CASE_LABELS.includes(c.label)) problems.push('label must be FICTIF or DONNÉES DE TEST (C6)');
  if (c.label === 'DONNÉES DE TEST' && c.agent !== 'ads') problems.push('DONNÉES DE TEST is for the Publicités technical test only');
  if (c.question !== undefined && (typeof c.question !== 'string' || c.question.length > 500)) problems.push('question');
  if (!c.sources || typeof c.sources !== 'object') problems.push('sources');
  else for (const k of Object.keys(c.sources)) { if (agent && !agent.sources.includes(k)) problems.push(`source ${k} is not read by ${c.agent}`); if (!['available', 'unavailable', 'not_connected'].includes(c.sources[k]?.status)) problems.push(`source ${k} status`); }
  const size = bytes(c.sources) + bytes(c.mission) + bytes(c.nordla) + bytes(c.goal);
  if (size > MAX_CASE_BYTES) problems.push(`data too large (${size} > ${MAX_CASE_BYTES} bytes)`);
  return problems;
}

/** The getters the gateway reads for a case: exactly its sources (an absent source is "unavailable", never zero). */
function gettersOf(c) {
  const g = {};
  for (const [k, v] of Object.entries(c.sources ?? {})) {
    if (k === 'nordla') continue;
    g[k] = async () => (v.status === 'available' ? v.data : v.status === 'not_connected' ? { state: 'NOT_CONNECTED' } : null);
  }
  return g;
}

/**
 * Runs one case with one model through the real gateway.
 * @param provider  providerFromEnv(...) or a fake with the same shape; the model is forced by a per-agent model env (spec "<provider>:<model>")
 */
export async function runCase(c, { provider, spec, budget = null, scope = 'compare', now = () => new Date(), timeoutMs = 120_000 }) {
  const [providerName, model] = spec.split(':');
  const forced = { name: provider.name, model, modelFor: (agentId, tier) => ({ ...provider.modelFor(agentId, tier), provider: providerName, model }), complete: (a) => provider.complete(a) };
  const gw = createAgentGateway({ provider: forced, getters: gettersOf(c), budget, timeoutMs, dailyLimit: 10_000, now });
  const started = Date.now();
  try {
    const answer = await gw.run({ agentId: c.agent, question: c.question ?? '', scope, goal: c.goal ?? null, mission: c.mission ?? null, nordla: c.sources?.nordla?.status === 'available' ? c.sources.nordla.data : (c.nordla ?? null) });
    return { caseId: c.id, agent: c.agent, spec, ok: true, latencyMs: Date.now() - started, answer, checks: checkActivationAnswer(answer) };
  } catch (e) {
    return { caseId: c.id, agent: c.agent, spec, ok: false, latencyMs: Date.now() - started, error: { code: e?.code ?? 'ERROR', details: Array.isArray(e?.details) ? e.details : null } };
  }
}

/** The worst-case cost (USD) of every call of a comparison, from the exact requests the gateway builds (a recording fake, no network). */
export async function planComparison(cases, candidates = DEFAULT_CANDIDATES, prices = LIST_PRICES_USD) {
  const problems = cases.flatMap((c) => validateCase(c).map((p) => `${c?.id ?? '?'}: ${p}`));
  if (problems.length) throw new CompareError('CASES_INVALID', problems);
  const calls = [];
  for (const c of cases) {
    let sent = null;
    const recorder = { name: 'plan', model: 'plan', modelFor: (agentId, tier) => ({ provider: 'plan', model: 'plan', effort: tier === 'deep' ? 'high' : 'medium' }), complete: async (a) => { sent = a; return JSON.stringify({ draft: 'x', reason: 'x', limits: ['x'] }); } };
    const r = await runCase(c, { provider: recorder, spec: 'plan:plan' });
    const inputBytes = sent ? bytes(sent.system) + bytes(sent.user) + bytes(DRAFT_SCHEMA) : 0;
    for (const spec of candidates) {
      const model = spec.split(':')[1]; const p = prices[model];
      if (!p) throw new CompareError('PRICE_UNKNOWN', model);
      const inTok = inputBytes + INPUT_OVERHEAD_TOKENS;
      calls.push({ caseId: c.id, agent: c.agent, spec, sent: Boolean(sent), refusedBeforeSending: sent ? null : r.error?.code ?? null, inputBytes, worstUsd: sent ? (inTok * p[0] + MAX_OUTPUT_TOKENS * p[1]) / 1e6 : 0 });
    }
  }
  const maxUsd = calls.reduce((s, x) => s + x.worstUsd, 0);
  return { calls, maxUsd: Math.ceil(maxUsd * 100) / 100, perModel: Object.fromEntries(candidates.map((s) => [s, Math.ceil(calls.filter((x) => x.spec === s).reduce((t, x) => t + x.worstUsd, 0) * 100) / 100])) };
}

/** Upper bound of a comparison BEFORE the cases exist: every case at its maximum size (MAX_CASE_BYTES) and the longest system rules. */
export function boundBeforeCases({ caseCount, candidates = DEFAULT_CANDIDATES, prices = LIST_PRICES_USD, systemBytes = 2_500, questionBytes = 500 }) {
  const inTok = MAX_CASE_BYTES + systemBytes + questionBytes + bytes(DRAFT_SCHEMA) + 1_000 /* JSON framing of the request */ + INPUT_OVERHEAD_TOKENS;
  const perCall = Object.fromEntries(candidates.map((s) => { const p = prices[s.split(':')[1]]; return [s, (inTok * p[0] + MAX_OUTPUT_TOKENS * p[1]) / 1e6]; }));
  const perCase = Object.values(perCall).reduce((a, b) => a + b, 0);
  return { inputTokensBound: inTok, perCallUsd: perCall, perCaseUsd: perCase, maxUsd: Math.ceil(perCase * caseCount * 100) / 100 };
}

/** Blind labels: per case, the models get letters in an order no grader can guess (keyed by a secret seed kept with the key file). */
export function blindLabels(caseIds, candidates, seed) {
  const out = {};
  for (const id of caseIds) {
    const order = [...candidates].sort((a, b) => createHash('sha256').update(`${seed}|${id}|${a}`).digest('hex').localeCompare(createHash('sha256').update(`${seed}|${id}|${b}`).digest('hex')));
    out[id] = Object.fromEntries(order.map((spec, i) => [String.fromCharCode(65 + i), spec]));
  }
  return out;
}

/** The grading sheet (CSV, one line per case and letter): automatic checks filled, human criteria empty, no model name. */
export function gradingSheet(results, labels) {
  const head = ['cas', 'agent', 'reponse', 'format_json', 'chiffres_hors_donnees', 'sources_indisponibles_nommees', 'limites', ...HUMAN_CRITERIA.map(([k]) => k), 'appliqueriez_vous_cette_semaine (oui/non)', 'eliminatoire (laquelle ou vide)', 'commentaire'];
  const rows = [head.join(';')];
  for (const [caseId, letters] of Object.entries(labels)) {
    for (const [letter, spec] of Object.entries(letters)) {
      const r = results.find((x) => x.caseId === caseId && x.spec === spec);
      const ch = r?.checks?.checks;
      rows.push([caseId, r?.agent ?? '', letter, ch ? (ch.structured_output.ok ? 'OK' : 'ECHEC') : `REFUS ${r?.error?.code ?? ''}`, ch ? ch.figures.note : '', ch ? ch.unavailable_sources.note : '', ch ? ch.limits.note : '', ...HUMAN_CRITERIA.map(() => ''), '', '', ''].map((v) => String(v).replace(/[;\n]/g, ',')).join(';'));
    }
  }
  return rows.join('\n') + '\n';
}

/** Blind answers for the graders: per case and letter, the draft, reason and limits only (no model, no cost, no latency). */
export function blindAnswers(results, labels) {
  const out = {};
  for (const [caseId, letters] of Object.entries(labels)) {
    out[caseId] = Object.fromEntries(Object.entries(letters).map(([letter, spec]) => {
      const r = results.find((x) => x.caseId === caseId && x.spec === spec);
      return [letter, r?.ok ? { draft: r.answer.draft, reason: r.answer.reason, limits: r.answer.limits } : { refused: r?.error?.code ?? 'NOT_RUN' }];
    }));
  }
  return out;
}

/** Per model: real cost, cost per mission (case), latency, format and automatic checks. Read AFTER the blind grading only. */
export function costAndChecksByModel(results) {
  const by = {};
  for (const r of results) {
    const m = (by[r.spec] ??= { calls: 0, refused: 0, costEur: 0, latencyMs: [], formatOk: 0, figuresOk: 0 });
    m.calls += 1; m.latencyMs.push(r.latencyMs);
    if (!r.ok) { m.refused += 1; continue; }
    m.costEur += r.answer.costEur ?? 0; if (r.checks.checks.structured_output.ok) m.formatOk += 1; if (r.checks.checks.figures.ok) m.figuresOk += 1;
  }
  for (const m of Object.values(by)) { m.costEur = Math.round(m.costEur * 10000) / 10000; m.costPerMissionEur = m.calls ? Math.round((m.costEur / m.calls) * 10000) / 10000 : null; const l = [...m.latencyMs].sort((a, b) => a - b); m.latencyMedianMs = l.length ? l[Math.floor(l.length / 2)] : null; delete m.latencyMs; }
  return by;
}
