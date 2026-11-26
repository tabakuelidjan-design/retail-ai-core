// Declared Shopify costs (merchant_declared) are read as ESTIMATES, never as verified: the uncertainty stays in every shared metric.
import test from 'node:test';
import assert from 'node:assert/strict';
import { applyCostPolicy, COST_POLICY_DECLARED } from '../src/metrics/cost-policy.js';
import { resolveUnitCost, COST_STATUS, weakestStatus } from '../src/metrics/costs.js';

const at = new Date('2026-11-01T00:00:00Z');
const row = (over = {}) => ({ unit_cost: 12.5, currency: 'EUR', effective_from: '2026-10-01', source: 'shopify_unit_cost', validation_status: 'unverified', ...over });

test('declared merchant: a positive Shopify cost is an ESTIMATE, not verified', () => {
  const [r] = applyCostPolicy([row()], COST_POLICY_DECLARED);
  assert.equal(r.validation_status, 'estimated');
  assert.equal(resolveUnitCost([r], at, 'EUR').status, COST_STATUS.ESTIMATED);
});

test('declared merchant: the estimate keeps the margin uncertain (weakest status is not VERIFIED)', () => {
  const resolved = resolveUnitCost(applyCostPolicy([row()], COST_POLICY_DECLARED), at, 'EUR');
  assert.notEqual(weakestStatus([resolved.status]), COST_STATUS.VERIFIED);
});

test('other merchants are unchanged: the Shopify cost stays UNVERIFIED', () => {
  assert.equal(resolveUnitCost(applyCostPolicy([row()], null), at, 'EUR').status, COST_STATUS.UNVERIFIED);
});

test('purchase-invoice costs are never changed by the policy', () => {
  const [r] = applyCostPolicy([row({ source: 'purchase_invoice' })], COST_POLICY_DECLARED);
  assert.equal(r.validation_status, 'unverified');
});

test('a zero or missing Shopify cost is not turned into an estimate', () => {
  const [z] = applyCostPolicy([row({ unit_cost: 0 })], COST_POLICY_DECLARED);
  assert.equal(z.validation_status, 'unverified');
  assert.equal(resolveUnitCost([z], at, 'EUR').status, COST_STATUS.MISSING);
});

test('the input rows are not mutated', () => {
  const input = [row()];
  applyCostPolicy(input, COST_POLICY_DECLARED);
  assert.equal(input[0].validation_status, 'unverified');
});
