// NORDLA NOW - Chantier 2 (agents IA): provider unavailability, no paid call without data, figures to check, run journal, run FOR a mission.
// No network: the provider "API" is a local stub; the HTTP test binds to 127.0.0.1 only.
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { providerFromEnv, providerErrorKind, PROVIDER_ERROR_KIND } from '../src/growth/agents/provider.js';
import { createAgentGateway, unverifiedFigures } from '../src/growth/agents/gateway.js';
import { createAgentBudget, budgetConfigFromEnv, createMemoryBudgetStore, JOURNAL_MAX } from '../src/growth/agents/budget.js';
import { missionFocus, createMission } from '../src/growth/missions/mission.js';
import { createGrowthApp } from '../src/growth/server/app.js';

const ENV = { GROWTH_AI_PROVIDER: 'anthropic', GROWTH_AI_API_KEY: 'k-test', GROWTH_AI_MODEL: 'claude-opus-5-5' };
const BUDGET_ENV = { GROWTH_AI_MONTHLY_BUDGET_EUR: '150', GROWTH_AI_PRICES_EUR_PER_MTOK: '{"claude-opus-5-5":[3.7,18.5],"m":[3.7,18.5]}' };
const draftJson = (draft = 'Brouillon.', reason = 'r') => JSON.stringify({ draft, reason, limits: [] });
const ok = (text = draftJson()) => ({ ok: true, status: 200, headers: new Headers(), json: async () => ({ content: [{ type: 'text', text }], stop_reason: 'end_turn', usage: { input_tokens: 1000, output_tokens: 200 } }) });
const fail = (status, retryAfter = null) => ({ ok: false, status, headers: new Headers(retryAfter === null ? {} : { 'retry-after': String(retryAfter) }), json: async () => ({}) });
const noSleep = async () => {};
const DATA = { products: async () => ({ items: [{ title: 'Coque', price: 25 }] }), priorities: async () => ({ items: [] }) };

test('C2-P1 provider errors are classified by status; 429 / 5xx / 529 are retried once, 401 and 400 never; an HTTP error is marked not billed', async () => {
  assert.equal(providerErrorKind(429), PROVIDER_ERROR_KIND.RATE_LIMITED);
  for (const s of [500, 502, 503, 504, 529]) assert.equal(providerErrorKind(s), PROVIDER_ERROR_KIND.UNAVAILABLE);
  assert.equal(providerErrorKind(401), PROVIDER_ERROR_KIND.AUTH); assert.equal(providerErrorKind(400), PROVIDER_ERROR_KIND.REJECTED);
  for (const [first, expectCalls] of [[529, 2], [429, 2], [401, 1], [400, 1]]) {
    let calls = 0; const waits = [];
    const p = providerFromEnv(ENV, { fetchImpl: async () => { calls += 1; return calls === 1 ? fail(first, 30) : ok(); }, sleep: async (ms) => { waits.push(ms); } });
    if (expectCalls === 2) { const r = await p.complete({ system: 's', user: 'u' }); assert.equal(JSON.parse(r.text).draft, 'Brouillon.'); assert.ok(waits[0] <= 2000, 'the wait is bounded'); }
    else await assert.rejects(p.complete({ system: 's', user: 'u' }), (e) => e.code === 'AI_PROVIDER_ERROR' && e.billed === false && e.kind === providerErrorKind(first));
    assert.equal(calls, expectCalls, `status ${first}`);
  }
  let calls = 0; // still unavailable after the retry: one retry only
  const down = providerFromEnv(ENV, { fetchImpl: async () => { calls += 1; return fail(529); }, sleep: noSleep });
  await assert.rejects(down.complete({ system: 's', user: 'u' }), (e) => e.kind === 'UNAVAILABLE' && e.billed === false);
  assert.equal(calls, 2);
});

test('C2-G1 an HTTP error of the provider releases the reservation (nothing billed), keeps a kind for the page, and is journaled', async () => {
  const budget = createAgentBudget({ config: budgetConfigFromEnv(BUDGET_ENV), store: createMemoryBudgetStore() });
  const p = providerFromEnv(ENV, { fetchImpl: async () => fail(529), sleep: noSleep });
  const gw = createAgentGateway({ provider: p, getters: DATA, budget });
  await assert.rejects(gw.run({ agentId: 'products', scope: 's' }), (e) => e.code === 'AI_PROVIDER_ERROR' && e.status === 502 && e.details[0] === 'UNAVAILABLE');
  const st = budget.status('s'); assert.equal(st.spentEur, 0); assert.equal(st.reservedEur, 0); assert.equal(st.calls, 0);
  const rl = createAgentGateway({ provider: providerFromEnv(ENV, { fetchImpl: async () => fail(429), sleep: noSleep }), getters: DATA, budget });
  await assert.rejects(rl.run({ agentId: 'products', scope: 's' }), (e) => e.status === 502 && e.details[0] === 'RATE_LIMITED');
  assert.deepEqual(gw.status('s').recentRuns.map((r) => r.outcome), ['AI_PROVIDER_ERROR:RATE_LIMITED', 'AI_PROVIDER_ERROR:UNAVAILABLE']);
  // a failure that may have reached the provider (network, timeout) stays counted at its worst case (unchanged rule)
  const net = createAgentGateway({ provider: { name: 'f', model: 'm', complete: async () => { throw new Error('socket'); } }, getters: DATA, budget });
  await assert.rejects(net.run({ agentId: 'products', scope: 's' }), (e) => e.code === 'AI_PROVIDER_ERROR' && e.status === 502);
  assert.equal(budget.status('s').calls, 1); assert.ok(budget.status('s').spentEur > 0);
});

test('C2-G2 no paid call without the agent\'s own data: refused before reservation and quota, the missing sources named', async () => {
  let calls = 0;
  const budget = createAgentBudget({ config: budgetConfigFromEnv(BUDGET_ENV), store: createMemoryBudgetStore() });
  const gw = createAgentGateway({ provider: { name: 'f', model: 'm', complete: async () => { calls += 1; return draftJson(); } }, getters: { ads: async () => ({ state: 'NOT_CONNECTED' }) }, budget, dailyLimit: 1 });
  const nordla = { sections: {}, summary: {} }; // the shared Core context alone is not the agent's data
  await assert.rejects(gw.run({ agentId: 'ads', scope: 's', nordla }), (e) => e.code === 'AGENT_NO_DATA' && e.status === 409 && JSON.stringify(e.details) === '["ads"]');
  await assert.rejects(gw.run({ agentId: 'ads', scope: 's', nordla }), (e) => e.code === 'AGENT_NO_DATA', 'the daily call was not used');
  assert.equal(calls, 0); assert.equal(budget.status('s').reservedEur, 0); assert.equal(budget.status('s').spentEur, 0);
  const j = gw.status('s').recentRuns[0];
  assert.equal(j.outcome, 'AGENT_NO_DATA'); assert.equal(j.costEur, 0); assert.equal(j.sources.ads, 'not_connected');
});

test('C2-G3 figures absent from the data sent are listed to check (never blocked); cents match euros; small whole numbers are ignored', async () => {
  const ctx = JSON.stringify({ context: { products: { data: { price: 25, revenueCents: 123450, stock: 7 } } } });
  assert.deepEqual(unverifiedFigures('Prix 25 €, stock 7, CA 1 234,50 € en 3 étapes.', ctx), []);
  assert.deepEqual(unverifiedFigures('Vise 40 % de marge et 1.250 ventes.', ctx), ['40', '1.250']);
  const gw = createAgentGateway({ provider: { name: 'f', model: 'm', complete: async () => draftJson('Prix 25 €, objectif 380 € cette semaine.') }, getters: DATA });
  const r = await gw.run({ agentId: 'products', scope: 's' });
  assert.deepEqual(r.unverifiedFigures, ['380']);
  assert.ok(r.limits.some((l) => l.startsWith('chiffres à vérifier') && l.includes('380')));
  assert.equal(r.draft, 'Prix 25 €, objectif 380 € cette semaine.', 'the draft is shown as written');
});

test('C2-G4 the run journal keeps metadata only (no question, no data, no draft), newest first, bounded per month', async () => {
  const store = createMemoryBudgetStore();
  const budget = createAgentBudget({ config: budgetConfigFromEnv(BUDGET_ENV), store, now: () => new Date('2026-12-02T10:00:00Z') });
  const gw = createAgentGateway({ provider: { name: 'f', model: 'm', complete: async () => ({ text: draftJson('Texte secret du brouillon.'), usage: { input_tokens: 10, output_tokens: 10 } }) }, getters: DATA, budget, now: () => new Date('2026-12-02T10:00:00Z') });
  await gw.run({ agentId: 'products', scope: 's', question: 'Question confidentielle ?' });
  await gw.run({ agentId: 'strategist', scope: 's' });
  const runs = gw.status('s').recentRuns;
  assert.deepEqual(runs.map((r) => r.agent), ['strategist', 'products']);
  assert.equal(runs[1].outcome, 'OK'); assert.equal(runs[1].model, 'm'); assert.ok(runs[1].costEur > 0); assert.equal(runs[1].sources.products, 'available');
  const raw = JSON.stringify(store.read('s|2026-12|runs'));
  assert.doesNotMatch(raw, /secret|confidentielle|Coque/, 'neither the question, the data nor the draft is kept');
  for (let i = 0; i < JOURNAL_MAX + 5; i += 1) budget.record('s', { agent: 'x', outcome: 'OK' });
  assert.equal(store.read('s|2026-12|runs').runs.length, JOURNAL_MAX);
  assert.deepEqual(gw.status('other').recentRuns, [], 'another merchant sees nothing');
});

const missionOf = () => {
  const m = createMission({ id: 'mNoel2026', input: { objective: 'Vendre 20 coques', products: [{ key: 'coque', title: 'Coque iPhone 17' }], channels: ['instagram'], budgetEur: 30 }, facts: { finance: { payablesOverdue: 2 } }, by: { id: 'u-owner-1' }, at: '2026-12-01T09:00:00.000Z' });
  return { ...m, research: [{ url: 'https://example.be/a', title: 'T', publisher: 'P', date: '2026-11-20', country: 'BE', proof_type: 'article' }] };
};

test('C2-M1 the mission an agent receives: content, status, sourced research and conclusions; never history, actors or the Finance facts', () => {
  const f = missionFocus(missionOf());
  assert.equal(f.id, 'mNoel2026'); assert.equal(f.validated, false); assert.equal(f.content.budgetEur, 30); assert.equal(f.research.length, 1);
  assert.doesNotMatch(JSON.stringify(f), /u-owner-1|payablesOverdue|history/);
  assert.equal(missionFocus(null), null);
});

test('C2-M2 HTTP: an agent run FOR a mission - the server finds it (hosted only), refuses an unknown one, and the model receives it', async () => {
  const seen = [];
  const app = createGrowthApp({ productPotential: DATA.products, agentProvider: { name: 'f', model: 'm', complete: async (a) => { seen.push(a); return draftJson(); } } });
  const missions = new Map([['mNoel2026', missionOf()]]);
  let hosted = true;
  const server = http.createServer((req, res) => { if (hosted) req.missionSource = async (id) => { if (!missions.has(id)) throw Object.assign(new Error('x'), { code: 'MISSION_NOT_FOUND' }); return missions.get(id); }; return app(req, res); });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const post = async (body) => { const r = await fetch(`http://127.0.0.1:${server.address().port}/api/growth/agents/run`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }); return { status: r.status, body: await r.json() }; };
  try {
    assert.equal((await post({ agentId: 'products', missionId: 'bad id' })).status, 400);
    const missing = await post({ agentId: 'products', missionId: 'mInconnue1' }); assert.equal(missing.status, 404); assert.equal(missing.body.error.code, 'MISSION_NOT_FOUND');
    assert.equal(seen.length, 0);
    const okRun = await post({ agentId: 'products', missionId: 'mNoel2026' });
    assert.equal(okRun.status, 200); assert.deepEqual(okRun.body.missionRef, { id: 'mNoel2026' });
    const sent = JSON.parse(seen[0].user); assert.equal(sent.mission.content.objective, 'Vendre 20 coques'); assert.equal(sent.mission.research[0].url.host, 'example.be', 'the existing privacy rule sends the host only, never a full address'); assert.equal(sent.mission.research[0].publisher, 'P');
    hosted = false;
    const local = await post({ agentId: 'products', missionId: 'mNoel2026' }); assert.equal(local.status, 503); assert.equal(local.body.error.code, 'NOT_HOSTED');
  } finally { server.close(); }
});

test('C2-A1 activation checks (D36): a good set of 8 answers from the real gateway passes; each failing check is named', async () => {
  const { checkActivationSet, checkActivationAnswer } = await import('../src/growth/agents/activation-check.js');
  const { AGENT_IDS } = await import('../src/growth/agents/registry.js');
  const budget = createAgentBudget({ config: budgetConfigFromEnv(BUDGET_ENV), store: createMemoryBudgetStore() });
  const all = Object.fromEntries(['priorities', 'products', 'audience', 'content', 'store', 'dropoff', 'ads', 'social', 'site'].map((k) => [k, async () => ({ prix: 25, stock: 7 })]));
  const gw = createAgentGateway({ provider: { name: 'f', model: 'm', complete: async () => ({ text: JSON.stringify({ draft: 'Mettez en avant la coque à 25 € : il reste 7 pièces en stock pour les fêtes.', reason: 'Le stock et le prix viennent des données de la boutique.', limits: ['Aucune donnée de trafic sur la période.'] }), usage: { input_tokens: 900, output_tokens: 300 } }) }, getters: all, budget });
  const answers = []; for (const id of AGENT_IDS) answers.push(await gw.run({ agentId: id, scope: 's' }));
  const set = checkActivationSet(answers);
  assert.equal(set.allPassed, true, JSON.stringify(set.graded.filter((g) => !g.passed)));
  assert.deepEqual(set.missingAgents, []); assert.ok(set.totalCostEur > 0);
  const bad = checkActivationAnswer({ agent: 'store', draft: 'Push the best sellers this week and the new arrivals.', reason: 'Based on the data.', limits: ['source store: non connectée'], sources: [{ key: 'store', status: 'not_connected' }, { key: 'nordla', status: 'not_connected' }], unverifiedFigures: ['380'] });
  assert.equal(bad.passed, false);
  for (const k of ['french', 'figures', 'unavailable_sources', 'limits', 'cost']) assert.equal(bad.checks[k].ok, false, k);
  assert.equal(bad.checks.structured_output.ok, true);
});
