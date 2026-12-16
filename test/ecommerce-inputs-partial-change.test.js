// A partial change can never erase existing declared data silently (validation 2026-12-16: a family change with only productionMinutes used to REPLACE the whole family).
import test from 'node:test';
import assert from 'node:assert/strict';
import { applyChange, emptyInputs } from '../src/ecommerce/core/inputs.js';

const base = () => {
  let i = emptyInputs();
  i = applyChange(i, { family: { id: 'phone_case', personalisationEur: 1, weeklyCapacity: 250, productionMinutes: 6 } });
  i = applyChange(i, { channel: { id: 'own_store', shippingCostEur: 4.37, packagingEur: 0.83, paymentPct: 1.5, compliance: true } });
  return applyChange(i, { product: { id: 'p1', priceEur: 25, unitCostEur: 7.77 } });
};

test('PC-1 a partial FAMILY change keeps every field it does not mention; only the mentioned one changes', () => {
  const n = applyChange(base(), { family: { id: 'phone_case', productionMinutes: 8 } });
  assert.deepEqual(n.families.phone_case, { personalisationEur: 1, weeklyCapacity: 250, productionMinutes: 8 });
});

test('PC-2 a field SENT EMPTY becomes unknown again (removed, never 0) and the others stay', () => {
  for (const empty of ['', null]) {
    const n = applyChange(base(), { family: { id: 'phone_case', productionMinutes: empty } });
    assert.deepEqual(n.families.phone_case, { personalisationEur: 1, weeklyCapacity: 250 }, `empty=${JSON.stringify(empty)}`);
    assert.ok(!('productionMinutes' in n.families.phone_case));
  }
});

test('PC-3 a partial CHANNEL change keeps the other fields and the compliance flag; an emptied field is unknown', () => {
  const n = applyChange(base(), { channel: { id: 'own_store', packagingEur: 1.1 } });
  assert.deepEqual(n.channels.own_store, { shippingCostEur: 4.37, packagingEur: 1.1, paymentPct: 1.5, compliance: true });
  const m = applyChange(base(), { channel: { id: 'own_store', shippingCostEur: '' } });
  assert.deepEqual(m.channels.own_store, { packagingEur: 0.83, paymentPct: 1.5, compliance: true });
  const c = applyChange(base(), { channel: { id: 'own_store', compliance: false } });
  assert.ok(!('compliance' in c.channels.own_store) && c.channels.own_store.shippingCostEur === 4.37);
});

test('PC-4 a FULL form (all fields sent, some empty) behaves as before: what is sent is the new state of those fields', () => {
  const n = applyChange(base(), { family: { id: 'phone_case', personalisationEur: '', weeklyCapacity: 100, productionMinutes: '' } });
  assert.deepEqual(n.families.phone_case, { weeklyCapacity: 100 });
});

test('PC-5 other declared data is untouched by a family or channel change (vat, hourly cost, products, other families, evidence)', () => {
  let i = applyChange(base(), { vatRatePct: 21 }); i = applyChange(i, { hourlyCostEur: 20 }); i = applyChange(i, { family: { id: 'drinkware', personalisationEur: 2, weeklyCapacity: 30 } });
  const n = applyChange(i, { family: { id: 'phone_case', productionMinutes: 9 } });
  assert.equal(n.vatRatePct, 21); assert.equal(n.hourlyCostEur, 20); assert.deepEqual(n.families.drinkware, { personalisationEur: 2, weeklyCapacity: 30 }); assert.deepEqual(n.products.p1, { priceEur: 25, unitCostEur: 7.77 });
  assert.deepEqual(i.families.phone_case, { personalisationEur: 1, weeklyCapacity: 250, productionMinutes: 6 }, 'the stored value is not mutated');
});

test('PC-6 validation is unchanged: an unknown field or a value out of range is still refused', () => {
  assert.throws(() => applyChange(base(), { family: { id: 'phone_case', secretCost: 1 } }), { code: 'FIELD_UNKNOWN' });
  assert.throws(() => applyChange(base(), { family: { id: 'phone_case', productionMinutes: 100000 } }), { code: 'VALUE_OUT_OF_RANGE' });
  assert.throws(() => applyChange(base(), { channel: { id: 'own_store', commissionPct: 999 } }), { code: 'VALUE_OUT_OF_RANGE' });
});
