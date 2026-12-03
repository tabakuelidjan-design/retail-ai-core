// Nordla Growth - AI agent gateway. The ONLY place where a model is called for Growth.
//   - Server side only. The provider (agents/anthropic.js or any object with the same shape) holds the secret; nothing here returns it.
//   - No provider configured -> status NOT_CONFIGURED and every run is refused. No answer is ever simulated.
//   - An agent reads only its own Growth sources (the merchant's, from the server session), truncated, and returns a DRAFT with its
//     period, sources, limits and reason. It never performs an action (`requiresHumanConfirmation` is always true).
//   - Limits: question length, context size, output size, timeout, daily quota per merchant. Logs carry the agent id, the status and the
//     duration only - never the prompt, the data or the answer.

import { AGENTS, ECOMMERCE_AGENTS, agentById, AGENT_TIERS, MAX_SEARCH_CONTINUATIONS } from './registry.js';
import { withholdFinance, financeAvailable, FINANCE_CONFIDENTIALITY } from '../finance-scope.js';
import { redactPersonalFields } from './priority-ref.js';
import { compareWeeklyTarget } from '../goal/compare.js';
import { detectPersonalData } from './privacy.js';
import { BudgetError } from './budget.js';
import { merchantWording, compareReasonText, compareLimit, sourceLimit } from './merchant-wording.js';
import { stripCiteMarkup, placeReferences, neutralizeSpendClaims, costNote, googleFreeListingsGuard } from './search-text.js';
import { unverifiedFigures, markUnverified } from './figures.js';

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

// Chantier 2 - figures the model wrote that the data it received does not contain: see figures.js (rounding- and ratio-aware).
export { unverifiedFigures, MAX_UNVERIFIED_FIGURES } from './figures.js';

/** Parse the provider's answer strictly: a JSON object with a draft, a reason and a list of limits. Anything else is refused. */
export function parseDraft(text) {
  let obj;
  try { obj = JSON.parse(String(text).trim()); } catch { throw new AgentError('AI_BAD_OUTPUT', 502); }
  if (!obj || typeof obj !== 'object' || typeof obj.draft !== 'string' || typeof obj.reason !== 'string' || !Array.isArray(obj.limits)) throw new AgentError('AI_BAD_OUTPUT', 502);
  if (obj.draft.length > MAX_DRAFT_CHARS || obj.reason.length > MAX_REASON_CHARS || obj.limits.length > MAX_LIMITS || obj.limits.some((l) => typeof l !== 'string' || l.length > 300)) throw new AgentError('AI_BAD_OUTPUT', 502);
  return { draft: obj.draft, reason: obj.reason, limits: obj.limits };
}

// An agent with a web search tool answers in free text around its JSON (no provider-side schema with search citations): the object is
// taken from the first brace to the last, then checked by parseDraft. A source it names is kept ONLY if the search tool returned that
// exact address; anything else is dropped and counted, never shown as a source.
export const MAX_WEB_SOURCES = 12;
export function parseSearchDraft(text, searchResults, consultedAt, segments = null) {
  const t = String(text ?? ''); const a = t.indexOf('{'); const b = t.lastIndexOf('}');
  if (a < 0 || b <= a) throw new AgentError('AI_BAD_OUTPUT', 502);
  const json = t.slice(a, b + 1); const out = parseDraft(json);
  const named = JSON.parse(json).sources;
  const found = new Map((Array.isArray(searchResults) ? searchResults : []).filter((r) => /^https:\/\/\S+$/.test(r?.url ?? '')).map((r) => [r.url, r]));
  const citedByProvider = (Array.isArray(segments) ? segments : []).flatMap((s) => (s.citations ?? []).map((c) => c.url)).filter((u) => typeof u === 'string');
  const wanted = [...new Set([...(Array.isArray(named) ? named : []).filter((u) => typeof u === 'string'), ...citedByProvider.filter((u) => found.has(u))])];
  const webSources = wanted.filter((u) => found.has(u)).slice(0, MAX_WEB_SOURCES).map((u) => ({ url: u, title: String(found.get(u).title ?? '').slice(0, 200), publisher: new URL(u).hostname, pageAge: found.get(u).pageAge ?? null, consultedAt }));
  const placed = placeReferences({ fullText: t, jsonAt: a, json, blocks: segments, refs: webSources });
  return { ...out, webSources, rejectedSources: wanted.filter((u) => !found.has(u)).length, markedDraft: placed.draft, refDiag: placed.diag };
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
  const record = (scope, e) => { try { budget?.record?.(scope, { at: now().toISOString(), agent: e.agent, model: e.model ?? null, tier: e.tier ?? null, outcome: e.outcome, costEur: e.costEur ?? null, durationMs: e.durationMs ?? null, sources: Object.fromEntries((e.sources ?? []).map((s) => [s.key, s.status])), missionId: e.missionId ?? null, ...(e.unverifiedFigures ? { unverifiedFigures: e.unverifiedFigures } : {}), ...(e.citations ? { citations: e.citations } : {}) }); } catch { /* journal only */ } };

  const describe = (a) => ({ id: a.id, sources: a.sources.map((k) => ({ key: k, available: k === 'nordla' ? true : typeof getters[k] === 'function', ...(k === 'nordla' ? { perPerson: true } : {}) })), period: a.period, confirmations: a.confirmations });
  /**
   * Whether an agent with an external tool can REALLY run now: provider and key for its model, a declared price for that model and for the
   * searches, and a monthly budget that still holds the worst-case reservation of one run. Names of settings and amounts only, never a
   * secret. Nothing is sent.
   */
  function readinessOf(agent, scope) {
    const missing = []; let model = null; let worstCaseEur = null; let atLeast = false; let remainingEur = null;
    if (!provider) missing.push({ code: 'PROVIDER' });
    else {
      const choice = typeof provider.modelFor === 'function' ? provider.modelFor(agent.id, agent.tier ?? 'standard') : { provider: provider.name, model: provider.model ?? null };
      model = choice.model;
      if (typeof provider.supports === 'function' && !provider.supports({ providerName: choice.provider, webSearch: Boolean(agent.webSearch) })) missing.push({ code: 'PROVIDER_SEARCH', settings: [`GROWTH_AI_MODEL_${agent.id.toUpperCase()}`] });
    }
    const state = budget ? budget.status(scope) : null;
    if (!state || state.state === 'NOT_CONFIGURED') missing.push({ code: 'BUDGET_NOT_CONFIGURED', settings: state?.missing ?? ['GROWTH_AI_MONTHLY_BUDGET_EUR'] });
    const searches = agent.webSearch?.maxUses ?? 0;
    if (budget && typeof budget.quote === 'function' && model) {
      const inputBytes = Buffer.byteLength(agent.system, 'utf8') + Math.ceil(MAX_CONTEXT_CHARS * 1.2) + SCHEMA_BYTES; // the largest request this agent can send
      const size = { inputBytes, maxOutputTokens: MAX_OUTPUT_TOKENS * (searches ? 1 + MAX_SEARCH_CONTINUATIONS : 1), searches };
      const q = budget.quote({ ...size, model });
      if (q.missing.includes('MODEL_PRICE')) missing.push({ code: 'MODEL_PRICE', settings: [`GROWTH_AI_MODEL_${agent.id.toUpperCase()}`, 'GROWTH_AI_PRICES_EUR_PER_MTOK'], model });
      if (q.missing.includes('SEARCH_PRICE')) missing.push({ code: 'SEARCH_PRICE', settings: ['GROWTH_AI_SEARCH_PRICE_EUR_PER_1000'] });
      worstCaseEur = q.worstEur;
      if (worstCaseEur === null && typeof budget.floor === 'function') { worstCaseEur = budget.floor(size); atLeast = worstCaseEur !== null; } // a price is missing: the budget is still checked against the least any declared model needs
    }
    if (state && state.state !== 'NOT_CONFIGURED') {
      remainingEur = state.remainingEur;
      if (state.state === 'EXHAUSTED' || (worstCaseEur !== null && remainingEur < worstCaseEur)) missing.push({ code: 'BUDGET_INSUFFICIENT', settings: ['GROWTH_AI_MONTHLY_BUDGET_EUR'] });
    }
    return { ready: missing.length === 0, missing, model, worstCaseEur, worstCaseIsMinimum: atLeast, remainingEur };
  }

  function status(scope = 'anonymous') {
    return {
      configured: Boolean(provider),
      budget: budget ? budget.status(scope) : { state: 'NOT_ENFORCED' },
      recentRuns: typeof budget?.journal === 'function' ? budget.journal(scope, 20) : [], // metadata only (agent, model, outcome, cost), newest first
      provider: provider ? provider.name : null,
      model: provider ? provider.model ?? null : null, // the model name only; no key
      dailyLimit,
      agents: AGENTS.map(describe),
      ecommerceAgents: ECOMMERCE_AGENTS.map((a) => ({ ...describe(a), webSearch: { maxUses: a.webSearch.maxUses }, readiness: readinessOf(a, scope) })), // the E-commerce module's own list: the Growth screens keep their eight
    };
  }

  async function run({ sourceOverrides = null, agentId, question = '', scope = 'anonymous', focus = null, goal = null, nordla = null, tier = null, mission = null }) { // mission: ONE mission of this merchant, found and summarised by the server (missionFocus), or null // tier: 'deep' for a complex mission, else the agent's own // nordla: the Core's commercial context VERIFIED for the person (N1), or null // focus: a priority the server has verified (A5), or null; goal: the weekly target or null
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
      else if (typeof (sourceOverrides?.[key] ?? getters[key]) === 'function') { try { payload = await (sourceOverrides?.[key] ?? getters[key])(); st = sourceStatusOf(payload); } catch { payload = null; st = 'unavailable'; } }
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
    const timeout = new Promise((_, rej) => { timer = setTimeout(() => { rej(new AgentError('AI_TIMEOUT', 504)); ac.abort(); }, timeoutMs ?? agent.timeoutMs ?? (agent.id === 'strategist' ? STRATEGIST_TIMEOUT_MS : DEFAULT_TIMEOUT_MS)); });
    const search = agent.webSearch ?? null; const turns = search ? 1 + MAX_SEARCH_CONTINUATIONS : 1; // a continued search turn may write up to the cap twice
    try {
      ticket = budget ? budget.reserve(scope, { inputBytes: Buffer.byteLength(agent.system, 'utf8') + Buffer.byteLength(user, 'utf8') + SCHEMA_BYTES, maxOutputTokens: MAX_OUTPUT_TOKENS * turns, model: choice.model, ...(search ? { searches: search.maxUses } : {}) }) : null; // refused here: nothing is sent
      const answer = await Promise.race([provider.complete({ system: agent.system, user, maxTokens: MAX_OUTPUT_TOKENS, signal: ac.signal, model: choice.model, providerName: choice.provider, effort: choice.effort, ...(search ? { schema: null, webSearch: search } : { schema: DRAFT_SCHEMA }) }), timeout]);
      const text = typeof answer === 'string' ? answer : String(answer?.text ?? '');
      const costEur = budget ? budget.settle(ticket, typeof answer === 'object' ? answer?.usage ?? null : null) : null; ticket = null;
      const out = search ? parseSearchDraft(text, answer?.searchResults, now().toISOString(), answer?.segments) : parseDraft(text);
      // a search agent's text: cite markup removed (never rendered), nothing-was-spent claims neutralised, the real cost stated apart
      const usageReported = Boolean(answer && typeof answer === 'object' && Number.isInteger(answer.usage?.input_tokens) && Number.isInteger(answer.usage?.output_tokens));
      let searchLimits = []; let costLine = null; let citationDiag = null; let figuresToCheck = 0;
      if (search) {
        let droppedCites = 0; let spendClaims = 0;
        const clean = (s, keepRefs = false) => { const a = stripCiteMarkup(s, { keepRefs }); droppedCites += a.spans; const b = neutralizeSpendClaims(a.text); spendClaims += b.hits; return b.text; };
        out.reason = clean(out.reason); out.limits = out.limits.map((l) => clean(l)).filter(Boolean);
        const withRefs = out.markedDraft && !/[\u27E6\u27E7]/.test(out.draft) ? out.markedDraft : null; // the model's own markers would be confused with ours: no placement then
        out.draft = clean(withRefs ?? out.draft, Boolean(withRefs));
        citationDiag = { ...out.refDiag, citeTagsDropped: droppedCites, referencesInDraft: (out.draft.match(/\u27E6\d{1,2}\u27E7/g) ?? []).length };
        // the model wrote cite markup the provider did not back with a structured citation: removed, and said once
        if (droppedCites > citationDiag.referencesInDraft) searchLimits.push(`${droppedCites - citationDiag.referencesInDraft} renvoi(s) du modèle vers ses sources n’ont pas pu être rattachés avec certitude et ont été retirés : s’appuyer sur la liste des sources.`);
        const guard = googleFreeListingsGuard(out.draft, out.reason, ...out.limits); if (guard) searchLimits.push(guard);
        costLine = costNote({ costEur: usageReported ? costEur : null, costReported: usageReported, budgetChargeEur: !usageReported && costEur !== null ? costEur : null });
      }
      // the model's answer: a draft that contains a high-confidence personal format is NOT kept (kinds only, no value)
      const leaks = detectPersonalData([out.draft, out.reason, ...out.limits].join('\n'));
      if (leaks.length) throw new AgentError('AI_OUTPUT_BLOCKED', 422, leaks);
      // the Stratège's text is read by a merchant (merchant-wording.js): internal names are reworded, the server's own lines are plain French
      const plain = agent.id === 'strategist';
      if (plain) { out.draft = merchantWording(out.draft); out.reason = merchantWording(out.reason); out.limits = out.limits.map(merchantWording); }
      const cited = search ? (Array.isArray(answer?.segments) ? answer.segments : []).flatMap((s) => (s.citations ?? []).map((c) => c.cited_text)) : [];
      // a figure of a search agent may come from a page it read (never transmitted to Nordla): its absence cannot be demonstrated. It is marked "(à vérifier)"
      // in the text (this says "not found in the data sent", not "false") and a reserve is said; no list of "absent" figures is given
      let unverified = [];
      if (search) {
        const d = markUnverified(out.draft, user, cited); const r = markUnverified(out.reason, user, cited);
        out.draft = d.text; out.reason = r.text; figuresToCheck = d.count + r.count;
        if (figuresToCheck) searchLimits.push((d.marked + r.marked) ? 'Les chiffres suivis de « (à vérifier) » ne figurent ni dans les données transmises par Nordla ni dans les extraits cités par le fournisseur : ils peuvent venir des pages consultées ou d’un calcul. À vérifier avec les sources avant usage.' : 'Plusieurs chiffres du brouillon ne figurent ni dans les données transmises par Nordla ni dans les extraits cités par le fournisseur : ils peuvent venir des pages consultées ou d’un calcul. À vérifier avec les sources avant usage.');
      } else unverified = unverifiedFigures([out.draft, out.reason].join('\n'), user, cited);
      log(`growth agent ${agent.id} ok ${Date.now() - started}ms`);
      record(scope, { agent: agent.id, model: choice.model, tier: runTier, outcome: 'OK', costEur, durationMs: Date.now() - started, sources, missionId: mission?.id ?? null, unverifiedFigures: unverified.length, ...(citationDiag ? { citations: { ...citationDiag, figuresToCheck } } : {}) }); // counts only: never the answer, a question or a source text
      return {
        agent: agent.id, generatedAt: now().toISOString(), period: agent.period,
        sources, truncated,
        limits: [...searchLimits, ...(search && !out.webSources.length ? ['aucune source externe vérifiée : à traiter comme données manquantes'] : []), ...(search && out.rejectedSources ? [`${out.rejectedSources} adresse(s) écartée(s) : absente(s) des résultats de recherche`] : []), ...out.limits, ...(goalSaid ? ["objectif hebdomadaire indisponible : aucun écart ne peut être calculé"] : []), ...(goalNote ? [plain ? compareLimit(goalNote) : 'comparaison objectif / ventes indisponible : ' + goalNote] : []), ...sources.filter((s) => s.status !== 'available').map((s) => (plain ? sourceLimit(s.key, s.status) : `source ${s.key}: ${s.status === 'not_connected' ? 'non connectée' : 'indisponible'}`)), ...(unverified.length ? [`chiffres à vérifier, absents des données transmises : ${unverified.join(' ; ')}`] : [])],
        reason: out.reason, draft: out.draft, ...(search ? { webSources: out.webSources, webSearches: answer?.usage?.web_search_requests ?? null, costNote: costLine, costReported: usageReported, citationDiagnostics: citationDiag } : {}),
        requiresHumanConfirmation: true, confirmations: agent.confirmations,
        model: choice.model, tier: runTier, ...(usedFinance ? { confidentiality: FINANCE_CONFIDENTIALITY } : {}),
        ...(costEur !== null && (!search || usageReported) ? { costEur } : {}), ...(search && !usageReported && costEur !== null ? { budgetChargeEur: costEur } : {}), unverifiedFigures: unverified, ...(mission ? { missionRef: { id: mission.id } } : {}),
      };
    } catch (e) {
      const fail = (code, costEur = null) => record(scope, { agent: agent.id, model: choice.model, tier: runTier, outcome: code, costEur, durationMs: Date.now() - started, sources, missionId: mission?.id ?? null });
      if (e instanceof BudgetError) { fail(e.code, 0); throw new AgentError(e.code, e.status); } // refused before sending: nothing reserved remains
      if (e?.code === 'AI_NOT_CONFIGURED') { if (ticket) { budget.release(ticket); ticket = null; } fail('AI_NOT_CONFIGURED', 0); throw new AgentError('AI_NOT_CONFIGURED', 503); } // the chosen provider has no adapter or key: nothing was sent
      // a search run that failed AFTER a billed request carries the reported usage: counted as billed, never released
      if (ticket && e?.usage && !(e instanceof AgentError)) { const billed = budget.settle(ticket, e.usage); ticket = null; const code = e.code === 'AI_BAD_OUTPUT' ? 'AI_BAD_OUTPUT' : 'AI_PROVIDER_ERROR'; fail(code, billed); throw new AgentError(code, 502); }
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
