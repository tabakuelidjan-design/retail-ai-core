// Salon (field workspace + document import) sends the authentication headers of the CURRENT sign-in mode: in a Nordla session the
// CSRF header the host requires for every change (security guardMutation, 403 without it), on a local PC server the access token.
// Before this fix the Salon always sent the legacy local token: in production every workspace save (PUT) and every PDF import (POST)
// from the Salon was refused with 403 while reads (GET, cookie only) passed. These tests run the REAL salon.js controller in Node with
// minimal browser stubs, first against recorded fetches, then end to end against a real hosted server (session + CSRF) and a real
// local server (token).
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { randomBytes } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadSalonViews } from './sourcing-salon-load.js';
import { createIdentityDb } from './fixtures/identity-db.js';
import { createFakeGoTrue } from './fixtures/fake-gotrue.js';
import { createIdentityService } from '../src/identity/service.js';
import { createMemberService } from '../src/identity/members.js';
import { createModuleProvisioning } from '../src/identity/provisioning.js';
import { loadIdentityConfig, loadRateLimitConfig } from '../src/identity/config.js';
import { createHttpSecurity } from '../src/security/index.js';
import { startSourcingServer } from '../src/sourcing/server/index.js';
import { createSourcingApp } from '../src/sourcing/server/app.js';
import { createMemoryStore } from '../src/sourcing/store/file-store.js';
import { createMemoryWorkspaceStore } from '../src/sourcing/store/workspace-store.js';

const NODE24 = Number(process.versions.node.split('.')[0]) >= 24;
const NATIVE_FETCH = globalThis.fetch; // the tests below replace globalThis.fetch with the Salon's recorder
const CSRF = 'csrf-pair-token-for-tests';
const TOKEN = 'unit-test-token-0123456789-abcdef';

// ---- the real Salon controller in Node -------------------------------------------------------------------------------------------
await loadSalonViews(); // registers the '/core/...' resolve hook the browser modules use
const { createSalon } = await import('../src/sourcing/ui/screens/salon.js');

function memoryLs() { const m = new Map(); return { get: (k, d = null) => (m.has(k) ? m.get(k) : d), set: (k, v) => { m.set(k, v); }, del: (k) => { m.delete(k); } }; }

/** One Salon, its document 'change' listener and every fetch it makes. `send` answers a fetch (url, init) -> Response-like. */
function salonWith({ authMode, token, authHeaders, send }) {
  const listeners = {};
  globalThis.document = { addEventListener: (t, f) => { (listeners[t] ??= []).push(f); }, querySelector: () => null };
  const calls = [];
  globalThis.fetch = async (url, init = {}) => { calls.push({ url: String(url), method: init.method ?? 'GET', headers: { ...(init.headers ?? {}) } }); return send(String(url), init); };
  const S = { authMode, token, online: true, cases: {}, currentId: null };
  const ls = memoryLs();
  const salon = createSalon({ S, ls, authHeaders, render: () => '', persist: () => {}, externals: () => ({}), syncNow: () => {} });
  const importPdf = async (name = 'offre-fournisseur.pdf') => {
    const file = { name, type: 'application/pdf', arrayBuffer: async () => new TextEncoder().encode('%PDF-1.4 synthetic test file').buffer, text: async () => '' };
    const input = { dataset: { act: 'sl-pdf' }, files: [file], value: name };
    for (const f of listeners.change ?? []) await f({ target: { closest: () => input } });
  };
  return { salon, calls, ls, importPdf };
}
const ok = (body) => ({ ok: true, status: 200, json: async () => body });

const sessionHeaders = () => ({ 'x-nordla-csrf': CSRF });
const tokenHeaders = () => ({ 'x-sourcing-token': TOKEN });

test('session mode: the Salon saves the workspace and imports a PDF with the CSRF header, never the legacy token', async () => {
  const { salon, calls, importPdf } = salonWith({ authMode: 'session', token: 'session', authHeaders: sessionHeaders, send: async (url) => ok(url.endsWith('/extract') ? { text: 'Unit price 0.85 USD' } : { schema: 1, rev: 1, comparisons: {}, snapshots: {} }) });
  assert.equal(await salon.syncWs(), true, 'the workspace save succeeds');
  await salon.loadProfile();
  await importPdf();
  const by = (m, u) => calls.find((c) => c.method === m && c.url === u);
  assert.deepEqual(by('GET', '/api/field/workspace').headers, { 'x-nordla-csrf': CSRF });
  assert.deepEqual(by('PUT', '/api/field/workspace').headers, { 'x-nordla-csrf': CSRF, 'content-type': 'application/json' });
  assert.deepEqual(by('GET', '/api/field/merchant-profile').headers, { 'x-nordla-csrf': CSRF });
  assert.deepEqual(by('POST', '/api/documents/extract').headers, { 'x-nordla-csrf': CSRF, 'content-type': 'application/json' });
  for (const c of calls.filter((x) => x.url.startsWith('/api/'))) assert.equal(c.headers['x-sourcing-token'], undefined, `${c.method} ${c.url} sends no legacy token`);
});

test('local token mode: the same calls carry the access token (and the content type for the bodies)', async () => {
  const { salon, calls, importPdf } = salonWith({ authMode: 'token', token: TOKEN, authHeaders: tokenHeaders, send: async (url) => ok(url.endsWith('/extract') ? { text: 'Unit price 0.85 USD' } : { schema: 1, rev: 1, comparisons: {}, snapshots: {} }) });
  assert.equal(await salon.syncWs(), true);
  await salon.loadProfile();
  await importPdf();
  const by = (m, u) => calls.find((c) => c.method === m && c.url === u);
  assert.deepEqual(by('GET', '/api/field/workspace').headers, { 'x-sourcing-token': TOKEN });
  assert.deepEqual(by('PUT', '/api/field/workspace').headers, { 'x-sourcing-token': TOKEN, 'content-type': 'application/json' });
  assert.deepEqual(by('GET', '/api/field/merchant-profile').headers, { 'x-sourcing-token': TOKEN });
  assert.deepEqual(by('POST', '/api/documents/extract').headers, { 'x-sourcing-token': TOKEN, 'content-type': 'application/json' });
});

// ---- end to end: a real hosted server (Nordla session + CSRF), as Railway forwards requests ---------------------------------------
const M = '0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d';
const OWNER = { key: 'owner', id: '00000001-2222-4222-8222-000000000001', email: 'owner@nordla-test.example', password: 'synthetic passphrase for owner' };
const HOST = 'sourcing.nordla-test.example'; const ORIGIN = `https://${HOST}`;
const ENV = { SOURCING_HOSTED: '1', NORDLA_MERCHANT_ID: M, SOURCING_PUBLIC_ORIGIN: ORIGIN, SUPABASE_URL: 'https://ref.supabase.example', SUPABASE_SERVICE_ROLE_KEY: 'service-role-test', SUPABASE_ANON_KEY: 'anon-test',
  NORDLA_IDENTITY_RATE_LIMIT_KEY: randomBytes(32).toString('hex'), NORDLA_CSRF_KEY: randomBytes(32).toString('hex'), SOURCING_MERCHANT_ID: 'habb', SOURCING_HOST: '127.0.0.1' };

async function hostedWorld() {
  const db = createIdentityDb({ merchants: [M], users: [OWNER.id] });
  const auth = createFakeGoTrue({ users: [OWNER] });
  const identity = createIdentityService({ merchantId: M, moduleCode: 'sourcing', supabase: db.supabase, auth: { baseUrl: ENV.SUPABASE_URL, anonKey: ENV.SUPABASE_ANON_KEY }, sessions: loadIdentityConfig({}), rateLimits: loadRateLimitConfig({}), rateLimitKey: ENV.NORDLA_IDENTITY_RATE_LIMIT_KEY, fetchImpl: auth.fetchImpl });
  const security = createHttpSecurity({ environment: 'hosted', proxy: 'railway', allowedHosts: [HOST], allowedOrigins: [ORIGIN], moduleCode: 'sourcing', csrfKey: ENV.NORDLA_CSRF_KEY, rateLimitKey: ENV.NORDLA_IDENTITY_RATE_LIMIT_KEY, loginTiming: { minMs: 200, jitterMs: 0 } });
  await createMemberService({ supabase: db.supabase, merchantId: M }).bootstrapOwner({ userId: OWNER.id });
  await createModuleProvisioning({ supabase: db.supabase }).enableModule({ merchantId: M, moduleCode: 'sourcing', source: 'provisioning:manual' });
  const dir = await mkdtemp(join(tmpdir(), 'salon-headers-'));
  const srv = await startSourcingServer({ env: { ...ENV, SOURCING_DATA_DIR: dir }, log: () => {}, port: 0, services: { identity, security }, fetchImpl: async () => { throw new Error('no network'); }, ecb: async () => ({}) });
  // what the browser sends on this origin: Railway-shaped headers, the session cookies, Origin on a change, then the page's own headers
  const request = (path, { method = 'GET', headers = {}, body = null, cookie = '' } = {}) => new Promise((resolve, reject) => {
    const data = body === null ? null : Buffer.from(body);
    const h = { host: HOST, 'x-forwarded-host': HOST, 'x-forwarded-proto': 'https', 'x-real-ip': '203.0.113.7', ...(cookie ? { cookie } : {}), ...(method !== 'GET' ? { origin: ORIGIN } : {}), ...headers, ...(data ? { 'content-length': data.length } : {}) };
    const req = http.request({ host: '127.0.0.1', port: srv.port, path, method, headers: h }, (res) => { let t = ''; res.on('data', (c) => { t += c; }); res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, text: t })); });
    req.on('error', reject); if (data) req.write(data); req.end();
  });
  const r = await request('/api/auth/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: OWNER.email, password: OWNER.password }) });
  assert.equal(r.status, 200, 'the owner signs in');
  const set = r.headers['set-cookie'] ?? []; const pick = (n) => set.find((c) => c.startsWith(n))?.split(';')[0];
  const sid = pick('__Host-nordla_sourcing_sid='); const csrfPair = pick('__Host-nordla_sourcing_csrf=');
  const cookie = [sid, csrfPair].filter(Boolean).join('; '); const csrf = csrfPair?.split('=')[1];
  assert.ok(sid && csrf, 'session and CSRF cookies are set');
  const send = async (url, init = {}) => { const x = await request(url, { method: init.method ?? 'GET', headers: init.headers ?? {}, body: init.body ?? null, cookie }); return { ok: x.status >= 200 && x.status < 300, status: x.status, json: async () => JSON.parse(x.text || 'null') }; };
  return { request, send, cookie, csrf, close: async () => { await new Promise((res) => srv.server.close(res)); srv.server.closeAllConnections?.(); await rm(dir, { recursive: true, force: true }); } };
}

test('end to end, Nordla session: the legacy header is refused (403); the fixed Salon saves the workspace and reaches the import', { skip: NODE24 ? false : 'src/sourcing needs Node 24' }, async () => {
  const w = await hostedWorld();
  try {
    // the defect as it was in production: reads pass on the cookie, the save is refused
    const legacy = salonWith({ authMode: 'session', token: 'session', authHeaders: () => ({ 'x-sourcing-token': 'session' }), send: w.send });
    assert.equal(await legacy.salon.syncWs(), false, 'with the legacy header the save fails');
    const put = legacy.calls.find((c) => c.method === 'PUT');
    assert.equal((await w.send('/api/field/workspace', { method: 'PUT', headers: put.headers, body: JSON.stringify({ schema: 1, comparisons: {}, snapshots: {} }) })).status, 403, 'a change without the CSRF header is refused');

    // the fixed Salon, with the headers app.js gives it in session mode
    const fixed = salonWith({ authMode: 'session', token: 'session', authHeaders: () => ({ 'x-nordla-csrf': w.csrf }), send: w.send });
    assert.equal(await fixed.salon.syncWs(), true, 'the workspace is saved on the server');
    assert.equal(fixed.ls.get('nordla.sourcing.wsDirty'), false, 'nothing is left waiting on the phone');
    const saved = await w.request('/api/field/workspace', { cookie: w.cookie });
    assert.equal(saved.status, 200); assert.ok(JSON.parse(saved.text).rev >= 1, 'the server copy moved forward');

    await fixed.importPdf();
    const extract = fixed.calls.find((c) => c.url === '/api/documents/extract');
    assert.ok(extract, 'the PDF import reached the server');
    const status = (await w.send('/api/documents/extract', { method: 'POST', headers: extract.headers, body: JSON.stringify({ fileName: 'offre.txt', mime: 'text/plain', dataBase64: Buffer.from('Unit price 0.85 USD').toString('base64') }) })).status;
    assert.equal(status, 200, 'the same headers pass the session and CSRF checks of the import route');
  } finally { await w.close(); }
});

test('end to end, local PC server (token): the fixed Salon still saves with the access token', async () => {
  const app = createSourcingApp({ token: TOKEN, store: createMemoryStore(), workspace: createMemoryWorkspaceStore(), uiDir: fileURLToPath(new URL('../src/sourcing/ui/', import.meta.url)), coreDir: fileURLToPath(new URL('../src/sourcing/core/', import.meta.url)) });
  const server = http.createServer(app.handler); await new Promise((r) => server.listen(0, '127.0.0.1', r)); const base = `http://127.0.0.1:${server.address().port}`;
  try {
    const send = async (url, init = {}) => { const r = await NATIVE_FETCH(base + url, { method: init.method ?? 'GET', headers: init.headers ?? {}, body: init.body }); const t = await r.text(); return { ok: r.ok, status: r.status, json: async () => JSON.parse(t || 'null') }; };
    const local = salonWith({ authMode: 'token', token: TOKEN, authHeaders: tokenHeaders, send });
    assert.equal(await local.salon.syncWs(), true, 'saved with the token');
    const r = await NATIVE_FETCH(base + '/api/field/workspace', { headers: { 'x-sourcing-token': TOKEN } });
    assert.equal(r.status, 200); assert.ok((await r.json()).rev >= 1);
    const noToken = await NATIVE_FETCH(base + '/api/field/workspace', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ schema: 1, comparisons: {}, snapshots: {} }) });
    assert.equal(noToken.status, 401, 'the local server still refuses a call without its token');
  } finally { await new Promise((r) => { server.close(r); server.closeAllConnections?.(); }); }
});
