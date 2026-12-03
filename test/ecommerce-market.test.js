// E-commerce, Market Opportunity (D42): same registry, gateway, budget and rights as the Growth agents; existing products only;
// sources come from the search tool; nothing is sent without a catalogue, a ceiling, a model price and a search price.
// No network: the provider "API" is a local stub; the HTTP test binds to 127.0.0.1 only.
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { tmpdir } from 'node:os';
import { AGENTS, AGENT_IDS, ECOMMERCE_AGENTS, agentById, FINANCE_AGENT_IDS } from '../src/growth/agents/registry.js';
import { providerFromEnv, WEB_SEARCH_TOOL } from '../src/growth/agents/provider.js';
import { createAgentGateway, parseSearchDraft } from '../src/growth/agents/gateway.js';
import { createAgentBudget, budgetConfigFromEnv, createMemoryBudgetStore, SEARCH_INPUT_ALLOWANCE_TOKENS } from '../src/growth/agents/budget.js';
import { createGrowthApp } from '../src/growth/server/app.js';
import { createEcommerceHost } from '../src/ecommerce/server/host.js';
import { createSourcingApp } from '../src/sourcing/server/app.js';
import { buildEcommerce } from '../src/sourcing/server/index.js';

const ENV = { GROWTH_AI_PROVIDER: 'anthropic', GROWTH_AI_API_KEY: 'k-test', GROWTH_AI_MODEL: 'agent-non-active', GROWTH_AI_MODEL_MARKET: 'claude-sonnet-5-5' };
const BUDGET_ENV = { GROWTH_AI_MONTHLY_BUDGET_EUR: '20', GROWTH_AI_PRICES_EUR_PER_MTOK: '{"claude-sonnet-5-5":[2,10]}', GROWTH_AI_SEARCH_PRICE_EUR_PER_1000: '9' };
const DATA = { products: async () => ({ rows: [{ name: 'Coque personnalisée', price: 25, margin: 'unverified' }] }) };
const URL_A = 'https://example.be/frais-vendeur';
const answer = (sources = [URL_A, 'https://invented.example/x']) => JSON.stringify({ draft: 'Coque : À tester petit.', reason: 'Preuves limitées.', limits: ['coût manquant'], sources });
const searchBlocks = [
  { type: 'text', text: 'Je cherche.' },
  { type: 'server_tool_use', id: 's1', name: 'web_search', input: { query: 'vendre coque personnalisée Belgique' } },
  { type: 'web_search_tool_result', tool_use_id: 's1', content: [{ type: 'web_search_result', url: URL_A, title: 'Frais vendeur', page_age: 'May 2, 2026', encrypted_content: 'x' }] },
];
const reply = (content, stop = 'end_turn', usage = { input_tokens: 20_000, output_tokens: 1000, server_tool_use: { web_search_requests: 2 } }) => ({ ok: true, status: 200, headers: new Headers(), json: async () => ({ content, stop_reason: stop, usage }) });
const good = () => reply([...searchBlocks, { type: 'text', text: '```json\n' }, { type: 'text', text: answer() }, { type: 'text', text: '\n```' }]);
const budgetOf = (env = BUDGET_ENV) => createAgentBudget({ config: budgetConfigFromEnv(env), store: createMemoryBudgetStore() });
const provider = (replies, sent = [], env = ENV) => providerFromEnv(env, { fetchImpl: async (url, init) => { sent.push(JSON.parse(init.body)); const next = replies.shift(); if (!next) throw new Error('unexpected call'); return next; }, sleep: async () => {} });

test('EC-1 the eight Growth agents are unchanged; market is one more entry of the same registry, without Finance, requiring the catalogue', () => {
  assert.equal(AGENTS.length, 8); assert.equal(AGENT_IDS.length, 8); assert.ok(!AGENT_IDS.includes('market'));
  assert.deepEqual(ECOMMERCE_AGENTS.map((a) => a.id), ['market']);
  const m = agentById('market'); assert.deepEqual([...m.requires], ['products']); assert.ok(!m.finance); assert.ok(!FINANCE_AGENT_IDS.includes('market'));
  assert.match(m.system, /UNIQUEMENT les produits existants/); assert.match(m.system, /jamais de nouveau produit/);
  const st = createAgentGateway({ getters: DATA }).status('s');
  assert.equal(st.agents.length, 8); assert.deepEqual(st.ecommerceAgents.map((a) => a.id), ['market']);
});

test('EC-2 one run: web search tool (no JSON schema), own model, sources kept only when the tool returned them, search fee counted', async () => {
  const sent = []; const budget = budgetOf();
  const gw = createAgentGateway({ provider: provider([good()], sent), getters: DATA, budget });
  const r = await gw.run({ agentId: 'market', scope: 's', question: 'Où vendre mes coques ?' });
  assert.equal(sent.length, 1); const b = sent[0];
  assert.equal(b.model, 'claude-sonnet-5-5'); assert.equal(b.tools[0].type, WEB_SEARCH_TOOL); assert.equal(b.tools[0].max_uses, 4); assert.equal(b.tools[0].user_location.country, 'BE');
  assert.equal(b.output_config.format, undefined); assert.equal(b.output_config.effort, 'high');
  assert.equal(r.draft, 'Coque : À tester petit.');
  assert.deepEqual(r.webSources.map((s) => [s.url, s.publisher, s.pageAge]), [[URL_A, 'example.be', 'May 2, 2026']]);
  assert.ok(r.limits.some((l) => l.startsWith('1 adresse(s) écartée(s)')));
  assert.equal(r.webSearches, 2); assert.equal(r.requiresHumanConfirmation, true);
  // 20 000 x 2 + 1 000 x 10 micro-euros, plus 2 searches at 9 EUR per 1 000
  assert.equal(r.costEur, (40_000 + 10_000 + 18_000) / 1_000_000);
  assert.equal(budget.status('s').reservedEur, 0);
});

test('EC-3 fail closed, nothing sent: no search price, no model price, no catalogue, a provider without a search tool', async () => {
  const sent = [];
  const { GROWTH_AI_SEARCH_PRICE_EUR_PER_1000: _s, ...noSearch } = BUDGET_ENV;
  await assert.rejects(createAgentGateway({ provider: provider([], sent), getters: DATA, budget: budgetOf(noSearch) }).run({ agentId: 'market', scope: 's' }), (e) => e.code === 'AI_BUDGET_PRICE_UNKNOWN');
  await assert.rejects(createAgentGateway({ provider: provider([], sent, { ...ENV, GROWTH_AI_MODEL_MARKET: '' }), getters: DATA, budget: budgetOf() }).run({ agentId: 'market', scope: 's' }), (e) => e.code === 'AI_BUDGET_PRICE_UNKNOWN');
  await assert.rejects(createAgentGateway({ provider: provider([], sent), getters: {}, budget: budgetOf() }).run({ agentId: 'market', scope: 's' }), (e) => e.code === 'AGENT_NO_DATA');
  const openai = provider([], sent, { ...ENV, GROWTH_AI_MODEL_MARKET: 'openai:claude-sonnet-5-5', GROWTH_AI_OPENAI_API_KEY: 'o' });
  const b = budgetOf();
  await assert.rejects(createAgentGateway({ provider: openai, getters: DATA, budget: b }).run({ agentId: 'market', scope: 's' }), (e) => e.code === 'AI_NOT_CONFIGURED');
  assert.equal(sent.length, 0); assert.equal(b.status('s').reservedEur, 0); assert.equal(b.status('s').spentEur, 0);
});

test('EC-4 the reservation covers the searches and their results; a ceiling below it refuses before sending', async () => {
  const b = budgetOf();
  const t = b.reserve('s', { inputBytes: 0, maxOutputTokens: 16_000, model: 'claude-sonnet-5-5', searches: 4 });
  assert.equal(t.worst, (2000 + 4 * SEARCH_INPUT_ALLOWANCE_TOKENS) * 2 + 16_000 * 10 + 4 * 9000);
  const sent = [];
  await assert.rejects(createAgentGateway({ provider: provider([], sent), getters: DATA, budget: budgetOf({ ...BUDGET_ENV, GROWTH_AI_MONTHLY_BUDGET_EUR: '0.2' }) }).run({ agentId: 'market', scope: 's' }), (e) => e.code === 'AI_BUDGET_EXCEEDED');
  assert.equal(sent.length, 0);
});

test('EC-5 pause_turn is continued once, usage summed; a cut or failed continuation is refused and what was billed is counted', async () => {
  const sent = []; const b = budgetOf();
  const r = await createAgentGateway({ provider: provider([reply(searchBlocks, 'pause_turn'), reply([{ type: 'text', text: answer([URL_A]) }])], sent), getters: DATA, budget: b }).run({ agentId: 'market', scope: 's' });
  assert.equal(sent.length, 2); assert.equal(sent[1].messages[1].role, 'assistant'); assert.deepEqual(sent[1].messages[1].content, searchBlocks);
  assert.equal(r.webSources.length, 1); assert.equal(r.webSearches, 4);
  assert.equal(r.costEur, (80_000 + 20_000 + 36_000) / 1_000_000);
  for (const replies of [[reply(searchBlocks, 'max_tokens')], [reply(searchBlocks, 'pause_turn'), reply(searchBlocks, 'pause_turn')], [reply(searchBlocks, 'pause_turn'), { ok: false, status: 400, headers: new Headers() }]]) {
    const budget = budgetOf(); const n = replies.length === 2 && replies[1].ok === false ? 1 : replies.length;
    await assert.rejects(createAgentGateway({ provider: provider([...replies]), getters: DATA, budget }).run({ agentId: 'market', scope: 's' }), (e) => e.status === 502);
    assert.equal(budget.status('s').spentEur, n * 0.068); assert.equal(budget.status('s').reservedEur, 0);
  }
});

test('EC-6 no verified source is said plainly; a text without JSON is refused', async () => {
  const gw = createAgentGateway({ provider: { name: 'f', model: 'm', complete: async () => ({ text: answer(['https://invented.example/x']), usage: null, searchResults: [] }) }, getters: DATA });
  const r = await gw.run({ agentId: 'market', scope: 's' });
  assert.deepEqual(r.webSources, []); assert.match(r.limits[0], /aucune source externe vérifiée/);
  assert.throws(() => parseSearchDraft('rien', [], 'now'), (e) => e.code === 'AI_BAD_OUTPUT');
});

const listen = (handler) => new Promise((resolve) => { const s = http.createServer(handler); s.listen(0, '127.0.0.1', () => resolve({ origin: `http://127.0.0.1:${s.address().port}`, close: () => new Promise((r) => s.close(r)) })); });

test('EC-7 the Growth run route serves market like the other agents (same endpoint, same errors)', async () => {
  const app = createGrowthApp({ productPotential: DATA.products, agentProvider: provider([good()]), agentBudget: budgetOf() });
  const s = await listen(app);
  try {
    const r = await fetch(`${s.origin}/api/growth/agents/run`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ agentId: 'market' }) });
    const body = await r.json(); assert.equal(r.status, 200, JSON.stringify(body)); assert.equal(body.agent, 'market'); assert.equal(body.webSources.length, 1);
  } finally { await s.close(); }
});

test('EC-8 Core: /ecommerce/ is built only when asked for (hosted), without any Growth service, serves a data-free page and leaves other paths alone', async () => {
  const base = { gate: {}, hosted: {}, merchantId: '11111111-2222-4333-8444-555555555555', dir: tmpdir(), supabase: {}, log: () => {} };
  assert.equal(await buildEcommerce({ ...base, env: {} }), null);
  assert.equal(await buildEcommerce({ ...base, env: { NORDLA_ECOMMERCE_MODULE: '1' }, gate: null }), null);
  assert.equal(await buildEcommerce({ ...base, env: { NORDLA_ECOMMERCE_MODULE: '1' }, hosted: null }), null);
  const built = await buildEcommerce({ ...base, env: { NORDLA_ECOMMERCE_MODULE: '1' } }); // no GROWTH_* variable at all
  assert.ok(built?.host && built?.api, 'built without Growth');
  for (const [ecommerce, status] of [[createEcommerceHost(), 200], [null, 404]]) {
    const { handler } = createSourcingApp({ token: 't'.repeat(32), store: { list: async () => [] }, ecommerce, uiDir: 'x', coreDir: 'x' });
    const s = await listen(handler);
    try {
      const r = await fetch(`${s.origin}/ecommerce/`, { redirect: 'manual' }); assert.equal(r.status, status);
      if (!ecommerce) continue;
      assert.match(r.headers.get('content-security-policy'), /script-src 'self'/); assert.match(await r.text(), /Nordla · E-commerce/); assert.match(await (await fetch(`${s.origin}/ecommerce/ecommerce.js`)).text(), /Agent Market Opportunity/);
      assert.equal((await fetch(`${s.origin}/ecommerce`, { redirect: 'manual' })).headers.get('location'), '/ecommerce/');
      assert.equal((await fetch(`${s.origin}/ecommerce/ecommerce.js`)).status, 200);
      assert.equal((await fetch(`${s.origin}/ecommerce/..%2Fserver%2Fhost.js`)).status, 404);
      assert.equal((await fetch(`${s.origin}/ecommerce/`, { method: 'POST' })).status, 405);
      assert.equal((await fetch(`${s.origin}/api/health`)).status, 401, 'Core APIs keep their own sign-in');
    } finally { await s.close(); }
  }
});
