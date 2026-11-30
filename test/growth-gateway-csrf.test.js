// Croissance under the Nordla Core: a change carries TWO CSRF tokens, like Finances.
//   x-nordla-csrf = the Core token (checked by Core, then removed by the gateway with every x-nordla-* header);
//   x-growth-csrf = Growth's own token (put back where Growth checks it by Growth's proxy guard, after the proxy secret).
// Real gateway + real Growth proxy guard over real http servers; the two CSRF checks are stand-ins with the same rule (header = cookie = expected).
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import vm from 'node:vm';
import { readFile } from 'node:fs/promises';
import { createGateway } from '../src/shared/nordla-gateway.js';
import { proxySecretGuard } from '../src/growth/server/proxy-guard.js';

const SECRET = 's'.repeat(32);
const CORE_TOKEN = 'core-csrf-token';
const GROWTH_TOKEN = 'growth-csrf-token';
const COOKIES = `nordla_core_session=1; __Host-nordla_sourcing_csrf=${CORE_TOKEN}; __Host-nordla_growth_sid=g1; __Host-nordla_growth_csrf=${GROWTH_TOKEN}`;

const listen = (handler) => new Promise((resolve) => { const server = http.createServer(handler); server.listen(0, '127.0.0.1', () => resolve({ origin: `http://127.0.0.1:${server.address().port}`, close: () => new Promise((r) => server.close(r)) })); });
const request = (base, { method = 'GET', path = '/', headers = {}, body = null } = {}) => new Promise((resolve, reject) => {
  const req = http.request(new URL(path, base), { method, headers }, (res) => { const c = []; res.on('data', (d) => c.push(d)); res.on('end', () => resolve({ status: res.statusCode, text: Buffer.concat(c).toString('utf8') })); });
  req.on('error', reject); req.end(body ?? undefined);
});
const cookieOf = (h, name) => { for (const part of String(h ?? '').split(';')) { const i = part.indexOf('='); if (i > 0 && part.slice(0, i).trim() === name) return part.slice(i + 1).trim(); } return null; };

async function fixture() {
  const seen = [];
  // Growth: its proxy guard, then its own CSRF rule (x-nordla-csrf = Growth cookie = Growth token) on every change
  const growth = await listen(proxySecretGuard((req, res) => {
    seen.push({ method: req.method, headers: { ...req.headers } });
    const h = req.headers['x-nordla-csrf'];
    // and its Origin rule (exactly the Nordla origin, as src/security/request.js checkOrigin with allowedOrigins = [Nordla origin])
    const ok = req.method === 'GET' || (req.headers.origin === 'https://nordla.test' && h === GROWTH_TOKEN && cookieOf(req.headers.cookie, '__Host-nordla_growth_csrf') === GROWTH_TOKEN);
    res.writeHead(ok ? 200 : 403, { 'content-type': 'application/json' }); res.end(JSON.stringify(ok ? { ok: true } : { error: { code: 'FORBIDDEN' } }));
  }, SECRET));
  // Core: its session + its own CSRF rule on a change (x-nordla-csrf = Core cookie = Core token), as gate.authorize does
  const authorize = async (req) => {
    if (cookieOf(req.headers.cookie, 'nordla_core_session') !== '1') return { ok: false, status: 401, code: 'SESSION_REQUIRED' };
    if (!['GET', 'HEAD'].includes(req.method) && !(req.headers['x-nordla-csrf'] === CORE_TOKEN && cookieOf(req.headers.cookie, '__Host-nordla_sourcing_csrf') === CORE_TOKEN)) return { ok: false, status: 403, code: 'FORBIDDEN' };
    return { ok: true };
  };
  const gw = createGateway({ publicOrigin: 'https://nordla.test', services: { finance: { enabled: false }, analytics: { enabled: false }, growth: { upstream: growth.origin, enabled: true, secret: SECRET } }, authorize });
  const core = await listen(async (req, res) => { if (await gw(req, res, new URL(req.url, 'https://nordla.test'))) return; res.writeHead(404); res.end(); });
  const post = (headers) => request(core.origin, { method: 'PUT', path: '/growth/api/growth/follow-up', headers: { cookie: COOKIES, origin: 'https://nordla.test', 'content-type': 'application/json', ...headers }, body: '{}' });
  return { seen, post, direct: (headers) => request(growth.origin, { method: 'PUT', path: '/api/growth/follow-up', headers, body: '{}' }), close: async () => { await core.close(); await growth.close(); } };
}

test('GW-CSRF-1 the page sends both tokens: Core accepts its own, Growth receives and accepts its own; x-growth-csrf does not reach the app', async () => {
  const f = await fixture();
  try {
    const r = await f.post({ 'x-nordla-csrf': CORE_TOKEN, 'x-growth-csrf': GROWTH_TOKEN });
    assert.equal(r.status, 200, r.text);
    assert.equal(f.seen.length, 1);
    assert.equal(f.seen[0].headers['x-nordla-csrf'], GROWTH_TOKEN, 'Growth checks its own token, not the Core one');
    assert.equal(f.seen[0].headers['x-growth-csrf'], undefined);
    assert.equal(f.seen[0].headers.origin, 'https://nordla.test', 'Growth sees the Nordla origin again (the gateway had rewritten it to the module address)');
  } finally { await f.close(); }
});

test('GW-CSRF-2 the former page (Growth token in x-nordla-csrf only) is refused by Core and never reaches Growth (the staging defect)', async () => {
  const f = await fixture();
  try {
    const r = await f.post({ 'x-nordla-csrf': GROWTH_TOKEN });
    assert.equal(r.status, 403); assert.equal(f.seen.length, 0);
  } finally { await f.close(); }
});

test('GW-CSRF-3 both checks stay required: Core token without Growth token, or a wrong Growth token, is refused by Growth', async () => {
  const f = await fixture();
  try {
    assert.equal((await f.post({ 'x-nordla-csrf': CORE_TOKEN })).status, 403);
    assert.equal((await f.post({ 'x-nordla-csrf': CORE_TOKEN, 'x-growth-csrf': 'wrong' })).status, 403);
    assert.equal((await f.post({ 'x-growth-csrf': GROWTH_TOKEN })).status, 403, 'no Core token: refused by Core');
  } finally { await f.close(); }
});

test('GW-CSRF-4 a direct call to Growth with x-growth-csrf but without the proxy secret is refused before anything', async () => {
  const f = await fixture();
  try {
    const r = await f.direct({ cookie: COOKIES, 'x-growth-csrf': GROWTH_TOKEN, 'content-type': 'application/json' });
    assert.equal(r.status, 403); assert.match(r.text, /PROXY_SECRET_REQUIRED/); assert.equal(f.seen.length, 0);
  } finally { await f.close(); }
});

test('GW-CSRF-5 the proxy guard never overwrites an x-nordla-csrf that is present, and without a configured secret it changes nothing', () => {
  let got = null;
  proxySecretGuard((req) => { got = { ...req.headers }; }, SECRET)({ headers: { 'x-nordla-proxy-secret': SECRET, 'x-nordla-csrf': 'kept', 'x-growth-csrf': 'other' } }, {});
  assert.equal(got['x-nordla-csrf'], 'kept'); assert.equal(got['x-growth-csrf'], undefined);
  proxySecretGuard((req) => { got = { ...req.headers }; }, '')({ headers: { 'x-growth-csrf': 'g' } }, {});
  assert.equal(got['x-nordla-csrf'], undefined, 'local server without secret: unchanged');
});

/** The real session.js in a vm: which CSRF headers its api() sends, under /growth/ (the Core) and on Growth's own address. */
async function pageHeaders(pathname, method) {
  const sent = [];
  const ctx = vm.createContext({
    window: { NORDLA_DICTS: {} }, document: { cookie: COOKIES.replace('nordla_core_session=1; ', ''), getElementById: () => null },
    location: { pathname }, console,
    fetch: async (path, init) => { sent.push({ path, headers: init.headers }); return { ok: true, status: 200, json: async () => ({}) }; },
  });
  vm.runInContext('var growthStorage = { setItem() {}, getItem() { return null; } }; function h() { return {}; } function t(k) { return k; }', ctx);
  vm.runInContext(await readFile(new URL('../src/growth/ui/session.js', import.meta.url), 'utf8'), ctx);
  await vm.runInContext(`growthHosted.api('/api/growth/follow-up', ${method === 'GET' ? '{}' : `{ method: '${method}', body: '{}' }`})`, ctx);
  return sent[0];
}

test('GW-CSRF-6 page: under /growth/ a change sends the Core token in x-nordla-csrf and Growth\'s in x-growth-csrf; on Growth\'s own address only its own token; a read sends none', async () => {
  const under = await pageHeaders('/growth/', 'PUT');
  assert.equal(under.path, '/growth/api/growth/follow-up');
  assert.equal(under.headers['x-nordla-csrf'], CORE_TOKEN); assert.equal(under.headers['x-growth-csrf'], GROWTH_TOKEN);
  const own = await pageHeaders('/', 'PUT');
  assert.equal(own.headers['x-nordla-csrf'], GROWTH_TOKEN); assert.equal(own.headers['x-growth-csrf'], undefined);
  const read = await pageHeaders('/growth/', 'GET');
  assert.equal(read.headers['x-nordla-csrf'], undefined); assert.equal(read.headers['x-growth-csrf'], undefined);
});

test('GW-CSRF-7 Origin: put back to the Nordla origin only after the secret and only when one was sent; a request without the secret never reaches Growth', () => {
  let got = null;
  const g = proxySecretGuard((req) => { got = { ...req.headers }; }, SECRET);
  g({ headers: { 'x-nordla-proxy-secret': SECRET, 'x-nordla-public-host': 'staging.nordla.app', origin: 'https://growth-staging.up.railway.app' } }, {});
  assert.equal(got.origin, 'https://staging.nordla.app');
  got = null; g({ headers: { 'x-nordla-proxy-secret': SECRET, 'x-nordla-public-host': 'staging.nordla.app' } }, {});
  assert.equal(got.origin, undefined, 'no Origin sent: none is invented (a change is then refused by Growth)');
  got = null; const res = { writeHead() {}, end() {} };
  g({ headers: { 'x-nordla-public-host': 'staging.nordla.app', origin: 'https://evil.example' } }, res);
  assert.equal(got, null);
});
