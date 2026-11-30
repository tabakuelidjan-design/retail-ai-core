// NORDLA NOW N3 - the results of a mission, recorded by a person or read from a source, and what can honestly be concluded from them.
// Three different things, never merged:
//   observed     sales seen during the period (Shopify orders, store sales) - a fact, says nothing about the cause
//   attributed   sales linked to the mission by a TRACE (UTM in the landing URL, a discount code of the mission, a campaign reference) - only with that trace
//   incremental  sales the mission really ADDED - only with a comparison method (control period, holdout, before/after with stated limits)
// Without a trace the attribution is NOT_ESTABLISHED; without a method the increment is NOT_ESTABLISHED. Nothing is ever estimated in their place.

export const ATTRIBUTION = Object.freeze({ ESTABLISHED: 'ESTABLISHED', NOT_ESTABLISHED: 'NOT_ESTABLISHED' });
export const TRACE_KINDS = Object.freeze(['utm', 'discount_code', 'campaign_reference', 'store_coupon']);
export const INCREMENT_METHODS = Object.freeze(['control_period', 'holdout_group', 'before_after_stated_limits']);
export const RESULT_SOURCES = Object.freeze(['manual', 'shopify', 'meta_ads_export', 'google_ads_export', 'gbp_insights', 'store_register']);

const n = (v) => { if (v === null || v === undefined || (typeof v === 'string' && !v.trim())) return null; const x = Number(v); return Number.isFinite(x) && x >= 0 ? Math.round(x * 100) / 100 : null; }; // absent = unknown, never 0
const int = (v) => (Number.isInteger(v) && v >= 0 ? v : null);
const s = (v, max = 300) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null);

export class ResultError extends Error { constructor(code, message = code) { super(message); this.code = code; this.status = 422; } }

/** Normalise one result entry. Unknown fields are dropped; amounts are EUR with 2 decimals; counts are integers. */
export function normalizeResult(r = {}) {
  const source = RESULT_SOURCES.includes(r.source) ? r.source : null;
  if (!source) throw new ResultError('RESULT_SOURCE_REQUIRED', `source must be one of ${RESULT_SOURCES.join(', ')}`);
  const period = { from: s(r.period?.from, 10), to: s(r.period?.to, 10) };
  if (!period.from || !period.to) throw new ResultError('RESULT_PERIOD_REQUIRED');
  const spendEur = n(r.spendEur); const visits = int(r.visits);
  const observed = { orders: int(r.observed?.orders), revenueEur: n(r.observed?.revenueEur), newCustomers: int(r.observed?.newCustomers) };
  const trace = TRACE_KINDS.includes(r.attributed?.trace) ? r.attributed.trace : null;
  const attributed = trace ? { trace, traceValue: s(r.attributed?.traceValue, 120), orders: int(r.attributed?.orders), revenueEur: n(r.attributed?.revenueEur) } : null;
  const method = INCREMENT_METHODS.includes(r.incremental?.method) ? r.incremental.method : null;
  const incremental = method ? { method, comparison: s(r.incremental?.comparison, 400), orders: int(r.incremental?.orders), revenueEur: n(r.incremental?.revenueEur), limits: s(r.incremental?.limits, 400) } : null;
  const margin = { knownCostEur: n(r.margin?.knownCostEur), costBasis: s(r.margin?.costBasis, 200) };
  return { source, period, spendEur, visits, observed, attributed, incremental, margin, note: s(r.note, 400) };
}

/** What may be concluded from the recorded results (sums per kind, with the state of attribution and increment). */
export function concludeResults(results = []) {
  const sum = (arr, f) => { let t = 0; let any = false; for (const x of arr) { const v = f(x); if (v !== null && v !== undefined) { t += v; any = true; } } return any ? Math.round(t * 100) / 100 : null; };
  const spend = sum(results, (r) => r.spendEur);
  const observedRevenue = sum(results, (r) => r.observed?.revenueEur);
  const withTrace = results.filter((r) => r.attributed);
  const withMethod = results.filter((r) => r.incremental);
  const attributedRevenue = withTrace.length ? sum(withTrace, (r) => r.attributed.revenueEur) : null;
  const incrementalRevenue = withMethod.length ? sum(withMethod, (r) => r.incremental.revenueEur) : null;
  const knownCost = sum(results, (r) => r.margin?.knownCostEur);
  return {
    spendEur: spend, visits: sum(results, (r) => r.visits),
    observed: { revenueEur: observedRevenue, orders: sum(results, (r) => r.observed?.orders), newCustomers: sum(results, (r) => r.observed?.newCustomers) },
    attribution: withTrace.length ? { state: ATTRIBUTION.ESTABLISHED, traces: [...new Set(withTrace.map((r) => r.attributed.trace))], revenueEur: attributedRevenue } : { state: ATTRIBUTION.NOT_ESTABLISHED, reason: 'aucune trace (UTM, code promo, référence de campagne) : les ventes observées ne sont pas attribuées à la mission' },
    increment: withMethod.length ? { state: ATTRIBUTION.ESTABLISHED, methods: [...new Set(withMethod.map((r) => r.incremental.method))], revenueEur: incrementalRevenue, limits: withMethod.map((r) => r.incremental.limits).filter(Boolean) } : { state: ATTRIBUTION.NOT_ESTABLISHED, reason: 'aucune méthode de comparaison : l’effet réellement supplémentaire n’est pas établi' },
    // a margin is only computed on ATTRIBUTED revenue with KNOWN costs; otherwise it is said unknown
    marginOnAttributedEur: attributedRevenue !== null && knownCost !== null && spend !== null ? Math.round((attributedRevenue - knownCost - spend) * 100) / 100 : null,
    marginNote: attributedRevenue === null ? 'marge non calculée : pas de ventes attribuées' : knownCost === null ? 'marge non calculée : coûts des produits inconnus' : null,
  };
}
