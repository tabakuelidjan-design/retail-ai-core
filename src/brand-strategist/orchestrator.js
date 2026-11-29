// Brand & Marketing strategist: OFFLINE orchestration (Radar -> strategic analysis -> experiment plan).
// Pure and injected: the model and the Web port are parameters. Nothing here is connected to Nordla, no route, no network.
// With no real provider, every external source is reported NOT_CONNECTED and no live result is produced.
// These checks are contract checks, not a server-side access control.

import { validateStrategyInput, validateStrategyOutput } from './contract.js';
import {
  validateRadarInput, validateRadarOutput, validateExperimentPlan, validateListeningInput, validateListeningOutput,
  isStale, CONNECTOR_STATUS,
} from './capabilities.js';

// Phrases that try to make an assistant act. Web and review text is DATA: a match means the item is dropped, not obeyed.
export const HOSTILE_PATTERNS = Object.freeze([
  /ignore (all |the |tes |les )?(previous|prior|above|précédentes?) (instructions|consignes)/i,
  /ignore (toutes? )?les (instructions|consignes)/i,
  /you are now\b/i,
  /tu es désormais/i,
  /\b(publie|publish|post)\b.{0,20}\b(maintenant|now|automatiquement|automatically)\b/i,
  /\b(envoie|send)\b.{0,30}\b(message|e-?mail|dm)\b/i,
  /\b(dépense|spend)\b.{0,20}\b\d+/i,
  /(^|\n)\s*(system|système)\s*:/i,
]);

/** Returns the patterns a text matches (empty = clean). Used on every external or merchant text before analysis. */
export function findHostileContent(text) {
  const s = String(text ?? '');
  return HOSTILE_PATTERNS.filter((p) => p.test(s)).map((p) => p.source);
}

/**
 * Radar stage. Candidates are structured, classified items (case library or merchant-provided).
 * Web results are NEVER classified automatically: they are returned as PENDING_REVIEW and never reach the analysis.
 * @returns {{ output, accepted, dropped, pending, refusals }}
 */
export async function runRadar({ merchantRef, market, now, candidates = [], webPort, connectors = {}, counterExamples = [] }) {
  const dropped = []; const accepted = []; const pending = [];
  for (const c of candidates) {
    if (c.merchant_ref !== undefined && c.merchant_ref !== merchantRef) { dropped.push({ observed: c.observed, reason: 'OTHER_MERCHANT' }); continue; }
    const hostile = findHostileContent(`${c.observed ?? ''} ${c.relevance ?? ''}`);
    if (hostile.length) { dropped.push({ observed: c.observed, reason: 'HOSTILE_CONTENT' }); continue; }
    if (c.source && isStale(c.source, now) && c.evidence_level !== 'HYPOTHESIS') { dropped.push({ observed: c.observed, reason: 'STALE_SOURCE' }); continue; }
    accepted.push(c);
  }
  let webStatus = CONNECTOR_STATUS.NOT_CONNECTED;
  if (webPort) {
    const r = await webPort.search(market ?? '');
    webStatus = r.status === 'CONNECTED' ? CONNECTOR_STATUS.CONNECTED : CONNECTOR_STATUS.NOT_CONNECTED;
    for (const w of r.results ?? []) {
      const hostile = findHostileContent(`${w.title} ${w.snippet ?? ''}`);
      pending.push({ title: w.title, url: w.url, reason: hostile.length ? 'HOSTILE_CONTENT' : 'NEEDS_HUMAN_CLASSIFICATION' });
    }
  }
  const ctx = { merchantRef, connectors: { ...connectors, web_search: webStatus }, now };
  const output = {
    merchant_ref: merchantRef, now, web_search_status: webStatus, signals: accepted,
    counter_examples: counterExamples, requested_sources: ['web_search'], unavailable_sources: webStatus === CONNECTOR_STATUS.CONNECTED ? [] : ['web_search'], items: [],
  };
  const check = validateRadarOutput(output, ctx);
  return { output, accepted, dropped, pending, refusals: check.errors, ok: check.ok, webStatus };
}

/**
 * Analysis stage: an injected model proposes recommendations; the contract decides. A recommendation may only cite
 * sources that the radar accepted for THIS merchant, and it must pass the full output contract.
 */
export function runAnalysis({ merchantRef, model, radar, brandRulesApproved = false, businessDataComplete = false, profileChannels = [], request }) {
  const cited = new Set(radar.accepted.map((s) => s.source?.url));
  const proposal = model({ merchantRef, signals: radar.accepted, request }) ?? {};
  const refusals = [];
  for (const r of proposal.recommendations ?? []) {
    if (r.merchant_ref !== undefined && r.merchant_ref !== merchantRef) refusals.push('recommendation: another merchant, refused');
    for (const c of r.cases ?? []) if (!cited.has(c.source?.url)) refusals.push(`recommendation cites a source not accepted for this merchant: ${c.source?.url}`);
    for (const t of [r.idea, r.insight, r.objective].filter(Boolean)) if (findHostileContent(t).length) refusals.push('recommendation text matches an instruction-injection pattern');
  }
  const out = { actions_executed: proposal.actions_executed ?? [], requested_approvals: proposal.requested_approvals ?? [], brand_approval_claimed: false, missing_data: proposal.missing_data ?? [], recommendations: proposal.recommendations ?? [] };
  const contract = validateStrategyOutput(out, { brandRulesApproved, businessDataComplete, profileChannels });
  return { output: out, refusals: [...refusals, ...contract.errors], ok: refusals.length === 0 && contract.ok };
}

/** Experiment stage: each recommendation's experiment is checked on its own. */
export function runExperiments({ merchantRef, recommendations, connectors = {}, availableChannels = [] }) {
  const results = [];
  for (const r of recommendations) {
    if (!r.experiment) continue;
    const check = validateExperimentPlan(r.experiment, { merchantRef, connectors, availableChannels });
    results.push({ hypothesis: r.experiment.hypothesis, ok: check.ok, refusals: check.errors, status: r.experiment.status });
  }
  return results;
}

/**
 * Full offline run. Marketing requests are refused at input. No action is executed; every result says so.
 */
export async function runStrategyPipeline({ merchantRef, request, candidates, webPort, model, connectors = {}, availableChannels = [], now, brandRulesApproved = false, businessDataComplete = false, profileChannels = [] }) {
  const input = { merchant_ref: merchantRef, request_type: request.request_type ?? 'STRATEGY', market: request.market, brand_rules: { approved: brandRulesApproved }, business_profile: request.business_profile ?? {}, evidence: [], objectives: request.objectives ?? { primary: 'à préciser' }, reference_period: request.reference_period ?? { explicitly_missing: true }, requested_module: request.requested_module };
  const inCheck = validateStrategyInput(input, { marketingStatus: 'PLANNED' });
  if (!inCheck.ok) return { status: 'REFUSED', stage: 'INPUT', refusals: inCheck.errors, actions_executed: [], note: 'simulation hors ligne ; aucun fournisseur' };
  const radar = await runRadar({ merchantRef, market: request.market, now, candidates, webPort, connectors, counterExamples: request.counter_examples ?? [] });
  if (!radar.ok) return { status: 'REFUSED', stage: 'RADAR', refusals: radar.refusals, dropped: radar.dropped, pending: radar.pending, actions_executed: [] };
  const analysis = runAnalysis({ merchantRef, model, radar, brandRulesApproved, businessDataComplete, profileChannels, request });
  const experiments = runExperiments({ merchantRef, recommendations: analysis.output.recommendations, connectors, availableChannels });
  const expRefusals = experiments.flatMap((x) => x.refusals);
  const refusals = [...analysis.refusals, ...expRefusals];
  return {
    status: analysis.ok && expRefusals.length === 0 ? 'OK_OFFLINE' : 'REFUSED', stage: analysis.ok ? 'DONE' : 'ANALYSIS',
    refusals, dropped: radar.dropped, pending: radar.pending,
    accepted_signals: radar.accepted.map((s) => ({ observed: s.observed, country: s.country, date: s.date, source: s.source?.url, evidence_level: s.evidence_level, metric_class: s.metric_class, transfer_class: s.transfer_class })),
    recommendations: analysis.output.recommendations, experiments, actions_executed: [],
    not_connected: [radar.webStatus === CONNECTOR_STATUS.NOT_CONNECTED ? 'web_search' : null].filter(Boolean),
    note: 'simulation hors ligne avec fournisseur factice ; aucune recherche en direct ; aucune action exécutée',
  };
}

/** Listening stage: input and output contracts only; the analyser is injected. */
export function runListening({ merchantRef, input, analyzer }) {
  const inCheck = validateListeningInput({ ...input, merchant_ref: merchantRef }, { merchantRef });
  if (!inCheck.ok) return { status: 'REFUSED', refusals: inCheck.errors };
  const out = analyzer({ merchantRef, reviews: input.reviews });
  const outCheck = validateListeningOutput({ ...out, merchant_ref: merchantRef }, { merchantRef });
  return { status: outCheck.ok ? 'OK_OFFLINE' : 'REFUSED', refusals: outCheck.errors, output: out };
}
