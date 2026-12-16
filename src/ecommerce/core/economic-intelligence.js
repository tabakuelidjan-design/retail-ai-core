// Nordla E-commerce - economic intelligence on the merchant's DECLARED costs. Pure, deterministic, no AI, no network, nothing stored.
// It only COMPOSES the existing engine (saleEconomics -> sourcing/core/economics.js unitEconomics): no second money formula exists.
// Honesty rules (owner, 2026-12): a cost that is not declared is never invented and never counted as 0; every result carries `missing` and
// `certainty` (DOCUMENTED = all costs known, PROVISIONAL = an UPPER BOUND on the contribution, NOT_COMPUTABLE). A floor price computed with a
// missing cost is a MINIMUM: the true floor is higher. An unverified purchase cost (costVerified === false) caps certainty at PROVISIONAL.
// Production time is a line of the shared engine (engine.js: family productionMinutes x hourlyCostEur, personalisable families only; either one undeclared = UNKNOWN).
// A caller may impose `production = { minutes, hourlyEur }` (simulations): it is written into a COPY of the inputs, never into the stored ones.
import { saleEconomics } from './engine.js';

const round2 = (n) => Math.round(n * 100) / 100;

function withProduction(inputs, family, production) {
  if (!production || !(production.minutes >= 0) || !(production.hourlyEur >= 0)) return inputs;
  return { ...inputs, hourlyCostEur: production.hourlyEur, families: { ...inputs.families, [family]: { ...inputs.families?.[family], productionMinutes: production.minutes } } };
}

function certaintyOf({ status, missing, product }) {
  if (status === 'MARGIN_NOT_COMPUTABLE' || status === 'INFORMATION_INSUFFICIENT') return 'NOT_COMPUTABLE';
  return missing.length === 0 && product.costVerified !== false ? 'DOCUMENTED' : 'PROVISIONAL';
}

/** Full unit contribution of ONE sale: the engine's contribution, minus the production time when it is declared. */
export function unitContribution({ product, channel, inputs, production = null }) {
  const e = saleEconomics({ product, channel, inputs: withProduction(inputs, product.family, production) });
  const pt = (e.lines ?? []).find((l) => l.key === 'production_time');
  const labour = pt && pt.known ? pt.amountEur : null; // the engine has already deducted it from the contribution
  const missing = e.missing;
  const contributionEur = e.contributionEur;
  const status = e.status === 'MARGIN_NOT_COMPUTABLE' || e.status === 'INFORMATION_INSUFFICIENT' ? e.status : 'PROVISIONAL';
  return {
    productId: product.id ?? null, priceEur: product.priceEur, contributionEur, labourEur: labour, missing, status: contributionEur === null ? status : missing.length ? 'PROVISIONAL' : 'DOCUMENTED',
    certainty: certaintyOf({ status: contributionEur === null ? e.status : 'X', missing, product }), contributionIsUpperBound: contributionEur !== null && (missing.length > 0 || product.costVerified === false),
    netRevenueEur: e.netRevenueEur ?? null, lines: e.lines ?? [],
    costBreakdown: costBreakdown({ product, e, labour, missing }),
  };
}

/**
 * The four notions kept apart (owner, 2026-12): the PURCHASE cost of the bare article, the PERSONALISATION cost (ink/varnish + production time), the FULL cost
 * (purchase + personalisation + packaging + shipping + payment + commission, VAT excluded) and the CONTRIBUTION (net revenue - full cost).
 * `fullCostEur` is a number ONLY when every component is known; otherwise it is null and `knownPartEur` is the sum of what is known (a lower bound), never a guess.
 */
function costBreakdown({ product, e, labour, missing }) {
  const unknownLine = (key) => (e.lines ?? []).some((l) => l.key === key && !l.known);
  const amount = (key) => (e.lines ?? []).find((l) => l.key === key);
  const known = (key) => { const l = amount(key); return l && l.known ? l.amountEur : null; };
  const purchase = product.unitCostEur ?? null;
  const ink = known('personalisation');
  const personalisation = ink === null && labour === null ? null : round2((ink ?? 0) + (labour ?? 0));
  const personalisationComplete = !unknownLine('personalisation') && !unknownLine('production_time') && (e.lines ?? []).some((l) => l.key === 'personalisation');
  const others = ['packaging', 'shipping', 'payment', 'payment_fixed', 'commission', 'commission_fixed'].map(known).filter((v) => v !== null);
  const knownPart = round2((purchase ?? 0) + (personalisation ?? 0) + others.reduce((a, b) => a + b, 0));
  const complete = purchase !== null && missing.length === 0;
  return { purchaseCostEur: purchase, purchaseCostVerified: product.costVerified === false ? false : purchase === null ? null : true, personalisationCostEur: personalisationComplete ? personalisation : null, personalisationKnownPartEur: personalisation,
    fullCostEur: complete ? knownPart : null, knownPartEur: knownPart, complete, missing };
}

/** The lowest list price (VAT incl., whole cents) for which the contribution reaches `minContributionEur`. Bisection on the real engine. */
export function floorPrice({ product, channel, inputs, production = null, minContributionEur = 0, ceilingEur = 100000 }) {
  const at = (p) => unitContribution({ product: { ...product, priceEur: p }, channel, inputs, production });
  const probe = at(Math.max(product.priceEur > 0 ? product.priceEur : 1, 1));
  if (probe.contributionEur === null) return { status: 'NOT_COMPUTABLE', floorEur: null, missing: probe.missing, certainty: 'NOT_COMPUTABLE', reason: 'Un coût indispensable manque (prix ou coût d’achat).' };
  let lo = 1; let hi = Math.round(ceilingEur * 100); // cents
  if (at(hi / 100).contributionEur < minContributionEur) return { status: 'NO_FLOOR', floorEur: null, missing: probe.missing, certainty: probe.certainty, reason: 'Aucun prix ne couvre ce niveau de contribution (pourcentages supérieurs au prix).' };
  while (lo < hi) { const mid = Math.floor((lo + hi) / 2); if (at(mid / 100).contributionEur >= minContributionEur) hi = mid; else lo = mid + 1; }
  const floorEur = lo / 100;
  return { status: probe.certainty === 'DOCUMENTED' ? 'DOCUMENTED' : 'MINIMUM_ONLY', floorEur, missing: probe.missing, certainty: probe.certainty, contributionAtFloorEur: at(floorEur).contributionEur,
    note: probe.missing.length ? `Plancher MINIMAL : ${probe.missing.join(', ')} non déclaré(s), le vrai plancher est plus haut.` : null };
}

/** The largest discount (% of the list price) that keeps the contribution at or above `minContributionEur`. Never negative; null when the floor is unknown. */
export function maxDiscount({ product, channel, inputs, production = null, minContributionEur = 0 }) {
  const f = floorPrice({ product, channel, inputs, production, minContributionEur });
  if (f.floorEur === null) return { status: f.status, maxDiscountPct: null, floorEur: null, missing: f.missing, certainty: f.certainty };
  if (!(product.priceEur > 0)) return { status: 'NOT_COMPUTABLE', maxDiscountPct: null, floorEur: f.floorEur, missing: [...f.missing, 'price'], certainty: 'NOT_COMPUTABLE' };
  const pct = Math.max(0, Math.floor(((product.priceEur - f.floorEur) / product.priceEur) * 1000) / 10);
  return { status: f.status === 'DOCUMENTED' ? 'DOCUMENTED' : 'UPPER_BOUND', maxDiscountPct: pct, floorEur: f.floorEur, missing: f.missing, certainty: f.certainty,
    note: f.missing.length ? 'Remise maximale = borne HAUTE : un coût non déclaré la réduirait.' : null };
}

/** Profitability of personalising: the same sale with and without the personalisation cost and production time, plus the supplement that pays for it. */
export function personalisationProfitability({ product, channel, inputs, production = null, supplementEur = 0 }) {
  const withIt = unitContribution({ product: { ...product, priceEur: round2(product.priceEur + supplementEur) }, channel, inputs, production });
  const noPerso = { ...inputs, families: { ...inputs.families, [product.family]: { ...inputs.families?.[product.family], personalisationEur: 0 } } };
  const plain = unitContribution({ product, channel, inputs: noPerso, production: { minutes: 0, hourlyEur: 0 } });
  const declared = inputs.families?.[product.family]?.personalisationEur ?? null;
  const missing = [...withIt.missing];
  const extraCost = declared === null ? null : round2(declared + (withIt.labourEur ?? 0));
  return { plainContributionEur: plain.contributionEur, personalisedContributionEur: withIt.contributionEur, personalisationCostEur: declared, extraCostEur: extraCost,
    minSupplementEur: extraCost, // the supplement that exactly recovers the ink/varnish and the production time (before fees on the supplement)
    paysForItself: withIt.contributionEur !== null && plain.contributionEur !== null ? withIt.contributionEur >= 0 : null, missing, certainty: withIt.certainty };
}

/** A bundle (several products sold together at one price): the shipping, packaging and payment lines apply once; each personalised part costs its personalisation. */
export function bundleEconomics({ components, bundlePriceEur, channel, inputs, production = null }) {
  const costs = components.map((c) => c.unitCostEur);
  const allCosts = costs.every((c) => c !== null && c !== undefined);
  const synthetic = { id: 'bundle', priceEur: bundlePriceEur, family: components[0].family, unitCostEur: allCosts ? round2(costs.reduce((a, b) => a + b, 0)) : null, costVerified: components.every((c) => c.costVerified !== false) ? undefined : false };
  const parts = components.filter((c) => c.personalised).length;
  const perso = inputs.families?.[components[0].family]?.personalisationEur ?? null;
  const base = unitContribution({ product: synthetic, channel, inputs, production });
  // the engine counts personalisation once when the family is personalisable: the other personalised parts are subtracted here
  const extra = parts > 1 && perso !== null ? round2((parts - 1) * perso) : 0;
  const contributionEur = base.contributionEur === null ? null : round2(base.contributionEur - extra);
  const separate = components.map((c) => unitContribution({ product: c, channel, inputs, production }).contributionEur);
  const sumSeparate = separate.every((s) => s !== null) ? round2(separate.reduce((a, b) => a + b, 0)) : null;
  return { bundlePriceEur, contributionEur, sumOfSeparateContributionsEur: sumSeparate, contributionGivenUpEur: contributionEur === null || sumSeparate === null ? null : round2(sumSeparate - contributionEur),
    missing: base.missing, certainty: contributionEur === null ? 'NOT_COMPUTABLE' : base.certainty, contributionIsUpperBound: base.contributionIsUpperBound };
}

/** Production capacity: what the declared minutes allow per week against the declared weekly capacity (a mismatch is reported, not corrected). */
export function capacityCheck({ minutesPerPiece, availableMinutesPerWeek, declaredWeeklyCapacity }) {
  if (!(minutesPerPiece > 0) || !(availableMinutesPerWeek > 0)) return { status: 'MISSING', missing: [...(minutesPerPiece > 0 ? [] : ['minutes_per_piece']), ...(availableMinutesPerWeek > 0 ? [] : ['available_minutes_per_week'])], maxPiecesPerWeek: null, declaredWeeklyCapacity: declaredWeeklyCapacity ?? null, consistent: null };
  const maxPiecesPerWeek = Math.floor(availableMinutesPerWeek / minutesPerPiece);
  const consistent = declaredWeeklyCapacity == null ? null : declaredWeeklyCapacity <= maxPiecesPerWeek;
  return { status: 'OK', missing: [], maxPiecesPerWeek, declaredWeeklyCapacity: declaredWeeklyCapacity ?? null, consistent, note: consistent === false ? `La capacité déclarée (${declaredWeeklyCapacity}) dépasse ce que le temps disponible permet (${maxPiecesPerWeek}).` : null };
}

/** Ranks products by what a minute of production earns (else by contribution). Complete costs first; unknown contributions last and named, never ranked on a guess. */
export function prioritiseProducts({ products, channel, inputs, production = null, availableMinutesPerWeek = null }) {
  const rows = products.map((p) => {
    const u = unitContribution({ product: p, channel, inputs, production: p.minutes !== undefined ? { minutes: p.minutes, hourlyEur: production?.hourlyEur } : production });
    const minutes = p.minutes ?? production?.minutes ?? null;
    const perMinute = u.contributionEur !== null && minutes > 0 ? round2(u.contributionEur / minutes) : null;
    const capacity = inputs.products?.[p.id]?.weeklyCapacity ?? inputs.families?.[p.family]?.weeklyCapacity ?? null;
    return { id: p.id, title: p.title ?? p.id, contributionEur: u.contributionEur, contributionPerMinuteEur: perMinute, weeklyCapacity: capacity, weeklyContributionPotentialEur: u.contributionEur !== null && capacity !== null ? round2(u.contributionEur * capacity) : null, minutes, missing: u.missing, certainty: u.certainty };
  });
  const key = (r) => (r.contributionEur === null ? -Infinity : r.contributionPerMinuteEur ?? r.contributionEur);
  const ranked = rows.sort((a, b) => key(b) - key(a) || String(a.id).localeCompare(String(b.id)));
  return { ranked: ranked.map((r, i) => ({ rank: r.contributionEur === null ? null : i + 1, ...r })), unrankable: ranked.filter((r) => r.contributionEur === null).map((r) => r.id), rankedBy: ranked.some((r) => r.contributionPerMinuteEur !== null) ? 'contribution par minute de production' : 'contribution unitaire', availableMinutesPerWeek };
}

/** The costs the merchant still has to declare for a product to be fully computable, in the order of their impact. */
export function missingCostsReport({ product, channel, inputs, production = null }) {
  const u = unitContribution({ product, channel, inputs, production });
  return { productId: product.id ?? null, missing: u.missing, computable: u.contributionEur !== null, certainty: u.certainty, nextToDeclare: u.missing[0] ?? null };
}

/**
 * What an authorised expert (Stratege, Produits) may be told about unit economics: DERIVED results only - contribution, floor price, maximum discount, certainty and
 * what is missing. Never a raw cost line, a commission, a VAT rate or a purchase cost. Computed where the costs live (the Core), relayed as a snapshot.
 * Products are the best sellers first (units over the period), capped; the rest is counted, never dropped in silence.
 */
export const ECONOMICS_VIEW_MAX = 20;
export function economicsView({ facts, inputs, channel, production = undefined, minContributionEur = 0, max = ECONOMICS_VIEW_MAX }) {
  // production time: the family's declared minutes and the declared hourly cost (Core inputs), unless the caller imposes one
  const productionOf = (p) => (production !== undefined ? production : (inputs.families?.[p.family]?.productionMinutes != null && inputs.hourlyCostEur != null ? { minutes: inputs.families[p.family].productionMinutes, hourlyEur: inputs.hourlyCostEur } : null));
  const units = (p) => p.online.units + p.store.units;
  const sellable = facts.products.filter((p) => p.priceEur > 0);
  const ordered = [...sellable].sort((a, b) => units(b) - units(a) || String(a.title).localeCompare(String(b.title)));
  const rows = ordered.slice(0, max).map((p) => {
    const product = { ...p, costVerified: p.costSource === 'VERIFIED' || p.costSource === 'DECLARED' ? undefined : false };
    const pr = productionOf(p);
    const u = unitContribution({ product, channel, inputs, production: pr });
    const f = floorPrice({ product, channel, inputs, production: pr, minContributionEur });
    const d = maxDiscount({ product, channel, inputs, production: pr, minContributionEur });
    return { produit: String(p.title).slice(0, 60), prixTTC: p.priceEur, contributionUnitaire: u.contributionEur, plancherTTC: f.floorEur, remiseMaxPct: d.maxDiscountPct, certitude: u.certainty, manquants: u.missing, unites12m: units(p) };
  });
  return {
    sens: 'Contribution = prix HT moins coûts DÉCLARÉS. « BORNE HAUTE » (PROVISIONAL) = un coût manque : le vrai chiffre est plus bas, le plancher plus haut. NOT_COMPUTABLE = aucun chiffre. Jamais de coût brut transmis.',
    canal: channel.label, products: rows, autresProduitsNonDetailles: Math.max(0, sellable.length - rows.length), produitsSansPrix: facts.products.length - sellable.length,
    coutsManquantsFrequents: Object.entries(rows.flatMap((r) => r.manquants).reduce((a, k) => ({ ...a, [k]: (a[k] ?? 0) + 1 }), {})).sort((a, b) => b[1] - a[1]).map(([k, n]) => ({ cout: k, produits: n })),
  };
}
