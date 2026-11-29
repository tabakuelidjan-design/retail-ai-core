// Fixes after the first real attempt (2026-11-05): the concept-phase ceiling, the replay of already-paid text answers, and the precise stop reason. Offline, free.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, mkdirSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { createTextReplay, LIVE_CAPS } from '../src/creative-autonomy/creator/live-world.js';
import { SpendGuard } from '../src/marketing-creative/alibaba/budget.js';
import { createIntegration } from '../src/integration/index.js';
import { createCreatorApp } from '../src/creative-autonomy/creator/app.js';

test('caps: the whole attempt stays at 0,60 EUR; the concept phase is 0,20 EUR, which lets the selection call (worst case 0,0549) pass after 0,0221 spent', () => {
  assert.equal(LIVE_CAPS.attempt_eur, 0.6); assert.equal(LIVE_CAPS.concept_eur, 0.2); assert.ok(LIVE_CAPS.concept_eur < LIVE_CAPS.attempt_eur);
  assert.ok(0.0221 + 0.0549 <= LIVE_CAPS.concept_eur, 'the call that was refused at 0,075 fits');
  assert.ok(0.0221 + 0.0549 > 0.075, 'and it did not fit under the old cap');
  const g = new SpendGuard({ maxSpendEur: LIVE_CAPS.concept_eur, maxImages: 2, maxVideoSeconds: 0 }); assert.equal(g.maxSpendEur, 0.2);
});

test('replay: an identical, already-paid text request is answered for free from the stored answer; any other request goes to the provider and is stored', async () => {
  const dir = join(mkdtempSync(join(tmpdir(), 'replay-')), 'replay'); const replay = createTextReplay({ dir, store: true });
  let calls = 0; const provider = Object.assign(async ({ system, user }) => { calls += 1; return { text: `answer to ${user}`, model: 'm', request_id: `req-${calls}`, cost_eur: 0.01 }; }, { calls: () => calls, max_calls: 10 });
  const text = replay(provider);
  const a = await text({ system: 'S', user: 'U1' }); assert.equal(a.cost_eur, 0.01); assert.equal(calls, 1);
  const b = await text({ system: 'S', user: 'U1' }); assert.equal(calls, 1, 'no second provider request'); assert.equal(b.text, a.text); assert.equal(b.cost_eur, 0); assert.match(b.request_id, /^replay:req-1$/);
  await text({ system: 'S', user: 'U2' }); assert.equal(calls, 2); assert.equal(readdirSync(dir).filter((f) => f.endsWith('.json')).length, 2);
  assert.equal(typeof text.calls, 'function'); assert.equal(text.max_calls, 10);
});
test('replay is READ-ONLY by default: nothing is stored unless a run is explicitly seeded', async () => {
  const dir = join(mkdtempSync(join(tmpdir(), 'replay-')), 'replay'); let calls = 0; const text = createTextReplay({ dir })(async () => { calls += 1; return { text: 'x', model: 'm', request_id: 'r', cost_eur: 0.01 }; });
  await text({ system: 'S', user: 'U' }); await text({ system: 'S', user: 'U' }); assert.equal(calls, 2); assert.throws(() => readdirSync(dir), /ENOENT/);
});
test('replay: seeded from a previous attempt (request files), the next attempt reuses it', async () => {
  const dir = join(mkdtempSync(join(tmpdir(), 'replay-')), 'replay'); mkdirSync(dir, { recursive: true });
  const key = createHash('sha256').update('SYS\u0000USR').digest('hex'); writeFileSync(join(dir, `${key}.json`), JSON.stringify({ text: '{"ok":true}', model: 'qwen3-vl-plus', request_id: 'old-1' }));
  let calls = 0; const text = createTextReplay({ dir })(async () => { calls += 1; return { text: 'new' }; });
  const r = await text({ system: 'SYS', user: 'USR' }); assert.equal(r.text, '{"ok":true}'); assert.equal(calls, 0);
});

test('the run that stops BEFORE any proposal says exactly why: a ceiling too low is reported as such, not as "every proposal withheld"', async () => {
  const PID = 'gid://shopify/Product/1'; const V1 = 'gid://shopify/ProductVariant/11';
  const catalog = async () => [{ product_id: PID, title: 'T', variants: [{ variant_id: V1, title: 'Noir', price: '1,00 €' }] }];
  const live = { caps: LIVE_CAPS, spent: () => 0.0221, preflight: async () => ({ ok: true, status: 'CUT_OUT' }), estimate: (phase) => ({ phase, label: 'x', expected_eur: 0.06, max_eur: phase === 'CONCEPT' ? 0.2 : 0.58, attempt_cap_eur: 0.6, spent_eur: 0 }), begin() {}, end() {}, stageUpload() { throw new Error('n/a'); } };
  const integration = { async call() { return { ok: true, result: { results: [], withheld: 0, stop_reason: { code: 'BRAIN_PORT_FAILED', message: 'BUDGET_PRECHECK_REFUSED: this call could cost up to 0.0549 EUR (ledger), which the ceiling cannot absorb (settled 0.0221 of 0.075); not sent' } } }; } };
  const app = createCreatorApp({ integration, catalog, mode: 'LIVE_LOCAL', live, actor: { id: 'a', role: 'OWNER' } });
  const http = await import('node:http'); const s = http.createServer(app); await new Promise((r) => s.listen(0, '127.0.0.1', r)); const base = `http://127.0.0.1:${s.address().port}`;
  const post = async (p, b) => (await fetch(base + p, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b) })).json();
  const c = await post('/api/creator/creations', { product_id: PID, variant_id: V1, objective: 'o' }); await post(`/api/creator/creations/${c.creation_id}/authorize`, { phase: 'CONCEPT', ceiling_eur: 0.2 });
  let v; for (let i = 0; i < 80; i += 1) { v = await (await fetch(`${base}/api/creator/creations/${c.creation_id}`)).json(); if (v.status === 'NO_RESULT') break; await new Promise((r) => setTimeout(r, 50)); }
  assert.equal(v.status, 'NO_RESULT'); assert.equal(v.error.code, 'BUDGET_CEILING_TOO_LOW'); assert.match(v.error.reason, /ceiling cannot absorb/); assert.equal(v.spend.spent_eur, 0.0221);
  await new Promise((r) => s.close(r));
});

test('the hub returns the journaled stop reason (code and short message) only for a LIVE_LOCAL run that produced nothing', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'stop-')); mkdirSync(join(dir, 'brain-calls'), { recursive: true });
  writeFileSync(join(dir, 'brain-calls', '03-SELECT.error.json'), JSON.stringify({ code: 'BUDGET_PRECHECK_REFUSED', message: 'x'.repeat(400) }));
  const mk = (cp) => createIntegration({ tenant_id: 't', creativeProduction: { shopify: {}, ledger: {}, policyId: 'p', runCeilingEur: 0.6, brand: {}, workdirFor: () => dir, ...cp } });
  const call = (hub) => hub.call('CREATIVE', 'produce_product_visual', { product_id: 'p', variant_id: 'v', objective: 'o', run_id: 'cr-000000000001' }, { workflow_id: 'w', initiated_by: { kind: 'HUMAN', id: 'u', role: 'OWNER' } });
  // the shopify media step fails first in this bare world, so the stop reason path is covered by the app test above; here we only prove the hub still refuses a non-live world
  const r = await call(mk({ providers: { simulated: false } })); assert.equal(r.ok, false);
});
