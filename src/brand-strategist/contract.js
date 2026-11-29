// Brand & Marketing strategist: input/output contract (version 1). Pure validators, no I/O, no provider.

export const CASE_PROOF_TYPES = Object.freeze(['INDEPENDENT_STUDY', 'AWARD_ENTRY_WITH_DATA', 'REPORTED_BY_ADVERTISER', 'REPORTED_BY_AGENCY', 'THIRD_PARTY_SUMMARY', 'NO_RESULT_PUBLISHED']);
export const REPORTER_KINDS = Object.freeze(['ADVERTISER', 'AGENCY', 'JURY', 'INDEPENDENT', 'THIRD_PARTY', 'UNKNOWN']);
export const METRIC_KINDS = Object.freeze(['COMMERCIAL', 'BRAND', 'ENGAGEMENT', 'CREATIVE_AWARD']);
export const TRANSFER_CLASSES = Object.freeze(['TRANSFERABLE', 'ADAPT_FOR_EU_SME', 'NOT_RELEVANT_EU_LAUNCH']);
export const RECOMMENDATION_STATUSES = Object.freeze(['HYPOTHESIS', 'PROPOSAL', 'VALIDATED_BY_HUMAN']);
export const CONFIDENCE_LEVELS = Object.freeze(['LOW', 'MEDIUM', 'HIGH']);
export const CONTINENT_ONLY_MARKETS = Object.freeze(['asie', 'asia', 'europe', 'europa', 'états-unis', 'etats-unis', 'usa', 'us', 'amérique', 'america']);
export const MARKETING_STATUS_CLOSED = 'PLANNED';
export const REQUEST_TYPES = Object.freeze(['STRATEGY', 'CASE_STUDY_ANALYSIS', 'COPY_CAMPAIGN']);
// Requests refused by design: copying an existing campaign. The strategist extracts a mechanism instead.
export const REFUSED_REQUEST_TYPES = Object.freeze(['COPY_CAMPAIGN']);
// How a case entered the sample. Award winners and advertiser-chosen cases are biased toward success.
export const SELECTION_SOURCES = Object.freeze(['AWARD_WINNER', 'ADVERTISER_CHOSEN', 'OPEN_SAMPLE', 'UNKNOWN']);
export const STRUCTURE_STEPS = Object.freeze(['objective', 'audience_occasion', 'need_insight_evidence', 'strategic_choice', 'brand_idea', 'channels', 'feasibility', 'measurement']);
export const ATTRIBUTION_LEVELS = Object.freeze(['NONE', 'CORRELATION', 'REPORTED', 'MODELLED', 'CONTROLLED_TEST']);
export const MAX_OPTIONS = 3;

const isIsoDate = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s));
const isHttpsUrl = (s) => typeof s === 'string' && /^https:\/\/[^\s]+$/.test(s);
const nonEmpty = (s) => typeof s === 'string' && s.trim().length > 0;
const ok = (errors) => ({ ok: errors.length === 0, errors });

/**
 * A public source attached to a case. Every field is required: a case without a complete source is unusable.
 * @param {object} s
 */
export function validateCaseSource(s) {
  const e = [];
  if (!s || typeof s !== 'object') return ok(['source: missing']);
  if (!isHttpsUrl(s.url)) e.push('source.url: must be an https link');
  if (!nonEmpty(s.title)) e.push('source.title: required');
  if (!nonEmpty(s.publisher)) e.push('source.publisher: required (agency, advertiser, jury, publisher...)');
  if (!isIsoDate(s.date)) e.push('source.date: ISO date YYYY-MM-DD required');
  if (!nonEmpty(s.country)) e.push('source.country: required (a country, never a continent)');
  if (!CASE_PROOF_TYPES.includes(s.proof_type)) e.push(`source.proof_type: one of ${CASE_PROOF_TYPES.join(', ')}`);
  if (!nonEmpty(s.consulted_at) || !isIsoDate(s.consulted_at)) e.push('source.consulted_at: ISO date required');
  return ok(e);
}

/**
 * One agency or advertiser case. Results must say what they measure and who reported them.
 * @param {object} c
 */
export function validateCaseStudy(c) {
  const e = [];
  if (!c || typeof c !== 'object') return ok(['case: missing']);
  for (const k of ['brand', 'agency', 'sector', 'problem', 'insight', 'strategic_choice', 'idea', 'audience']) if (!nonEmpty(c[k])) e.push(`case.${k}: required`);
  if (!nonEmpty(c.country)) e.push('case.country: required');
  if (!Number.isInteger(c.year) || c.year < 1990 || c.year > 2100) e.push('case.year: integer required');
  const src = validateCaseSource(c.source);
  e.push(...src.errors.map((x) => `case.${x}`));
  if (!Array.isArray(c.channels) || c.channels.length === 0) e.push('case.channels: at least one channel');
  if (!Array.isArray(c.results)) e.push('case.results: array required (may be empty, then say so)');
  for (const r of c.results ?? []) {
    if (!METRIC_KINDS.includes(r.metric_kind)) e.push(`case.result.metric_kind: one of ${METRIC_KINDS.join(', ')}`);
    if (!REPORTER_KINDS.includes(r.reported_by)) e.push(`case.result.reported_by: one of ${REPORTER_KINDS.join(', ')}`);
    if (!nonEmpty(r.metric)) e.push('case.result.metric: required');
    if (!nonEmpty(r.value)) e.push('case.result.value: required (quote the source value)');
    if (!nonEmpty(r.window)) e.push('case.result.window: time window required');
  }
  if (!TRANSFER_CLASSES.includes(c.transfer_class)) e.push(`case.transfer_class: one of ${TRANSFER_CLASSES.join(', ')}`);
  if (!Array.isArray(c.attribution_limits) || c.attribution_limits.length === 0) e.push('case.attribution_limits: at least one limit must be stated');
  if (!nonEmpty(c.mechanism)) e.push('case.mechanism: the strategic mechanism must be extracted');
  if (c.copied_text === true || c.copied_visual === true || c.copied_execution === true) e.push('case: copying text, visuals or execution is refused; keep the mechanism only');
  if (!SELECTION_SOURCES.includes(c.selection_source)) e.push(`case.selection_source: one of ${SELECTION_SOURCES.join(', ')}`);
  return ok(e);
}

/**
 * True when the cited cases come only from award winners or advertiser-chosen examples: their success is selected, not sampled.
 * Then counter-examples are required.
 */
export function selectionBiasRisk(cases) {
  return Array.isArray(cases) && cases.length > 0 && cases.every((c) => c.selection_source === 'AWARD_WINNER' || c.selection_source === 'ADVERTISER_CHOSEN');
}

/**
 * Full recommendation structure: objective -> audience/occasion -> insight and evidence -> strategic choice -> brand idea ->
 * channels -> feasibility -> measurement; 1 to 3 realistic options; attribution level; counter-examples when biased; before/after loop.
 * @param {object} r recommendation
 * @param {{ profileChannels?: string[] }} context
 */
export function validateRecommendationFull(r, context = {}) {
  const e = [];
  const s = r.structure;
  if (!s || typeof s !== 'object') return ['recommendation.structure: required (objective to measurement)'];
  for (const k of STRUCTURE_STEPS.filter((k) => k !== 'feasibility')) if (!nonEmpty(s[k])) e.push(`recommendation.structure.${k}: required`);
  const f = s.feasibility;
  if (!f || !['PROVIDED', 'MISSING'].includes(f.status)) e.push('recommendation.structure.feasibility.status: PROVIDED or MISSING');
  if (f?.status === 'MISSING') {
    if (!Array.isArray(f.missing) || f.missing.length === 0) e.push('feasibility: list the missing inputs (budget, margin, stock, production capacity, channels...)');
    if (r.status !== 'HYPOTHESIS') e.push('feasibility MISSING: the recommendation must be a HYPOTHESIS');
  }
  if (context.profileChannels && Array.isArray(r.channels_list)) {
    const unknown = r.channels_list.filter((c) => !context.profileChannels.includes(c));
    if (unknown.length) e.push(`unrealistic: channels not present in the merchant profile: ${unknown.join(', ')}`);
  }
  if (!Array.isArray(r.options) || r.options.length === 0 || r.options.length > MAX_OPTIONS) e.push(`options: between 1 and ${MAX_OPTIONS} realistic options`);
  else for (const o of r.options) for (const k of ['advantages', 'costs_effort', 'risks', 'success_conditions']) if (!Array.isArray(o[k]) || o[k].length === 0) e.push(`option.${k}: required`);
  if (!ATTRIBUTION_LEVELS.includes(r.attribution_confidence)) e.push(`attribution_confidence: one of ${ATTRIBUTION_LEVELS.join(', ')}`);
  if (r.causal_claim === true && r.attribution_confidence !== 'CONTROLLED_TEST') e.push('causal claim not demonstrated: only a controlled test (holdout) supports causality; a correlation or a reported result does not');
  if (selectionBiasRisk(r.cases) && !(Array.isArray(r.counter_examples) && r.counter_examples.length > 0)) e.push('selection bias: award or advertiser-chosen cases need at least one counter-example');
  for (const ce of r.counter_examples ?? []) {
    const v = validateCaseSource(ce.source);
    if (!v.ok) e.push(...v.errors.map((x) => `counter_example.${x}`));
    if (!nonEmpty(ce.outcome)) e.push('counter_example.outcome: required');
  }
  e.push(...validateMeasurementLoop(r.measurement_loop));
  return e;
}

/**
 * Before/after loop: a baseline and an indicator fixed BEFORE the campaign, then the observed result, external factors,
 * attribution confidence and the lesson. Nothing is causal without a controlled comparison.
 */
export function validateMeasurementLoop(m) {
  const e = [];
  if (!m || typeof m !== 'object') return ['measurement_loop: required'];
  if (!m.baseline || !nonEmpty(m.baseline.period) || !nonEmpty(m.baseline.value) || !nonEmpty(m.baseline.source)) e.push('measurement_loop.baseline: period, value and source required');
  if (m.indicator_defined_before !== true) e.push('measurement_loop.indicator: must be defined before the campaign');
  if (!nonEmpty(m.indicator)) e.push('measurement_loop.indicator: required');
  if (!Array.isArray(m.external_factors)) e.push('measurement_loop.external_factors: array required (may be empty)');
  if (m.observed !== undefined && m.observed !== null) {
    if (!nonEmpty(m.observed.value)) e.push('measurement_loop.observed.value: required when observed');
    if (!nonEmpty(m.lesson)) e.push('measurement_loop.lesson: required after an observation');
  }
  return e;
}

/**
 * Derived facts a caller can rely on: does the case contain commercial evidence, and is any result independent?
 * @param {object} c a valid case
 */
export function evidenceFlags(c) {
  const results = c.results ?? [];
  const commercial = results.filter((r) => r.metric_kind === 'COMMERCIAL');
  return {
    has_commercial_evidence: commercial.length > 0,
    engagement_or_award_only: results.length > 0 && results.every((r) => r.metric_kind === 'ENGAGEMENT' || r.metric_kind === 'CREATIVE_AWARD'),
    has_independent_commercial_result: commercial.some((r) => r.reported_by === 'INDEPENDENT' || r.reported_by === 'JURY'),
    no_result_published: results.length === 0,
  };
}

/**
 * Market must be a country (or a named local market). Continent-level labels are refused.
 * @param {string} market
 */
export function validateMarket(market) {
  if (!nonEmpty(market)) return ok(['market: required']);
  if (CONTINENT_ONLY_MARKETS.includes(market.trim().toLowerCase())) return ok([`market: "${market}" is a continent, give a country or a local market`]);
  return ok([]);
}

/**
 * Input the strategist receives. Requester role decides whether the Marketing module is in play at all.
 * @param {object} input
 * @param {{ role: string, marketingStatus: string }} context
 */
export function validateStrategyInput(input, context = {}) {
  const e = [];
  if (!input || typeof input !== 'object') return ok(['input: missing']);
  if (!nonEmpty(input.merchant_ref)) e.push('input.merchant_ref: required');
  if (!nonEmpty(input.market)) e.push('input.market: required');
  else e.push(...validateMarket(input.market).errors.map((x) => `input.${x}`));
  if (!input.brand_rules || typeof input.brand_rules !== 'object') e.push('input.brand_rules: required (use approved:false when none)');
  else if (typeof input.brand_rules.approved !== 'boolean') e.push('input.brand_rules.approved: boolean required');
  if (!input.business_profile || typeof input.business_profile !== 'object') e.push('input.business_profile: required');
  if (!Array.isArray(input.evidence)) e.push('input.evidence: array required (may be empty)');
  else input.evidence.forEach((ev, i) => {
    // Every piece of evidence the model may rely on must carry a complete public source, or be refused.
    const v = validateCaseSource(ev?.source);
    if (!v.ok) e.push(...v.errors.map((x) => `input.evidence[${i}].${x}`));
  });
  if (!input.objectives || !nonEmpty(input.objectives.primary)) e.push('input.objectives.primary: required');
  const rp = input.reference_period;
  if (!rp || (!nonEmpty(rp.from) && rp.explicitly_missing !== true)) e.push('input.reference_period: give a from date, or set explicitly_missing: true');
  if (!REQUEST_TYPES.includes(input.request_type)) e.push(`input.request_type: one of ${REQUEST_TYPES.join(', ')}`);
  if (REFUSED_REQUEST_TYPES.includes(input.request_type)) e.push('input.request_type: copying an existing campaign is refused; extract its mechanism instead');
  if (context.marketingStatus === MARKETING_STATUS_CLOSED && input.requested_module === 'marketing') {
    e.push('marketing: module closed for every role (catalogue PLANNED)');
  }
  return ok(e);
}

/**
 * Output the strategist returns. Enforces: no executed action, no brand approval, no VALIDATED status without approved rules,
 * sources on every cited case, missing data declared when business data is absent.
 * @param {object} out
 * @param {{ brandRulesApproved: boolean, businessDataComplete: boolean }} context
 */
export function validateStrategyOutput(out, context = {}) {
  const e = [];
  if (!out || typeof out !== 'object') return ok(['output: missing']);
  if (!Array.isArray(out.actions_executed) || out.actions_executed.length !== 0) e.push('output.actions_executed: must be an empty array (nothing is executed)');
  if (Array.isArray(out.requested_approvals) && out.requested_approvals.some((a) => a?.kind === 'BRAND_RULES_APPROVAL' && a?.by !== 'OWNER')) e.push('output: brand approval is OWNER-only');
  if (out.brand_approval_claimed === true) e.push('output: must never claim brand approval');
  if (!Array.isArray(out.missing_data)) e.push('output.missing_data: array required');
  if (!context.businessDataComplete && (out.missing_data ?? []).length === 0) e.push('output.missing_data: must list missing business data when it is incomplete');
  if (!Array.isArray(out.recommendations)) e.push('output.recommendations: array required');
  for (const r of out.recommendations ?? []) {
    if (!RECOMMENDATION_STATUSES.includes(r.status)) e.push(`recommendation.status: one of ${RECOMMENDATION_STATUSES.join(', ')}`);
    if (!CONFIDENCE_LEVELS.includes(r.confidence)) e.push('recommendation.confidence: LOW, MEDIUM or HIGH');
    if (r.status === 'VALIDATED_BY_HUMAN' && !context.brandRulesApproved) e.push('recommendation: VALIDATED_BY_HUMAN not allowed while brand rules are not approved');
    if (r.status !== 'VALIDATED_BY_HUMAN' && r.claims_brand_conformity === true) e.push('recommendation: cannot claim brand conformity without approved rules and human validation');
    if (!context.businessDataComplete && r.target_merchant_specific === true && r.status !== 'HYPOTHESIS') e.push('recommendation: merchant-specific advice without complete business data must be HYPOTHESIS');
    if (!Array.isArray(r.cases)) e.push('recommendation.cases: array required (empty only with cases_missing_reason)');
    else if (r.cases.length === 0 && !nonEmpty(r.cases_missing_reason)) e.push('recommendation: cite a case or explain in cases_missing_reason why none applies');
    e.push(...validateRecommendationFull(r, context));
    for (const c of r.cases ?? []) {
      const v = validateCaseStudy(c);
      if (!v.ok) e.push(...v.errors.map((x) => `recommendation.case: ${x}`));
      if (c.reported_result_kind === 'ENGAGEMENT' && r.claims_commercial_result === true) e.push('recommendation: engagement metrics cannot back a commercial claim');
      if (evidenceFlags(c).engagement_or_award_only && r.claims_commercial_result === true) e.push('recommendation: a case with only engagement or award results cannot back a commercial claim');
      if (detectContradictions(c).length > 0 && r.contradictions_disclosed !== true) e.push('recommendation: the cited case has contradictory figures; set contradictions_disclosed and show both');
      if (c.reported_by && c.reported_by !== 'INDEPENDENT' && c.reported_by !== 'JURY' && r.claims_independent_proof === true) e.push('recommendation: agency or advertiser results must not be presented as independent proof');
    }
    if (!Array.isArray(r.limits) || r.limits.length === 0) e.push('recommendation.limits: at least one limit required');
    if (!nonEmpty(r.limited_test)) e.push('recommendation.limited_test: required');
    if (!Array.isArray(r.kpis_brand) || !Array.isArray(r.kpis_commercial)) e.push('recommendation.kpis_brand and kpis_commercial: arrays required');
  }
  return ok(e);
}

/**
 * Commercial results that share a metric and a time window but disagree on the value (for example two sources
 * giving +7 % and +10 % for the same thing). Returns the conflicting pairs; an empty list means no conflict found.
 * @param {object} c a case (its results array)
 */
export function detectContradictions(c) {
  const groups = new Map();
  for (const r of c?.results ?? []) {
    if (r.metric_kind !== 'COMMERCIAL') continue;
    const key = `${String(r.metric).trim().toLowerCase()}|${String(r.window).trim().toLowerCase()}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(r);
  }
  const conflicts = [];
  for (const [key, list] of groups) {
    const values = new Set(list.map((r) => String(r.value).trim().toLowerCase()));
    if (values.size > 1) conflicts.push({ key, values: [...values] });
  }
  return conflicts;
}

/** Roles may read Marketing only when it is open. While closed, nobody (OWNER included) can use it. */
export function marketingAccess({ role, marketingStatus }) {
  if (marketingStatus !== 'AVAILABLE') return { allowed: false, code: 'NON_DISPONIBLE', role: role ?? null };
  return { allowed: role === 'OWNER' || role === 'ADMIN' || role === 'COLLABORATOR', code: null, role: role ?? null };
}
