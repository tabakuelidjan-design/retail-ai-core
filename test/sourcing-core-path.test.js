// Core path to Sourcing / Stock-Achats on ONE entitlement ('sourcing'): an existing Nordla session opens the module, a reader consults in read-only,
// writes are refused by role (Sourcing gate for its own routes, the Stock/Achats role table and the photo route for /api/procurement/*),
// a suspended member, a suspended module and a member of ANOTHER merchant are refused at the next request. Synthetic people and in-memory
// identity tables (same harness as test/sourcing-hosted-identity.test.js).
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
const people = ['owner', 'viewer', 'suspended', 'foreign'].map((k, i) => ({ key: k, id: `${String(i + 1).padStart(8, '0')}-3333-4333-8333-${String(i + 1).padStart(12, '0')}`, email: `${k}@nordla-test.example`, password: `synthetic passphrase for ${k}` }));
const P = Object.fromEntries(people.map((p) => [p.key, p]));
const HOST = 'sourcing.nordla-test.example'; const ORIGIN = `https://${HOST}`;
const ENV = { SOURCING_HOSTED: '1', NORDLA_MERCHANT_ID: M, SOURCING_PUBLIC_ORIGIN: ORIGIN, SUPABASE_URL: 'https://ref.supabase.example', SUPABASE_SERVICE_ROLE_KEY: 'service-role-test', SUPABASE_ANON_KEY: 'anon-test',
  NORDLA_IDENTITY_RATE_LIMIT_KEY: randomBytes(32).toString('hex'), NORDLA_CSRF_KEY: randomBytes(32).toString('hex'), SOURCING_MERCHANT_ID: 'habb', SOURCING_HOST: '127.0.0.1' };
const PNG = Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c6360f8cfc0f01f0005000201a1e0d3f00000000049454e44ae426082', 'hex');

async function world() {
  const db = createIdentityDb({ merchants: [M, OTHER], users: people.map((p) => p.id) });
  const auth = createFakeGoTrue({ users: people });
  const identity = createIdentityService({ merchantId: M, moduleCode: 'sourcing', supabase: db.supabase, auth: { baseUrl: ENV.SUPABASE_URL, anonKey: ENV.SUPABASE_ANON_KEY }, sessions: loadIdentityConfig({}), rateLimits: loadRateLimitConfig({}), rateLimitKey: ENV.NORDLA_IDENTITY_RATE_LIMIT_KEY, fetchImpl: auth.fetchImpl });
  const security = createHttpSecurity({ environment: 'hosted', proxy: 'railway', allowedHosts: [HOST], allowedOrigins: [ORIGIN], moduleCode: 'sourcing', csrfKey: ENV.NORDLA_CSRF_KEY, rateLimitKey: ENV.NORDLA_IDENTITY_RATE_LIMIT_KEY, loginTiming: { minMs: 200, jitterMs: 0 } });
  const members = createMemberService({ supabase: db.supabase, merchantId: M });
  await members.bootstrapOwner({ userId: P.owner.id });
  await members.addMember({ actorUserId: P.owner.id, targetUserId: P.viewer.id, role: 'VIEWER' });
  await members.addMember({ actorUserId: P.owner.id, targetUserId: P.suspended.id, role: 'VIEWER' });
  await createMemberService({ supabase: db.supabase, merchantId: OTHER }).bootstrapOwner({ userId: P.foreign.id }); // a member of ANOTHER merchant only
  const provisioning = createModuleProvisioning({ supabase: db.supabase });
  await provisioning.enableModule({ merchantId: M, moduleCode: 'sourcing', source: 'provisioning:manual' });
  const dir = await mkdtemp(join(tmpdir(), 'src-core-path-'));
  const srv = await startSourcingServer({ env: { ...ENV, SOURCING_DATA_DIR: dir }, log: () => {}, port: 0, services: { identity, security }, fetchImpl: async () => { throw new Error('no network'); }, ecb: async () => ({}) });
  const call = (method, path, { body, cookie, csrf, origin = ORIGIN, raw, contentType, idem } = {}) => new Promise((resolve, reject) => {
    const data = raw ?? (body === undefined ? null : Buffer.from(JSON.stringify(body)));
    const headers = { host: HOST, 'x-forwarded-host': HOST, 'x-forwarded-proto': 'https', 'x-real-ip': '203.0.113.9', 'content-type': contentType ?? 'application/json', ...(origin ? { origin } : {}), ...(cookie ? { cookie } : {}), ...(csrf ? { 'x-nordla-csrf': csrf } : {}), ...(idem ? { 'idempotency-key': idem } : {}), ...(data ? { 'content-length': data.length } : {}) };
    const req = http.request({ host: '127.0.0.1', port: srv.port, path, method, headers }, (res) => { let t = ''; res.on('data', (c) => { t += c; }); res.on('end', () => { let json = null; try { json = t ? JSON.parse(t) : null; } catch { /* not JSON */ } resolve({ status: res.statusCode, headers: res.headers, body: json }); }); });
    req.on('error', reject); if (data) req.write(data); req.end();
  });
  const login = async (p, password = p.password) => {
    const r = await call('POST', '/api/auth/login', { body: { email: p.email, password } });
    const set = r.headers['set-cookie'] ?? []; const pick = (n) => set.find((c) => c.startsWith(n))?.split(';')[0];
    const sid = pick('__Host-nordla_sourcing_sid='); const csrfPair = pick('__Host-nordla_sourcing_csrf=');
    return { ...r, cookie: [sid, csrfPair].filter(Boolean).join('; '), csrf: csrfPair?.split('=')[1] };
  };
  return { db, members, provisioning, srv, call, login, close: async () => { await new Promise((r) => srv.server.close(r)); srv.server.closeAllConnections?.(); await rm(dir, { recursive: true, force: true }); } };
}

test('the existing Nordla session opens Sourcing and Stock/Achats for a reader; a read-only consultation works', async () => {
  const w = await world();
  try {
    const v = await w.login(P.viewer);
    assert.equal(v.status, 200, 'the viewer signs in through the sourcing entitlement');
    assert.equal((await w.call('GET', '/api/auth/session', { cookie: v.cookie })).body.role, 'VIEWER');
    assert.equal((await w.call('GET', '/api/cases', { cookie: v.cookie })).status, 200, 'reads are open to every member');
    const me = await w.call('GET', '/api/procurement/me', { cookie: v.cookie });
    assert.equal(me.status, 200); assert.equal(me.body.role, 'VIEWER'); assert.equal(me.body.read, true); assert.equal(me.body.canApprove, false);
    assert.equal((await w.call('GET', '/api/procurement/stock', { cookie: v.cookie })).status, 200, 'stock is read-only for a viewer');
  } finally { await w.close(); }
});

test('a reader cannot write: Sourcing routes refuse by role, Stock/Achats refuses at its own table, photos need a write capability', async () => {
  const w = await world();
  try {
    const v = await w.login(P.viewer);
    const sw = await w.call('PUT', '/api/cases/case-x', { body: { id: 'case-x' }, cookie: v.cookie, csrf: v.csrf });
    assert.equal(sw.status, 403); assert.equal(sw.body.error, 'FORBIDDEN_ROLE', 'Sourcing gate refuses a change from a viewer');
    const pw = await w.call('POST', '/api/procurement/visits', { body: { supplierName: 'X', currency: 'EUR', date: '2026-11-19' }, cookie: v.cookie, csrf: v.csrf, idem: 'core-path-visit-1' });
    assert.equal(pw.status, 403); assert.equal(pw.body.error, 'FORBIDDEN', 'the Stock/Achats table refuses a visit from a viewer');
    const up = await w.call('POST', '/api/procurement/uploads', { raw: PNG, contentType: 'image/png', cookie: v.cookie, csrf: v.csrf });
    assert.equal(up.status, 403, 'a photo needs a write capability');
    assert.equal(up.body.error, 'FORBIDDEN');
  } finally { await w.close(); }
});

test('a suspended member, a suspended module and a member of another merchant are refused at the next request', async () => {
  const w = await world();
  try {
    const s = await w.login(P.suspended); const v = await w.login(P.viewer);
    assert.equal((await w.call('GET', '/api/procurement/me', { cookie: s.cookie })).status, 200);
    await w.members.suspendMember({ actorUserId: P.owner.id, targetUserId: P.suspended.id });
    assert.equal((await w.call('GET', '/api/procurement/me', { cookie: s.cookie })).status, 401, 'suspended member is out at once');
    assert.equal((await w.call('GET', '/api/cases', { cookie: s.cookie })).status, 401);

    await w.provisioning.suspendModule({ merchantId: M, moduleCode: 'sourcing', source: 'test:suspend' });
    assert.equal((await w.call('GET', '/api/procurement/me', { cookie: v.cookie })).status, 401, 'a suspended sourcing entitlement closes the module for everyone');
    assert.equal((await w.login(P.viewer)).status, 401, 'and nobody can sign in to it');

    assert.equal((await w.login(P.foreign)).body?.error, 'LOGIN_FAILED', 'a member of another merchant cannot enter this merchant');
  } finally { await w.close(); }
});

test('the Stock / Achats screen links back to the Nordla home in hosted mode; the home answers the same session', async () => {
  const w = await world();
  try {
    const v = await w.login(P.viewer);
    const page = await w.call('GET', '/procurement/');
    assert.equal(page.status, 200); assert.match(String(page.headers['content-type']), /text\/html/);
    const html = await new Promise((resolve, reject) => { const r = http.request({ host: '127.0.0.1', port: w.srv.port, path: '/procurement/', headers: { host: HOST } }, (res) => { let t = ''; res.on('data', (c) => { t += c; }); res.on('end', () => resolve(t)); }); r.on('error', reject); r.end(); });
    assert.match(html, /id="nordla-home"/, 'the home link exists on the Stock / Achats page');
    const home = await w.call('GET', '/', { cookie: v.cookie });
    assert.equal(home.status, 200, 'the link target (/) opens with the existing session');
    assert.match(String(home.headers['content-type']), /text\/html/);
  } finally { await w.close(); }
});
