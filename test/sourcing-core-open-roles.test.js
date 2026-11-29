// Core -> Sourcing / Stock-Achats (hosted): the same Nordla session opens the module; roles and entitlement are enforced by the SERVER on every
// route, direct URLs included. Synthetic people, in-memory identity tables, fake Supabase Auth, a real HTTP server (same harness as
// test/sourcing-hosted-identity.test.js). No network, no Supabase, no Railway.
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { randomBytes } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createIdentityDb } from './fixtures/identity-db.js';
import { createFakeGoTrue } from './fixtures/fake-gotrue.js';
import { createIdentityService } from '../src/identity/service.js';
import { createMemberService } from '../src/identity/members.js';
import { createModuleProvisioning } from '../src/identity/provisioning.js';
import { loadIdentityConfig, loadRateLimitConfig } from '../src/identity/config.js';
import { createHttpSecurity } from '../src/security/index.js';
import { startSourcingServer } from '../src/sourcing/server/index.js';

const M = '0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d'; const OTHER = '5e6f7a8b-9c0d-4e1f-a2b3-c4d5e6f7a8b9';
const ids = ['owner', 'admin', 'collab', 'viewer', 'accountant', 'suspended', 'stranger', 'other'].map((k, i) => ({ key: k, id: `${String(i + 1).padStart(8, '0')}-3333-4333-8333-${String(i + 1).padStart(12, '0')}`, email: `${k}@nordla-test.example`, password: `synthetic passphrase for ${k}` }));
const P = Object.fromEntries(ids.map((p) => [p.key, p]));
const HOST = 'sourcing.nordla-test.example'; const ORIGIN = `https://${HOST}`;
const ENV = { SOURCING_HOSTED: '1', NORDLA_MERCHANT_ID: M, SOURCING_PUBLIC_ORIGIN: ORIGIN, SUPABASE_URL: 'https://ref.supabase.example', SUPABASE_SERVICE_ROLE_KEY: 'service-role-test', SUPABASE_ANON_KEY: 'anon-test',
  NORDLA_IDENTITY_RATE_LIMIT_KEY: randomBytes(32).toString('hex'), NORDLA_CSRF_KEY: randomBytes(32).toString('hex'), SOURCING_MERCHANT_ID: 'habb', SOURCING_HOST: '127.0.0.1' };

async function world() {
  const db = createIdentityDb({ merchants: [M, OTHER], users: ids.map((p) => p.id) });
  const auth = createFakeGoTrue({ users: ids });
  const identity = createIdentityService({ merchantId: M, moduleCode: 'sourcing', supabase: db.supabase, auth: { baseUrl: ENV.SUPABASE_URL, anonKey: ENV.SUPABASE_ANON_KEY }, sessions: loadIdentityConfig({}), rateLimits: loadRateLimitConfig({}), rateLimitKey: ENV.NORDLA_IDENTITY_RATE_LIMIT_KEY, fetchImpl: auth.fetchImpl });
  const security = createHttpSecurity({ environment: 'hosted', proxy: 'railway', allowedHosts: [HOST], allowedOrigins: [ORIGIN], moduleCode: 'sourcing', csrfKey: ENV.NORDLA_CSRF_KEY, rateLimitKey: ENV.NORDLA_IDENTITY_RATE_LIMIT_KEY, loginTiming: { minMs: 200, jitterMs: 0 } });
  const members = createMemberService({ supabase: db.supabase, merchantId: M });
  await members.bootstrapOwner({ userId: P.owner.id });
  for (const [k, role] of [['admin', 'ADMIN'], ['collab', 'COLLABORATOR'], ['viewer', 'VIEWER'], ['accountant', 'ACCOUNTANT'], ['suspended', 'VIEWER']]) await members.addMember({ actorUserId: P.owner.id, targetUserId: P[k].id, role });
  await members.suspendMember({ actorUserId: P.owner.id, targetUserId: P.suspended.id });
  await createModuleProvisioning({ supabase: db.supabase }).enableModule({ merchantId: M, moduleCode: 'sourcing', source: 'provisioning:manual' });
  const dir = await mkdtemp(join(tmpdir(), 'src-core-open-'));
  const srv = await startSourcingServer({ env: { ...ENV, SOURCING_DATA_DIR: dir }, log: () => {}, port: 0, services: { identity, security }, fetchImpl: async () => { throw new Error('no network'); }, ecb: async () => ({}) });
  const call = (method, path, { body, cookie, csrf, origin = ORIGIN, idem } = {}) => new Promise((resolve, reject) => {
    const data = body === undefined ? null : Buffer.from(typeof body === 'string' ? body : JSON.stringify(body));
    const headers = { host: HOST, 'x-forwarded-host': HOST, 'x-forwarded-proto': 'https', 'x-real-ip': '203.0.113.9', 'content-type': 'application/json', ...(origin ? { origin } : {}), ...(cookie ? { cookie } : {}), ...(csrf ? { 'x-nordla-csrf': csrf } : {}), ...(idem ? { 'idempotency-key': idem } : {}), ...(data ? { 'content-length': data.length } : {}) };
    const req = http.request({ host: '127.0.0.1', port: srv.port, path, method, headers }, (res) => { let t = ''; res.on('data', (c) => { t += c; }); res.on('end', () => { let json = null; try { json = t ? JSON.parse(t) : null; } catch { json = t; } resolve({ status: res.statusCode, headers: res.headers, body: json, raw: t }); }); });
    req.on('error', reject); if (data) req.write(data); req.end();
  });
  const login = async (p, password = p.password) => {
    const r = await call('POST', '/api/auth/login', { body: { email: p.email, password } });
    const set = r.headers['set-cookie'] ?? []; const pick = (n) => set.find((c) => c.startsWith(n))?.split(';')[0];
    const sid = pick('__Host-nordla_sourcing_sid='); const csrfPair = pick('__Host-nordla_sourcing_csrf=');
    return { ...r, cookie: [sid, csrfPair].filter(Boolean).join('; '), csrf: csrfPair?.split('=')[1] };
  };
  return { db, members, srv, call, login, close: async () => { await new Promise((r) => srv.server.close(r)); srv.server.closeAllConnections?.(); await rm(dir, { recursive: true, force: true }); } };
}

test('the same Nordla session opens Sourcing and Stock / Achats: sign-in once, then reads for every active role; no session = no data', async () => {
  const w = await world();
  try {
    assert.equal((await w.call('GET', '/api/cases')).status, 401, 'no session: no case');
    assert.equal((await w.call('GET', '/api/procurement/me')).status, 401, 'no session: no Achats data');
    assert.equal((await w.call('GET', '/procurement/')).status, 200, 'the phone shell is static only');
    const sessions = {};
    for (const k of ['owner', 'admin', 'collab', 'viewer', 'accountant']) {
      const s = await w.login(P[k]); assert.equal(s.status, 200, `${k} signs in`); sessions[k] = s;
      assert.equal((await w.call('GET', '/api/cases', { cookie: s.cookie })).status, 200, `${k} reads Sourcing`);
      assert.equal((await w.call('GET', '/api/core/modules', { cookie: s.cookie })).status, 200, `${k} reads the Core panel`);
      const me = await w.call('GET', '/api/procurement/me', { cookie: s.cookie });
      assert.equal(me.status, 200, `${k} reads Achats`); assert.equal(me.body.read, true, `${k} read capability`);
    }
    assert.equal((await w.call('GET', '/api/procurement/me', { cookie: sessions.viewer.cookie })).body.id, P.viewer.id, 'identity comes from the session');
    assert.equal((await w.call('GET', '/api/procurement/me', { cookie: sessions.accountant.cookie })).body.role, 'VIEWER', 'an accountant reads Achats as VIEWER');
  } finally { await w.close(); }
});

test('Sourcing writes follow the matrix: OWNER, ADMIN and COLLABORATOR may change data; VIEWER and ACCOUNTANT are refused on the server even with the CSRF pair', async () => {
  const w = await world();
  try {
    const caseBody = (id) => ({ id, name: 'test', status: 'OPEN', createdAt: '2026-11-19T08:00:00.000Z', updatedAt: '2026-11-19T08:00:00.000Z', items: [], photos: [] });
    for (const k of ['owner', 'admin', 'collab']) {
      const s = await w.login(P[k]);
      const r = await w.call('PUT', `/api/cases/case-${k}`, { body: caseBody(`case-${k}`), cookie: s.cookie, csrf: s.csrf });
      assert.notEqual(r.status, 403, `${k} may change Sourcing data (got ${r.status} ${r.raw?.slice(0, 160)})`);
    }
    for (const k of ['viewer', 'accountant']) {
      const s = await w.login(P[k]);
      const r = await w.call('PUT', `/api/cases/case-${k}`, { body: caseBody(`case-${k}`), cookie: s.cookie, csrf: s.csrf });
      assert.equal(r.status, 403, `${k} refused`); assert.equal(r.body.error, 'FORBIDDEN_ROLE');
      assert.equal((await w.call('GET', `/api/cases/case-${k}`, { cookie: s.cookie })).status, 404, `${k} stored nothing`);
      assert.equal((await w.call('POST', '/api/core/campaigns', { body: { product: 'x' }, cookie: s.cookie, csrf: s.csrf })).status, 403, `${k} cannot prepare a Core campaign`);
      assert.notEqual((await w.call('POST', '/api/core/ask', { body: { text: 'trésorerie' }, cookie: s.cookie, csrf: s.csrf })).status, 403, `${k} may ask Nordla (read-only route)`);
    }
  } finally { await w.close(); }
});

test('Stock / Achats writes follow the Achats table: VIEWER and ACCOUNTANT cannot create suppliers or orders; ADMIN (buyer) may prepare; COLLABORATOR without a grant cannot', async () => {
  const w = await world();
  try {
    const supplier = { name: 'Fournisseur test', country: 'CN', currency: 'USD' };
    for (const k of ['viewer', 'accountant']) {
      const s = await w.login(P[k]);
      const r = await w.call('POST', '/api/procurement/suppliers', { body: supplier, cookie: s.cookie, csrf: s.csrf, idem: `idem-${k}-sup-0001` });
      assert.equal(r.status, 403, `${k} cannot create a supplier (got ${r.status} ${r.raw?.slice(0, 160)})`);
      const po = await w.call('POST', '/api/procurement/purchase-orders', { body: { supplierId: 'x', lines: [] }, cookie: s.cookie, csrf: s.csrf, idem: `idem-${k}-po-0001` });
      assert.equal(po.status, 403, `${k} cannot create an order (got ${po.status} ${po.raw?.slice(0, 160)})`);
      assert.equal((await w.call('GET', '/api/procurement/suppliers', { cookie: s.cookie })).status, 200, `${k} may read suppliers`);
    }
    const a = await w.login(P.admin);
    const ra = await w.call('POST', '/api/procurement/suppliers', { body: supplier, cookie: a.cookie, csrf: a.csrf, idem: 'idem-admin-sup-0001' });
    assert.notEqual(ra.status, 403, `ADMIN (buyer) may prepare a supplier (got ${ra.status} ${ra.raw?.slice(0, 160)})`);
    const c = await w.login(P.collab);
    const rc = await w.call('POST', '/api/procurement/suppliers', { body: supplier, cookie: c.cookie, csrf: c.csrf, idem: 'idem-collab-sup-0001' });
    assert.equal(rc.status, 403, `COLLABORATOR cannot prepare a supplier (got ${rc.status} ${rc.raw?.slice(0, 160)})`);
    const rp = await w.call('POST', '/api/procurement/purchase-orders', { body: { supplierId: 'x', lines: [] }, cookie: c.cookie, csrf: c.csrf, idem: 'idem-collab-po-0001' });
    assert.equal(rp.status, 403, `COLLABORATOR cannot create an order (got ${rp.status} ${rp.raw?.slice(0, 160)})`);
  } finally { await w.close(); }
});

test('a suspended member, a stranger and a member of another merchant get no Sourcing and no Achats data; a suspended viewer is out at the next request', async () => {
  const w = await world();
  try {
    assert.equal((await w.login(P.suspended)).status, 401, 'suspended member: no login');
    assert.equal((await w.login(P.stranger)).status, 401, 'stranger refused');
    assert.equal((await w.login(P.other)).status, 401, 'member of another merchant refused');
    const v = await w.login(P.viewer);
    assert.equal((await w.call('GET', '/api/procurement/me', { cookie: v.cookie })).status, 200);
    await w.members.suspendMember({ actorUserId: P.owner.id, targetUserId: P.viewer.id });
    for (const path of ['/api/cases', '/api/procurement/me', '/api/core/modules', '/api/procurement/suppliers']) assert.equal((await w.call('GET', path, { cookie: v.cookie })).status, 401, `${path} refused after suspension`);
  } finally { await w.close(); }
});

test('direct URLs do not bypass the checks: a forged role, merchant or origin changes nothing; a fake cookie opens nothing', async () => {
  const w = await world();
  try {
    const v = await w.login(P.viewer);
    assert.equal((await w.call('GET', `/api/procurement/me?role=OWNER&merchantId=${OTHER}`, { cookie: v.cookie })).body.role, 'VIEWER');
    const forged = await w.call('PUT', '/api/cases/forged', { body: { id: 'forged', name: 'x', role: 'OWNER', merchantId: OTHER }, cookie: v.cookie, csrf: v.csrf });
    assert.equal(forged.status, 403, 'a body claiming OWNER changes nothing');
    assert.equal((await w.call('POST', '/api/procurement/suppliers', { body: { name: 'x' }, cookie: 'x=1' })).status, 401, 'a fake cookie opens nothing');
    assert.notEqual((await w.call('GET', '/api/procurement/me', { cookie: v.cookie, origin: 'https://evil.example' })).status, 200, 'a read from another origin is refused');
  } finally { await w.close(); }
});
