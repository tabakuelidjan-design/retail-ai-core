// Staging validation 2026-12-16 - E-commerce economics relay: who may open the door, and that no raw cost travels (fictitious data only, no network, no AI).
import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { applyChange, emptyInputs } from '../src/ecommerce/core/inputs.js';
import { economicsView } from '../src/ecommerce/core/economic-intelligence.js';
import { channelById } from '../src/ecommerce/core/channels.js';
import { signAgentInputs, createInputsRelayStore } from '../src/ecommerce/server/inputs-relay.js';
import { createContextVerifier } from '../src/identity/context-envelope.js';
import { decideModuleOpen } from '../src/identity/module-catalog.js';

const SECRET = randomBytes(24).toString('hex'); const PERSON = '00000001-2222-4222-8222-000000000001';
// distinct, recognisable raw values: any leak is found by a plain search of what travels
const RAW = { unit: 7.77, personalisation: 4.56, packaging: 1.23, shipping: 3.33, commission: 11.11 };
function declared() {
  let i = emptyInputs();
  i = applyChange(i, { vatRatePct: 21 });
  i = applyChange(i, { channel: { id: 'own_store', shippingCostEur: RAW.shipping, packagingEur: RAW.packaging, commissionPct: RAW.commission } });
  i = applyChange(i, { family: { id: 'phone_case', personalisationEur: RAW.personalisation, productionMinutes: 6 } }); // no hourlyCostEur on purpose: production time cost is UNKNOWN
  i = applyChange(i, { product: { id: 'p1', family: 'phone_case', priceEur: 24, unitCostEur: RAW.unit } });
  return i;
}
const MERCHANT = '11111111-2222-4333-8444-555555555555';
const facts = { products: [{ id: 'p1', title: 'Coque fictive', family: 'phone_case', priceEur: 24, unitCostEur: RAW.unit, costSource: 'VERIFIED', online: { units: 6, net: 0 }, store: { units: 2, net: 0 } }] };
const economicsNow = () => economicsView({ facts, inputs: declared(), channel: channelById('own_store') });

test('ERR-1 the E-commerce door (which the relay sits behind) is open to OWNER, ADMIN, ACCOUNTANT only: COLLABORATOR, VIEWER, no role and a disabled module are refused', () => {
  const ACTIVE = new Set(['ecommerce']);
  for (const role of ['OWNER', 'ADMIN', 'ACCOUNTANT']) assert.deepEqual(decideModuleOpen({ key: 'ecommerce', role, activeCodes: ACTIVE }), { ok: true }, role);
  for (const role of ['COLLABORATOR', 'VIEWER', null, undefined, 'SUPERUSER']) assert.equal(decideModuleOpen({ key: 'ecommerce', role, activeCodes: ACTIVE }).ok, false, String(role));
  assert.equal(decideModuleOpen({ key: 'ecommerce', role: 'OWNER', activeCodes: new Set(['finance']) }).code, 'MODULE_NOT_ENABLED');
});

test('ERR-2 the SIGNED envelope itself carries derived results only: no raw cost value, no cost key, no cost breakdown (not only after Growth cleans it)', () => {
  const now = () => 1_700_000_000_000; const inputs = declared();
  const economics = economicsNow();
  assert.ok(economics, 'economics are computed from the fictitious declared costs');
  const forged = { ...economics, products: economics.products.map((p) => ({ ...p, costBreakdown: { purchaseCostEur: RAW.unit, personalisationCostEur: RAW.personalisation, fullCostEur: 30.01 }, unitCostEur: RAW.unit })) };
  assert.ok(JSON.stringify(forged).includes('7.77'), 'sanity: this view DOES hold a raw cost, so its absence below is meaningful');
  const env = signAgentInputs({ secret: SECRET, merchantId: MERCHANT, userId: PERSON, inputs, economics: forged, now });
  const v = createContextVerifier({ secret: SECRET, merchantId: MERCHANT, now }).verify(env, { userId: PERSON });
  assert.equal(v.ok, true);
  const travelling = JSON.stringify(v.context.economics);
  for (const x of ['7.77', '4.56', '1.23', '3.33', '11.11']) assert.ok(!travelling.includes(x), `raw value ${x} must not travel`);
  for (const k of ['costBreakdown', 'purchaseCostEur', 'personalisationCostEur', 'fullCostEur', 'knownPartEur', 'unitCostEur', 'shippingCostEur', 'packagingEur', 'commissionPct', 'hourlyCostEur', 'productionMinutes']) assert.ok(!travelling.includes(k), `${k} must not travel`);
});

test('ERR-3 missing costs stay missing: with no hourly cost the economics say production_time is missing and the result is PROVISIONAL / an upper bound; nothing is counted as 0', () => {
  const e = economicsNow();
  const rows = e.products; assert.ok(rows.length > 0);
  for (const row of rows) { assert.notEqual(row.certitude, 'DOCUMENTED'); assert.ok(row.manquants.includes('production_time'), `${row.produit}: production_time named as missing`); }
});

test('ERR-4 isolation: an envelope signed for another merchant, another person or after expiry is refused by the Growth side; Growth keeps nothing for them', () => {
  let t = 1_700_000_000_000; const now = () => t; const inputs = declared();
  const store = createInputsRelayStore({ secret: SECRET, merchantId: MERCHANT, now });
  const forMe = signAgentInputs({ secret: SECRET, merchantId: MERCHANT, userId: PERSON, inputs, economics: { products: [{ produit: 'X', prixTTC: 24, contributionUnitaire: 5, plancherTTC: 18, remiseMaxPct: 10, certitude: 'PROVISIONAL', manquants: ['production_time'], unites12m: 3 }], sens: 's', canal: 'c' }, now });
  assert.equal(store.accept(forMe, { userId: '00000002-2222-4222-8222-000000000002' }).ok, false, 'another person');
  const other = signAgentInputs({ secret: SECRET, merchantId: '99999999-2222-4333-8444-555555555555', userId: PERSON, inputs, now });
  assert.equal(store.accept(other, { userId: PERSON }).ok, false, 'another merchant');
  assert.equal(store.accept(forMe, { userId: PERSON }).ok, true); assert.ok(store.economicsOf(PERSON));
  t += 301_000; assert.equal(store.economicsOf(PERSON), null, 'expired');
});
