// Core data routes honour the same default-deny rule as the module doors: Finance data (inbox, Parle à Nordla) is read only for a person whose role
// may open Finance AND when Finance is ACTIVE for the merchant. A VIEWER, a removed person or a merchant without the entitlement gets no figure.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createCoreHttp } from '../src/core-pilot/http.js';

const OWNER = { userId: '7c1e2a3b-4d5e-4f60-8a71-92b3c4d5e6f7', role: 'OWNER' };
const VIEWER = { userId: '8d2f3b4c-5e6f-4071-9b82-a3c4d5e6f708', role: 'VIEWER' };

const finance = () => {
  const calls = { inbox: 0, payables: 0 };
  return { calls, source: 'test', inbox: async () => { calls.inbox++; return { items: [] }; }, payables: async () => { calls.payables++; return []; }, treasury: async () => ({}), purchases: async () => [], today: () => '2026-11-19' };
};
const call = async (core, method, url, actor, body = null) => {
  let status = 0; let out = '';
  const req = { method, url, headers: {}, [Symbol.asyncIterator]: async function* () { if (body) yield Buffer.from(JSON.stringify(body)); } };
  const r = { writeHead(s) { status = s; }, setHeader() {}, end(b) { out = String(b ?? ''); } };
  try { await core.handle(req, r, new URL(`http://x${url}`), actor); } catch { /* a generic failure is still no figure */ }
  return { status, body: out };
};
const core = (f, active) => createCoreHttp({ runtime: null, store: {}, finance: f, entitlements: async () => new Set(active) });

test('CD-1 the Finance inbox is refused to a VIEWER even when Finance is ACTIVE, and refused to an OWNER when Finance is not ACTIVE', async () => {
  const f = finance();
  assert.equal((await call(core(f, ['finance']), 'GET', '/api/core/finance/inbox', VIEWER)).status, 403);
  assert.equal((await call(core(f, []), 'GET', '/api/core/finance/inbox', OWNER)).status, 403);
  assert.equal(f.calls.inbox, 0, 'no inbox read in either refusal');
  assert.equal((await call(core(f, ['finance']), 'GET', '/api/core/finance/inbox', OWNER)).status, 200);
  assert.equal(f.calls.inbox, 1);
});

test('CD-2 Parle à Nordla reads no Finance figure for a VIEWER, nor for an OWNER when Finance is not ACTIVE', async () => {
  const f = finance();
  await call(core(f, ['finance']), 'POST', '/api/core/ask', VIEWER, { text: 'echeances fournisseurs a payer' });
  await call(core(f, []), 'POST', '/api/core/ask', OWNER, { text: 'echeances fournisseurs a payer' });
  assert.equal(f.calls.payables, 0, 'no payables read: default deny');
});

test('CD-3 Parle à Nordla reads the Finance figure for an OWNER with Finance ACTIVE', async () => {
  const f = finance();
  await call(core(f, ['finance']), 'POST', '/api/core/ask', OWNER, { text: 'echeances fournisseurs a payer' });
  assert.equal(f.calls.payables, 1);
});
