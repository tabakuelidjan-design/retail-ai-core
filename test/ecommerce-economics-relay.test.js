// Derived unit economics (contribution, floor, max discount) relayed Core -> Growth for the authorised experts. Fictitious data, offline, no AI.
// Proves: the envelope carries only derived fields; a raw cost key is dropped on the Growth side; the person/merchant/lifetime binding is unchanged;
// only the Stratege and Produits read it; the view never contains a raw cost.
import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { channelById } from '../src/ecommerce/core/channels.js';
import { applyChange, emptyInputs } from '../src/ecommerce/core/inputs.js';
import { economicsView } from '../src/ecommerce/core/economic-intelligence.js';
import { signAgentInputs, createInputsRelayStore, cleanEconomics } from '../src/ecommerce/server/inputs-relay.js';

const SECRET = randomBytes(24).toString('hex');
const MERCHANT = '11111111-2222-4333-8444-555555555555';
const PERSON = '00000001-2222-4222-8222-000000000001';
const OTHER = '00000002-2222-4222-8222-000000000002';
const declared = () => {
  let i = applyChange(emptyInputs(), { vatRatePct: 21, hourlyCostEur: 20 });
  i = applyChange(i, { channel: { id: 'own_store', shippingCostEur: 4.37, shippingChargedEur: 4, packagingEur: 0.83, paymentPct: 1.5, paymentFixedEur: 0.25 } });
  return applyChange(i, { family: { id: 'drinkware', personalisationEur: 1.19, weeklyCapacity: 30, productionMinutes: 6 } });
};
const facts = { products: [{ id: 'a', title: 'Gourde fictive', family: 'drinkware', priceEur: 22.5, unitCostEur: 3.31, costSource: 'VERIFIED', online: { units: 4, net: 0 }, store: { units: 3, net: 0 } }, { id: 'b', title: 'Sans coût', family: 'drinkware', priceEur: 10, unitCostEur: null, costSource: 'MISSING', online: { units: 1, net: 0 }, store: { units: 0, net: 0 } }] };
const view = () => economicsView({ facts, inputs: declared(), channel: channelById('own_store') });

test('ER-1 production time comes from the declared family minutes and hourly cost; unknown cost stays NOT_COMPUTABLE', () => {
  const v = view();
  const a = v.products.find((p) => p.produit === 'Gourde fictive'); const b = v.products.find((p) => p.produit === 'Sans coût');
  assert.equal(a.certitude, 'DOCUMENTED'); assert.ok(a.contributionUnitaire > 0); assert.ok(a.plancherTTC > 0 && a.plancherTTC < 22.5);
  assert.equal(b.contributionUnitaire, null); assert.equal(b.certitude, 'NOT_COMPUTABLE'); assert.equal(b.plancherTTC, null);
});

test('ER-2 the signed envelope holds the derived view and no raw cost; the Growth store keeps it per person, merchant and lifetime', () => {
  let t = 1_700_000_000_000; const now = () => t;
  const env = signAgentInputs({ secret: SECRET, merchantId: MERCHANT, userId: PERSON, inputs: declared(), economics: view(), now });
  const store = createInputsRelayStore({ secret: SECRET, merchantId: MERCHANT, now });
  assert.equal(store.economicsOf(PERSON), null);
  assert.equal(store.accept(env, { userId: PERSON }).ok, true);
  const e = store.economicsOf(PERSON);
  assert.equal(e.products.length, 2);
  assert.equal(store.economicsOf(OTHER), null);
  const text = JSON.stringify(e);
  for (const v of ['4.37', '0.83', '1.19', '3.31', 'unitCostEur', 'shippingCostEur', 'packagingEur', 'personalisationEur', 'hourlyCostEur']) assert.ok(!text.includes(v), `${v} must not be relayed`);
  t += 301_000; assert.equal(store.economicsOf(PERSON), null, 'expired');
});

test('ER-3 a forged economics block cannot smuggle a raw cost: unknown keys and non-numbers are dropped', () => {
  const c = cleanEconomics({ products: [{ produit: 'X', prixTTC: 10, contributionUnitaire: 'drop', unitCostEur: 3.31, extra: { a: 1 }, manquants: ['production_time', 5] }], sens: 's', canal: 'c', unitCostEur: 9 });
  assert.equal(c.products[0].contributionUnitaire, null); assert.ok(!('unitCostEur' in c) && !('unitCostEur' in c.products[0]) && !('extra' in c.products[0]));
  assert.deepEqual(c.products[0].manquants, ['production_time', null]);
  assert.equal(cleanEconomics(null), null); assert.equal(cleanEconomics({ products: 'x' }), null);
});

test('ER-4 without economics the envelope is the former one (nothing breaks for a Core that does not send it)', () => {
  const now = () => 1_700_000_000_000; const store = createInputsRelayStore({ secret: SECRET, merchantId: MERCHANT, now });
  assert.equal(store.accept(signAgentInputs({ secret: SECRET, merchantId: MERCHANT, userId: PERSON, inputs: declared(), now }), { userId: PERSON }).ok, true);
  assert.equal(store.economicsOf(PERSON), null);
});

// ER-5 (only the Stratege and Produits read the economics) belongs to the Growth part: it needs the Growth registry state, not in this Core port.
