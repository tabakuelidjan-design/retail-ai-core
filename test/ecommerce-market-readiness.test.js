// Owner rule (01/12): the Shopify price is the selling price set with the costs in mind. No separate purchase cost must block the analysis,
// and Market Opportunity is shown as ready only when a run can really be sent. Fictitious data, simulated provider, no network.
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createHash } from 'node:crypto';
import { demoSupabase, demoTables, demoNow, MERCHANT } from './fixtures/ecommerce-demo.js';
import { createEcommerceSource } from '../src/ecommerce/server/source.js';
import { ecommerceFacts } from '../src/ecommerce/core/facts.js';
import { buildOpportunities, agentView, missionInputFor } from '../src/ecommerce/core/engine.js';
import { emptyInputs } from '../src/ecommerce/core/inputs.js';
import { mergeConfig } from '../src/metrics/config.js';
import { providerFromEnv } from '../src/growth/agents/provider.js';
import { createAgentGateway } from '../src/growth/agents/gateway.js';
import { createAgentBudget, budgetConfigFromEnv, createMemoryBudgetStore } from '../src/growth/agents/budget.js';
import { createGrowthApp } from '../src/growth/server/app.js';
import { createHostedGrowth } from '../src/growth/server/hosted.js';
import { createMemoryFollowUpStore } from '../src/growth/server/follow-up-store.js';

const noCost = () => { const t = demoTables(); t.product_costs = []; return t; };
const compute = async (tables = noCost()) => {
  const { data } = await createEcommerceSource({ supabase: demoSupabase(tables), merchantId: MERCHANT, now: demoNow })();
  const inputs = emptyInputs(); const facts = ecommerceFacts({ data, now: demoNow(), config: mergeConfig(), inputs });
  return { facts, opportunities: buildOpportunities({ facts, inputs }) };
};
const ENV = { GROWTH_AI_PROVIDER: 'anthropic', GROWTH_AI_API_KEY: 'simulated', GROWTH_AI_MODEL: 'agent-non-active', GROWTH_AI_MODEL_MARKET: 'claude-sonnet-5-5', GROWTH_AI_MONTHLY_BUDGET_EUR: '5', GROWTH_AI_PRICES_EUR_PER_MTOK: '{"claude-sonnet-5-5":[1.84,9.18]}', GROWTH_AI_SEARCH_PRICE_EUR_PER_1000: '9.2' };
const URL_A = 'https://example.be/frais';
const simulated = (sent) => async (url, init) => { sent.push(JSON.parse(init.body)); return { ok: true, status: 200, headers: new Headers(), json: async () => ({ stop_reason: 'end_turn', usage: { input_tokens: 9000, output_tokens: 500, server_tool_use: { web_search_requests: 1 } }, content: [{ type: 'web_search_tool_result', tool_use_id: 's', content: [{ type: 'web_search_result', url: URL_A, title: 'Simulé', encrypted_content: 'x' }] }, { type: 'text', text: JSON.stringify({ draft: 'Boutique en ligne : Recommandée. Marge exacte non calculable.', reason: 'simulé', limits: [], sources: [URL_A] }) }] }) }; };

test('MR-1 without any unit cost but with Shopify prices, outlets are ranked and recommended; no cost or margin is invented', async () => {
  const { facts, opportunities } = await compute();
  assert.ok(facts.products.every((p) => p.unitCostEur === null));
  const of = (id) => opportunities.find((o) => o.id === id);
  const own = of('phone_case:own_store');
  assert.equal(own.verdict, 'RECOMMENDED'); assert.equal(own.axes.economics, 'non calculé'); assert.equal(own.rentability, 'MARGIN_NOT_COMPUTABLE');
  assert.equal(own.economics.contributionEur, null); assert.equal(own.economics.maxAcquisitionEur ?? null, null); assert.equal(own.product.priceEur, 22);
  assert.ok(own.todo.some((t) => t.startsWith('Marge exacte non calculable')) && !own.todo.includes('À saisir : coût d’achat.'));
  assert.ok(opportunities.filter((o) => o.verdict === 'RECOMMENDED' || o.verdict === 'TEST').length >= 6);
  assert.match(missionInputFor(own).constraints.join(' '), /Marge exacte non calculée/);
  assert.equal(of('phone_case:bol').verdict, 'DATA', 'an unread platform commission is still missing data');
  assert.equal(of('electronics:etsy').verdict, 'ADVISED_AGAINST', 'eligibility rules are unchanged');
});

test('MR-2 without a Shopify price nothing is recommended', async () => {
  const t = noCost(); t.order_lines = t.order_lines.map((l) => ({ ...l, unit_price: 0 }));
  const { opportunities } = await compute(t);
  assert.ok(opportunities.filter((o) => o.verdict !== 'ADVISED_AGAINST').every((o) => o.verdict === 'DATA' && o.axes.economics === 'inconnu'));
});

test('MR-3 the agent view carries prices, demand, competition, stock and feasibility, and no cost or margin amount', async () => {
  for (const tables of [noCost(), demoTables()]) {
    const view = agentView(await compute(tables));
    assert.equal(view.status, 'OK'); assert.ok(view.outlets.length > 0);
    const o = view.outlets[0]; for (const k of ['shopifyPriceEur', 'unitsOnline12m', 'unitsStore12m', 'competition', 'stock', 'feasibility', 'verdict', 'exactMargin']) assert.ok(k in o, k);
    assert.ok(view.bestSellers.every((p) => p.shopifyPriceEur > 0));
    assert.doesNotMatch(JSON.stringify(view), /unitCost|contribution|breakEven|maxAcquisition|costSource/);
    assert.ok(JSON.stringify(view).length < 30_000, 'fits the context share of the source');
  }
});

test('MR-4 readiness names exactly what is missing, and a not-ready agent sends nothing', async () => {
  const staging = { ...ENV, GROWTH_AI_MODEL_MARKET: '', GROWTH_AI_SEARCH_PRICE_EUR_PER_1000: '', GROWTH_AI_MONTHLY_BUDGET_EUR: '0.11' };
  const sent = []; const store = createMemoryBudgetStore(); store.write(`s|${new Date().toISOString().slice(0, 7)}`, { reservedMicro: 0, spentMicro: 102_197, calls: 2 });
  const gwOf = (env, s = createMemoryBudgetStore()) => createAgentGateway({ provider: providerFromEnv(env, { fetchImpl: simulated(sent) }), getters: { products: async () => ({ status: 'OK' }) }, budget: createAgentBudget({ config: budgetConfigFromEnv(env), store: s }) });
  const r = (gw) => gw.status('s').ecommerceAgents[0].readiness;
  const now = r(gwOf(staging, store));
  assert.equal(now.ready, false); assert.deepEqual(now.missing.map((m) => m.code), ['MODEL_PRICE', 'SEARCH_PRICE', 'BUDGET_INSUFFICIENT']); assert.equal(now.model, 'agent-non-active');
  await assert.rejects(gwOf(staging, store).run({ agentId: 'market', scope: 's' }), (e) => e.code === 'AI_BUDGET_PRICE_UNKNOWN');
  assert.deepEqual(r(gwOf({ ...ENV, GROWTH_AI_MONTHLY_BUDGET_EUR: '' })).missing.map((m) => m.code), ['BUDGET_NOT_CONFIGURED']);
  assert.deepEqual(r(gwOf({ ...ENV, GROWTH_AI_MONTHLY_BUDGET_EUR: '0.11' })).missing.map((m) => m.code), ['BUDGET_INSUFFICIENT'], 'a ceiling below one reservation is not ready');
  assert.deepEqual(r(gwOf({ ...ENV, GROWTH_AI_MODEL_MARKET: 'openai:gpt-x', GROWTH_AI_OPENAI_API_KEY: 'x', GROWTH_AI_PRICES_EUR_PER_MTOK: '{"gpt-x":[1,2]}' })).missing.map((m) => m.code), ['PROVIDER_SEARCH']);
  assert.deepEqual(createAgentGateway({ provider: null, budget: createAgentBudget({ config: budgetConfigFromEnv(ENV) }) }).status('s').ecommerceAgents[0].readiness.missing.map((m) => m.code), ['PROVIDER']);
  assert.deepEqual(createAgentGateway({ provider: providerFromEnv(ENV), budget: null }).status('s').ecommerceAgents[0].readiness.missing.map((m) => m.code), ['BUDGET_NOT_CONFIGURED']);
  assert.equal(sent.length, 0);
});

test('MR-5 hosted: ready means it runs - the simulated provider receives the Shopify prices without any cost, and the answer comes back', async () => {
  const sent = []; const supabase = demoSupabase(noCost()); const scope = createHash('sha256').update(MERCHANT).digest('hex');
  const gate = { handle: async () => false, authorize: async () => ({ ok: true, access: { userId: 'u', role: 'OWNER', merchantId: MERCHANT } }) };
  const app = createGrowthApp({ hosted: true, merchantId: MERCHANT, productPotential: async () => ({ rows: [{ grossProfit: 999 }] }), agentProvider: providerFromEnv(ENV, { fetchImpl: simulated(sent) }), agentBudget: createAgentBudget({ config: budgetConfigFromEnv(ENV), store: createMemoryBudgetStore() }) });
  const server = http.createServer(createHostedGrowth({ gate, merchantId: MERCHANT, historyScope: scope, app, store: createMemoryFollowUpStore(), ecommerce: createEcommerceSource({ supabase, merchantId: MERCHANT, now: demoNow }), now: demoNow }));
  await new Promise((r) => server.listen(0, '127.0.0.1', r)); const base = `http://127.0.0.1:${server.address().port}`;
  const status = await (await fetch(`${base}/api/growth/agents`)).json();
  const ready = status.ecommerceAgents[0].readiness; assert.equal(ready.ready, true); assert.ok(ready.worstCaseEur > 0 && ready.worstCaseEur <= ready.remainingEur);
  const run = await fetch(`${base}/api/growth/agents/run`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ agentId: 'market', question: 'Où vendre mes coques ?' }) });
  const out = await run.json(); assert.equal(run.status, 200); assert.match(out.draft, /Recommandée/);
  assert.equal(sent.length, 1); assert.match(sent[0].system, /prix de vente Shopify/); assert.doesNotMatch(sent[0].system, /coût absent interdit/);
  const user = sent[0].messages[0].content; assert.match(user, /shopifyPriceEur/); assert.match(user, /priceRule/); assert.doesNotMatch(user, /unitCost|grossProfit|contribution|999/);
  await new Promise((r) => server.close(r));
});
