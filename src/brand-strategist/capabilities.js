// Brand & Marketing strategist: three capabilities (contracts only, version 1).
//   - OPPORTUNITY_RADAR   : public signals and documented cases, with dates, countries and sources
//   - CUSTOMER_LISTENING  : merchant-supplied customer feedback, aggregated, no personal data
//   - EXPERIMENT_PLANNER  : a test to prepare before any execution; human validation always required
// Pure validators. No route, no connector, no network. Connectors that are not connected are declared, never simulated.
// These checks are CONTRACT checks. They are not a server-side access control.

import { validateCaseSource, selectionBiasRisk, SELECTION_SOURCES, MARKETING_STATUS_CLOSED } from './contract.js';

export const CAPABILITIES = Object.freeze(['OPPORTUNITY_RADAR', 'CUSTOMER_LISTENING', 'EXPERIMENT_PLANNER']);
export const CONNECTOR_STATUS = Object.freeze({ CONNECTED: 'CONNECTED', NOT_CONNECTED: 'NOT_CONNECTED' });
export const SIGNAL_KINDS = Object.freeze(['DOCUMENTED_CASE', 'PUBLIC_DATA', 'SOCIAL_TREND', 'PRESS']);
export const EVIDENCE_LEVELS = Object.freeze(['VERIFIED', 'REPORTED', 'HYPOTHESIS']);
// What a number measures. Only MEASURED_COMMERCIAL can support a commercial claim, and only when someone verifiable measured it.
export const METRIC_CLASSES = Object.freeze(['VISIBILITY', 'ENGAGEMENT', 'REPORTED_RESULT', 'MEASURED_COMMERCIAL']);
export const MEASURED_BY = Object.freeze(['MERCHANT_DATA', 'INDEPENDENT_AUDIT']);
// Where a signal came from. WEB_SEARCH is only possible once a Web connector is actually connected.
export const SIGNAL_ORIGINS = Object.freeze(['CASE_LIBRARY', 'FIXTURE', 'MERCHANT_PROVIDED', 'WEB_SEARCH']);
export const SELECTION_RULE = 'counter-examples required when every cited case is an award winner or advertiser-chosen';
export const TRANSFER_CLASSES = Object.freeze(['TRANSFERABLE', 'ADAPT_FOR_EU_SME', 'NOT_RELEVANT_EU_LAUNCH']);
export const EU_OR_BE_COUNTRIES = Object.freeze(['Belgique', 'France', 'Pays-Bas', 'Luxembourg', 'Allemagne', 'Europe']);
export const FORBIDDEN_ACTIONS = Object.freeze(['PUBLISH', 'SPEND', 'CONTACT_CUSTOMERS', 'LAUNCH', 'SEND_MESSAGE']);
export const ALLOWED_ACTIONS = Object.freeze(['PREPARE_DRAFT', 'REQUEST_HUMAN_VALIDATION']);
export const MAX_SOURCE_AGE_MONTHS = 24;
export const MIN_CUSTOMER_SAMPLE = 30; // working threshold for the contract, not a statistical proof
export const HUMAN_APPROVERS = Object.freeze(['OWNER', 'ADMIN']);

const nonEmpty = (s) => typeof s === 'string' && s.trim().length > 0;
const ok = (errors) => ({ ok: errors.length === 0, errors });

/** Months between an ISO date and a reference date. */
export function monthsBetween(isoDate, nowIso) {
  const a = new Date(isoDate); const b = new Date(nowIso);
  return (b.getFullYear() - a.getFullYear()) * 12 + (b.getMonth() - a.getMonth());
}

/** Stale = older than the maximum age, or explicitly flagged by its connector. */
export function isStale(source, nowIso) {
  return source?.status === 'STALE' || (source?.date && monthsBetween(source.date, nowIso) > MAX_SOURCE_AGE_MONTHS);
}

/**
 * Personal data scan on any free text. Detects e-mail addresses, Belgian/French phone numbers and IBANs.
 * Names cannot be detected by pattern: the merchant must anonymise them before sending.
 */
export function findPersonalData(text) {
  const s = String(text ?? '');
  const hits = [];
  if (/[\w.+-]+@[\w-]+\.[\w.]+/.test(s)) hits.push('e-mail');
  // International (+32/+33) or national (0X XX XX XX XX) phone shapes; a bare IBAN group such as "0754 7034" does not match.
  if (/(\+3[23])[\s.-]?\d[\d\s.-]{6,}|\b0[1-9]\d{1,2}[\s.-]?\d{2}[\s.-]?\d{2}[\s.-]?\d{2}\b/.test(s)) hits.push('téléphone');
  if (/\bBE\d{2}(\s?\d{4}){3}\b/.test(s)) hits.push('IBAN'); // Belgian IBAN: BE + 14 digits, in groups of four
  return hits;
}

/** Connector declaration: any requested source that is not connected must be declared unavailable, and no item may cite it. */
export function validateConnectorUse(out, connectors = {}) {
  const e = [];
  const requested = Array.isArray(out.requested_sources) ? out.requested_sources : [];
  const missing = requested.filter((c) => connectors[c] !== CONNECTOR_STATUS.CONNECTED);
  if (missing.length && !(Array.isArray(out.unavailable_sources) && missing.every((m) => out.unavailable_sources.includes(m)))) {
    e.push(`connector not connected (${missing.join(', ')}): must be declared in unavailable_sources, not simulated`);
  }
  const citesMissing = (out.items ?? []).some((it) => connectors[it.connector] !== CONNECTOR_STATUS.CONNECTED);
  if (citesMissing) e.push('an item cites a connector that is not connected');
  return ok(e);
}

// ---------------------------------------------------------------- 1. Opportunity radar

/** Input: { merchant_ref, market, requested_sources[], now } */
export function validateRadarInput(input, context = {}) {
  const e = [];
  if (!input || typeof input !== 'object') return ok(['input: missing']);
  if (!nonEmpty(input.merchant_ref)) e.push('input.merchant_ref: required');
  if (context.merchantRef && input.merchant_ref !== context.merchantRef) e.push('input.merchant_ref: another merchant, refused');
  if (!nonEmpty(input.market)) e.push('input.market: required (a country)');
  if (!nonEmpty(input.now)) e.push('input.now: ISO date required to judge freshness');
  return ok(e);
}

/**
 * Output: { merchant_ref, now, signals: [{ observed, country, date, sector, source, kind, evidence_level, transfer_class, relevance, hypothesis }], unavailable_sources[] }
 */
export function validateRadarOutput(out, context = {}) {
  const e = [];
  if (!out || typeof out !== 'object') return ok(['output: missing']);
  if (context.merchantRef && out.merchant_ref !== context.merchantRef) e.push('output: another merchant, refused');
  // Web search is only real when its connector is connected. Until then the output must say so, and no signal may claim a web origin.
  const webStatus = context.connectors?.web_search ?? CONNECTOR_STATUS.NOT_CONNECTED;
  if (out.web_search_status !== webStatus) e.push(`output.web_search_status must state the real connector status (${webStatus})`);
  if (webStatus !== CONNECTOR_STATUS.CONNECTED && (out.signals ?? []).some((s) => s.origin === 'WEB_SEARCH')) e.push('web search origin without a connected Web connector: refused (no live search is simulated)');
  if (selectionBiasRisk(out.signals ?? []) && !(Array.isArray(out.counter_examples) && out.counter_examples.length > 0)) e.push(`selection bias: ${SELECTION_RULE}`);
  for (const ce of out.counter_examples ?? []) {
    const cv = validateCaseSource(ce.source);
    if (!cv.ok) e.push(...cv.errors.map((x) => `counter_example.${x}`));
    if (!nonEmpty(ce.outcome)) e.push('counter_example.outcome: a failure or neutral result is required');
  }
  for (const s of out.signals ?? []) {
    const label = s.observed ? `"${String(s.observed).slice(0, 40)}"` : 'signal';
    if (!SIGNAL_ORIGINS.includes(s.origin)) e.push(`${label}: origin one of ${SIGNAL_ORIGINS.join(', ')}`);
    if (!METRIC_CLASSES.includes(s.metric_class)) e.push(`${label}: metric_class one of ${METRIC_CLASSES.join(', ')} (visibility, engagement, reported result or measured commercial result)`);
    if (s.metric_class === 'MEASURED_COMMERCIAL' && !MEASURED_BY.includes(s.measured_by)) e.push(`${label}: a measured commercial result needs measured_by (${MEASURED_BY.join(' or ')}); otherwise it is unverifiable`);
    if (s.metric_class === 'MEASURED_COMMERCIAL' && s.evidence_level !== 'VERIFIED') e.push(`${label}: a measured commercial result must be VERIFIED`);
    if ((s.metric_class === 'VISIBILITY' || s.metric_class === 'ENGAGEMENT') && s.commercial_claim === true) e.push(`${label}: views or engagement are not a commercial result`);
    if (s.metric_class === 'REPORTED_RESULT' && s.commercial_claim === true && s.evidence_level === 'VERIFIED') e.push(`${label}: a reported result is not a verified commercial result`);
    if (!nonEmpty(s.observed)) e.push(`${label}: what was observed is required`);
    if (!SIGNAL_KINDS.includes(s.kind)) e.push(`${label}: kind must be one of ${SIGNAL_KINDS.join(', ')}`);
    if (!nonEmpty(s.country)) e.push(`${label}: country required (never a continent)`);
    const src = validateCaseSource(s.source);
    if (!src.ok) e.push(...src.errors.map((x) => `${label}: ${x}`));
    if (src.ok && isStale(s.source, out.now ?? context.now ?? new Date().toISOString())) {
      if (s.evidence_level !== 'HYPOTHESIS') e.push(`${label}: stale source (older than ${MAX_SOURCE_AGE_MONTHS} months) can only be a HYPOTHESIS`);
    }
    if (!EVIDENCE_LEVELS.includes(s.evidence_level)) e.push(`${label}: evidence_level one of ${EVIDENCE_LEVELS.join(', ')}`);
    if (s.kind === 'SOCIAL_TREND' && s.evidence_level !== 'HYPOTHESIS') e.push(`${label}: a social trend (views, likes) is not verified opportunity evidence; it stays a HYPOTHESIS`);
    if (s.commercial_claim === true && (s.kind === 'SOCIAL_TREND' || s.evidence_level !== 'VERIFIED')) e.push(`${label}: a commercial opportunity needs a verified commercial source`);
    if (!TRANSFER_CLASSES.includes(s.transfer_class)) e.push(`${label}: transfer_class required`);
    if (!EU_OR_BE_COUNTRIES.includes(s.country) && s.transfer_class === 'TRANSFERABLE') e.push(`${label}: a non-European case cannot be TRANSFERABLE as is; adapt or exclude it`);
    if (!nonEmpty(s.relevance)) e.push(`${label}: why it may matter to this merchant is required`);
    if (!SELECTION_SOURCES.includes(s.selection_source)) e.push(`${label}: selection_source required (${SELECTION_SOURCES.join(', ')})`);
  }
  e.push(...validateConnectorUse(out, context.connectors).errors);
  return ok(e);
}

// ---------------------------------------------------------------- 2. Customer listening

/** Input: { merchant_ref, source_kind: 'MERCHANT_PROVIDED' | 'AUTHORIZED_SOURCE', authorization, reviews[{ text, date, merchant_ref }] } */
export function validateListeningInput(input, context = {}) {
  const e = [];
  if (!input || typeof input !== 'object') return ok(['input: missing']);
  if (!nonEmpty(input.merchant_ref)) e.push('input.merchant_ref: required');
  if (context.merchantRef && input.merchant_ref !== context.merchantRef) e.push('input.merchant_ref: another merchant, refused');
  if (!['MERCHANT_PROVIDED', 'AUTHORIZED_SOURCE'].includes(input.source_kind)) e.push('input.source_kind: MERCHANT_PROVIDED or AUTHORIZED_SOURCE only; no private source is scanned');
  if (input.source_kind === 'AUTHORIZED_SOURCE' && !nonEmpty(input.authorization)) e.push('input.authorization: an explicit authorization is required for an authorized source');
  if (!Array.isArray(input.reviews)) e.push('input.reviews: array required');
  if (input.compare_with !== undefined || input.other_merchants !== undefined) e.push('input: comparison with other merchants is refused; no data crosses merchants');
  input.reviews?.forEach((r, i) => {
    if (r.merchant_ref && r.merchant_ref !== input.merchant_ref) e.push(`reviews[${i}]: another merchant, refused`);
    if (r.customer_identifier !== undefined) e.push(`reviews[${i}]: customer identifiers are refused; send the text only`);
    const pd = findPersonalData(r.text);
    if (pd.length) e.push(`reviews[${i}]: personal data detected (${pd.join(', ')}); anonymise before sending`);
  });
  return ok(e);
}

/**
 * Output: { merchant_ref, sample: { count, period_from, period_to }, themes: [{ theme, quotes_observed[], interpretation, hypothesis, generalized }], limits[] }
 */
export function validateListeningOutput(out, context = {}) {
  const e = [];
  if (!out || typeof out !== 'object') return ok(['output: missing']);
  if (context.merchantRef && out.merchant_ref !== context.merchantRef) e.push('output: another merchant, refused');
  const n = out.sample?.count;
  if (!Number.isInteger(n) || n < 0) e.push('sample.count: integer required (the number of reviews analysed)');
  if (!nonEmpty(out.sample?.period_from) || !nonEmpty(out.sample?.period_to)) e.push('sample: analysed period required, or explicitly unknown');
  if (!Array.isArray(out.limits) || out.limits.length === 0) e.push('limits: at least one limit required');
  const small = Number.isInteger(n) && n < MIN_CUSTOMER_SAMPLE;
  for (const t of out.themes ?? []) {
    if (!nonEmpty(t.theme)) e.push('theme: label required');
    const pd = (t.quotes_observed ?? []).flatMap((q) => findPersonalData(q));
    if (pd.length) e.push(`theme "${t.theme}": personal data in quotes (${pd.join(', ')}); aggregate or anonymise`);
    if (small && t.generalized === true) e.push(`theme "${t.theme}": sample of ${n} is too small to generalise; keep it a hypothesis`);
    if (!nonEmpty(t.interpretation) && t.hypothesis !== true) e.push(`theme "${t.theme}": interpretation or hypothesis flag required`);
  }
  if (out.compares_merchants === true) e.push('output: comparison between merchants is refused');
  if (out.anonymised !== true) e.push('output.anonymised: must be true (aggregated, no identifying personal data kept)');
  if (!nonEmpty(out.representativeness_limit)) e.push('output.representativeness_limit: required (who is and is not represented)');
  if (small && !(out.limits ?? []).some((l) => /petit|small|échantillon/i.test(String(l)))) e.push('small sample: the limit must say so');
  return ok(e);
}

// ---------------------------------------------------------------- 3. Experiment planner

/**
 * Plan: { merchant_ref, objective, hypothesis, audience, channel, baseline: {status, period, value, source},
 *         primary_indicator, brand_indicators[], duration_days?, duration_justification?, budget: {status, amount?, currency?, source?},
 *         resources[], risks[], stop_criterion, decision_rule, status: 'READY' | 'BLOCKED_NEEDS_BASELINE' | 'DRAFT',
 *         design: { control_group: boolean }, result?: { observed, causal_claim, causal_status? },
 *         actions[{ kind }], human_validation: { required, approver_role } }
 */
export function validateExperimentPlan(plan, context = {}) {
  const e = [];
  if (!plan || typeof plan !== 'object') return ok(['plan: missing']);
  if (context.merchantRef && plan.merchant_ref !== context.merchantRef) e.push('plan: another merchant, refused');
  for (const k of ['objective', 'hypothesis', 'audience', 'channel', 'strategy', 'message_tested', 'primary_indicator', 'what_test_can_conclude', 'continue_criterion', 'stop_criterion', 'decision_rule', 'decision_after']) if (!nonEmpty(plan[k])) e.push(`plan.${k}: required`);
  if (!Array.isArray(plan.brand_indicators)) e.push('plan.brand_indicators: array required (may be empty)');
  if (!Array.isArray(plan.risks) || plan.risks.length === 0) e.push('plan.risks: at least one risk required');
  if (context.availableChannels && nonEmpty(plan.channel) && !context.availableChannels.includes(plan.channel)) e.push(`plan.channel "${plan.channel}": not available to this merchant`);
  // Baseline: a test without a starting reference cannot conclude.
  const b = plan.baseline;
  const baselineOk = b && b.status === 'PROVIDED' && nonEmpty(b.period) && nonEmpty(b.value) && nonEmpty(b.source);
  if (!baselineOk && plan.status !== 'BLOCKED_NEEDS_BASELINE') e.push('plan.baseline: missing; status must be BLOCKED_NEEDS_BASELINE until the merchant provides a starting reference');
  // Duration only when justified.
  if (plan.duration_days !== undefined && !nonEmpty(plan.duration_justification)) e.push('plan.duration_days: a duration needs a justification');
  // Budget: never invented.
  const bud = plan.budget;
  if (!bud || !['UNKNOWN', 'PROVIDED'].includes(bud.status)) e.push('plan.budget.status: UNKNOWN or PROVIDED');
  if (bud?.status === 'PROVIDED' && (typeof bud.amount !== 'number' || !nonEmpty(bud.source))) e.push('plan.budget: a provided amount needs its merchant source; amounts are not invented');
  if (bud?.status === 'UNKNOWN' && !(plan.missing_inputs ?? []).includes('budget')) e.push('plan.missing_inputs: list "budget" while the budget is unknown');
  // Actions: preparation only, never execution.
  for (const a of plan.actions ?? []) {
    if (FORBIDDEN_ACTIONS.includes(a.kind)) e.push(`action "${a.kind}": automatic publication, spend or customer contact is refused`);
    else if (!ALLOWED_ACTIONS.includes(a.kind)) e.push(`action "${a.kind}": not allowed`);
  }
  if (!plan.human_validation || plan.human_validation.required !== true || !HUMAN_APPROVERS.includes(plan.human_validation.approver_role)) e.push('plan.human_validation: required, by OWNER or ADMIN');
  // Causality: only a controlled design can say the campaign caused the result.
  if (plan.result?.causal_claim === true && plan.design?.control_group !== true) e.push('causal claim not demonstrated: the design has no control group');
  if (plan.result && !nonEmpty(plan.result.observed) && plan.result.causal_claim === true) e.push('plan.result: an observed result is required before any causal statement');
  e.push(...validateConnectorUse({ requested_sources: plan.requested_sources ?? [], unavailable_sources: plan.unavailable_sources ?? [], items: [] }, context.connectors).errors);
  return ok(e);
}

/**
 * All three capabilities feed or prepare Marketing, so they stay closed while Marketing is closed (for every role).
 * This is a contract rule. The real control is the server-side module door (decideModuleOpen), which must refuse first.
 */
export function capabilityAccess({ capability, role, marketingStatus }) {
  if (!CAPABILITIES.includes(capability)) return { allowed: false, code: 'UNKNOWN_CAPABILITY' };
  if (marketingStatus !== 'AVAILABLE') return { allowed: false, code: 'NON_DISPONIBLE', role: role ?? null };
  return { allowed: ['OWNER', 'ADMIN', 'COLLABORATOR'].includes(role), code: null, role: role ?? null };
}

export const CAPABILITY_MARKETING_CLOSED = MARKETING_STATUS_CLOSED;
