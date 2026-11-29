// Step 5 recette, multi-role, on the HOSTED server with ISOLATED SYNTHETIC data (in-memory identity database, fake Supabase Auth):
// OWNER, ADMIN, ACCOUNTANT, VIEWER and a person who is later suspended. A suspended person loses access at the next request; a lowered role loses Finance at once.
// Derived from test/core-modules.test.js (same world). Nothing is sent, paid or published.
// The single Nordla entry on the HOSTED server, end to end, on ISOLATED SYNTHETIC data (Finance acceptance world, Analytics dataset):
// the 7 modules as the server reports them, Finance / Analytics answers with sources, Branding proposal -> preview -> OWNER approval
// -> official Guardian verdict, Marketing proposal -> OWNER decision, Creative honestly blocked without a provider; who acts comes from
// the session; everything survives a restart; nothing is published, paid or produced.
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createHash, randomBytes } from 'node:crypto';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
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
import { accWorld } from './finance-acceptance-world.js';
import { writeDataset, NOW as AN_NOW } from './fixtures/analytics-dataset.js';
import { createFinanceReader } from '../src/core-pilot/finance-reader.js';
import { createAnalyticsReader } from '../src/core-pilot/analytics-reader.js';
import { creativeCapability } from '../src/core-pilot/campaign.js';
import { Resvg } from '@resvg/resvg-js';

const M = '36b1a1a7-2a48-416a-9dfe-ce66fe1ec2a5';
const people = ['owner', 'admin', 'accountant', 'viewer', 'gone'].map((k, i) => ({ key: k, id: `${String(i + 1).padStart(8, '0')}-3333-4333-8333-${String(i + 1).padStart(12, '0')}`, email: `${k}@nordla-test.example`, password: `synthetic passphrase for ${k}` }));
const [PO, PA, PC, PV, PG] = people; const HOST = 'app.nordla-test.example'; const ORIGIN = `https://${HOST}`;

async function world() {
  const ENV = { SOURCING_HOSTED: '1', NORDLA_MERCHANT_ID: M, SOURCING_PUBLIC_ORIGIN: ORIGIN, SUPABASE_URL: 'https://ref.supabase.example', SUPABASE_SERVICE_ROLE_KEY: 'x', SUPABASE_ANON_KEY: 'anon', NORDLA_IDENTITY_RATE_LIMIT_KEY: randomBytes(32).toString('hex'), NORDLA_CSRF_KEY: randomBytes(32).toString('hex'), SOURCING_MERCHANT_ID: 'habb', SOURCING_HOST: '127.0.0.1' };
  const db = createIdentityDb({ merchants: [M], users: people.map((p) => p.id) }); const auth = createFakeGoTrue({ users: people });
  const members = createMemberService({ supabase: db.supabase, merchantId: M }); await members.bootstrapOwner({ userId: PO.id }); await members.addMember({ actorUserId: PO.id, targetUserId: PA.id, role: 'ADMIN' }); await members.addMember({ actorUserId: PO.id, targetUserId: PC.id, role: 'ACCOUNTANT' }); await members.addMember({ actorUserId: PO.id, targetUserId: PV.id, role: 'VIEWER' }); await members.addMember({ actorUserId: PO.id, targetUserId: PG.id, role: 'ADMIN' });
  await createModuleProvisioning({ supabase: db.supabase }).enableModule({ merchantId: M, moduleCode: 'sourcing', source: 'provisioning:manual' });
  // isolated synthetic Finance + Analytics (never real data)
  const fw = accWorld({ merchantId: M });
  const a = await fw.supplier(121000, { dueDate: '2026-09-28', supplierName: 'Yiwu Greenline', invoiceNumber: 'YG-1' }); await fw.supplier(48400, { dueDate: '2026-10-08', supplierName: 'Dongguan Pioneer', invoiceNumber: 'DP-7' }); await fw.paySupplier(21000, [[a.id, 21000]]);
  const readers = { finance: createFinanceReader({ store: fw.st, merchantId: M, timeZone: 'Europe/Brussels', now: () => '2026-10-03T10:00:00.000Z', source: 'Finance · données de test isolées' }), analytics: createAnalyticsReader({ reportsDir: await writeDataset(), now: () => AN_NOW, source: 'Analytics · données de test isolées' }) };
  const dir = await mkdtemp(join(tmpdir(), 'nordla-modules-'));
  const services = () => ({ readers, entitlements: async () => new Set(['finance', 'analytics']), identity: createIdentityService({ merchantId: M, moduleCode: 'sourcing', supabase: db.supabase, auth: { baseUrl: ENV.SUPABASE_URL, anonKey: ENV.SUPABASE_ANON_KEY }, sessions: loadIdentityConfig({}), rateLimits: loadRateLimitConfig({}), rateLimitKey: ENV.NORDLA_IDENTITY_RATE_LIMIT_KEY, fetchImpl: auth.fetchImpl }), security: createHttpSecurity({ environment: 'hosted', proxy: 'railway', allowedHosts: [HOST], allowedOrigins: [ORIGIN], moduleCode: 'sourcing', csrfKey: ENV.NORDLA_CSRF_KEY, rateLimitKey: ENV.NORDLA_IDENTITY_RATE_LIMIT_KEY, loginTiming: { minMs: 200, jitterMs: 0 } }) });
  const w = { dir, srv: null, db };
  w.start = async () => { w.srv = await startSourcingServer({ env: { ...ENV, SOURCING_DATA_DIR: dir }, log: () => {}, port: 0, services: services(), fetchImpl: async () => { throw new Error('no network'); }, ecb: async () => ({}) }); };
  w.stop = async () => { await new Promise((r) => w.srv.server.close(r)); w.srv.server.closeAllConnections?.(); };
  const H = { host: HOST, 'x-forwarded-host': HOST, 'x-forwarded-proto': 'https', 'x-real-ip': '203.0.113.7', origin: ORIGIN };
  w.call = (method, path, { body, who } = {}) => new Promise((resolve, reject) => {
    const data = body === undefined ? null : Buffer.from(JSON.stringify(body));
    const r = http.request({ host: '127.0.0.1', port: w.srv.port, path, method, headers: { ...H, 'content-type': 'application/json', ...(who ? { cookie: who.cookie, 'x-nordla-csrf': who.csrf } : {}), ...(data ? { 'content-length': data.length } : {}) } }, (res) => { let t = ''; res.on('data', (c) => { t += c; }); res.on('end', () => resolve({ status: res.statusCode, body: t ? JSON.parse(t) : null })); });
    r.on('error', reject); if (data) r.write(data); r.end();
  });
  w.raw = (path, who) => new Promise((resolve, reject) => {
    const r = http.request({ host: '127.0.0.1', port: w.srv.port, path, method: 'GET', headers: { ...H, ...(who ? { cookie: who.cookie } : {}) } }, (res) => { const c = []; res.on('data', (d) => c.push(d)); res.on('end', () => resolve({ status: res.statusCode, type: res.headers['content-type'], bytes: Buffer.concat(c) })); });
    r.on('error', reject); r.end();
  });
  w.login = (p) => new Promise((resolve, reject) => {
    const data = Buffer.from(JSON.stringify({ email: p.email, password: p.password }));
    const r = http.request({ host: '127.0.0.1', port: w.srv.port, path: '/api/auth/login', method: 'POST', headers: { ...H, 'content-type': 'application/json', 'content-length': data.length } }, (res) => { res.resume(); res.on('end', () => { const set = res.headers['set-cookie'] ?? []; const pick = (n) => set.find((c) => c.startsWith(n))?.split(';')[0]; const sid = pick('__Host-nordla_sourcing_sid='); const cs = pick('__Host-nordla_sourcing_csrf='); resolve({ cookie: [sid, cs].join('; '), csrf: cs?.split('=')[1] }); }); });
    r.on('error', reject); r.write(data); r.end();
  });
  return w;
}

test('R-1 every signed-in role opens the modules panel; the Finance inbox and Finance answers follow the rights (OWNER, ADMIN, ACCOUNTANT yes; VIEWER refused with NON_AUTORISE and no figure)', async () => {
  const w = await world(); await w.start();
  try {
    const who = { owner: await w.login(PO), admin: await w.login(PA), accountant: await w.login(PC), viewer: await w.login(PV) };
    for (const k of Object.keys(who)) assert.equal((await w.call('GET', '/api/core/modules', { who: who[k] })).status, 200, k);
    for (const k of ['owner', 'admin', 'accountant']) assert.equal((await w.call('GET', '/api/core/finance/inbox', { who: who[k] })).status, 200, k);
    const v = await w.call('GET', '/api/core/finance/inbox', { who: who.viewer });
    assert.equal(v.status, 403); assert.equal(v.body.state, 'NON_AUTORISE');
    const q = { text: 'echeances fournisseurs a payer' };
    for (const k of ['owner', 'admin', 'accountant']) assert.match((await w.call('POST', '/api/core/ask', { who: who[k], body: q })).body.answer, /Yiwu Greenline/, k);
    const vq = (await w.call('POST', '/api/core/ask', { who: who.viewer, body: q })).body;
    assert.equal(vq.status, 'MODULE_REFUSED'); assert.doesNotMatch(vq.answer, /Yiwu Greenline/);
  } finally { await w.stop(); }
});

test('R-2 a suspended admin loses access on the next request; an accountant whose role is lowered to VIEWER loses Finance at once', async () => {
  const w = await world(); await w.start();
  try {
    const gone = await w.login(PG); const acc = await w.login(PC);
    assert.equal((await w.call('GET', '/api/core/finance/inbox', { who: gone })).status, 200, 'before suspension');
    const members = createMemberService({ supabase: w.db.supabase, merchantId: M });
    assert.equal((await members.suspendMember({ actorUserId: PO.id, targetUserId: PG.id })).ok, true);
    assert.notEqual((await w.call('GET', '/api/core/finance/inbox', { who: gone })).status, 200, 'suspended: no access on the next request');
    assert.equal((await w.call('GET', '/api/core/finance/inbox', { who: acc })).status, 200, 'the accountant keeps access');
    assert.equal((await members.changeRole({ actorUserId: PO.id, targetUserId: PC.id, role: 'VIEWER' })).ok, true);
    assert.equal((await w.call('GET', '/api/core/finance/inbox', { who: acc })).status, 403, 'role lowered: refused at once');
  } finally { await w.stop(); }
});
