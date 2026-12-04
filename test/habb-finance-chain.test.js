// FINANCE for the real HABB account, end to end through the REAL Core gateway: the Finance service runs SSO-only behind the proxy secret, so the only way in is
// a Core session -> gateway -> a short-lived signed ticket for THIS merchant. No shared dashboard token, no public unauthenticated route.
// The pieces exist separately (finance-sso-session-recheck, finance-merchant-binding, nordla-gateway); this file proves the chain, with synthetic data only.
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createGateway } from '../src/shared/nordla-gateway.js';
import { issueTicket } from '../src/finance/sso-ticket.js';
import { createAccessChecker } from '../src/identity/sso-contract.js';
import { startApp, TOKEN } from './finance-dashboard-helpers.js';
import { K_FINANCE } from './fixtures/sso-test-keys.js';

const HABB = 'merchant-habb-1';
const OTHER = 'merchant-other-2';
const OWNER = '5c2f4d6e-ea34-452d-8107-0197a3eb54da';
const PROXY_SECRET = 'proxy-secret-for-tests-0123456789-abcdef';

/** The identity tables as the Finance access checker reads them (membership + entitlement + MFA policy), for one person on one merchant. */
function identity({ role = 'OWNER', status = 'ACTIVE', entitlement = 'ACTIVE' } = {}) {
  const s = { role, status, entitlement };
  s.supabase = {
    rpc: async () => ({ required: false, privileged: ['OWNER', 'ADMIN'].includes(s.role), compliant: false }),
    select: async (table, q) => {
      const id = (v) => String(v).replace(/^eq\./, '');
      if (table === 'merchant_members') return [{ merchant_id: HABB, user_id: OWNER, role: s.role, status: s.status, removed_at: null }].filter((r) => r.user_id === id(q.user_id) && r.merchant_id === id(q.merchant_id));
      return s.entitlement ? [{ merchant_id: HABB, module_code: 'finance', status: s.entitlement }].filter((r) => r.module_code === id(q.module_code) && r.merchant_id === id(q.merchant_id)) : [];
    },
  };
  return s;
}

const listen = (handler) => new Promise((resolve) => { const server = http.createServer(handler); server.listen(0, '127.0.0.1', () => resolve({ server, origin: `http://127.0.0.1:${server.address().port}`, close: () => new Promise((r) => server.close(r)) })); });
const request = (base, { method = 'GET', path = '/', headers = {} } = {}) => new Promise((resolve, reject) => {
  const req = http.request(new URL(path, base), { method, headers }, (res) => { const c = []; res.on('data', (d) => c.push(d)); res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, text: Buffer.concat(c).toString('utf8') })); });
  req.on('error', reject); req.end();
});

/** Finance (real app, SSO-only, proxy secret) behind the real gateway, fronted by a tiny "Core" that only knows whether a Core session cookie is present. */
async function chain(identityState = identity()) {
  const fin = await startApp({ merchantId: HABB, deps: { proxySecret: PROXY_SECRET, ssoOnly: true, sso: { secret: K_FINANCE, requirePerson: true, checkAccess: createAccessChecker({ supabase: identityState.supabase, merchantId: HABB }) } } });
  const authorize = async (req) => (/(?:^|;\s*)nordla_core_session=1(?:;|$)/.test(req.headers.cookie ?? '') ? { ok: true } : { ok: false, status: 401, code: 'SESSION_REQUIRED' });
  const gw = createGateway({ publicOrigin: 'https://nordla.test', services: { finance: { upstream: fin.base, enabled: true, secret: PROXY_SECRET } }, authorize });
  const core = await listen(async (req, res) => { const url = new URL(req.url, 'https://nordla.test'); if (await gw(req, res, url)) return; res.writeHead(404); res.end('core'); });
  const viaCore = (path, { cookie = 'nordla_core_session=1', method = 'GET' } = {}) => request(core.origin, { method, path, headers: cookie ? { cookie } : {} });
  const ticket = (over = {}) => issueTicket({ secret: K_FINANCE, merchantId: HABB, person: { userId: OWNER, role: 'OWNER', module: 'finance' }, ...over });
  const open = async (t = ticket()) => {
    const r = await viaCore(`/finance/sso?t=${encodeURIComponent(t)}`);
    const m = /fin_sid=([^;]+)/.exec([].concat(r.headers['set-cookie'] ?? []).join(';'));
    return { status: r.status, sid: m?.[1] ?? null, text: r.text };
  };
  const withSession = (sid) => `nordla_core_session=1; fin_sid=${sid}`;
  return { fin, core, viaCore, ticket, open, withSession, close: async () => { await core.close(); await fin.close(); } };
}

test('HF-1 the public address of the Finance service answers nothing without the Nordla proxy secret: not the page, not a valid ticket', async () => {
  const c = await chain();
  try {
    for (const path of ['/', '/api/overview', '/api/session', `/sso?t=${encodeURIComponent(c.ticket())}`]) {
      const r = await request(c.fin.base, { path });
      assert.equal(r.status, 403, path); assert.match(r.text, /PROXY_SECRET_REQUIRED/, path);
    }
    assert.equal((await request(c.fin.base, { path: '/api/overview', headers: { 'x-nordla-proxy-secret': 'wrong-secret-wrong-secret-wrong-0000' } })).status, 403);
  } finally { await c.close(); }
});

test('HF-2 no Core session -> the gateway refuses before Finance is reached; a Core session alone opens no Finance data', async () => {
  const c = await chain();
  try {
    assert.equal((await c.viaCore('/finance/api/overview', { cookie: null })).status, 401, 'no Core session');
    assert.equal((await c.viaCore(`/finance/sso?t=${encodeURIComponent(c.ticket())}`, { cookie: null })).status, 401, 'a valid ticket without the Core session is refused too');
    assert.equal((await c.viaCore('/finance/api/overview')).status, 401, 'a Core session without a Finance session reads nothing');
  } finally { await c.close(); }
});

test('HF-3 the shared dashboard token opens nothing: refused even with the proxy secret, and nothing is left to guess', async () => {
  const c = await chain();
  try {
    const r = await fetch(`${c.fin.base}/api/login`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-nordla-proxy-secret': PROXY_SECRET }, body: JSON.stringify({ token: TOKEN }) });
    assert.equal(r.status, 403); assert.match(await r.text(), /NORDLA_SESSION_REQUIRED/);
    assert.equal(r.headers.get('set-cookie'), null, 'no session is created by the shared token');
  } finally { await c.close(); }
});

test('HF-4 the HABB owner: a Core-signed ticket for HABB opens a personal Finance session through the gateway, the first start confirms it, data is served', async () => {
  const c = await chain();
  try {
    const o = await c.open();
    assert.equal(o.status, 302); assert.ok(o.sid, 'the session cookie is set');
    const cookie = c.withSession(o.sid);
    assert.equal((await c.viaCore('/finance/api/overview', { cookie })).status, 401, 'an opened session reads no data until the screen confirms it');
    assert.equal((await c.viaCore('/finance/api/session?include=settings', { cookie })).status, 200);
    assert.equal((await c.viaCore('/finance/api/overview', { cookie })).status, 200);
  } finally { await c.close(); }
});

test('HF-5 a ticket is single use and bound to the merchant: a replay and a ticket for another merchant open nothing', async () => {
  const c = await chain();
  try {
    const t = c.ticket(); assert.equal((await c.open(t)).status, 302);
    const replay = await c.open(t); assert.equal(replay.status, 403); assert.equal(replay.sid, null);
    const other = await c.open(c.ticket({ merchantId: OTHER })); assert.equal(other.status, 403); assert.equal(other.sid, null); assert.match(other.text, /SSO_WRONG_MERCHANT/);
  } finally { await c.close(); }
});

test('HF-6 the module right is re-read on EVERY request: not enabled, suspended or a role without Finance -> no session, or the open session closes at once', async () => {
  for (const [label, state] of [['finance not enabled', identity({ entitlement: null })], ['finance suspended', identity({ entitlement: 'SUSPENDED' })], ['viewer role', identity({ role: 'VIEWER' })]]) {
    const c = await chain(state);
    try { // the door may hand out a cookie, but the access check runs again on EVERY request: no screen start, no data
      const o = await c.open(c.ticket({ person: { userId: OWNER, role: state.role, module: 'finance' } }));
      if (o.sid) {
        const cookie = c.withSession(o.sid);
        const st = await c.viaCore('/finance/api/session?include=settings', { cookie }); assert.notEqual(JSON.parse(st.text || '{}').authenticated, true, `${label}: the screen start does not authenticate (the route is public: it answers 200 {authenticated:false})`); assert.equal(/settings|seller/i.test(st.text), false, `${label}: no settings leak`);
        assert.notEqual((await c.viaCore('/finance/api/overview', { cookie })).status, 200, `${label}: no data`);
      } else assert.equal(o.status, 403, label);
    } finally { await c.close(); }
  }
  const live = identity(); const c = await chain(live);
  try {
    const sid = (await c.open()).sid; const cookie = c.withSession(sid);
    assert.equal(JSON.parse((await c.viaCore('/finance/api/session?include=settings', { cookie })).text).authenticated, true);
    live.entitlement = 'SUSPENDED'; // the owner switches Finance off for HABB: the open session dies on its next request
    assert.notEqual((await c.viaCore('/finance/api/overview', { cookie })).status, 200);
    live.entitlement = 'ACTIVE'; live.status = 'SUSPENDED'; // member suspended
    assert.notEqual((await c.viaCore('/finance/api/overview', { cookie })).status, 200);
  } finally { await c.close(); }
});

test('HF-7 a Finance server serves ONE merchant: a second merchant\'s person and ticket can never read HABB data', async () => {
  const c = await chain();
  try {
    const stranger = c.ticket({ merchantId: OTHER, person: { userId: '9d1c2b3a-0000-4000-8000-0000000000aa', role: 'OWNER', module: 'finance' } });
    const r = await c.open(stranger);
    assert.equal(r.status, 403); assert.equal(r.sid, null);
    // a session id invented by the stranger is nothing
    assert.equal((await c.viaCore('/finance/api/overview', { cookie: c.withSession('invented-session-id') })).status, 401);
  } finally { await c.close(); }
});
