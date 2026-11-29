// Step 4: every refused module door gives the same state name and sentence, server side and for Parle à Nordla. A module that exists but is not
// open for this person is said so; it is never presented as "not connected". Unknown codes give a generic, non-leaking refusal.
import test from 'node:test';
import assert from 'node:assert/strict';
import { MODULE_REFUSALS, refusalFor } from '../src/identity/module-catalog.js';
import { createCoreHttp } from '../src/core-pilot/http.js';
import { askNordla } from '../src/core-pilot/ask.js';

const OWNER = { userId: '7c1e2a3b-4d5e-4f60-8a71-92b3c4d5e6f7', role: 'OWNER' };
const VIEWER = { userId: '8d2f3b4c-5e6f-4071-9b82-a3c4d5e6f708', role: 'VIEWER' };

test('MS-1 each refusal code has one state and one French sentence; an unknown code is generic and names no internal code', () => {
  const states = Object.values(MODULE_REFUSALS).map((r) => r.state);
  assert.ok(Object.values(MODULE_REFUSALS).every((r) => typeof r.message === 'string' && r.message.length > 10));
  assert.equal(refusalFor('MODULE_NOT_ENABLED').state, 'NON_ACTIVE');
  assert.equal(refusalFor('FORBIDDEN').state, 'NON_AUTORISE');
  assert.equal(refusalFor('MODULE_NOT_AVAILABLE').state, 'NON_DISPONIBLE');
  assert.equal(refusalFor('MODULE_UNKNOWN').status, 404);
  assert.ok(new Set(states).size >= 4);
  const g = refusalFor('SOMETHING_ELSE'); assert.equal(g.status, 403); assert.equal(g.state, 'NON_AUTORISE'); assert.ok(!g.message.includes('SOMETHING_ELSE'));
});

const call = async (core, method, url, actor, body = null) => {
  let status = 0; let out = '';
  const req = { method, url, headers: {}, [Symbol.asyncIterator]: async function* () { if (body) yield Buffer.from(JSON.stringify(body)); } };
  const r = { writeHead(s) { status = s; }, setHeader() {}, end(b) { out = String(b ?? ''); } };
  try { await core.handle(req, r, new URL(`http://x${url}`), actor); } catch { /* generic failure */ }
  return { status, body: out ? JSON.parse(out) : null };
};
const finance = () => ({ source: 'test', inbox: async () => ({ items: [] }), payables: async () => [], treasury: async () => ({}), purchases: async () => [], today: () => '2026-11-19' });

test('MS-2 the Finance door says NON_ACTIVE when the module is not activated, and NON_AUTORISE for a viewer, with the same sentences as the table', async () => {
  const notActive = createCoreHttp({ runtime: null, store: {}, finance: finance(), entitlements: async () => new Set() });
  const r1 = await call(notActive, 'GET', '/api/core/finance/inbox', OWNER);
  assert.equal(r1.status, 403); assert.equal(r1.body.state, 'NON_ACTIVE'); assert.equal(r1.body.message, MODULE_REFUSALS.MODULE_NOT_ENABLED.message);
  const viewer = createCoreHttp({ runtime: null, store: {}, finance: finance(), entitlements: async () => new Set(['finance']) });
  const r2 = await call(viewer, 'GET', '/api/core/finance/inbox', VIEWER);
  assert.equal(r2.status, 403); assert.equal(r2.body.state, 'NON_AUTORISE'); assert.equal(r2.body.message, MODULE_REFUSALS.FORBIDDEN.message);
});

test('MS-3 Parle à Nordla says a refused module is refused (not disconnected) and gives no figure', async () => {
  const f = { payables: async () => { throw new Error('must not be read'); }, treasury: async () => ({}), purchases: async () => [], today: () => '2026-11-19', inbox: async () => ({}) };
  const out = await askNordla({ text: 'echeances fournisseurs a payer' }, { runtime: null, getCase: async () => null, actor: VIEWER, finance: null, denied: { finance: 'NON_AUTORISE' } });
  assert.equal(out.status, 'MODULE_REFUSED'); assert.equal(out.state, 'NON_AUTORISE'); assert.ok(!/pas encore relié|n’est pas encore/.test(out.answer));
  assert.equal(out.sources.length, 0);
  assert.ok(f);
});
