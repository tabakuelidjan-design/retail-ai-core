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
