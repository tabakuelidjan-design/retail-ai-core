// Nordla E-commerce - the deterministic comparison of sales outlets for the merchant's EXISTING products. Pure, no AI, no network.
// Owner rule (01/12): the Shopify price is the selling price the merchant set with the product, delivery and other costs in mind. A missing
// separate purchase cost therefore blocks nothing: the outlets are ranked on that price, demand, competition, stock and feasibility, and
// the exact margin is said to be not computable (never estimated).
// Money is computed by the shared unit-economics engine (sourcing/core/economics.js): an unknown fee is excluded and the result is an
// UPPER BOUND, said as such. Ranking uses four axes shown separately (economics, feasibility, risk, evidence) - never one opaque score
// (NDR-006) - and a channel is never recommended on its audience: without a demand signal of its own, the verdict is "missing data".
import { unitEconomics, EUR_VAT_STANDARD_PCT } from '../../sourcing/core/economics.js';
import { CHANNELS, FAMILIES, FAMILY_KEYS, PERSONALISABLE } from './channels.js';

export const VERDICTS = Object.freeze({ RECOMMENDED: 'Recommandée', TEST: 'À tester petit', DATA: 'Données manquantes', ADVISED_AGAINST: 'Déconseillée' });
const ORDER = { RECOMMENDED: 0, TEST: 1, DATA: 2, ADVISED_AGAINST: 3 };
const median = (list) => { if (!list.length) return null; const s = [...list].sort((a, b) => a - b); const m = Math.floor(s.length / 2); return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const eur = (minor) => (minor === null || minor === undefined ? null : minor / 100);
const MISSING_LABEL = { price: 'prix de vente', unit_cost: 'coût d’achat', commission: 'commission de la plateforme', payment: 'frais de paiement', shipping: 'coût d’envoi', personalisation: 'coût de personnalisation', packaging: 'coût d’emballage', production_time: 'temps de production' };

/** The settings of a channel as used: the merchant's declared value first, else the registry's official fact, else unknown. */
export function channelSettings(channel, inputs) {
  const own = inputs.channels?.[channel.sellsOnOwnStore ? 'own_store' : channel.id] ?? {};
  const declared = inputs.channels?.[channel.id] ?? {};
  const pick = (k) => declared[k] ?? own[k] ?? null; // a channel that sells on the own store inherits the store's delivery and payment costs
  return { shippingCostEur: pick('shippingCostEur'), shippingChargedEur: pick('shippingChargedEur'), packagingEur: pick('packagingEur'), paymentPct: pick('paymentPct'), paymentFixedEur: pick('paymentFixedEur'), commissionPct: declared.commissionPct ?? null, monthlyFeeEur: declared.monthlyFeeEur ?? channel.monthlyFeeEur, compliance: declared.compliance === true };
}

/** Contribution of ONE sale of one product on one channel. */
export function saleEconomics({ product, channel, inputs }) {
  const s = channelSettings(channel, inputs);
  if (!(product.priceEur > 0)) return { status: 'INFORMATION_INSUFFICIENT', missing: ['price', ...(product.unitCostEur === null ? ['unit_cost'] : [])], contributionEur: null, settings: s };
  const vat = inputs.vatRatePct ?? EUR_VAT_STANDARD_PCT.BE;
  const charged = s.shippingChargedEur ?? 0; // delivery billed to the customer is revenue; not declared = counted as 0 (never assumed)
  const gross = Math.round((product.priceEur + charged) * 100) / 100;
  const lines = [];
  const per = (key, value) => lines.push({ key, kind: 'per_unit', value, status: value === null ? 'UNKNOWN' : 'KNOWN' });
  const pct = (key, value) => lines.push({ key, kind: 'pct_of_gross', value, status: value === null ? 'UNKNOWN' : 'KNOWN' });
  const official = channel.commission(product.family, product.priceEur);
  if (s.commissionPct !== null) pct('commission', s.commissionPct);
  else if (!official || official.pct === null) pct('commission', null);
  else if (official.base === 'total') { pct('commission', official.pct); if (official.fixed) per('commission_fixed', official.fixed); }
  else per('commission', Math.round(product.priceEur * official.pct + (official.fixed ?? 0) * 100) / 100);
  if (s.paymentPct !== null || s.paymentFixedEur !== null) { pct('payment', s.paymentPct ?? 0); per('payment_fixed', s.paymentFixedEur ?? 0); }
  else if (channel.payment) { pct('payment', channel.payment.pct); if (channel.payment.fixed) per('payment_fixed', channel.payment.fixed); }
  else pct('payment', null);
  per('shipping', s.shippingCostEur);
  per('packaging', s.packagingEur);
  if (PERSONALISABLE.has(product.family)) {
    per('personalisation', inputs.families?.[product.family]?.personalisationEur ?? null);
    // production time of a personalised piece: the family's declared minutes x the declared hourly cost; either one missing = UNKNOWN (never 0)
    const minutes = inputs.families?.[product.family]?.productionMinutes ?? null; const hourly = inputs.hourlyCostEur ?? null;
    per('production_time', minutes === null || hourly === null ? null : Math.round((minutes / 60) * hourly * 100) / 100);
  }
  const e = unitEconomics({ sellingPriceGross: gross, vatRatePct: vat, landedPerUnitMinor: product.unitCostEur === null ? null : Math.round(product.unitCostEur * 100), lines });
  const missing = [...new Set([...(product.unitCostEur === null ? ['unit_cost'] : []), ...e.unknownLines.map((k) => k.replace('_fixed', ''))])];
  const contribution = eur(e.contributionMinor);
  const monthly = s.monthlyFeeEur ?? 0;
  return {
    status: contribution === null ? 'MARGIN_NOT_COMPUTABLE' : missing.length ? 'PROVISIONAL' : 'DOCUMENTED', missing, contributionEur: contribution,
    contributionPct: e.contributionPct === null ? null : Math.round(e.contributionPct * 1000) / 10,
    netRevenueEur: eur(e.netRevenueMinor), vatRatePct: vat, vatDeclared: inputs.vatRatePct != null, breakEvenEur: eur(e.breakEvenGrossMinor),
    maxAcquisitionEur: contribution !== null && contribution > 0 ? contribution : null, // before advertising: above this, each sale loses money
    monthlyFeeEur: monthly, salesToCoverMonthlyFee: monthly > 0 && contribution > 0 ? Math.ceil(monthly / contribution) : null,
    lines: e.lines.map((l) => ({ key: l.key, amountEur: eur(l.amountMinor), known: l.amountMinor !== null })), settings: s,
  };
}

/** The product a family is compared with: the best seller that has a price and a cost, else the best seller with a price, else the first. */
export function representativeProduct(list) {
  const units = (p) => p.online.units + p.store.units;
  const sorted = [...list].sort((a, b) => units(b) - units(a) || a.title.localeCompare(b.title));
  return sorted.find((p) => p.priceEur > 0 && p.unitCostEur !== null) ?? sorted.find((p) => p.priceEur > 0) ?? sorted[0] ?? null;
}

function evidenceFor(inputs, channelId, family) {
  const list = (inputs.evidence ?? []).filter((e) => e.channel === channelId && e.family === family);
  const prices = list.filter((e) => e.proof_type === 'competitor_price').map((e) => e.priceEur);
  return { list, demand: list.filter((e) => e.proof_type === 'demand').length, conditions: list.filter((e) => e.proof_type === 'conditions').length, competitors: prices.length ? { count: prices.length, minEur: Math.min(...prices), medianEur: median(prices), maxEur: Math.max(...prices) } : null };
}

export /** The merchant's declared weekly production capacity: the product's own, otherwise its family's. Never assumed. */
const capacityOf = (inputs, productId, family) => inputs?.products?.[productId]?.weeklyCapacity ?? inputs?.families?.[family]?.weeklyCapacity ?? null;

function assess({ family, group, channel, inputs, familyOnlineUnits }) {
  const product = representativeProduct(group);
  const units = group.reduce((a, p) => ({ online: a.online + p.online.units, store: a.store + p.store.units }), { online: 0, store: 0 });
  const stocks = group.map((p) => p.stock).filter((q) => q !== null);
  const stock = stocks.length ? stocks.reduce((a, b) => a + Math.max(0, b), 0) : null;
  const economics = saleEconomics({ product, channel, inputs });
  const proof = evidenceFor(inputs, channel.id, family);
  const settings = economics.settings;
  const blockers = []; const todo = [];

  if (channel.excluded?.includes(family)) blockers.push('Cette catégorie n’est pas admise sur ce canal.');
  if (family === 'electronics' && channel.electronicsRule && !settings.compliance) blockers.push('Obligations des produits électriques (REP, piles, Recupel) non confirmées pour ce canal.');
  if (stock !== null && stock <= 0 && !PERSONALISABLE.has(family)) blockers.push('Aucun stock disponible pour ces produits.');
  if (economics.contributionEur !== null && economics.contributionEur <= 0) blockers.push('La vente perd de l’argent, même avant les coûts encore manquants.');
  if (channel.monthlyFeeEur > 0 && units.online + units.store === 0) blockers.push('Abonnement mensuel pour une gamme sans aucune vente sur la période.');

  // demand: the merchant's own online sales count for the own store (and the channels that sell on it); any channel can add sourced demand evidence
  const own = channel.id === 'own_store' || channel.sellsOnOwnStore ? units.online : 0;
  const evidence = own >= 5 || proof.demand >= 2 || (own >= 1 && proof.demand >= 1) ? 'fortes' : own >= 1 || proof.demand >= 1 || (channel.id !== 'own_store' && familyOnlineUnits + units.store >= 10 && proof.competitors) ? 'moyennes' : 'faibles';
  const hasDemandSignal = own >= 1 || proof.demand >= 1;

  const capacity = capacityOf(inputs, product.id, family);
  if (stock === null) todo.push('Stock non lu pour ces produits.');
  if (PERSONALISABLE.has(family) && capacity === null) todo.push('Capacité de production par semaine à saisir.');
  const feasibility = channel.effort === 'high' ? 'faible' : channel.effort === 'low' && stock !== 0 ? 'forte' : 'moyenne';

  let competition = null;
  if (proof.competitors && product.priceEur > 0) {
    const gap = Math.round(((product.priceEur - proof.competitors.medianEur) / proof.competitors.medianEur) * 100);
    competition = { ...proof.competitors, gapPct: gap, position: gap > 10 ? 'au-dessus' : gap < -10 ? 'en dessous' : 'proche' };
    if (competition.position === 'au-dessus') todo.push(`Votre prix est ${gap} % au-dessus de la médiane des concurrents relevés.`);
  } else todo.push('Aucun prix concurrent relevé.');
  if (!hasDemandSignal) todo.push('Aucune preuve de demande pour ce canal.');
  if (economics.missing.includes('unit_cost')) todo.push('Marge exacte non calculable : coût d’achat séparé non renseigné (facultatif, il ne bloque pas la recommandation).');
  for (const m of economics.missing) if (m !== 'unit_cost') todo.push(`À saisir : ${MISSING_LABEL[m] ?? m}.`);
  if (!channel.sellsOnOwnStore && channel.id !== 'own_store') todo.push(...channel.needs.map((n) => `Prérequis : ${n}.`));

  const risk = blockers.length ? 'élevé' : channel.risk === 'faible' && competition?.position === 'au-dessus' ? 'moyen' : channel.risk;
  // 'inconnu' (blocking): no Shopify price, or a platform commission nobody gave. 'non calculé' (not blocking): only the margin is missing.
  const economic = !(product.priceEur > 0) || economics.missing.includes('commission') ? 'inconnu' : economics.contributionEur === null ? 'non calculé' : economics.contributionEur <= 0 ? 'négatif' : economics.contributionPct >= 30 ? 'fort' : 'faible';

  let verdict;
  if (blockers.length) verdict = 'ADVISED_AGAINST';
  else if (economic === 'inconnu' || !hasDemandSignal && evidence === 'faibles') verdict = 'DATA';
  else if ((economic === 'fort' || economic === 'non calculé') && evidence === 'fortes' && risk === 'faible' && feasibility !== 'faible' && hasDemandSignal) verdict = 'RECOMMENDED';
  else if (hasDemandSignal || evidence !== 'faibles') verdict = 'TEST';
  else verdict = 'DATA';

  return {
    id: `${family}:${channel.id}`, family, familyLabel: FAMILIES[family], channel: channel.id, channelLabel: channel.label, kind: channel.kind, countries: channel.countries, missionChannel: channel.mission,
    verdict, verdictLabel: VERDICTS[verdict], axes: { economics: economic, feasibility, risk, evidence },
    rentability: economics.status, economics: { ...economics, settings: undefined }, competition, demand: { ownOnlineUnits: units.online, ownStoreUnits: units.store, sourcedEvidence: proof.demand },
    stock, capacity, blockers, todo: [...new Set(todo)], products: group.length,
    product: { id: product.id, title: product.title, imageUrl: product.imageUrl, priceEur: product.priceEur, priceSource: product.priceSource, unitCostEur: product.unitCostEur, costSource: product.costSource },
    sources: [{ title: 'Conditions officielles de la plateforme', url: channel.source.url, consultedAt: channel.source.consultedAt }, ...proof.list.map((e) => ({ id: e.id, title: e.title, url: e.url, publisher: e.publisher, date: e.date, proofType: e.proof_type, priceEur: e.priceEur ?? null }))],
  };
}

/** Every (family the merchant sells) x (channel), ranked: verdict first, then contribution (unknown last), then the family's sales. */
export function buildOpportunities({ facts, inputs }) {
  const groups = new Map(FAMILY_KEYS.map((f) => [f, facts.products.filter((p) => p.family === f)]));
  const rows = [];
  for (const [family, group] of groups) {
    if (!group.length) continue;
    const familyOnlineUnits = group.reduce((a, p) => a + p.online.units, 0);
    for (const channel of CHANNELS) rows.push(assess({ family, group, channel, inputs, familyOnlineUnits }));
  }
  const sales = (r) => r.demand.ownOnlineUnits + r.demand.ownStoreUnits;
  return rows.sort((a, b) => ORDER[a.verdict] - ORDER[b.verdict] || sales(b) - sales(a) || (b.economics.contributionEur ?? -Infinity) - (a.economics.contributionEur ?? -Infinity) || a.id.localeCompare(b.id));
}

/** The draft of a Croissance mission for one opportunity: facts only; what is not known is left blank for the person to fill. */
export function missionInputFor(o) {
  if (!o || o.verdict === 'ADVISED_AGAINST') return null;
  return {
    objective: `Tester la vente de « ${o.familyLabel} » sur ${o.channelLabel}`,
    problem: o.demand.ownOnlineUnits ? `${o.demand.ownOnlineUnits} pièce(s) vendue(s) en ligne et ${o.demand.ownStoreUnits} en boutique sur 12 mois.` : `Aucune vente en ligne de cette gamme sur 12 mois (${o.demand.ownStoreUnits} pièce(s) en boutique).`,
    products: [{ title: o.product.title }],
    audience: null, budgetEur: null, period: { from: null, to: null },
    arguments: [], channels: [o.missionChannel],
    tasks: o.todo.slice(0, 12),
    constraints: ['Produits existants uniquement', 'Aucune publication, ouverture de compte ni dépense sans validation', ...(o.rentability === 'DOCUMENTED' ? [] : o.rentability === 'MARGIN_NOT_COMPUTABLE' ? ['Marge exacte non calculée : recommandation fondée sur le prix Shopify, la demande, la concurrence, le stock et la faisabilité'] : ['Rentabilité provisoire : des coûts manquent'])],
  };
}

export const AGENT_VIEW_MAX = 20;
export const UNSOLD_LISTED = 40;
export const CAPACITY_UNKNOWN = 'inconnue : non renseignée par le commerçant';
/**
 * What Market Opportunity receives about the merchant's outlets: the Shopify selling prices, demand, competition, stock, feasibility and the
 * deterministic verdicts. NO purchase cost, declared cost or margin amount (the agent has no Finance right).
 */
export function agentView({ facts, opportunities, inputs = null }) {
  const sold = opportunities.filter((o) => o.demand.ownOnlineUnits + o.demand.ownStoreUnits > 0);
  const outlets = sold.filter((o) => o.verdict !== 'ADVISED_AGAINST').slice(0, AGENT_VIEW_MAX).map((o) => ({
    outlet: o.channelLabel, family: o.familyLabel, countries: o.countries, verdict: o.verdictLabel,
    feasibility: o.axes.feasibility, risk: o.axes.risk, evidence: o.axes.evidence,
    exactMargin: o.economics.contributionEur === null ? 'non calculable avec les données disponibles' : 'calculée dans Nordla, non transmise',
    shopifyPriceEur: o.product.priceEur, comparedProduct: o.product.title,
    unitsOnline12m: o.demand.ownOnlineUnits, unitsStore12m: o.demand.ownStoreUnits, externalDemandProofs: o.demand.sourcedEvidence,
    competition: o.competition ? { observedPrices: o.competition.count, medianEur: o.competition.medianEur, ourPosition: o.competition.position } : 'aucun prix concurrent relevé',
    stock: o.stock, weeklyCapacity: o.capacity ?? CAPACITY_UNKNOWN,
    toCheck: o.todo.filter((t) => !t.startsWith('À saisir')).slice(0, 4),
  }));
  const units = (p) => p.online.units + p.store.units;
  const bestSellers = [...facts.products].filter((p) => units(p) > 0).sort((a, b) => units(b) - units(a)).slice(0, 20)
    .map((p) => ({ title: p.title, shopifyPriceEur: p.priceEur, unitsOnline12m: p.online.units, unitsStore12m: p.store.units, stock: p.stock, weeklyCapacity: capacityOf(inputs, p.id, p.family) ?? CAPACITY_UNKNOWN }));
  // existing products with no sale on the 12 months: named (never dropped in silence), with the count when they do not all fit
  const silent = facts.products.filter((p) => units(p) === 0);
  const withoutSales = { count: silent.length, listed: silent.slice(0, UNSOLD_LISTED).map((p) => ({ title: p.title, shopifyPriceEur: p.priceEur, stock: p.stock, weeklyCapacity: capacityOf(inputs, p.id, p.family) ?? CAPACITY_UNKNOWN })) };
  return {
    status: 'OK', currency: facts.currency, period: facts.period, stockReadAt: facts.stockReadAt, productsWithoutSales12m: withoutSales,
    priceRule: 'Le prix de vente Shopify est fixé par le commerçant en tenant compte du coût du produit, de l’expédition et des autres coûts. Un coût d’achat séparé absent ne bloque rien ; aucune marge ne doit être inventée.',
    priceMeaning: 'prix de vente TTC observé sur les ventes Shopify (ou saisi par le commerçant) ; null = aucun prix connu',
    outlets, bestSellers,
    // facts taken from OFFICIAL platform pages (url given): a secondary source never overrides them; country support is not the merchant's own eligibility
    channelFacts: CHANNELS.filter((c) => c.official).map((c) => ({ outlet: c.label, fact: c.official, officialPage: c.source.url, pageReadByNordla: c.source.consultedAt !== null })),
    advisedAgainst: sold.filter((o) => o.verdict === 'ADVISED_AGAINST').slice(0, 10).map((o) => ({ outlet: o.channelLabel, family: o.familyLabel, why: o.blockers.slice(0, 2) })),
  };
}
