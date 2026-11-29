// /api/core/modules: Sourcing and Stock / Achats share the 'sourcing' entitlement. Hosted (an entitlement reader is configured) they show DISPONIBLE
// only when that entitlement is ACTIVE, exactly as the door check decides; absent, suspended or unreadable -> NON ACTIVÉ. The local PC (no reader,
// offline by design) keeps Sourcing available.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createCoreHttp } from '../src/core-pilot/http.js';

async function modulesWith(entitlements, { procurement = {} } = {}) {
  const core = createCoreHttp({ runtime: null, store: null, procurement, entitlements, env: {} });
  const chunks = []; let code = 0;
  const req = { method: 'GET', url: '/api/core/modules', headers: {}, on() {} };
  const res = { writeHead(c) { code = c; }, end(b) { chunks.push(String(b ?? '')); }, setHeader() {} };
  await core.handle(req, res, new URL('http://local/api/core/modules'), { role: 'VIEWER', userId: 'u' });
  assert.equal(code, 200);
  const mods = JSON.parse(chunks.join('')).modules;
  return Object.fromEntries(['sourcing', 'procurement'].map((k) => [k, mods.find((m) => m.key === k).state]));
}

test('hosted: sourcing ACTIVE -> both DISPONIBLE; absent or suspended entitlement -> both NON ACTIVÉ (never DISPONIBLE)', async () => {
  assert.deepEqual(await modulesWith(async () => new Set(['sourcing'])), { sourcing: 'DISPONIBLE', procurement: 'DISPONIBLE' });
  assert.deepEqual(await modulesWith(async () => new Set(['finance'])), { sourcing: 'NON ACTIVÉ', procurement: 'NON ACTIVÉ' }, 'entitlement absent');
  assert.deepEqual(await modulesWith(async () => new Set()), { sourcing: 'NON ACTIVÉ', procurement: 'NON ACTIVÉ' }, 'no active row');
});

test('hosted: an unreadable entitlement is default deny, never active', async () => {
  assert.deepEqual(await modulesWith(async () => { throw new Error('db down'); }), { sourcing: 'NON ACTIVÉ', procurement: 'NON ACTIVÉ' });
  assert.deepEqual(await modulesWith(async () => 'not a set'), { sourcing: 'NON ACTIVÉ', procurement: 'NON ACTIVÉ' });
});

test('stock / achats not mounted stays NON RACCORDÉ whatever the entitlement says', async () => {
  const core = createCoreHttp({ runtime: null, store: null, procurement: null, entitlements: async () => new Set(['sourcing']), env: {} });
  const chunks = []; const res = { writeHead() {}, end(b) { chunks.push(String(b ?? '')); }, setHeader() {} };
  await core.handle({ method: 'GET', url: '/api/core/modules', headers: {}, on() {} }, res, new URL('http://local/api/core/modules'), { role: 'VIEWER' });
  assert.equal(JSON.parse(chunks.join('')).modules.find((m) => m.key === 'procurement').state, 'NON RACCORDÉ');
});

test('local PC (no entitlement reader, offline by design): Sourcing stays available as before', async () => {
  assert.deepEqual(await modulesWith(null), { sourcing: 'DISPONIBLE', procurement: 'DISPONIBLE' });
});
