// Comparable-company ranking for the Brand & Marketing strategist. PURE: no network, no provider, no merchant data.
// Weights and level thresholds are PROVISIONAL and NOT VALIDATED on real data. They order candidates and explain why;
// they do not prove that a case works. Profiles here must be synthetic or explicitly provided by their owner.
import { findPersonalData } from './capabilities.js';

export const COMPARABILITY_VERSION = 'comparables-provisional@1';

export const DIMENSIONS = Object.freeze(['sector', 'product', 'sales_model', 'country', 'maturity', 'seasonality']);

// Provisional weights (sum = 100). Not validated.
export const PROVISIONAL_WEIGHTS = Object.freeze({
  sector: 30, product: 25, sales_model: 15, country: 15, maturity: 10, seasonality: 5,
});

// Levels, checked in this order. Thresholds are provisional.
export const COMPARABILITY_LEVELS = Object.freeze({
  NOT_COMPARABLE: 'NOT_COMPARABLE',           // different sector or product, or score below 40
  INSUFFICIENT_DATA: 'INSUFFICIENT_DATA',     // less than half of the weighted dimensions are known
  WEAK_REFERENCE: 'WEAK_REFERENCE',           // score 40-59: learn the method, do not transfer the result
  USABLE_REFERENCE: 'USABLE_REFERENCE',       // score 60-79: a reference with explicit differences
  STRONG_REFERENCE: 'STRONG_REFERENCE',       // score 80+, coverage 80%+, no DIFFERENT on any dimension but one
});

// Pairs that are related but not identical (PARTIAL). Small, explicit, provisional.
const RELATED_SALES_MODELS = [
  ['ONLINE_ONLY', 'OMNICHANNEL'],
  ['STORE_ONLY', 'OMNICHANNEL'],
  ['MADE_TO_ORDER', 'ONLINE_ONLY'],
];
const EU_COUNTRIES = ['BE', 'FR', 'NL', 'LU', 'DE'];
const MATURITY_ORDER = ['NEW', 'ESTABLISHED', 'LONG_STANDING'];

const isKnown = (v) => v !== undefined && v !== null && v !== '' && !(Array.isArray(v) && v.length === 0);

function related(pairs, a, b) {
  return pairs.some(([x, y]) => (x === a && y === b) || (x === b && y === a));
}

/** Match of one dimension: MATCH (1), PARTIAL (0.5), DIFFERENT (0), or MISSING (null, excluded from the score). */
export function compareDimension(dim, a, b) {
  if (!isKnown(a) || !isKnown(b)) return null;
  switch (dim) {
    case 'sector':
    case 'product':
      return a === b ? 'MATCH' : 'DIFFERENT';
    case 'sales_model':
      if (a === b) return 'MATCH';
      return related(RELATED_SALES_MODELS, a, b) ? 'PARTIAL' : 'DIFFERENT';
    case 'country': {
      if (a === b) return 'MATCH';
      return EU_COUNTRIES.includes(a) && EU_COUNTRIES.includes(b) ? 'PARTIAL' : 'DIFFERENT';
    }
    case 'maturity': {
      const ia = MATURITY_ORDER.indexOf(a); const ib = MATURITY_ORDER.indexOf(b);
      if (ia < 0 || ib < 0) return null;
      if (ia === ib) return 'MATCH';
      return Math.abs(ia - ib) === 1 ? 'PARTIAL' : 'DIFFERENT';
    }
    case 'seasonality': {
      const sa = new Set(Array.isArray(a) ? a : []); const sb = new Set(Array.isArray(b) ? b : []);
      if (!sa.size || !sb.size) return null;
      const inter = [...sa].filter((x) => sb.has(x)).length;
      const union = new Set([...sa, ...sb]).size;
      const jac = inter / union;
      if (jac >= 0.5) return 'MATCH';
      return jac > 0 ? 'PARTIAL' : 'DIFFERENT';
    }
    default:
      return null;
  }
}

const VALUE = { MATCH: 1, PARTIAL: 0.5, DIFFERENT: 0 };

function profileText(p) {
  return JSON.stringify(p ?? {});
}

/**
 * Scores one reference against the merchant profile.
 * Explains similarities, differences and missing data. Never returns a level without the explanation.
 */
export function scoreComparable(merchant, reference, { weights = PROVISIONAL_WEIGHTS } = {}) {
  const errors = [];
  if (!merchant || !reference) errors.push('profile missing');
  if (reference?.kind === 'MERCHANT' || reference?.merchant_ref !== undefined) errors.push('reference is merchant data: comparisons between merchants are refused');
  if (findPersonalData(profileText(reference)).length) errors.push('reference profile contains personal data');
  if (findPersonalData(profileText(merchant)).length) errors.push('merchant profile contains personal data');
  if (errors.length) return { ok: false, errors };

  const similarities = []; const differences = []; const missing = [];
  let total = 0; let known = 0; let earned = 0;
  for (const dim of DIMENSIONS) {
    const w = weights[dim];
    total += w;
    const m = compareDimension(dim, merchant[dim], reference[dim]);
    if (m === null) { missing.push(dim); continue; }
    known += w;
    earned += w * VALUE[m];
    const entry = { dimension: dim, match: m, merchant: merchant[dim], reference: reference[dim] };
    if (m === 'MATCH') similarities.push(entry);
    else if (m === 'PARTIAL') {
      similarities.push({ ...entry, note: 'proche mais pas identique' });
      differences.push({ ...entry, note: 'proche mais pas identique' });
    } else differences.push(entry);
  }
  const coverage = known / total;
  // Score is computed on KNOWN dimensions only, so missing data cannot inflate it. Coverage is reported beside it.
  const score = known === 0 ? 0 : Math.round((earned / known) * 100);
  const blockers = differences.filter((d) => d.match === 'DIFFERENT' && (d.dimension === 'sector' || d.dimension === 'product'));
  const diffCount = differences.filter((d) => d.match === 'DIFFERENT').length;

  let level;
  if (blockers.length || score < 40) level = COMPARABILITY_LEVELS.NOT_COMPARABLE;
  else if (coverage < 0.5) level = COMPARABILITY_LEVELS.INSUFFICIENT_DATA;
  else if (score >= 80 && coverage >= 0.8 && diffCount === 0) level = COMPARABILITY_LEVELS.STRONG_REFERENCE;
  else if (score >= 60) level = COMPARABILITY_LEVELS.USABLE_REFERENCE;
  else level = COMPARABILITY_LEVELS.WEAK_REFERENCE;

  return {
    ok: true, level, score, coverage: Math.round(coverage * 100) / 100,
    similarities, differences, missing,
    must_declare_difference: differences.length === 0 ? 'AUCUNE DIFFÉRENCE DÉCLARÉE : cas refusé comme référence' : null,
    provisional: true, version: COMPARABILITY_VERSION,
  };
}

const LEVEL_RANK = { STRONG_REFERENCE: 4, USABLE_REFERENCE: 3, WEAK_REFERENCE: 2, INSUFFICIENT_DATA: 1, NOT_COMPARABLE: 0 };

/** Ranks references: by level first, then by score. Deterministic: ties keep the input order. */
export function rankComparables(merchant, references, options) {
  const scored = references.map((r, i) => ({ id: r.id ?? `ref-${i}`, index: i, result: scoreComparable(merchant, r, options) }));
  return scored.sort((a, b) => {
    if (!a.result.ok || !b.result.ok) return (a.result.ok ? 0 : 1) - (b.result.ok ? 0 : 1) || a.index - b.index;
    return (LEVEL_RANK[b.result.level] - LEVEL_RANK[a.result.level]) || (b.result.score - a.result.score) || (a.index - b.index);
  });
}
