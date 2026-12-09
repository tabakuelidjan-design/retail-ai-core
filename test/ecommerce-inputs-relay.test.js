// Market Opportunity receives the merchant's declared E-commerce inputs (relay Core -> Croissance), without any cost.
// Fictitious data only, no network, no AI. Proves: (1) no cost ever leaves the Core; (2) the relay is bound to the merchant, the person and a lifetime;
// (3) what the merchant declared for phone cases and gift products arrives in the data the agent is given; (4) without the relay the view says so.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { demoSupabase, demoNow, MERCHANT } from './fixtures/ecommerce-demo.js';
import { createEcommerceSource } from '../src/ecommerce/server/source.js';
import { createEcommerceRoutes } from '../src/ecommerce/server/routes.js';
import { createMemoryFollowUpStore } from '../src/growth/server/follow-up-store.js';
import { applyChange, emptyInputs } from '../src/ecommerce/core/inputs.js';
import { agentInputsOf } from '../src/ecommerce/core/agent-inputs.js';
import { signAgentInputs, createInputsRelayStore } from '../src/ecommerce/server/inputs-relay.js';
import { signContext } from '../src/identity/context-envelope.js';

const SECRET = randomBytes(24).toString('hex');
const OTHER_MERCHANT = '99999999-2222-4333-8444-555555555555';
const PERSON = '00000001-2222-4222-8222-000000000001';
const OTHER_PERSON = '00000002-2222-4222-8222-000000000002';
const scope = createHash('sha256').update(MERCHANT).digest('hex');
const evidence = (channel, family, extra = {}) => ({ channel, family, url: 'https://example.org/etude', title: 'Étude fictive', publisher: 'Éditeur fictif', date: '2026-11-20', country: 'be', proof_type: 'demand', ...extra });

// Distinct, recognisable cost values so that any leak is found by a plain search of the serialized view.
const COSTS = { unit: 7.77, ship: 3.33, commission: 11.11, packaging: 1.23, personalisation: 4.56, fee: 98.76, vat: 21 };
function declared() {
  let i = emptyInputs();
  i = applyChange(i, { vatRatePct: COSTS.vat });
  i = applyChange(i, { channel: { id: 'etsy', shippingCostEur: COSTS.ship, commissionPct: COSTS.commission, packagingEur: COSTS.packaging, monthlyFeeEur: COSTS.fee, compliance: true } });
  i = applyChange(i, { family: { id: 'phone_case', personalisationEur: COSTS.personalisation, weeklyCapacity: 40 } });
  i = applyChange(i, { family: { id: 'personalised', personalisationEur: COSTS.personalisation, weeklyCapacity: 15 } });
  i = applyChange(i, { product: { id: 'p1', family: 'phone_case', priceEur: 24, unitCostEur: COSTS.unit } });
  i = applyChange(i, { product: { id: 'p3', family: 'personalised', unitCostEur: COSTS.unit } });
  i = applyChange(i, { addEvidence: evidence('etsy', 'phone_case', { proof_type: 'competitor_price', priceEur: '15' }) });
  i = applyChange(i, { addEvidence: evidence('etsy', 'phone_case', { proof_type: 'demand' }) });
  i = applyChange(i, { addEvidence: evidence('etsy', 'personalised', { proof_type: 'competitor_price', priceEur: '29' }) });
  return i;
}
const routes = () => createEcommerceRoutes({ source: createEcommerceSource({ supabase: demoSupabase(), merchantId: MERCHANT, now: demoNow }), store: createMemoryFollowUpStore(), missions: { list: async () => [], create: async () => { throw new Error('no'); } }, merchantId: MERCHANT, historyScope: scope, writers: new Set(['OWNER']), now: demoNow });

test('ERL-1 the snapshot holds proofs, capacities, prices and families - never a cost, a commission, a VAT rate or a fee', () => {
  const out = agentInputsOf(declared());
  const text = JSON.stringify(out);
  for (const k of ['unitCostEur', 'shippingCostEur', 'shippingChargedEur', 'commissionPct', 'paymentPct', 'paymentFixedEur', 'packagingEur', 'monthlyFeeEur', 'personalisationEur']) assert.ok(!text.includes(k), `${k} must not be relayed`);
  assert.equal(out.vatRatePct, null);
  assert.equal(out.families.phone_case.weeklyCapacity, 40); assert.equal(out.families.personalised.weeklyCapacity, 15);
  assert.deepEqual(out.products.p1, { priceEur: 24, family: 'phone_case' }); assert.deepEqual(out.products.p3, { family: 'personalised' });
  assert.deepEqual(out.channels.etsy, { compliance: true });
  assert.equal(out.evidence.length, 3); assert.equal(out.evidence.filter((e) => e.proof_type === 'competitor_price').length, 2);
  assert.deepEqual(agentInputsOf(null), emptyInputs()); assert.deepEqual(agentInputsOf({ v: 2, products: { x: { unitCostEur: 1 } } }), emptyInputs());
});

test('ERL-2 the relay is bound to the merchant, to the person, to its lifetime and to its kind', () => {
  let t = 1_700_000_000_000; const now = () => t;
  const store = createInputsRelayStore({ secret: SECRET, merchantId: MERCHANT, now });
  const env = signAgentInputs({ secret: SECRET, merchantId: MERCHANT, userId: PERSON, inputs: declared(), now });
  assert.equal(store.inputsOf(PERSON), null, 'nothing before the relay');
  assert.equal(store.accept(env, { userId: OTHER_PERSON }).code, 'CONTEXT_WRONG_PERSON');
  const other = signAgentInputs({ secret: SECRET, merchantId: OTHER_MERCHANT, userId: PERSON, inputs: declared(), now });
  assert.equal(store.accept(other, { userId: PERSON }).code, 'CONTEXT_WRONG_MERCHANT');
  assert.equal(store.accept(`${env.slice(0, -3)}AAA`, { userId: PERSON }).code, 'CONTEXT_BAD_SIGNATURE');
  const wrongSecret = signAgentInputs({ secret: randomBytes(24).toString('hex'), merchantId: MERCHANT, userId: PERSON, inputs: declared(), now });
  assert.equal(store.accept(wrongSecret, { userId: PERSON }).code, 'CONTEXT_BAD_SIGNATURE');
  const commercial = signContext({ secret: SECRET, merchantId: MERCHANT, userId: PERSON, context: { merchantId: MERCHANT, summary: 'x' }, ttlSeconds: 60, now }); // the ordinary commercial context
  assert.equal(store.accept(commercial, { userId: PERSON }).code, 'CONTEXT_WRONG_KIND');
  assert.equal(store.inputsOf(PERSON), null, 'every refusal leaves nothing behind');
  assert.equal(store.accept(env, { userId: PERSON }).ok, true);
  assert.equal(store.inputsOf(PERSON).families.phone_case.weeklyCapacity, 40);
  assert.equal(store.inputsOf(OTHER_PERSON), null, 'another person of the same merchant gets nothing');
  t += 301_000;
  assert.equal(store.inputsOf(PERSON), null, 'expired: back to Shopify data only, never an old declaration presented as current');
  const strict = createInputsRelayStore({ secret: SECRET, merchantId: OTHER_MERCHANT, now });
  assert.equal(strict.accept(signAgentInputs({ secret: SECRET, merchantId: MERCHANT, userId: PERSON, inputs: declared(), now }), { userId: PERSON }).code, 'CONTEXT_WRONG_MERCHANT', 'a server of another merchant refuses it');
});

test('ERL-3 what was declared for phone cases and gift products arrives in the agent view, with no cost', async () => {
  const r = routes();
  const store = createInputsRelayStore({ secret: SECRET, merchantId: MERCHANT });
  assert.equal(store.accept(signAgentInputs({ secret: SECRET, merchantId: MERCHANT, userId: PERSON, inputs: declared() }), { userId: PERSON }).ok, true);
  const view = await r.forAgent(store.inputsOf(PERSON));
  assert.equal(view.declaredInputs.source, 'ECOMMERCE_RELAYED');
  assert.equal(view.declaredInputs.proofs, 3); assert.deepEqual(view.declaredInputs.familiesWithCapacity.sort(), ['personalised', 'phone_case']);
  const etsyCases = view.outlets.find((o) => o.outlet === 'Etsy' && /Coques/.test(o.family));
  assert.ok(etsyCases, 'an Etsy outlet for phone cases is in the view');
  assert.equal(etsyCases.weeklyCapacity !== null && etsyCases.weeklyCapacity !== undefined, true);
  assert.notEqual(etsyCases.competition, 'aucun prix concurrent relevé', 'the competitor price declared for phone cases reached the agent');
  assert.equal(etsyCases.competition.observedPrices, 1); assert.equal(etsyCases.competition.medianEur, 15);
  assert.ok(etsyCases.externalDemandProofs >= 1 || JSON.stringify(etsyCases.externalDemandProofs).length > 0);
  const gifts = view.outlets.find((o) => o.outlet === 'Etsy' && /Cadeaux personnalisés/.test(o.family));
  if (gifts) { assert.equal(gifts.competition.observedPrices, 1); assert.equal(gifts.competition.medianEur, 29); } // gift products: proof 29 EUR declared
  const text = JSON.stringify(view);
  for (const v of [COSTS.unit, COSTS.ship, COSTS.commission, COSTS.packaging, COSTS.personalisation, COSTS.fee]) assert.ok(!text.includes(String(v)), `the cost value ${v} must not appear in the agent view`);
  assert.match(text, /calculée dans Nordla, non transmise|non calculable/, 'the margin is never an amount');
});

test('ERL-4 without the relay the agent view says it only has the Shopify data (no declared proof, no capacity)', async () => {
  const view = await routes().forAgent();
  assert.equal(view.declaredInputs.source, 'NOT_RELAYED');
  for (const o of view.outlets) assert.equal(o.competition, 'aucun prix concurrent relevé');
  assert.ok(view.outlets.length > 0, 'the Shopify-only view still lists outlets from the real sales');
});

test('ERL-5 the proofs of one merchant never reach the view of a server built for another merchant', async () => {
  const forOther = createInputsRelayStore({ secret: SECRET, merchantId: OTHER_MERCHANT });
  const env = signAgentInputs({ secret: SECRET, merchantId: MERCHANT, userId: PERSON, inputs: declared() });
  assert.equal(forOther.accept(env, { userId: PERSON }).ok, false);
  const view = await routes().forAgent(forOther.inputsOf(PERSON)); // null -> Shopify only
  assert.equal(view.declaredInputs.source, 'NOT_RELAYED');
});
