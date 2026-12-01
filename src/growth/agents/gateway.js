// Nordla Growth - AI agent gateway. The ONLY place where a model is called for Growth.
//   - Server side only. The provider (agents/anthropic.js or any object with the same shape) holds the secret; nothing here returns it.
//   - No provider configured -> status NOT_CONFIGURED and every run is refused. No answer is ever simulated.
//   - An agent reads only its own Growth sources (the merchant's, from the server session), truncated, and returns a DRAFT with its
//     period, sources, limits and reason. It never performs an action (`requiresHumanConfirmation` is always true).
//   - Limits: question length, context size, output size, timeout, daily quota per merchant. Logs carry the agent id, the status and the
//     duration only - never the prompt, the data or the answer.

import { AGENTS, agentById, AGENT_TIERS } from './registry.js';
import { withholdFinance, financeAvailable, FINANCE_CONFIDENTIALITY } from '../finance-scope.js';
import { redactPersonalFields } from './priority-ref.js';
import { compareWeeklyTarget } from '../goal/compare.js';
import { detectPersonalData } from './privacy.js';
import { BudgetError } from './budget.js';
import { merchantWording, compareReasonText, compareLimit, sourceLimit } from './merchant-wording.js';

export const MAX_QUESTION = 500;
export const MAX_CONTEXT_CHARS = 60_000;
export const MAX_DRAFT_CHARS = 8_000;
export const MAX_REASON_CHARS = 1_000;
export const MAX_LIMITS = 10;
export const DEFAULT_TIMEOUT_MS = 30_000;
export const DEFAULT_DAILY_LIMIT = 20;

export class AgentError extends Error {
  constructor(code, status = 400, details = null) { super(code); this.code = code; this.status = status; this.details = details; } // details: kind names only, never a value
}

/** Source status derived from a getter's answer: a missing or failed source is never zero. */
export function sourceStatusOf(payload) {
  if (payload === null || payload === undefined) return 'unavailable';
  if (payload.status === 'NOT_CONNECTED' || payload.state === 'NOT_CONNECTED' || payload.connected === false) return 'not_connected';
  return 'available';
}

const SAFE_TEXT = /[\u0000-\u0008\u000B\u000C\u000E-\u001F]/;

export function validateQuestion(q) {
  if (q === undefined || q === null || q === '') return '';
  if (typeof q !== 'string' || q.length > MAX_QUESTION || SAFE_TEXT.test(q)) throw new AgentError('BAD_REQUEST', 400);
  return q.trim();
}

/** Parse the provider's answer strictly: a JSON object with a draft, a reason and a list of limits. Anything else is refused. */
// Chantier 2 - figures the model wrote that the data it received does not contain (C9: no figure is invented by a model). A WARNING,
// never a block: the person sees which figures to check before using the draft. Small whole numbers (plan steps, "3 actions") are
// not checked; cents in the data match their euro form. The context's own numbers come from the exact JSON sent to the provider.
export const MAX_UNVERIFIED_FIGURES = 10;
const FIGURE = /\d{1,3}(?:[   .]\d{3})+(?:,\d+)?|\d+(?:[.,]\d+)?/g;
const toNumber = (s) => {
  const t = String(s).replace(/[   ]/g, '');
  const grouped = /^\d{1,3}(?:\.\d{3})+(?:,\d+)?$/.test(t); // "1.234,50" (French thousands with dots)
  const n = Number((grouped ? t.replace(/\./g, '') : t).replace(',', '.'));
  return Number.isFinite(n) ? n : null;
};
const key = (n) => String(Math.round(n * 100) / 100);
export function unverifiedFigures(text, contextText) {
  const known = new Set();
  for (const m of String(contextText ?? '').matchAll(/-?\d+(?:\.\d+)?/g)) { const n = Math.abs(Number(m[0])); if (Number.isFinite(n)) { known.add(key(n)); known.add(key(n / 100)); } }
  const out = [];
  for (const m of String(text ?? '').matchAll(FIGURE)) {
    const n = toNumber(m[0]); if (n === null) continue;
    if (Number.isInteger(n) && n < 10) continue; // "3 étapes", "2 semaines": not a business figure
    if (known.has(key(n)) || out.includes(m[0].trim())) continue;
    out.push(m[0].trim()); if (out.length >= MAX_UNVERIFIED_FIGURES) break;
  }
  return out;
}

export function parseDraft(text) {
  let obj;
  try { obj = JSON.parse(String(text).trim()); } catch { throw new AgentError('AI_BAD_OUTPUT', 502); }
  if (!obj || typeof obj !== 'object' || typeof obj.draft !== 'string' || typeof obj.reason !== 'string' || !Array.isArray(obj.limits)) throw new AgentError('AI_BAD_OUTPUT', 502);
  if (obj.draft.length > MAX_DRAFT_CHARS || obj.reason.length > MAX_REASON_CHARS || obj.limits.length > MAX_LIMITS || obj.limits.some((l) => typeof l !== 'string' || l.length > 300)) throw new AgentError('AI_BAD_OUTPUT', 502);
  return { draft: obj.draft, reason: obj.reason, limits: obj.limits };
}

/**
 * @param provider  null, or { name, model, complete({ system, user, maxTokens, signal }) -> Promise<string> }
 * @param getters   { key: async () => payload } - the merchant's Growth source getters (the same ones the pages use)
 */
// The model's reasoning counts in max_tokens on current models (thinking always on): 8 000 leaves room for it AND a full draft
// (MAX_DRAFT_CHARS). The budget reserves this worst case before every call, so a larger cap never means an unbounded cost.
// Data contract sent with every run (chantier 2, strat-low1 30/11): the agent's default window was sent as a bare `period` next to the question and
// was read as the person's request; a missing source said nothing and was read as reachable customers. Both are now stated in the data.
export const ANALYSIS_WINDOW_MEANING = 'fenêtre d’analyse par défaut de cet agent, fixée par Nordla ; ce n’est pas une demande de la personne ; la couverture réelle de chaque source est celle indiquée dans ses données';
export const UNAVAILABLE_MEANING = 'aucune donnée de cette source : rien ne peut en être déduit (ni zéro, ni clients, ni liste, ni contact joignable)';
export const MAX_OUTPUT_TOKENS = 8000;
export const STRATEGIST_TIMEOUT_MS = 60_000; // the Stratège only (owner, 30/11): the other agents keep DEFAULT_TIMEOUT_MS
/** The structured output every agent must return (provider-side JSON schema when the provider supports it; parseDraft checks it anyway). */
export const DRAFT_SCHEMA = Object.freeze({
  type: 'object', additionalProperties: false, required: ['draft', 'reason', 'limits'],
  properties: { draft: { type: 'string' }, reason: { type: 'string' }, limits: { type: 'array', items: { type: 'string' } } },
});

const SCHEMA_BYTES = Buffer.byteLength(JSON.stringify(DRAFT_SCHEMA), 'utf8'); // the schema is sent with the request: part of the input bound

// budget (N2, agents/budget.js): null = the daily call quota only (local tests); otherwise every call reserves its worst-case cost first and is
// refused when the merchant's monthly ceiling would be crossed, or when no ceiling / price is declared (fail closed).
export function createAgentGateway({ provider = null, getters = {}, timeoutMs = null, dailyLimit = DEFAULT_DAILY_LIMIT, budget = null, now = () => new Date(), log = () => {} } = {}) {
  const quota = new Map(); // `${scope}|${day}` -> count (in memory: a restart resets it; the daily limit is a cost guard, not a ledger)
  // Chantier 2 - the run journal (traceability): who ran which agent, with which model, outcome, cost and source states. Metadata only:
  // never the question, the data or the draft. Kept by the budget store (budget.record); a journal failure never fails a run.
  const record = (scope, e) => { try { budget?.record?.(scope, { at: now().toISOString(), agent: e.agent, model: e.model ?? null, tier: e.tier ?? null, outcome: e.outcome, costEur: e.costEur ?? null, durationMs: e.durationMs ?? null, sources: Object.fromEntries((e.sources ?? []).map((s) => [s.key, s.status])), missionId: e.missionId ?? null, ...(e.unverifiedFigures ? { unverifiedFigures: e.unverifiedFigures } : {}) }); } catch { /* journal only */ } };

  function status(scope = 'anonymous') {
    return {
      configured: Boolean(provider),
      budget: budget ? budget.status(scope) : { state: 'NOT_ENFORCED' },
      recentRuns: typeof budget?.journal === 'function' ? budget.journal(scope, 20) : [], // metadata only (agent, model, outcome, cost), newest first
      provider: provider ? provider.name : null,
      model: provider ? provider.model ?? null : null, // the model name only; no key
      dailyLimit,
      agents: AGENTS.map((a) => ({ id: a.id, sources: a.sources.map((k) => ({ key: k, available: k === 'nordla' ? true : typeof getters[k] === 'function', ...(k === 'nordla' ? { perPerson: true } : {}) })), period: a.period, confirmations: a.confirmations })),
    };
  }

  async function run({ agentId, question = '', scope = 'anonymous', focus = null, goal = null, nordla = null, tier = null, mission = null }) { // mission: ONE mission of this merchant, found and summarised by the server (missionFocus), or null // tier: 'deep' for a complex mission, else the agent's own // nordla: the Core's commercial context VERIFIED for the person (N1), or null // focus: a priority the server has verified (A5), or null; goal: the weekly target or null
    const agent = agentById(agentId);
    if (!agent) throw new AgentError('BAD_AGENT', 400);
    const q = validateQuestion(question);
    // the merchant's free question: high-confidence personal formats are refused before any provider call (kinds only, no value kept)
    const questionKinds = detectPersonalData(q);
    if (questionKinds.length) throw new AgentError('QUESTION_PERSONAL_DATA', 400, questionKinds);
    if (!provider) throw new AgentError('AI_NOT_CONFIGURED', 503);
    const day = now().toISOString().slice(0, 10);
    const k = `${scope}|${day}`;
    const used = quota.get(k) ?? 0;
    if (used >= dailyLimit) throw new AgentError('AI_QUOTA_EXCEEDED', 429);
    quota.set(k, used + 1);

    const started = Date.now();
    // each source is read ONCE for this run: its status and its (truncated) data come from the same answer
    const sources = []; const context = {}; const truncated = []; const payloads = {}; let usedFinance = false; // Finance indicators: authorised agents only, for a person who has the Finance right (finance-scope.js)
    const runTier = AGENT_TIERS.includes(tier) ? tier : (agent.tier ?? 'standard');
    const choice = typeof provider.modelFor === 'function' ? provider.modelFor(agent.id, runTier) : { provider: provider.name, model: provider.model ?? null, effort: null };
    const perSource = Math.floor(MAX_CONTEXT_CHARS / Math.max(1, agent.sources.length));
    for (const key of agent.sources) {
      let payload = null; let st = 'unavailable';
      if (key === 'nordla') { try { const own = nordla ?? (typeof getters.nordla === 'function' ? await getters.nordla() : null); if (agent.finance && financeAvailable(own)) usedFinance = true; payload = agent.finance ? own : withholdFinance(own); } catch { payload = null; } st = payload ? sourceStatusOf(payload) : 'not_connected'; } // relayed per person and verified by the server; absent = not connected, never invented
      else if (typeof getters[key] === 'function') { try { payload = await getters[key](); st = sourceStatusOf(payload); } catch { payload = null; st = 'unavailable'; } }
      sources.push({ key, status: st });
      if (st !== 'available') { context[key] = { status: st, meaning: UNAVAILABLE_MEANING }; continue; } // said in the data itself: nothing may be inferred from a missing source
      payloads[key] = payload;
      const text = JSON.stringify(redactPersonalFields(payload)); // personal fields never reach the provider (A5 hardening)
      if (text.length > perSource) { context[key] = { status: 'available', data_truncated: text.slice(0, perSource) }; truncated.push(key); }
      else context[key] = { status: 'available', data: JSON.parse(text) };
    }
    // the weekly target: a TARGET set by the merchant, never a realised figure; only the agents given it (registry goal: true)
    let goalSaid = false; let goalNote = null;
    if (agent.goal) {
      // the same bounds as the stored value (follow-up-store.js): a whole number from 0 to 100 000 000 EUR, otherwise no target
      const t = goal && Number.isInteger(goal.weeklySalesTargetEur) && goal.weeklySalesTargetEur >= 0 && goal.weeklySalesTargetEur <= 100000000 ? goal.weeklySalesTargetEur : null;
      if (t !== null) {
        // the comparison is computed here, on the server, from the store weekly rows (no model choice of week or gap)
        const comparison = compareWeeklyTarget({ target: t, store: payloads.store ?? null });
        if (comparison.status !== 'computed') goalNote = comparison.reason;
        context.goal = { status: 'available', data: redactPersonalFields({ kind: 'target', period: 'weekly', weeklySalesTargetEur: t, basis: 'chiffre d’affaires hebdomadaire boutique + en ligne ; cible définie par le marchand, pas un résultat', note: typeof goal.note === 'string' ? goal.note : null, comparison: agent.id === 'strategist' && comparison.status !== 'computed' ? { ...comparison, reasonText: compareReasonText(comparison.reason) } : comparison }) };
      } else {
        context.goal = { status: 'unavailable' };
        goalSaid = true;
      }
    }
    // Chantier 2 - no paid call without data: when none of the agent's sources is available, or a source it cannot work without (registry
    // `requires`, e.g. the ad account for Publicités) is missing, the draft could only say that nothing is known. Refused here, before any
    // reservation: nothing is sent, nothing is spent, the daily call is not used.
    const missingRequired = (agent.requires ?? []).filter((key) => sources.find((s) => s.key === key)?.status !== 'available');
    const nothingToRead = !sources.some((s) => s.status === 'available') && context.goal?.status !== 'available' && !mission && !focus; // a target, a mission or a priority is data too
    if (missingRequired.length || nothingToRead) {
      quota.set(k, Math.max(0, (quota.get(k) ?? 1) - 1));
      record(scope, { agent: agent.id, model: choice.model, tier: runTier, outcome: 'AGENT_NO_DATA', costEur: 0, durationMs: Date.now() - started, sources, missionId: mission?.id ?? null });
      throw new AgentError('AGENT_NO_DATA', 409, missingRequired.length ? missingRequired : sources.map((s) => s.key));
    }
    const user = JSON.stringify({ question: q, analysisWindow: { key: agent.period, setBy: 'nordla', meaning: ANALYSIS_WINDOW_MEANING }, context, ...(focus ? { priority: redactPersonalFields(focus) } : {}), ...(mission ? { mission: redactPersonalFields(mission) } : {}) });

    const ac = new AbortController();
    let timer; let ticket = null;
    // the timeout settles the race BEFORE the abort makes the request fail (Chantier 2: a timeout was reported as a provider error)
    const timeout = new Promise((_, rej) => { timer = setTimeout(() => { rej(new AgentError('AI_TIMEOUT', 504)); ac.abort(); }, timeoutMs ?? (agent.id === 'strategist' ? STRATEGIST_TIMEOUT_MS : DEFAULT_TIMEOUT_MS)); }); // an explicit timeoutMs (tests, comparison) wins
    try {
      ticket = budget ? budget.reserve(scope, { inputBytes: Buffer.byteLength(agent.system, 'utf8') + Buffer.byteLength(user, 'utf8') + SCHEMA_BYTES, maxOutputTokens: MAX_OUTPUT_TOKENS, model: choice.model }) : null; // refused here: nothing is sent
      const answer = await Promise.race([provider.complete({ system: agent.system, user, maxTokens: MAX_OUTPUT_TOKENS, signal: ac.signal, model: choice.model, providerName: choice.provider, effort: choice.effort, schema: DRAFT_SCHEMA }), timeout]);
      const text = typeof answer === 'string' ? answer : String(answer?.text ?? '');
      const costEur = budget ? budget.settle(ticket, typeof answer === 'object' ? answer?.usage ?? null : null) : null; ticket = null;
      const out = parseDraft(text);
      // the model's answer: a draft that contains a high-confidence personal format is NOT kept (kinds only, no value)
      const leaks = detectPersonalData([out.draft, out.reason, ...out.limits].join('\n'));
      if (leaks.length) throw new AgentError('AI_OUTPUT_BLOCKED', 422, leaks);
      // the Stratège's text is read by a merchant (merchant-wording.js): internal names are reworded, the server's own lines are plain French
      const plain = agent.id === 'strategist';
      if (plain) { out.draft = merchantWording(out.draft); out.reason = merchantWording(out.reason); out.limits = out.limits.map(merchantWording); }
      const unverified = unverifiedFigures([out.draft, out.reason].join('\n'), user);
      log(`growth agent ${agent.id} ok ${Date.now() - started}ms`);
      record(scope, { agent: agent.id, model: choice.model, tier: runTier, outcome: 'OK', costEur, durationMs: Date.now() - started, sources, missionId: mission?.id ?? null, unverifiedFigures: unverified.length });
      return {
        agent: agent.id, generatedAt: now().toISOString(), period: agent.period,
        sources, truncated,
        limits: [...out.limits, ...(goalSaid ? ["objectif hebdomadaire indisponible : aucun écart ne peut être calculé"] : []), ...(goalNote ? [plain ? compareLimit(goalNote) : 'comparaison objectif / ventes indisponible : ' + goalNote] : []), ...sources.filter((s) => s.status !== 'available').map((s) => (plain ? sourceLimit(s.key, s.status) : `source ${s.key}: ${s.status === 'not_connected' ? 'non connectée' : 'indisponible'}`)), ...(unverified.length ? [`chiffres à vérifier, absents des données transmises : ${unverified.join(' ; ')}`] : [])],
        reason: out.reason, draft: out.draft,
        requiresHumanConfirmation: true, confirmations: agent.confirmations,
        model: choice.model, tier: runTier, ...(usedFinance ? { confidentiality: FINANCE_CONFIDENTIALITY } : {}),
        ...(costEur !== null ? { costEur } : {}), unverifiedFigures: unverified, ...(mission ? { missionRef: { id: mission.id } } : {}),
      };
    } catch (e) {
      const fail = (code, costEur = null) => record(scope, { agent: agent.id, model: choice.model, tier: runTier, outcome: code, costEur, durationMs: Date.now() - started, sources, missionId: mission?.id ?? null });
      if (e instanceof BudgetError) { fail(e.code, 0); throw new AgentError(e.code, e.status); } // refused before sending: nothing reserved remains
      if (e?.code === 'AI_NOT_CONFIGURED') { if (ticket) { budget.release(ticket); ticket = null; } fail('AI_NOT_CONFIGURED', 0); throw new AgentError('AI_NOT_CONFIGURED', 503); } // the chosen provider has no adapter or key: nothing was sent
      // the provider answered with an HTTP error: no answer was produced nor billed (provider.js `billed: false`), the reservation is released
      if (e?.code === 'AI_PROVIDER_ERROR' && e.billed === false && !(e instanceof AgentError)) {
        if (ticket) { budget.release(ticket); ticket = null; }
        const kind = e.kind ?? 'REJECTED';
        log(`growth agent ${agent.id} AI_PROVIDER_ERROR ${kind} ${Date.now() - started}ms`); fail(`AI_PROVIDER_ERROR:${kind}`, 0);
        throw new AgentError('AI_PROVIDER_ERROR', 502, [kind]); // same public code and status as before; the kind says why (RATE_LIMITED, UNAVAILABLE, AUTH, REJECTED)
      }
      if (e?.code === 'AI_BAD_OUTPUT' && !(e instanceof AgentError)) e = new AgentError('AI_BAD_OUTPUT', 502); // the answer was cut: never used
      let spent = null; if (ticket) { spent = budget.settle(ticket, null); ticket = null; } // sent (or maybe sent): the worst case stays counted, never under-counted
      const code = e instanceof AgentError ? e.code : 'AI_PROVIDER_ERROR';
      log(`growth agent ${agent.id} ${code} ${Date.now() - started}ms`); fail(code, spent);
      if (e instanceof AgentError) throw e;
      throw new AgentError('AI_PROVIDER_ERROR', 502);
    } finally { clearTimeout(timer); }
  }

  return { status, run };
}
