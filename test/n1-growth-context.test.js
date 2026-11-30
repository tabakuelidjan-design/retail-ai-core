// NORDLA NOW N1 - Croissance receives the Core's commercial context: verified, bound to the person of the Growth session, given to the agents.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHostedGrowth } from '../src/growth/server/hosted.js';
import { createNordlaContextStore } from '../src/growth/server/nordla-context.js';
import { signContext } from '../src/identity/context-envelope.js';
import { createAgentGateway } from '../src/growth/agents/gateway.js';

const M = '7e570000-0000-4000-8000-000000000001';
const U = '7e570000-0000-4000-8000-0000000000aa';
const OTHER = '7e570000-0000-4000-8000-0000000000bb';
const SECRET = 'n1-growth-secret-0123456789-abcdef';
const context = { v: 1, merchantId: M, generatedAt: '2026-11-30T08:00:00.000Z', sections: { finance: { state: 'AVAILABLE', data: { payables: { openCount: 2 } } }, analytics: { state: 'REFUSED', reason: 'FORBIDDEN' } }, summary: { AVAILABLE: ['finance'], REFUSED: ['analytics'] } };

function fakeRes() { const r = { status: 0, body: '' }; r.writeHead = (s) => { r.status = s; }; r.end = (b) => { r.body = String(b ?? ''); }; r.headersSent = false; return r; }
function req(method, path, body) { const data = body === undefined ? [] : [Buffer.from(JSON.stringify(body))]; return { method, url: path, headers: { 'content-type': 'application/json' }, async *[Symbol.asyncIterator]() { for (const d of data) yield d; } }; }
function world({ userId = U, withContext = true } = {}) {
  const seen = [];
  const gate = { authorize: async () => ({ ok: true, access: { merchantId: M, userId, role: 'OWNER' } }), handle: async () => false };
  const app = async (rq, res) => { seen.push(rq.nordlaContext ?? null); res.writeHead(200); res.end('{}'); };
  const nordlaContext = withContext ? createNordlaContextStore({ secret: SECRET, merchantId: M }) : null;
  const handler = createHostedGrowth({ gate, merchantId: M, historyScope: 'h', app, store: { list: async () => [], get: async () => null, put: async () => ({ ok: true }), entries: async () => [] }, nordlaContext });
  return { handler, seen };
}
const call = async (w, method, path, body) => { const res = fakeRes(); await w.handler(req(method, path, body), res); return { status: res.status, body: res.body ? JSON.parse(res.body) : null }; };

test('N1-G1 an envelope signed for the person of this session is accepted, kept for that person and given to the app (agents)', async () => {
  const w = world();
  const envelope = signContext({ secret: SECRET, merchantId: M, userId: U, context, ttlSeconds: 300 });
  const r = await call(w, 'POST', '/api/growth/nordla-context', { envelope });
  assert.equal(r.status, 200); assert.equal(r.body.state, 'AVAILABLE');
  const g = await call(w, 'GET', '/api/growth/nordla-context');
  assert.equal(g.body.context.sections.finance.state, 'AVAILABLE');
  await call(w, 'GET', '/api/growth/opportunities');
  assert.equal(w.seen.at(-1).sections.analytics.state, 'REFUSED', 'the app receives the verified context of this person');
});

test('N1-G2 an envelope of another person, another merchant, or altered, is refused with its code; nothing is kept', async () => {
  const w = world();
  const other = signContext({ secret: SECRET, merchantId: M, userId: OTHER, context, ttlSeconds: 300 });
  assert.equal((await call(w, 'POST', '/api/growth/nordla-context', { envelope: other })).body.error.code, 'CONTEXT_WRONG_PERSON');
  const otherMerchant = signContext({ secret: SECRET, merchantId: '7e570000-0000-4000-8000-000000000009', userId: U, context: { ...context, merchantId: '7e570000-0000-4000-8000-000000000009' } });
  assert.equal((await call(w, 'POST', '/api/growth/nordla-context', { envelope: otherMerchant })).body.error.code, 'CONTEXT_WRONG_MERCHANT');
  const wrongKey = signContext({ secret: 'another-secret-0123456789-abcdefgh', merchantId: M, userId: U, context });
  assert.equal((await call(w, 'POST', '/api/growth/nordla-context', { envelope: wrongKey })).body.error.code, 'CONTEXT_BAD_SIGNATURE');
  assert.equal((await call(w, 'GET', '/api/growth/nordla-context')).body.state, 'NOT_CONNECTED');
  await call(w, 'GET', '/api/growth/opportunities'); assert.equal(w.seen.at(-1), null);
});

test('N1-G3 a context kept for one person is never given to another person of the same merchant', async () => {
  const store = createNordlaContextStore({ secret: SECRET, merchantId: M });
  assert.equal(store.accept(signContext({ secret: SECRET, merchantId: M, userId: U, context }), { userId: U }).ok, true);
  assert.ok(store.contextOf(U)); assert.equal(store.contextOf(OTHER), null);
});

test('N1-G4 no shared secret: the route says NOT_CONNECTED and the agents name the Nordla source as not connected', async () => {
  const w = world({ withContext: false });
  assert.equal((await call(w, 'GET', '/api/growth/nordla-context')).body.reason, 'CONTEXT_LINK_NOT_CONFIGURED');
  const calls = [];
  const gw = createAgentGateway({ provider: { name: 'fake', model: 'm', complete: async ({ user }) => { calls.push(JSON.parse(user)); return JSON.stringify({ draft: 'd', reason: 'r', limits: [] }); } }, getters: { products: async () => ({ rows: [] }) } }); // Chantier 2: an agent without any available source is refused before the call
  const out = await gw.run({ agentId: 'products' });
  assert.deepEqual(out.sources.find((s) => s.key === 'nordla'), { key: 'nordla', status: 'not_connected' });
  const withCtx = await gw.run({ agentId: 'products', nordla: context });
  assert.deepEqual(withCtx.sources.find((s) => s.key === 'nordla'), { key: 'nordla', status: 'available' });
  assert.equal(calls.at(-1).context.nordla.data.sections.finance.state, 'AVAILABLE', 'the provider receives the verified context');
});
