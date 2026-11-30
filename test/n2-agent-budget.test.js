// NORDLA NOW N2 - money budget of the Growth agents: fail closed, worst case reserved first, settled on real usage, never under-counted.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createAgentBudget, budgetConfigFromEnv, createMemoryBudgetStore, createFileBudgetStore, BudgetError } from '../src/growth/agents/budget.js';
import { createAgentGateway } from '../src/growth/agents/gateway.js';

const ENV = { GROWTH_AI_MONTHLY_BUDGET_EUR: '150', GROWTH_AI_PRICE_IN_EUR_PER_MTOK: '3', GROWTH_AI_PRICE_OUT_EUR_PER_MTOK: '15' };
const clock = (iso) => () => new Date(iso);

test('N2-B1 no ceiling or no declared price: NOT_CONFIGURED, and a call is refused (a price is never guessed)', () => {
  const c = budgetConfigFromEnv({ GROWTH_AI_MONTHLY_BUDGET_EUR: '150' });
  assert.deepEqual(c.missing, ['GROWTH_AI_PRICE_IN_EUR_PER_MTOK', 'GROWTH_AI_PRICE_OUT_EUR_PER_MTOK']);
  const b = createAgentBudget({ config: c });
  assert.equal(b.status('m').state, 'NOT_CONFIGURED');
  assert.throws(() => b.reserve('m', { inputChars: 100, maxOutputTokens: 100 }), (e) => e instanceof BudgetError && e.code === 'AI_BUDGET_NOT_CONFIGURED');
});

test('N2-B2 the worst case is reserved, then settled on the reported usage; the remaining budget is exact', () => {
  const b = createAgentBudget({ config: budgetConfigFromEnv(ENV), now: clock('2026-11-30T02:00:00Z') });
  const t = b.reserve('m', { inputChars: 20000, maxOutputTokens: 1200 }); // worst: 10 000 in + 1 200 out tokens = 0.03 + 0.018 EUR
  assert.equal(b.status('m').reservedEur, 0.048);
  const cost = b.settle(t, { input_tokens: 4000, output_tokens: 500 }); // 0.012 + 0.0075
  assert.equal(cost, 0.0195);
  const s = b.status('m'); assert.equal(s.spentEur, 0.0195); assert.equal(s.reservedEur, 0); assert.equal(s.calls, 1); assert.equal(s.remainingEur, 149.9805);
});

test('N2-B3 a call that would cross the ceiling is refused before anything is sent; no usage reported keeps the worst case', () => {
  const b = createAgentBudget({ config: budgetConfigFromEnv({ ...ENV, GROWTH_AI_MONTHLY_BUDGET_EUR: '0.05' }), now: clock('2026-11-30T02:00:00Z') });
  const t = b.reserve('m', { inputChars: 20000, maxOutputTokens: 1200 }); // 0.048
  assert.throws(() => b.reserve('m', { inputChars: 20000, maxOutputTokens: 1200 }), (e) => e.code === 'AI_BUDGET_EXCEEDED');
  b.settle(t, null); assert.equal(b.status('m').spentEur, 0.048, 'unknown usage = worst case kept');
  assert.equal(b.status('other').spentEur, 0, 'merchants never share a budget');
});

test('N2-B4 months are separate; the file store keeps the month across a restart', () => {
  const dir = mkdtempSync(join(tmpdir(), 'n2-budget-'));
  try {
    const path = join(dir, 'b.json');
    const nov = createAgentBudget({ config: budgetConfigFromEnv(ENV), store: createFileBudgetStore(path), now: clock('2026-11-30T23:00:00Z') });
    nov.settle(nov.reserve('m', { inputChars: 2000, maxOutputTokens: 100 }), { input_tokens: 1000, output_tokens: 100 });
    const again = createAgentBudget({ config: budgetConfigFromEnv(ENV), store: createFileBudgetStore(path), now: clock('2026-11-30T23:30:00Z') });
    assert.equal(again.status('m').calls, 1); assert.equal(again.status('m').durable, true);
    const dec = createAgentBudget({ config: budgetConfigFromEnv(ENV), store: createFileBudgetStore(path), now: clock('2026-12-01T00:10:00Z') });
    assert.equal(dec.status('m').spentEur, 0); assert.equal(dec.status('m').month, '2026-12');
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('N2-B5 the gateway: refused budget = the provider is never called; a successful call reports its cost; a provider failure stays counted', async () => {
  let calls = 0;
  const provider = { name: 'fake', model: 'm', complete: async () => { calls += 1; return { text: JSON.stringify({ draft: 'Brouillon.', reason: 'r', limits: [] }), usage: { input_tokens: 1000, output_tokens: 200 } }; } };
  const data = { products: async () => ({ items: [] }) }; // Chantier 2: the agent has its own data (an agent without any is refused before the budget)
  const closed = createAgentGateway({ provider, getters: data, budget: createAgentBudget({ config: budgetConfigFromEnv({}) }) });
  await assert.rejects(closed.run({ agentId: 'products', scope: 's' }), (e) => e.code === 'AI_BUDGET_NOT_CONFIGURED' && e.status === 503);
  assert.equal(calls, 0, 'nothing is sent without a declared budget');
  const budget = createAgentBudget({ config: budgetConfigFromEnv(ENV), store: createMemoryBudgetStore() });
  const open = createAgentGateway({ provider, getters: data, budget });
  const r = await open.run({ agentId: 'products', scope: 's' });
  assert.equal(r.costEur, 0.006); assert.equal(open.status('s').budget.calls, 1);
  const failing = createAgentGateway({ provider: { name: 'f', model: 'm', complete: async () => { throw new Error('down'); } }, getters: data, budget });
  await assert.rejects(failing.run({ agentId: 'products', scope: 's' }), (e) => e.code === 'AI_PROVIDER_ERROR');
  assert.equal(budget.status('s').calls, 2, 'a failed call that may have reached the provider is counted at its worst case');
  assert.equal(budget.status('s').reservedEur, 0);
});

test('N2-B6 without a budget object the gateway keeps its daily quota only (local tests), and says the money budget is not enforced', () => {
  const g = createAgentGateway({ provider: null, getters: {} });
  assert.deepEqual(g.status().budget, { state: 'NOT_ENFORCED' });
});
