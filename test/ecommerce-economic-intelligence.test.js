// Economic intelligence - FICTITIOUS shop and costs only (no HABB figure). Offline, deterministic. The engine under it is the shared one.
import test from 'node:test';
import assert from 'node:assert/strict';
import { channelById } from '../src/ecommerce/core/channels.js';
import { emptyInputs, applyChange } from '../src/ecommerce/core/inputs.js';
import { unitContribution, floorPrice, maxDiscount, personalisationProfitability, bundleEconomics, capacityCheck, prioritiseProducts, missingCostsReport } from '../src/ecommerce/core/economic-intelligence.js';

const STORE = channelById('own_store');
const full = () => {
  let i = emptyInputs();
  i = applyChange(i, { vatRatePct: 21 });
  i = applyChange(i, { channel: { id: 'own_store', shippingCostEur: 4, shippingChargedEur: 4, packagingEur: 0.8, paymentPct: 1.5, paymentFixedEur: 0.25 } });
  i = applyChange(i, { family: { id: 'drinkware', personalisationEur: 1.2, weeklyCapacity: 30 } });
  return i;
};
const bottle = { id: 'p-bottle', title: 'Gourde fictive', family: 'drinkware', priceEur: 22.5, unitCostEur: 3.3, personalised: true };

test('EI-1 complete declared costs: DOCUMENTED contribution, labour subtracted', () => {
  const noLabour = unitContribution({ product: bottle, channel: STORE, inputs: full(), production: { minutes: 0, hourlyEur: 0 } });
  const withLabour = unitContribution({ product: bottle, channel: STORE, inputs: full(), production: { minutes: 6, hourlyEur: 20 } });
  assert.equal(noLabour.certainty, 'DOCUMENTED');
  assert.equal(withLabour.labourEur, 2);
  assert.equal(Math.round((noLabour.contributionEur - withLabour.contributionEur) * 100) / 100, 2);
  assert.equal(withLabour.contributionIsUpperBound, false);
});

test('EI-2 a missing cost is never counted as 0: provisional upper bound, named', () => {
  const noPerso = applyChange(emptyInputs(), { channel: { id: 'own_store', shippingCostEur: 4, packagingEur: 0.8, paymentPct: 1.5, paymentFixedEur: 0.25 } });
  const u = unitContribution({ product: bottle, channel: STORE, inputs: noPerso, production: null });
  assert.ok(u.missing.includes('personalisation') && u.missing.includes('production_time'));
  assert.equal(u.certainty, 'PROVISIONAL'); assert.equal(u.contributionIsUpperBound, true);
});

test('EI-3 an unverified purchase cost caps certainty at PROVISIONAL', () => {
  const u = unitContribution({ product: { ...bottle, costVerified: false }, channel: STORE, inputs: full(), production: { minutes: 6, hourlyEur: 20 } });
  assert.equal(u.certainty, 'PROVISIONAL');
});

test('EI-4 unknown purchase cost: not computable, never a number', () => {
  const u = unitContribution({ product: { ...bottle, unitCostEur: null }, channel: STORE, inputs: full(), production: { minutes: 6, hourlyEur: 20 } });
  assert.equal(u.contributionEur, null); assert.equal(u.certainty, 'NOT_COMPUTABLE');
  assert.equal(floorPrice({ product: { ...bottle, unitCostEur: null }, channel: STORE, inputs: full() }).floorEur, null);
});

test('EI-5 floor price: lowest cent price that reaches the contribution; one cent lower does not', () => {
  const prod = { minutes: 6, hourlyEur: 20 };
  for (const min of [0, 3]) {
    const f = floorPrice({ product: bottle, channel: STORE, inputs: full(), production: prod, minContributionEur: min });
    assert.equal(f.status, 'DOCUMENTED');
    const at = (p) => unitContribution({ product: { ...bottle, priceEur: p }, channel: STORE, inputs: full(), production: prod }).contributionEur;
    assert.ok(at(f.floorEur) >= min); assert.ok(at(Math.round((f.floorEur - 0.01) * 100) / 100) < min);
  }
});

test('EI-6 floor with a missing cost is a MINIMUM and says so; max discount is an upper bound', () => {
  const partial = applyChange(emptyInputs(), { channel: { id: 'own_store', shippingCostEur: 4, packagingEur: 0.8, paymentPct: 1.5, paymentFixedEur: 0.25 } });
  const f = floorPrice({ product: bottle, channel: STORE, inputs: partial });
  assert.equal(f.status, 'MINIMUM_ONLY'); assert.match(f.note, /plus haut/);
  const d = maxDiscount({ product: bottle, channel: STORE, inputs: partial });
  assert.equal(d.status, 'UPPER_BOUND'); assert.ok(d.maxDiscountPct >= 0 && d.maxDiscountPct < 100);
});

test('EI-7 max discount leaves the contribution at or above the minimum, never negative percent', () => {
  const prod = { minutes: 6, hourlyEur: 20 };
  const d = maxDiscount({ product: bottle, channel: STORE, inputs: full(), production: prod, minContributionEur: 2 });
  const discounted = Math.ceil(bottle.priceEur * (1 - d.maxDiscountPct / 100) * 100) / 100;
  assert.ok(unitContribution({ product: { ...bottle, priceEur: discounted }, channel: STORE, inputs: full(), production: prod }).contributionEur >= 2 - 0.05);
  const loss = maxDiscount({ product: { ...bottle, priceEur: 5 }, channel: STORE, inputs: full(), production: prod });
  assert.equal(loss.maxDiscountPct, 0);
});

test('EI-8 personalisation: cost and the supplement that recovers it', () => {
  const r = personalisationProfitability({ product: bottle, channel: STORE, inputs: full(), production: { minutes: 6, hourlyEur: 20 }, supplementEur: 0 });
  assert.equal(r.personalisationCostEur, 1.2); assert.equal(r.extraCostEur, 3.2); assert.equal(r.minSupplementEur, 3.2);
  assert.ok(r.plainContributionEur > r.personalisedContributionEur);
});

test('EI-9 bundle: shipping and packaging once, gives up less than separate sales', () => {
  const frame = { id: 'p-frame', family: 'personalised', priceEur: 39.9, unitCostEur: 1.75, personalised: true };
  const i = applyChange(full(), { family: { id: 'personalised', personalisationEur: 1.2, weeklyCapacity: 20 } });
  const prod = { minutes: 6, hourlyEur: 20 };
  const b = bundleEconomics({ components: [bottle, frame], bundlePriceEur: 55, channel: STORE, inputs: i, production: prod });
  assert.equal(b.certainty, 'DOCUMENTED');
  assert.ok(b.contributionEur !== null && b.sumOfSeparateContributionsEur !== null);
  assert.ok(b.contributionGivenUpEur > 0, 'a 55 EUR bundle of 62.4 EUR of products gives up contribution');
  const unknown = bundleEconomics({ components: [bottle, { ...frame, unitCostEur: null }], bundlePriceEur: 55, channel: STORE, inputs: i, production: prod });
  assert.equal(unknown.contributionEur, null); assert.equal(unknown.certainty, 'NOT_COMPUTABLE');
});

test('EI-10 capacity: computed from minutes, mismatch reported not corrected, missing named', () => {
  assert.equal(capacityCheck({ minutesPerPiece: 6, availableMinutesPerWeek: 600, declaredWeeklyCapacity: 30 }).maxPiecesPerWeek, 100);
  const bad = capacityCheck({ minutesPerPiece: 30, availableMinutesPerWeek: 600, declaredWeeklyCapacity: 30 });
  assert.equal(bad.maxPiecesPerWeek, 20); assert.equal(bad.consistent, false); assert.match(bad.note, /dépasse/);
  assert.deepEqual(capacityCheck({ minutesPerPiece: 0, availableMinutesPerWeek: 600 }).missing, ['minutes_per_piece']);
});

test('EI-11 prioritisation: per production minute; unknown contribution last and unranked', () => {
  const frame = { id: 'p-frame', title: 'Cadre', family: 'personalised', priceEur: 39.9, unitCostEur: 1.75, personalised: true, minutes: 15 };
  const magnet = { id: 'p-magnet', title: 'Magnet', family: 'personalised', priceEur: 8.99, unitCostEur: 0.19, personalised: true, minutes: 2 };
  const ghost = { id: 'p-ghost', title: 'Sans coût', family: 'personalised', priceEur: 10, unitCostEur: null, personalised: true, minutes: 3 };
  const i = applyChange(full(), { family: { id: 'personalised', personalisationEur: 0.5, weeklyCapacity: 20 } });
  const r = prioritiseProducts({ products: [frame, ghost, magnet], channel: STORE, inputs: i, production: { hourlyEur: 20 } });
  assert.equal(r.rankedBy, 'contribution par minute de production');
  assert.equal(r.ranked[0].id, 'p-magnet'); assert.equal(r.ranked.at(-1).id, 'p-ghost'); assert.equal(r.ranked.at(-1).rank, null);
  assert.deepEqual(r.unrankable, ['p-ghost']);
});

test('EI-12 missing-costs report names the next cost to declare', () => {
  const r = missingCostsReport({ product: bottle, channel: STORE, inputs: emptyInputs() });
  assert.equal(r.computable, true); assert.ok(r.missing.length >= 3); assert.equal(typeof r.nextToDeclare, 'string');
});

import { economicsView } from '../src/ecommerce/core/economic-intelligence.js';
test('EI-13 expert view: derived results only, no raw cost, missing costs summarised, extra products counted', () => {
  const mk = (n, over = {}) => ({ id: `p${n}`, title: `Produit ${n}`, family: 'drinkware', priceEur: 20 + n, unitCostEur: 3.3 + n / 100, costSource: n % 2 ? 'VERIFIED' : 'UNVERIFIED', online: { units: n, net: 0 }, store: { units: 0, net: 0 }, ...over });
  const facts = { products: [...Array.from({ length: 25 }, (_, i) => mk(i + 1)), mk(99, { priceEur: null })] };
  const v = economicsView({ facts, inputs: full(), channel: STORE, production: { minutes: 6, hourlyEur: 20 } });
  assert.equal(v.products.length, 20); assert.equal(v.autresProduitsNonDetailles, 5); assert.equal(v.produitsSansPrix, 1);
  assert.equal(v.products[0].produit, 'Produit 25');
  assert.ok(v.products.some((p) => p.certitude === 'PROVISIONAL') && v.products.some((p) => p.certitude === 'DOCUMENTED'));
  const text = JSON.stringify(v);
  for (const k of ['unitCostEur', 'shippingCostEur', 'commissionPct', 'paymentPct', 'packagingEur', 'personalisationEur', 'vatRatePct', '3.3']) assert.ok(!text.includes(k), `${k} must not appear`);
  const bare = economicsView({ facts, inputs: emptyInputs(), channel: STORE });
  assert.ok(bare.coutsManquantsFrequents.some((c) => c.cout === 'production_time'));
});

test('EI-14 purchase cost, personalisation cost, full cost and contribution are four separate figures; full cost is null while a component is missing', () => {
  const prod = { minutes: 6, hourlyEur: 20 };
  const c = unitContribution({ product: bottle, channel: STORE, inputs: full(), production: prod });
  const b = c.costBreakdown;
  assert.equal(b.purchaseCostEur, 3.3); assert.equal(b.personalisationCostEur, 3.2); // 1.20 ink + 6 min x 20 EUR/h
  assert.equal(b.complete, true); assert.ok(b.fullCostEur > b.purchaseCostEur + b.personalisationCostEur);
  assert.ok(Math.abs(c.netRevenueEur - b.fullCostEur - c.contributionEur) <= 0.011, 'net revenue - full cost = contribution');
  const partial = unitContribution({ product: bottle, channel: STORE, inputs: applyChange(emptyInputs(), { channel: { id: 'own_store', packagingEur: 0.8 } }), production: null });
  assert.equal(partial.costBreakdown.fullCostEur, null); assert.equal(partial.costBreakdown.complete, false); assert.ok(partial.costBreakdown.knownPartEur >= 3.3);
  assert.equal(partial.costBreakdown.personalisationCostEur, null, 'personalisation cost unknown stays unknown, never 0');
  const noCost = unitContribution({ product: { ...bottle, unitCostEur: null }, channel: STORE, inputs: full(), production: prod });
  assert.equal(noCost.costBreakdown.purchaseCostEur, null); assert.equal(noCost.costBreakdown.fullCostEur, null);
  assert.equal(unitContribution({ product: { ...bottle, costVerified: false }, channel: STORE, inputs: full(), production: prod }).costBreakdown.purchaseCostVerified, false);
});
