// Comparable-company ranking. SYNTHETIC profiles only. Weights and levels are provisional: the tests check the logic and
// the explanations, not that the thresholds are right.
import test from 'node:test';
import assert from 'node:assert/strict';
import { scoreComparable, rankComparables, COMPARABILITY_LEVELS, PROVISIONAL_WEIGHTS } from '../src/brand-strategist/comparables.js';

const MERCHANT = {
  sector: 'PERSONAL_GIFTS', product: 'PHONE_CASE', sales_model: 'OMNICHANNEL', country: 'BE',
  maturity: 'ESTABLISHED', seasonality: ['NOV_DEC', 'FEB'],
};

test('weights sum to 100 and are marked provisional', () => {
  const total = Object.values(PROVISIONAL_WEIGHTS).reduce((a, b) => a + b, 0);
  assert.equal(total, 100);
  const r = scoreComparable(MERCHANT, { ...MERCHANT, id: 'x' });
  assert.equal(r.provisional, true);
  assert.match(r.version, /provisional/);
});

test('same sector, different sales model: never STRONG, the difference is explained', () => {
  const ref = { ...MERCHANT, sales_model: 'B2B_BULK' };
  const r = scoreComparable(MERCHANT, ref);
  assert.equal(r.ok, true);
  assert.notEqual(r.level, COMPARABILITY_LEVELS.STRONG_REFERENCE);
  assert.ok(r.differences.some((d) => d.dimension === 'sales_model' && d.match === 'DIFFERENT'));
  assert.ok(r.similarities.some((s) => s.dimension === 'sector'));
});

test('same product, different non-EU country and adjacent maturity: partial match is shown as partial', () => {
  const ref = { ...MERCHANT, country: 'US', maturity: 'NEW' };
  const r = scoreComparable(MERCHANT, ref);
  assert.equal(r.ok, true);
  assert.ok(r.differences.some((d) => d.dimension === 'country' && d.match === 'DIFFERENT'));
  assert.ok(r.differences.some((d) => d.dimension === 'maturity' && d.match === 'PARTIAL'));
  assert.equal(r.score, 80); // sector 30 + product 25 + sales 15 + country 0 + maturity 5 + seasonality 5
  assert.equal(r.level, COMPARABILITY_LEVELS.USABLE_REFERENCE);
});

test('different sector is NOT_COMPARABLE whatever the other dimensions say', () => {
  const ref = { ...MERCHANT, sector: 'INDUSTRIAL_PARTS' };
  const r = scoreComparable(MERCHANT, ref);
  assert.equal(r.level, COMPARABILITY_LEVELS.NOT_COMPARABLE);
});

test('blockers do not depend on weights (sensitivity)', () => {
  const ref = { ...MERCHANT, product: 'MUG' };
  const heavySector = { sector: 1, product: 1, sales_model: 97, country: 0, maturity: 0, seasonality: 1 };
  assert.equal(scoreComparable(MERCHANT, ref, { weights: heavySector }).level, COMPARABILITY_LEVELS.NOT_COMPARABLE);
});

test('missing data is reported, not counted as a match', () => {
  const ref = { sector: 'PERSONAL_GIFTS', country: 'BE', maturity: 'ESTABLISHED', seasonality: ['NOV_DEC', 'FEB'] };
  const r = scoreComparable(MERCHANT, ref);
  assert.deepEqual(r.missing.sort(), ['product', 'sales_model']);
  assert.equal(r.coverage, 0.6);
  assert.equal(r.score, 100); // computed on known dimensions only
  assert.notEqual(r.level, COMPARABILITY_LEVELS.STRONG_REFERENCE); // coverage below 80%
});

test('too little known data gives INSUFFICIENT_DATA even with a perfect partial score', () => {
  const r = scoreComparable(MERCHANT, { sector: 'PERSONAL_GIFTS' });
  assert.equal(r.coverage, 0.3);
  assert.equal(r.level, COMPARABILITY_LEVELS.INSUFFICIENT_DATA);
});

test('a reference identical to the merchant has no declared difference and is flagged', () => {
  const r = scoreComparable(MERCHANT, { ...MERCHANT });
  assert.equal(r.differences.length, 0);
  assert.match(r.must_declare_difference, /AUCUNE DIFFÉRENCE/);
});

test('merchant data cannot be used as a comparable', () => {
  const r = scoreComparable(MERCHANT, { ...MERCHANT, merchant_ref: 'autre-marchand' });
  assert.equal(r.ok, false);
  assert.ok(r.errors.some((e) => /between merchants/.test(e)));
});

test('personal data in a profile is refused', () => {
  const r = scoreComparable(MERCHANT, { ...MERCHANT, sector: 'contact : client@example.com' });
  assert.equal(r.ok, false);
  assert.ok(r.errors.some((e) => /personal data/.test(e)));
});

test('ranking: level first, then score, deterministic on ties', () => {
  const refs = [
    { id: 'C-not', ...MERCHANT, sector: 'INDUSTRIAL_PARTS' },
    { id: 'B-usable', ...MERCHANT, country: 'US', maturity: 'NEW' },
    { id: 'A-usable-b2b', ...MERCHANT, sales_model: 'B2B_BULK' },
    { id: 'D-missing', sector: 'PERSONAL_GIFTS', country: 'BE', maturity: 'ESTABLISHED', seasonality: ['NOV_DEC', 'FEB'] },
  ];
  const first = rankComparables(MERCHANT, refs).map((x) => x.id);
  const second = rankComparables(MERCHANT, refs).map((x) => x.id);
  assert.deepEqual(first, second);
  assert.equal(first[first.length - 1], 'C-not');
  assert.equal(first[0], 'D-missing'); // USABLE with score 100 on known dimensions
});
