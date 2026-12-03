// E-commerce no longer depends on Croissance (Développement des ventes). Proven on the REAL hosted Core (sign-in gate, session, CSRF, module doors, gateway),
// with in-memory identity doubles and the FICTITIOUS shop of test/fixtures/ecommerce-demo.js standing in for the synced Shopify rows. No network, no AI.
//   1. Croissance right OFF for the merchant: E-commerce opens and shows the catalogue; Croissance is refused (Core ticket + Growth's own sign-in).
//   2. Growth service STOPPED (address configured, nothing listening): E-commerce still opens with the catalogue and the sales; only the Growth gateway fails.
//   + its own door: it needs the E-commerce right, neither the Croissance nor the Analyses right.
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { randomBytes } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createIdentityDb } from './fixtures/identity-db.js';
import { createFakeGoTrue } from './fixtures/fake-gotrue.js';
import { demoSupabase, demoNow, MERCHANT as M } from './fixtures/ecommerce-demo.js';
import { createIdentityService } from '../src/identity/service.js';
import { createMemberService } from '../src/identity/members.js';
import { createModuleProvisioning } from '../src/identity/provisioning.js';
import { loadIdentityConfig, loadRateLimitConfig } from '../src/identity/config.js';
import { createHttpSecurity } from '../src/security/index.js';
import { startSourcingServer } from '../src/sourcing/server/index.js';

const OWNER = { id: '00000001-2222-4222-8222-000000000001', email: 'owner@nordla-test.example', password: 'synthetic passphrase for owner' };
const HOST = 'app.nordla-test.example'; const PORT_PUBLIC = 443;
const secret = (n) => randomBytes(n).toString('hex');

async function world({ rights, growthDown = false }) {
  const db = createIdentityDb({ merchants: [M], users: [OWNER.id] });
  const gotrue = createFakeGoTrue({ users: [OWNER] });
  const rlKey = secret(32); const csrfKey = secret(32);
  await createMemberService({ supabase: db.supabase, merchantId: M }).bootstrapOwner({ userId: OWNER.id });
  await createModuleProvisioning({ supabase: db.supabase }).enableModule({ merchantId: M, moduleCode: 'sourcing', source: 'provisioning:manual' });
  const common = { supabase: db.supabase, auth: { baseUrl: 'https://ref.supabase.example', anonKey: 'anon-test' }, sessions: loadIdentityConfig({}), rateLimits: loadRateLimitConfig({}), rateLimitKey: rlKey, fetchImpl: gotrue.fetchImpl };
  const identity = createIdentityService({ merchantId: M, moduleCode: 'sourcing', ...common });
  const growthIdentity = createIdentityService({ merchantId: M, moduleCode: 'growth', ...common }); // what Growth's own sign-in uses
  const ORIGIN = `https://${HOST}`;
  const security = createHttpSecurity({ environment: 'hosted', proxy: 'railway', allowedHosts: [HOST], allowedOrigins: [ORIGIN], moduleCode: 'sourcing', csrfKey, rateLimitKey: rlKey, loginTiming: { minMs: 200, jitterMs: 0 } });
  const tmp = mkdtempSync(join(tmpdir(), 'nordla-ecom-autonomy-'));
  const env = { SOURCING_HOSTED: '1', NORDLA_MERCHANT_ID: M, SOURCING_PUBLIC_ORIGIN: ORIGIN, SUPABASE_URL: 'https://ref.supabase.example', SUPABASE_SERVICE_ROLE_KEY: 'x', SUPABASE_ANON_KEY: 'anon-test-synthetic-key-0123456789', NORDLA_IDENTITY_RATE_LIMIT_KEY: rlKey, NORDLA_CSRF_KEY: csrfKey, SOURCING_MERCHANT_ID: 'habb', SOURCING_HOST: '127.0.0.1', SOURCING_DATA_DIR: join(tmp, 'data'), NORDLA_ECOMMERCE_MODULE: '1',
    ...(growthDown ? { GROWTH_UPSTREAM_URL: 'http://127.0.0.1:9', GROWTH_PROXY_SECRET: secret(24), GROWTH_PUBLIC_URL: `${ORIGIN}/growth`, GROWTH_SSO_SECRET: secret(24) } : {}) };
  const srv = await startSourcingServer({ env, log: () => {}, port: 0, services: { identity, security, readers: {}, entitlements: async () => new Set(rights), ecommerceSupabase: demoSupabase() }, fetchImpl: async () => { throw new Error('no network'); }, ecb: async () => ({}) });
  const send = (method, path, { cookies = '', body, csrf } = {}) => new Promise((resolve, reject) => {
    const data = body === undefined ? null : JSON.stringify(body);
    const req = http.request({ host: '127.0.0.1', port: srv.port, path, method, headers: { host: HOST, 'x-forwarded-host': HOST, 'x-forwarded-proto': 'https', 'x-real-ip': '203.0.113.7', origin: ORIGIN, cookie: cookies, ...(data ? { 'content-type': 'application/json', 'content-length': Buffer.byteLength(data) } : {}), ...(csrf ? { 'x-nordla-csrf': csrf } : {}) } }, (res) => {
      const chunks = []; res.on('data', (c) => chunks.push(c)); res.on('end', () => { const text = Buffer.concat(chunks).toString('utf8'); let json = null; try { json = JSON.parse(text); } catch { /* not json */ } resolve({ status: res.statusCode, json, text, setCookie: res.headers['set-cookie'] ?? [] }); });
    }); req.on('error', reject); if (data) req.write(data); req.end();
  });
  const login = await send('POST', '/api/auth/login', { body: { email: OWNER.email, password: OWNER.password } });
  assert.equal(login.status, 200, `login: ${login.text}`);
  const jar = Object.fromEntries(login.setCookie.map((c) => c.split(';')[0].split('=')).map(([k, ...v]) => [k, v.join('=')]));
  const cookies = Object.entries(jar).map(([k, v]) => `${k}=${v}`).join('; '); const csrf = jar['__Host-nordla_sourcing_csrf'];
  assert.ok(csrf, 'a CSRF cookie came with the session');
  return { send, cookies, csrf, growthIdentity, close: async () => { await new Promise((r) => srv.server.close(r)); srv.server.closeAllConnections?.(); rmSync(tmp, { recursive: true, force: true }); },
    get: (p) => send('GET', p, { cookies }), put: (p, body) => send('PUT', p, { cookies, body, csrf }), post: (p, body = {}) => send('POST', p, { cookies, body, csrf }) };
}
const row = (modules, key) => modules.json.modules.find((m) => m.key === key);

test('1. Croissance right OFF for the merchant: E-commerce opens with the catalogue; Croissance is refused', async () => {
  const w = await world({ rights: ['sourcing', 'ecommerce'], growthDown: true }); // Growth is configured on this server, but the merchant has no Croissance right
  try {
    const modules = await w.get('/api/core/modules'); assert.equal(modules.status, 200);
    assert.equal(row(modules, 'ecommerce')?.state, 'DISPONIBLE'); assert.equal(row(modules, 'ecommerce')?.ecommerce_screen, true);
    const e = await w.get('/api/core/ecommerce'); assert.equal(e.status, 200, e.text);
    assert.equal(e.json.state, 'OK'); assert.equal(e.json.role, 'OWNER'); assert.equal(e.json.growthLinked, false);
    assert.ok(e.json.products.length >= 5, `the catalogue is shown (${e.json.products.length})`);
    assert.ok(Array.isArray(e.json.months) && e.json.totals, 'sales are shown');
    assert.equal(e.json.missions, null, 'missions are a Growth function: said unavailable, not invented');
    // the declared inputs live in the Core, no Growth involved
    const save = await w.put('/api/core/ecommerce/inputs', { change: { vatRatePct: 21 }, version: e.json.version ?? 0 }); assert.equal(save.status, 200, save.text);
    const again = await w.get('/api/core/ecommerce'); assert.equal(again.json.inputs?.vatRatePct ?? again.json.vatRatePct, 21);
    // Croissance: the Core issues no ticket, and Croissance's own sign-in (identity_open_session for module 'growth') refuses the same person
    const open = await w.post('/api/core/growth/open', { to: 'dropoff' }); assert.equal(open.status, 403); assert.equal(open.json?.error, 'MODULE_NOT_ENABLED');
    const own = await w.growthIdentity.authenticateAndOpenSession({ email: OWNER.email, password: OWNER.password, ipAddress: '203.0.113.7' }); assert.notEqual(own?.ok, true, 'Growth refuses a member without the growth right');
  } finally { await w.close(); }
});

test('2. Growth service STOPPED: E-commerce still opens with the catalogue and the sales; only the Growth gateway fails', async () => {
  const w = await world({ rights: ['sourcing', 'ecommerce', 'growth'], growthDown: true });
  try {
    const modules = await w.get('/api/core/modules'); assert.equal(row(modules, 'ecommerce')?.state, 'DISPONIBLE');
    const e = await w.get('/api/core/ecommerce'); assert.equal(e.status, 200, e.text);
    assert.equal(e.json.growthLinked, true, 'Growth is configured (so the two Growth functions can be tried) but it is down');
    assert.ok(e.json.products.length >= 5); assert.ok(e.json.totals && e.json.months.length > 0);
    const viaGateway = await w.get('/growth/api/growth/agents'); assert.ok(viaGateway.status >= 500 || viaGateway.status === 403 || viaGateway.status === 401, `the Growth function fails on its own: ${viaGateway.status}`);
    const after = await w.get('/api/core/ecommerce'); assert.equal(after.status, 200, 'E-commerce is unaffected by the failed Growth call'); assert.equal(after.json.products.length, e.json.products.length);
  } finally { await w.close(); }
});

test('3. its own door: the E-commerce right opens it, the Croissance or Analyses right alone does not, nothing else is reachable', async () => {
  const onlyGrowth = await world({ rights: ['sourcing', 'growth', 'analytics'] });
  try {
    assert.equal((await onlyGrowth.get('/api/core/ecommerce')).status, 403); assert.equal((await onlyGrowth.get('/api/core/ecommerce')).json?.error, 'MODULE_NOT_ENABLED');
    assert.equal((await onlyGrowth.put('/api/core/ecommerce/inputs', { change: { vatRatePct: 21 }, version: 0 })).status, 403);
    const m = await onlyGrowth.get('/api/core/modules'); assert.equal(row(m, 'ecommerce')?.state, 'NON ACTIVÉ'); assert.notEqual(row(m, 'ecommerce')?.ecommerce_screen, true);
  } finally { await onlyGrowth.close(); }
  const none = await world({ rights: ['sourcing'] });
  try { assert.equal((await none.get('/api/core/ecommerce')).status, 403); assert.equal((await none.send('GET', '/api/core/ecommerce')).status, 401, 'no session: refused'); } finally { await none.close(); }
});

// ---- the declared inputs: kept per merchant on the Core volume, surviving a restart (a new store object over the same directory = a new process)
import { createFileInputsStore } from '../src/ecommerce/server/inputs-store.js';
test('4. inputs store: isolated per merchant, versioned, and still there after a restart', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'nordla-ecom-inputs-'));
  try {
    const A = 'aaaaaaaa-0000-4000-8000-000000000001'; const B = 'bbbbbbbb-0000-4000-8000-000000000002';
    const s1 = createFileInputsStore(dir);
    assert.deepEqual(await s1.list(A), []);
    assert.equal((await s1.put(A, 'vatRatePct', 21, 0, 'u1')).ok, true);
    assert.equal((await s1.put(B, 'vatRatePct', 6, 0, 'u2')).ok, true, 'the same key for another merchant starts at version 0');
    assert.equal((await s1.put(A, 'vatRatePct', 12, 0, 'u1')).code, 'VERSION_CONFLICT', 'a stale write is refused');
    await Promise.all([s1.put(A, 'k1', 1, 0, 'u1'), s1.put(A, 'k2', 2, 0, 'u1')]); // queued: neither write is lost
    const s2 = createFileInputsStore(dir); // restart
    const a = await s2.list(A); const b = await s2.list(B);
    assert.deepEqual(a.map((r) => [r.key, r.value]).sort(), [['k1', 1], ['k2', 2], ['vatRatePct', 21]]);
    assert.deepEqual(b.map((r) => [r.key, r.value]), [['vatRatePct', 6]], 'merchant B sees nothing of A');
    assert.equal((await s2.put(A, 'vatRatePct', 12, 1, 'u1')).version, 2, 'versions continue after the restart');
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
