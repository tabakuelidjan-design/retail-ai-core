// NORDLA NOW - Chantier 2: the compact model comparison (src/growth/eval/compare.js). No network: providers are local stubs.
// The cases below are TEST FIXTURES of the format only (label FICTIF), not evaluation cases: those are written by the owner or ChatGPT.
import test from 'node:test';
import assert from 'node:assert/strict';
import { providerFromEnv } from '../src/growth/agents/provider.js';
import { validateCase, planComparison, boundBeforeCases, runCase, blindLabels, blindAnswers, gradingSheet, costAndChecksByModel, DEFAULT_CANDIDATES, MAX_CASE_BYTES } from '../src/growth/eval/compare.js';

const avail = (data) => ({ status: 'available', data });
const FIXTURES = [
  { id: 'fx-prod', agent: 'products', label: 'FICTIF', question: 'Quel produit pousser cette semaine ?', sources: { products: avail({ rows: [{ id: 'product:a', name: 'Produit A', price: 25, unitCost: 3, stock: 7 }] }) } },
  { id: 'fx-store-low', agent: 'store', label: 'FICTIF', lowData: true, question: '', sources: { store: avail({ weeks: 2, sales: 1 }) }, graderNotes: 'jamais envoyé au modèle' },
  { id: 'fx-ads', agent: 'ads', label: 'DONNÉES DE TEST', question: 'Que faire de la campagne ?', sources: { ads: avail({ test_data: true, campaigns: [{ name: 'Campagne test', spend: 40, clicks: 120 }] }) } },
];

test('CMP-1 a case is checked before anything is built: label (C6), sources of its agent, size bound', () => {
  for (const c of FIXTURES) assert.deepEqual(validateCase(c), [], c.id);
  assert.ok(validateCase({ ...FIXTURES[0], label: 'REEL' }).some((p) => p.includes('label')));
  assert.ok(validateCase({ ...FIXTURES[0], label: 'DONNÉES DE TEST' }).some((p) => p.includes('Publicités')));
  assert.ok(validateCase({ ...FIXTURES[0], sources: { ads: avail({}) } }).some((p) => p.includes('not read by products')));
  assert.ok(validateCase({ ...FIXTURES[0], sources: { products: avail({ blob: 'x'.repeat(MAX_CASE_BYTES) }) } }).some((p) => p.includes('too large')));
});

test('CMP-2 every model receives exactly the same request (rules, data, question, effort, output limit); grader notes are never sent', async () => {
  const seen = [];
  const anth = { ok: true, status: 200, headers: new Headers(), json: async () => ({ content: [{ type: 'text', text: JSON.stringify({ draft: 'Mettez en avant le produit A à 25 €.', reason: 'Le stock est de 7.', limits: ['Une seule semaine de données.'] }) }], stop_reason: 'end_turn', usage: { input_tokens: 800, output_tokens: 300 } }) };
  const oa = { ok: true, status: 200, headers: new Headers(), json: async () => ({ status: 'completed', output: [{ type: 'message', content: [{ type: 'output_text', text: JSON.stringify({ draft: 'Mettez en avant le produit A à 25 €.', reason: 'Le stock est de 7.', limits: ['Une seule semaine de données.'] }) }] }], usage: { input_tokens: 800, output_tokens: 300 } }) };
  const provider = providerFromEnv({ GROWTH_AI_PROVIDER: 'anthropic', GROWTH_AI_API_KEY: 'k1', GROWTH_AI_MODEL: 'claude-sonnet-5-5', GROWTH_AI_OPENAI_API_KEY: 'k2' }, { fetchImpl: async (url, init) => { const b = JSON.parse(init.body); seen.push({ url, b }); return url.includes('openai') ? oa : anth; } });
  const results = [];
  for (const spec of DEFAULT_CANDIDATES) results.push(await runCase(FIXTURES[1], { provider, spec }));
  assert.ok(results.every((r) => r.ok), JSON.stringify(results.filter((r) => !r.ok)));
  const norm = seen.map(({ url, b }) => (url.includes('openai') ? { model: b.model, system: b.instructions, user: b.input, max: b.max_output_tokens, effort: b.reasoning.effort } : { model: b.model, system: b.system, user: b.messages[0].content, max: b.max_tokens, effort: b.output_config.effort }));
  assert.deepEqual(norm.map((n) => n.model), DEFAULT_CANDIDATES.map((s) => s.split(':')[1]), 'each call names its own model, nothing else');
  for (const n of norm) { assert.equal(n.system, norm[0].system); assert.equal(n.user, norm[0].user); assert.equal(n.max, norm[0].max); assert.equal(n.effort, 'medium', 'Boutique is a standard-tier agent'); }
  assert.doesNotMatch(norm[0].user, /jamais envoyé/);
  assert.ok(results.every((r) => r.checks.passed === false || r.checks.checks.structured_output.ok));
});

test('CMP-3 the maximum cost is computed from the exact requests, before any key; a refused case costs nothing', async () => {
  const p = await planComparison(FIXTURES);
  assert.equal(p.calls.length, FIXTURES.length * DEFAULT_CANDIDATES.length);
  assert.ok(p.calls.every((c) => c.sent), 'the Publicités technical test has its test data, so it is built');
  assert.ok(p.maxUsd > 0 && p.perModel['openai:gpt-6.2-astra'] > p.perModel['anthropic:claude-haiku-5-5']);
  const noAds = await planComparison([{ ...FIXTURES[2], sources: { ads: { status: 'not_connected' } } }]);
  assert.ok(noAds.calls.every((c) => !c.sent && c.refusedBeforeSending === 'AGENT_NO_DATA' && c.worstUsd === 0));
  const b = boundBeforeCases({ caseCount: 11 });
  assert.ok(b.maxUsd >= p.maxUsd, 'the bound before the cases covers any case set of that size');
  await assert.rejects(planComparison([{ ...FIXTURES[0], label: 'REEL' }]), (e) => e.code === 'CASES_INVALID');
});

test('CMP-4 blind grading: letters per case from a secret seed, no model name or cost in what the graders read', async () => {
  const labels = blindLabels(['c1', 'c2'], DEFAULT_CANDIDATES, 'seed-1');
  assert.deepEqual(Object.keys(labels.c1), ['A', 'B', 'C', 'D', 'E']); assert.deepEqual(Object.values(labels.c1).sort(), [...DEFAULT_CANDIDATES].sort());
  assert.deepEqual(blindLabels(['c1'], DEFAULT_CANDIDATES, 'seed-1').c1, labels.c1, 'same seed, same letters');
  const results = DEFAULT_CANDIDATES.map((spec) => ({ caseId: 'c1', agent: 'store', spec, ok: true, latencyMs: 10, answer: { draft: 'D', reason: 'R', limits: ['L'], costEur: 0.01 }, checks: { passed: true, checks: { structured_output: { ok: true }, figures: { ok: true, note: 'ok' }, unavailable_sources: { note: 'ok' }, limits: { note: '1' } } } }));
  const blind = JSON.stringify(blindAnswers(results, { c1: labels.c1 })) + gradingSheet(results, { c1: labels.c1 });
  for (const s of DEFAULT_CANDIDATES) assert.ok(!blind.includes(s.split(':')[1]), `${s} is not named`);
  assert.doesNotMatch(blind, /costEur|0\.01/);
  const by = costAndChecksByModel(results); assert.equal(by['anthropic:claude-opus-5-5'].costPerMissionEur, 0.01);
});
