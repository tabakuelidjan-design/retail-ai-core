// Core session gate: a valid session whose CSRF cookie is missing / wrong gets the cookie back on GET /api/auth/session (lot 3, staging 2026-12-05:
// the cookie was gone, every change answered a bare FORBIDDEN). The change check (guardMutation / csrf.verify) is NOT touched: the last tests prove it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { createSessionGate } from '../src/sourcing/server/session-gate.js';
import { createCookieJar } from '../src/security/cookies.js';
import { createCsrf } from '../src/security/csrf.js';

const jar = createCookieJar({ moduleCode: 'sourcing', secure: true, maxAgeSeconds: 3600 });
const csrf = createCsrf({ key: randomBytes(32), moduleCode: 'sourcing' });
const SESSION = randomBytes(32).toString('base64url');
const security = { module: 'sourcing', cookies: jar, csrfTokenFor: csrf.tokenFor, guardRead: () => ({ ok: true }), guardMutation: async () => ({ ok: false, code: 'x', response: { status: 403, error: 'FORBIDDEN' } }) };
const identity = { context: { module: 'sourcing' }, authenticateAndOpenSession: async () => ({ ok: false }), resolveAccessSession: async (t) => (t === SESSION ? { ok: true, role: 'OWNER' } : { ok: false }) };
const gate = createSessionGate({ identity, security });

async function ask(cookie) {
  let status = 0; let headers = {}; let body = '';
  const res = { writeHead(s, h) { status = s; headers = h; }, end(b) { body = b; } };
  await gate.handle({ method: 'GET', url: '/api/auth/session', headers: cookie === undefined ? {} : { cookie } }, res, '/api/auth/session');
  return { status, headers, body: JSON.parse(body) };
}
const sid = `${jar.names.session}=${SESSION}`;
const good = csrf.tokenFor(SESSION);

test('CSRF-R1 valid session, CSRF cookie missing: the cookie is re-issued, equal to the session token HMAC', async () => {
  const r = await ask(sid);
  assert.equal(r.status, 200); assert.equal(r.body.authenticated, true);
  const set = r.headers['set-cookie']; assert.equal(set.length, 1);
  assert.ok(set[0].startsWith(`${jar.names.csrf}=${good};`)); assert.ok(!/HttpOnly/.test(set[0]), 'readable by the page, as at sign-in'); assert.match(set[0], /Secure; SameSite=Lax; Path=\//);
});
test('CSRF-R2 valid session, CSRF cookie wrong: re-issued', async () => {
  const r = await ask(`${sid}; ${jar.names.csrf}=${randomBytes(32).toString('base64url')}`);
  assert.ok(r.headers['set-cookie'][0].startsWith(`${jar.names.csrf}=${good};`));
});
test('CSRF-R3 valid session, CSRF cookie right: nothing is set (no churn)', async () => {
  const r = await ask(`${sid}; ${jar.names.csrf}=${good}`);
  assert.equal(r.headers['set-cookie'], undefined); assert.equal(r.body.authenticated, true);
});
test('CSRF-R4 no session, or an unknown session token: no cookie is ever issued', async () => {
  for (const c of [undefined, `${jar.names.csrf}=${good}`, `${jar.names.session}=${randomBytes(32).toString('base64url')}`]) {
    const r = await ask(c); assert.equal(r.body.authenticated, false); assert.equal(r.headers['set-cookie'], undefined);
  }
});
test('CSRF-R5 the change check is unchanged: an absent / wrong header is still refused by csrf.verify', () => {
  assert.equal(csrf.verify({ sessionToken: SESSION, cookieToken: null, headerToken: undefined }).ok, false);
  assert.equal(csrf.verify({ sessionToken: SESSION, cookieToken: good, headerToken: '' }).code, 'CSRF_HEADER_MISSING');
  assert.equal(csrf.verify({ sessionToken: SESSION, cookieToken: null, headerToken: good }).code, 'CSRF_COOKIE_MISSING');
  assert.equal(csrf.verify({ sessionToken: SESSION, cookieToken: good, headerToken: good }).ok, true);
});

// ---- end to end with the REAL hosted HTTP security (host, Origin, session cookie, CSRF pair) and the real session gate
import { createHttpSecurity } from '../src/security/index.js';
test('CSRF-R6 real security: change refused without the CSRF cookie (the staging refusal) -> GET /api/auth/session re-issues it -> the same change passes; a forged header never passes', async () => {
  const HOST = 'staging.example.test'; const ORIGIN = `https://${HOST}`;
  const sec = createHttpSecurity({ environment: 'hosted', proxy: 'railway', allowedHosts: [HOST], allowedOrigins: [ORIGIN], moduleCode: 'sourcing', csrfKey: randomBytes(32).toString('hex'), rateLimitKey: randomBytes(32).toString('hex'), loginTiming: { minMs: 200, jitterMs: 0 } });
  const SID = randomBytes(32).toString('base64url');
  const ident = { context: { module: 'sourcing' }, authenticateAndOpenSession: async () => ({ ok: false }), resolveAccessSession: async (t) => (t === SID ? { ok: true, role: 'OWNER' } : { ok: false }) };
  const g = createSessionGate({ identity: ident, security: sec });
  const base = { 'x-real-ip': '203.0.113.7', 'x-forwarded-proto': 'https', 'x-forwarded-host': HOST, origin: ORIGIN };
  const sidCookie = `${sec.cookies.names.session}=${SID}`;
  const change = (cookie, token) => sec.guardMutation({ method: 'POST', url: '/api/procurement/visits', headers: { ...base, cookie, ...(token ? { 'x-nordla-csrf': token } : {}) } }, ident.resolveAccessSession);
  // 1. the page cannot read a cookie that is not there: no header, no cookie -> refused, public answer FORBIDDEN
  const refused = await change(sidCookie, undefined);
  assert.equal(refused.ok, false); assert.equal(refused.response.error, 'FORBIDDEN'); assert.equal(refused.response.status, 403);
  // 2. the page asks who it is (as the Core home does at load): the cookie comes back
  let hdr = {}; let body = '';
  await g.handle({ method: 'GET', url: '/api/auth/session', headers: { ...base, cookie: sidCookie } }, { writeHead(_s, h) { hdr = h; }, end(b) { body = b; } }, '/api/auth/session');
  assert.equal(JSON.parse(body).authenticated, true);
  const pair = /^(__Host-nordla_sourcing_csrf)=([A-Za-z0-9_-]{43});/.exec(hdr['set-cookie'][0]); assert.ok(pair, 'a readable CSRF cookie is issued');
  // 3. the browser now sends cookie + header: the same change passes
  const ok = await change(`${sidCookie}; ${pair[1]}=${pair[2]}`, pair[2]); assert.equal(ok.ok, true);
  // 4. protection intact: a made-up token, or a cookie without the matching header, still fails
  assert.equal((await change(`${sidCookie}; ${pair[1]}=${pair[2]}`, 'A'.repeat(43))).ok, false);
  assert.equal((await change(`${sidCookie}; ${pair[1]}=${'B'.repeat(43)}`, 'B'.repeat(43))).ok, false);
  assert.equal((await change(`${sidCookie}; ${pair[1]}=${pair[2]}`, undefined)).ok, false);
});
