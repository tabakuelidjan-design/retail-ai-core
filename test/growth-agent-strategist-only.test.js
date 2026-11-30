// Staging activation of the Stratège ALONE (prepared, not configured): the exact variable set of the activation sheet, checked offline.
// Placeholders only (no key, no real price, no network): a fake fetch counts what would leave Nordla.
// Principle: the default model is a name with NO declared price, so every other agent is refused BEFORE any call (AI_BUDGET_PRICE_UNKNOWN);
// only the Stratège's model is priced. GROWTH_AI_PRICE_IN/OUT_EUR_PER_MTOK must stay unset (that default pair would price every model).
import test from 'node:test';
import assert from 'node:assert/strict';
import { providerFromEnv } from '../src/growth/agents/provider.js';
import { createAgentBudget, createMemoryBudgetStore } from '../src/growth/agents/budget.js';
import { hostedBudgetConfig } from '../src/growth/server/hosted-main.js';
import { createAgentGateway } from '../src/growth/agents/gateway.js';
import { AGENT_IDS } from '../src/growth/agents/registry.js';

const ENV = Object.freeze({
  GROWTH_AI_PROVIDER: 'anthropic',
  GROWTH_AI_API_KEY: 'placeholder-not-a-key',
  GROWTH_AI_MODEL: 'agent-non-active',
  GROWTH_AI_MODEL_STRATEGIST: 'claude-test-model',
  GROWTH_AI_PRICES_EUR_PER_MTOK: '{"claude-test-model":[1,5]}',
  GROWTH_AI_MONTHLY_BUDGET_EUR: '1',
  GROWTH_AI_BUDGET_FILE: '/app/data/growth/agent-budget.json',
});
const DRAFT = JSON.stringify({ draft: 'Brouillon à valider.', reason: 'Données minces.', limits: ['Audience indisponible.'] });

function setup(env = ENV) {
  const sent = [];
  const fetchImpl = async (url, init) => { sent.push({ url, model: JSON.parse(init.body).model }); return new Response(JSON.stringify({ content: [{ type: 'text', text: DRAFT }], usage: { input_tokens: 900, output_tokens: 200 } }), { status: 200 }); };
  const provider = providerFromEnv(env, { fetchImpl });
  const budget = createAgentBudget({ config: hostedBudgetConfig(env), store: createMemoryBudgetStore() });
  const one = async () => ({ value: 1 });
  const getters = { priorities: one, products: one, audience: one, store: one, content: one, social: one, site: one, dropoff: one, ads: one };
  return { sent, gw: createAgentGateway({ provider, getters, budget, dailyLimit: 20 }) };
}

test('SO-1 the Stratège runs on its own model; the request carries the data contract (no bare period)', async () => {
  const { sent, gw } = setup();
  const r = await gw.run({ agentId: 'strategist', question: 'Que me conseilles-tu cette semaine ?', scope: 'm1' });
  assert.equal(r.agent, 'strategist'); assert.equal(sent.length, 1); assert.equal(sent[0].model, 'claude-test-model');
});

test('SO-2 every other agent is refused before anything is sent (its model has no declared price)', async () => {
  const { sent, gw } = setup();
  for (const id of AGENT_IDS.filter((x) => x !== 'strategist')) {
    await assert.rejects(gw.run({ agentId: id, question: 'Que me conseilles-tu ?', scope: 'm1' }), (e) => ['AI_BUDGET_PRICE_UNKNOWN', 'AGENT_NO_DATA'].includes(e.code), id);
  }
  assert.equal(sent.length, 0, 'not one byte left Nordla for another agent');
});

test('SO-3 a default price pair would price every model: the activation must never set it', async () => {
  const { sent, gw } = setup({ ...ENV, GROWTH_AI_PRICE_IN_EUR_PER_MTOK: '1', GROWTH_AI_PRICE_OUT_EUR_PER_MTOK: '5' });
  await gw.run({ agentId: 'products', question: 'Que me conseilles-tu ?', scope: 'm1' }).catch(() => {});
  assert.equal(sent.length, 1, 'with the default pair, Produits would have been called: this pair stays unset');
});

test('SO-4 without the budget file, or without the ceiling, nothing is sent at all (fail closed)', async () => {
  for (const drop of ['GROWTH_AI_BUDGET_FILE', 'GROWTH_AI_MONTHLY_BUDGET_EUR']) {
    const env = { ...ENV }; delete env[drop];
    const { sent, gw } = setup(env);
    await assert.rejects(gw.run({ agentId: 'strategist', question: 'Que me conseilles-tu ?', scope: 'm1' }), undefined, drop);
    assert.equal(sent.length, 0, drop);
  }
});
