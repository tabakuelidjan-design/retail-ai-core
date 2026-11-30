// NORDLA NOW - Chantier 2, second pass: budget guarantees (atomic reservation, true bound, billed failures, ceiling), no silent switch of
// model or provider, the OpenAI adapter, and the hosted budget file rule. No network: provider "APIs" are local stubs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { providerFromEnv } from '../src/growth/agents/provider.js';
import { createAgentGateway, DRAFT_SCHEMA, MAX_OUTPUT_TOKENS } from '../src/growth/agents/gateway.js';
import { createAgentBudget, budgetConfigFromEnv, createMemoryBudgetStore, INPUT_OVERHEAD_TOKENS } from '../src/growth/agents/budget.js';

const ENV = { GROWTH_AI_PROVIDER: 'anthropic', GROWTH_AI_API_KEY: 'k-test', GROWTH_AI_MODEL: 'claude-opus-5-5' };
const BUDGET_ENV = { GROWTH_AI_MONTHLY_BUDGET_EUR: '150', GROWTH_AI_PRICES_EUR_PER_MTOK: '{"claude-opus-5-5":[3.7,18.5],"m":[3.7,18.5]}' };
const draftJson = (draft = 'Brouillon.') => JSON.stringify({ draft, reason: 'r', limits: [] });
const DATA = { products: async () => ({ items: [{ title: 'Coque', price: 25 }] }) };
const noSleep = async () => {};
const fail = (status) => ({ ok: false, status, headers: new Headers(), json: async () => ({}) });
const anthropicJson = (over = {}) => ({ ok: true, status: 200, headers: new Headers(), json: async () => ({ content: [{ type: 'text', text: draftJson() }], stop_reason: 'end_turn', usage: { input_tokens: 1000, output_tokens: 200 }, ...over }) });

test('G-1 simultaneous runs: the reservation is atomic, never more calls are sent than the ceiling allows', async () => {
  const price = '{"m":[1,1]}'; // 1 EUR per million tokens: a worst case in micro-euros = its tokens
  // the worst case of THIS request, measured with a probe run (same agent, same data, same system rules)
  const probe = createAgentBudget({ config: budgetConfigFromEnv({ GROWTH_AI_MONTHLY_BUDGET_EUR: '1', GROWTH_AI_PRICES_EUR_PER_MTOK: price }) });
  let worst = 0; const realReserve = probe.reserve;
  const probeGw = createAgentGateway({ provider: { name: 'f', model: 'm', complete: async () => ({ text: draftJson(), usage: null }) }, getters: DATA, budget: { ...probe, reserve: (s, o) => { const t = realReserve(s, o); worst = t.worst; return t; } } });
  await probeGw.run({ agentId: 'products', scope: 'p' });
  assert.ok(worst > MAX_OUTPUT_TOKENS);
  const ceilingEur = (5.5 * worst) / 1e6; // room for exactly 5 worst cases, not 6
  const budget = createAgentBudget({ config: budgetConfigFromEnv({ GROWTH_AI_MONTHLY_BUDGET_EUR: String(ceilingEur), GROWTH_AI_PRICES_EUR_PER_MTOK: price }) });
  let sent = 0; let release; const gate = new Promise((r) => { release = r; });
  const provider = { name: 'f', model: 'm', complete: async () => { sent += 1; await gate; return { text: draftJson(), usage: { input_tokens: 10, output_tokens: 10 } }; } };
  const gw = createAgentGateway({ provider, getters: DATA, budget, dailyLimit: 100 });
  const runs = Array.from({ length: 30 }, () => gw.run({ agentId: 'products', scope: 's' }).then(() => 'OK', (e) => e.code));
  await new Promise((r) => setTimeout(r, 20)); const inFlight = sent; release();
  const out = await Promise.all(runs);
  const ok = out.filter((x) => x === 'OK').length;
  assert.equal(ok, 5, `${ok} calls sent for a ceiling of 5 worst cases`); assert.equal(inFlight, 5, 'the 5 reservations were all taken while the calls were in flight');
  assert.equal(out.filter((x) => x === 'AI_BUDGET_EXCEEDED').length, 30 - ok);
  const st = budget.status('s'); assert.equal(st.reservedEur, 0); assert.ok(st.spentEur <= ceilingEur);
});

test('G-2 the reservation is a true bound (every UTF-8 byte may be a token, plus the provider overhead); billed usage is never capped', () => {
  const b = createAgentBudget({ config: budgetConfigFromEnv({ GROWTH_AI_MONTHLY_BUDGET_EUR: '100000', GROWTH_AI_PRICES_EUR_PER_MTOK: '{"m":[1,0]}' }) });
  const text = 'Équipe « coque » été 25 € '.repeat(50); const bytes = Buffer.byteLength(text, 'utf8');
  assert.ok(bytes > text.length, 'accented French takes more bytes than characters');
  const t = b.reserve('s', { inputBytes: bytes, maxOutputTokens: 0, model: 'm' });
  assert.equal(t.worst, bytes + INPUT_OVERHEAD_TOKENS);
  const c = createAgentBudget({ config: budgetConfigFromEnv({ GROWTH_AI_MONTHLY_BUDGET_EUR: '1', GROWTH_AI_PRICES_EUR_PER_MTOK: '{"m":[1,1]}' }) });
  const tk = c.reserve('s', { inputChars: 10, maxOutputTokens: 10, model: 'm' });
  assert.equal(c.settle(tk, { input_tokens: 400000, output_tokens: 0 }), 0.4, 'a usage above the estimate is counted in full');
});

test('G-3 a call the provider billed is counted even when its answer is unusable: bad format, cut, refusal, blocked draft, timeout', async () => {
  const budget = createAgentBudget({ config: budgetConfigFromEnv(BUDGET_ENV), store: createMemoryBudgetStore() });
  const anth = (over) => providerFromEnv({ ...ENV, GROWTH_AI_MODEL: 'm' }, { fetchImpl: async () => anthropicJson(over), sleep: noSleep });
  const cases = [
    ['bad JSON with usage', { name: 'f', model: 'm', complete: async () => ({ text: 'pas du json', usage: { input_tokens: 1000, output_tokens: 200 } }) }, 'AI_BAD_OUTPUT'],
    ['cut at max_tokens', anth({ stop_reason: 'max_tokens' }), 'AI_BAD_OUTPUT'],
    ['refusal', anth({ stop_reason: 'refusal' }), 'AI_PROVIDER_ERROR'],
    ['draft blocked (personal data)', { name: 'f', model: 'm', complete: async () => ({ text: draftJson('Écrire à client@exemple.be'), usage: { input_tokens: 1000, output_tokens: 200 } }) }, 'AI_OUTPUT_BLOCKED'],
  ];
  let calls = 0;
  for (const [label, provider, code] of cases) {
    const before = budget.status('s').spentEur;
    const gw = createAgentGateway({ provider, getters: DATA, budget });
    await assert.rejects(gw.run({ agentId: 'products', scope: 's' }), (e) => e.code === code, label);
    calls += 1; const after = budget.status('s');
    assert.equal(after.calls, calls, `${label}: counted`); assert.ok(after.spentEur > before, `${label}: spent`); assert.equal(after.reservedEur, 0);
  }
  const slow = createAgentGateway({ provider: { name: 'f', model: 'm', complete: ({ signal }) => new Promise((_, rej) => signal.addEventListener('abort', () => rej(new Error('aborted')))) }, getters: DATA, budget, timeoutMs: 20 });
  await assert.rejects(slow.run({ agentId: 'products', scope: 's' }), (e) => e.code === 'AI_TIMEOUT');
  assert.equal(budget.status('s').calls, calls + 1, 'a timed-out call may have been billed: counted at its worst case');
});

test('G-4 the ceiling can not be crossed: once the next worst case would cross it, runs are refused before sending', async () => {
  const budget = createAgentBudget({ config: budgetConfigFromEnv({ GROWTH_AI_MONTHLY_BUDGET_EUR: '0.5', GROWTH_AI_PRICES_EUR_PER_MTOK: '{"m":[3.7,18.5]}' }) });
  let sent = 0;
  const gw = createAgentGateway({ provider: { name: 'f', model: 'm', complete: async () => { sent += 1; return { text: draftJson(), usage: { input_tokens: 4000, output_tokens: 8000 } }; } }, getters: DATA, budget, dailyLimit: 1000 });
  let refused = null;
  for (let i = 0; i < 100 && !refused; i += 1) { try { await gw.run({ agentId: 'products', scope: 's' }); } catch (e) { refused = e.code; } }
  assert.equal(refused, 'AI_BUDGET_EXCEEDED'); assert.ok(sent > 0);
  assert.ok(budget.status('s').spentEur <= 0.5, `spent ${budget.status('s').spentEur} EUR for a 0.5 EUR ceiling`);
});

test('G-5 no silent switch: a retry resends the same model to the same provider; a keyless provider refuses; no fallback field is sent', async () => {
  const seen = []; let n = 0;
  const p = providerFromEnv({ ...ENV, GROWTH_AI_MODEL_STRATEGIST: 'openai:gpt-6.2-astra', GROWTH_AI_OPENAI_API_KEY: 'k-oa' }, { fetchImpl: async (url, init) => { seen.push({ url, body: JSON.parse(init.body) }); n += 1; return n === 1 ? fail(529) : anthropicJson(); }, sleep: noSleep });
  await p.complete({ system: 's', user: 'u', model: 'claude-opus-5-5', providerName: 'anthropic' });
  assert.equal(seen.length, 2); assert.equal(seen[1].url, seen[0].url); assert.equal(seen[1].body.model, 'claude-opus-5-5');
  for (const s of seen) { assert.equal(s.body.fallbacks, undefined); assert.equal(s.body.speed, undefined); }
  assert.deepEqual(p.modelFor('strategist', 'deep'), { provider: 'openai', model: 'gpt-6.2-astra', effort: 'high' });
  const keyless = providerFromEnv({ ...ENV, GROWTH_AI_MODEL_STRATEGIST: 'openai:gpt-6.2-astra' }, { fetchImpl: async () => { throw new Error('must not be called'); } });
  await assert.rejects(keyless.complete({ system: 's', user: 'u', model: 'gpt-6.2-astra', providerName: 'openai' }), (e) => e.code === 'AI_NOT_CONFIGURED');
});

test('G-6 OpenAI adapter: Responses API, strict schema, reasoning effort, not stored; a cut or refused answer is never used', async () => {
  const seen = [];
  const oaOk = { ok: true, status: 200, headers: new Headers(), json: async () => ({ status: 'completed', output: [{ type: 'reasoning', summary: [] }, { type: 'message', content: [{ type: 'output_text', text: draftJson('Brouillon OA.') }] }], usage: { input_tokens: 900, output_tokens: 1200 } }) };
  const p = providerFromEnv({ GROWTH_AI_PROVIDER: 'openai', GROWTH_AI_API_KEY: 'k-oa', GROWTH_AI_MODEL: 'gpt-6.2-sol' }, { fetchImpl: async (url, init) => { seen.push({ url, headers: init.headers, body: JSON.parse(init.body) }); return oaOk; }, sleep: noSleep });
  const r = await p.complete({ system: 'consigne', user: 'données', maxTokens: 8000, model: 'gpt-6.2-sol', providerName: 'openai', effort: 'high', schema: DRAFT_SCHEMA });
  assert.equal(JSON.parse(r.text).draft, 'Brouillon OA.'); assert.deepEqual(r.usage, { input_tokens: 900, output_tokens: 1200 });
  assert.equal(seen[0].url, 'https://api.openai.com/v1/responses'); assert.equal(seen[0].headers.authorization, 'Bearer k-oa');
  const b = seen[0].body;
  assert.equal(b.model, 'gpt-6.2-sol'); assert.equal(b.instructions, 'consigne'); assert.equal(b.input, 'données'); assert.equal(b.max_output_tokens, 8000); assert.equal(b.store, false);
  assert.deepEqual(b.reasoning, { effort: 'high' }); assert.deepEqual(b.text.format, { type: 'json_schema', name: 'nordla_draft', schema: DRAFT_SCHEMA, strict: true });
  assert.equal(b.temperature, undefined);
  const oa = (json) => providerFromEnv({ GROWTH_AI_PROVIDER: 'openai', GROWTH_AI_API_KEY: 'k', GROWTH_AI_MODEL: 'x' }, { fetchImpl: async () => ({ ok: true, status: 200, headers: new Headers(), json: async () => json }), sleep: noSleep });
  await assert.rejects(oa({ status: 'incomplete', incomplete_details: { reason: 'max_output_tokens' }, output: [] }).complete({ system: 's', user: 'u' }), (e) => e.code === 'AI_BAD_OUTPUT');
  await assert.rejects(oa({ status: 'completed', output: [{ type: 'message', content: [{ type: 'refusal', refusal: 'non' }] }] }).complete({ system: 's', user: 'u' }), (e) => e.code === 'AI_PROVIDER_ERROR');
  const down = providerFromEnv({ GROWTH_AI_PROVIDER: 'openai', GROWTH_AI_API_KEY: 'k', GROWTH_AI_MODEL: 'x' }, { fetchImpl: async () => fail(503), sleep: noSleep });
  await assert.rejects(down.complete({ system: 's', user: 'u' }), (e) => e.kind === 'UNAVAILABLE' && e.billed === false);
});

test('G-7 hosted: without a named budget file (on the persistent volume) the budget is not configured and nothing is sent', async () => {
  const { hostedBudgetConfig } = await import('../src/growth/server/hosted-main.js');
  assert.ok(hostedBudgetConfig(BUDGET_ENV).missing.includes('GROWTH_AI_BUDGET_FILE'));
  assert.deepEqual(hostedBudgetConfig({ ...BUDGET_ENV, GROWTH_AI_BUDGET_FILE: '/data/growth/agent-budget.json' }).missing, []);
  assert.equal(createAgentBudget({ config: hostedBudgetConfig(BUDGET_ENV) }).status('s').state, 'NOT_CONFIGURED');
});
