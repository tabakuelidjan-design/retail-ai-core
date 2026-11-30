// NORDLA NOW - model per agent and per tier, room for several providers, structured output, and a declared price per model.
// No network: the provider "API" is a local stub.
import test from 'node:test';
import assert from 'node:assert/strict';
import { providerFromEnv, parseModelSpec } from '../src/growth/agents/provider.js';
import { createAgentGateway, DRAFT_SCHEMA } from '../src/growth/agents/gateway.js';
import { createAgentBudget, budgetConfigFromEnv } from '../src/growth/agents/budget.js';

// Chantier 2: an agent runs only with its own data, so the runs below get one available source each
const DATA = { products: async () => ({ items: [] }), audience: async () => ({ segments: [] }), content: async () => ({ items: [] }), priorities: async () => ({ items: [] }) };
const BASE = { GROWTH_AI_PROVIDER: 'anthropic', GROWTH_AI_API_KEY: 'k-test', GROWTH_AI_MODEL: 'claude-opus-5-5' };
const okAnswer = (over = {}) => ({ ok: true, status: 200, json: async () => ({ content: [{ type: 'thinking', thinking: '' }, { type: 'text', text: JSON.stringify({ draft: 'd', reason: 'r', limits: [] }) }], stop_reason: 'end_turn', usage: { input_tokens: 1000, output_tokens: 500 }, ...over }) });

test('M-1 the model of a run: agent > tier > default; "<provider>:<model>" is understood', () => {
  const p = providerFromEnv({ ...BASE, GROWTH_AI_MODEL_STANDARD: 'claude-sonnet-5-5', GROWTH_AI_MODEL_STORE: 'claude-haiku-5-5' }, { fetchImpl: async () => okAnswer() });
  assert.deepEqual(p.modelFor('strategist', 'deep'), { provider: 'anthropic', model: 'claude-opus-5-5', effort: 'high' });
  assert.deepEqual(p.modelFor('audience', 'standard'), { provider: 'anthropic', model: 'claude-sonnet-5-5', effort: 'medium' });
  assert.equal(p.modelFor('store', 'standard').model, 'claude-haiku-5-5', 'the agent setting wins over its tier');
  assert.deepEqual(parseModelSpec('openai:gpt-6.2-sol', 'anthropic'), { provider: 'openai', model: 'gpt-6.2-sol' });
});

test('M-2 the request asks for a JSON schema and an effort; a cut or refused answer is never used', async () => {
  const seen = [];
  const p = providerFromEnv(BASE, { fetchImpl: async (url, init) => { seen.push({ url, headers: init.headers, body: JSON.parse(init.body) }); return okAnswer(); } });
  const r = await p.complete({ system: 's', user: 'u', maxTokens: 8000, model: 'claude-opus-5-5', effort: 'high', schema: DRAFT_SCHEMA });
  assert.equal(JSON.parse(r.text).draft, 'd'); assert.deepEqual(r.usage, { input_tokens: 1000, output_tokens: 500 });
  assert.equal(seen[0].headers['anthropic-version'], '2026-10-21');
  assert.deepEqual(seen[0].body.output_config, { effort: 'high', format: { type: 'json_schema', schema: DRAFT_SCHEMA } });
  assert.equal(seen[0].body.temperature, undefined, 'no sampling parameter is sent');
  const cut = providerFromEnv(BASE, { fetchImpl: async () => okAnswer({ stop_reason: 'max_tokens' }) });
  await assert.rejects(cut.complete({ system: 's', user: 'u' }), (e) => e.code === 'AI_BAD_OUTPUT');
});

test('M-3 a model of a provider without adapter or key is refused for THAT run, never sent elsewhere, and its reservation is released', async () => {
  let calls = 0;
  const p = providerFromEnv({ ...BASE, GROWTH_AI_MODEL_CONTENT: 'openai:gpt-6.2-sol' }, { fetchImpl: async () => { calls += 1; return okAnswer(); } });
  const budget = createAgentBudget({ config: budgetConfigFromEnv({ GROWTH_AI_MONTHLY_BUDGET_EUR: '150', GROWTH_AI_PRICES_EUR_PER_MTOK: '{"claude-opus-5-5":[3.7,18.5],"gpt-6.2-sol":[1.85,9.25]}' }) });
  const gw = createAgentGateway({ provider: p, getters: DATA, budget });
  await assert.rejects(gw.run({ agentId: 'content', scope: 's' }), (e) => e.code === 'AI_NOT_CONFIGURED');
  assert.equal(calls, 0); assert.equal(budget.status('s').reservedEur, 0); assert.equal(budget.status('s').spentEur, 0);
  const ok = await gw.run({ agentId: 'strategist', scope: 's' });
  assert.equal(ok.model, 'claude-opus-5-5'); assert.equal(ok.tier, 'deep'); assert.equal(calls, 1);
});

test('M-4 the price of the model chosen for the run is used; a model without a declared price is never called; a malformed list blocks', async () => {
  const cfg = budgetConfigFromEnv({ GROWTH_AI_MONTHLY_BUDGET_EUR: '150', GROWTH_AI_PRICES_EUR_PER_MTOK: '{"claude-opus-5-5":[3.7,18.5],"claude-sonnet-5-5":[1.85,9.25]}' });
  assert.deepEqual(cfg.missing, []);
  const b = createAgentBudget({ config: cfg });
  const t1 = b.reserve('s', { inputChars: 2000, maxOutputTokens: 8000, model: 'claude-opus-5-5' });
  const t2 = b.reserve('s', { inputChars: 2000, maxOutputTokens: 8000, model: 'claude-sonnet-5-5' });
  assert.ok(t1.worst > t2.worst, 'the stronger model reserves more');
  assert.throws(() => b.reserve('s', { inputChars: 10, maxOutputTokens: 10, model: 'claude-haiku-5-5' }), (e) => e.code === 'AI_BUDGET_PRICE_UNKNOWN');
  assert.ok(budgetConfigFromEnv({ GROWTH_AI_MONTHLY_BUDGET_EUR: '150', GROWTH_AI_PRICE_IN_EUR_PER_MTOK: '1', GROWTH_AI_PRICE_OUT_EUR_PER_MTOK: '2', GROWTH_AI_PRICES_EUR_PER_MTOK: '{oops' }).missing.includes('GROWTH_AI_PRICES_EUR_PER_MTOK'));
});

test('M-5 a complex mission may ask for the deep tier: the run uses that tier and its effort', async () => {
  const seen = [];
  const p = providerFromEnv({ ...BASE, GROWTH_AI_MODEL_STANDARD: 'claude-sonnet-5-5' }, { fetchImpl: async (u, init) => { seen.push(JSON.parse(init.body)); return okAnswer(); } });
  const gw = createAgentGateway({ provider: p, getters: DATA });
  assert.equal((await gw.run({ agentId: 'audience' })).model, 'claude-sonnet-5-5');
  const deep = await gw.run({ agentId: 'audience', tier: 'deep' });
  assert.equal(deep.model, 'claude-opus-5-5'); assert.equal(deep.tier, 'deep'); assert.equal(seen.at(-1).output_config.effort, 'high');
  assert.equal((await gw.run({ agentId: 'audience', tier: 'nonsense' })).tier, 'standard', 'an unknown tier is ignored');
});
