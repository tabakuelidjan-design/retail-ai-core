// Password change and second-factor proofs (Sécurité) on the SHARED limiter (identity_rate_limits, reserve/settle).
// Two instances share one counter per person; a store failure refuses (fail closed); the in-memory path is used only without a store.
// Synthetic data; the database is the in-memory fixture that mirrors identity_auth_reserve / identity_auth_settle; no network, no e-mail.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createIdentityDb } from './fixtures/identity-db.js';
import { createRateLimiter } from '../src/identity/rate-limit.js';
import { createSecurityService } from '../src/settings-security/service.js';

const MERCHANT = '0000000a-0000-4000-8000-00000000000a';
const USER = '00000001-1111-4111-8111-000000000001';
const SESSION = '00000002-1111-4111-8111-000000000002';
const KEY = 'attempts-limit-test-key-0123456789-abcdef';
const CONFIG = Object.freeze({ maxEmailFailures: 2, maxIpFailures: 20, windowSeconds: 900, blockSeconds: 900, reservationSeconds: 30 });
const T0 = new Date('2026-11-27T10:00:00.000Z');
const TOKEN = 'a'.repeat(43); // shape of a session token (base64url, 43 characters)
const ME = Object.freeze({ userId: USER, merchantId: MERCHANT, role: 'OWNER', module: 'connections', sessionId: SESSION });

/** Verifier: `answer` decides the password check (INVALID = wrong password). Counts its calls. */
function verifier(answer = 'INVALID') {
  const calls = { n: 0 };
  return { calls, verifyPassword: async () => { calls.n += 1; return answer === 'OK' ? { ok: true, userId: USER } : { ok: false, kind: answer }; } };
}
function mfaProvider(answer = 'INVALID') {
  const calls = { n: 0 };
  return { calls, enroll: async () => { calls.n += 1; return { ok: false, kind: answer }; }, confirm: async () => ({ ok: false, kind: answer }), disable: async () => ({ ok: false, kind: answer }) };
}
const fakeAdmin = () => ({ getUser: async () => ({ id: USER, email: 'owner.test@example.invalid', factors: [{ id: 'f1', status: 'verified', factor_type: 'totp' }] }), setPassword: async () => true, deleteFactor: async () => true });
const fakeSupabase = () => ({ select: async () => [{ id: SESSION, user_id: USER }], update: async () => [] });
const fakeEvents = () => ({ record: async () => ({}) });
const fakeCodes = () => ({ renew: async () => ['AAAA-1111'], clear: async () => {}, consume: async () => false });

function instance(db, { limiter = null, verify = verifier('INVALID'), mfa = mfaProvider('INVALID') } = {}) {
  const lim = limiter ?? createRateLimiter({ supabase: db.supabase, key: KEY, config: CONFIG, now: () => T0 });
  const service = createSecurityService({
    supabase: fakeSupabase(), adminAuth: fakeAdmin(), verifier: verify, events: fakeEvents(), sessions: {}, rules: {}, now: () => T0,
    mfa, recoveryCodes: fakeCodes(), context: { merchantId: MERCHANT, module: 'connections' }, features: { mfa: true, recovery: true }, limiter: lim,
  });
  return { service, verify, mfa };
}
const code = (e) => (e && e.code) || 'OK';
const change = (s, pw = 'Nouveau-mot-de-passe-12') => s.service.changePassword(ME, TOKEN, { current: 'mauvais-mot-de-passe', next: pw }).then(() => 'OK', (e) => code(e));
const failingStore = (db) => ({ reserve: async () => { throw new Error('store down'); }, settle: async () => null, scopedSubjects: createRateLimiter({ supabase: db.supabase, key: KEY, config: CONFIG }).scopedSubjects });

test('A1: password change: two instances share ONE counter per person (not one per process)', async () => {
  const db = createIdentityDb({ merchants: [MERCHANT], users: [USER] });
  const a = instance(db); const b = instance(db);
  assert.equal(await change(a), 'BAD_CURRENT_PASSWORD');
  assert.equal(await change(b), 'BAD_CURRENT_PASSWORD');
  assert.equal(await change(a), 'RATE_LIMITED', 'the third wrong attempt, on the other instance, is refused by the shared counter');
  assert.equal(await change(b), 'RATE_LIMITED');
  assert.equal(a.verify.calls.n + b.verify.calls.n, 2, 'no password was checked after the limit');
});

test('A2: a store failure refuses the password change before any check (fail closed)', async () => {
  const db = createIdentityDb({ merchants: [MERCHANT], users: [USER] });
  const down = instance(db, { limiter: failingStore(db), verify: verifier('OK') });
  assert.equal(await change(down), 'UNAVAILABLE');
  assert.equal(down.verify.calls.n, 0, 'the password was not even checked');
});

test('A3: a right password resets the failures of the person (SUCCESS), on any instance', async () => {
  const db = createIdentityDb({ merchants: [MERCHANT], users: [USER] });
  const a = instance(db);
  assert.equal(await change(a), 'BAD_CURRENT_PASSWORD');
  const b = instance(db, { verify: verifier('OK') });
  assert.equal(await change(b), 'OK', 'the right password changes it');
  const c = instance(db);
  assert.equal(await change(c), 'BAD_CURRENT_PASSWORD');
  assert.equal(await change(c), 'BAD_CURRENT_PASSWORD', 'counting starts again after the success');
});

test('A4: a refused new password (provider) is not counted as a wrong current password', async () => {
  const db = createIdentityDb({ merchants: [MERCHANT], users: [USER] });
  const s = instance(db, { verify: verifier('OK') });
  s.service = createSecurityService({ supabase: fakeSupabase(), adminAuth: { getUser: fakeAdmin().getUser, setPassword: async () => false }, verifier: verifier('OK'), events: fakeEvents(), sessions: {}, rules: {}, now: () => T0, recoveryCodes: fakeCodes(), context: { merchantId: MERCHANT, module: 'connections' }, features: { mfa: true }, limiter: createRateLimiter({ supabase: db.supabase, key: KEY, config: CONFIG, now: () => T0 }) });
  for (let k = 0; k < 4; k += 1) assert.equal(await change(s), 'PROVIDER_REFUSED');
});

test('A5: the second-factor proofs (enrolment) share the same counter as the password change', async () => {
  const db = createIdentityDb({ merchants: [MERCHANT], users: [USER] });
  const a = instance(db);
  assert.equal(await change(a), 'BAD_CURRENT_PASSWORD');
  const b = instance(db);
  const e1 = await b.service.mfaEnroll(ME, { password: 'mauvais' }).then(() => 'OK', (e) => code(e));
  assert.equal(e1, 'BAD_CURRENT_PASSWORD', 'the second wrong proof, on the other instance, is counted and answered');
  assert.equal(await b.service.mfaEnroll(ME, { password: 'mauvais' }).then(() => 'OK', (e) => code(e)), 'RATE_LIMITED', 'the shared counter (2 of 2) now refuses');
  assert.equal(b.mfa.calls.n, 1, 'the provider was asked only once after the limit');
});

test('A6: a store failure refuses an enrolment proof before the provider is asked', async () => {
  const db = createIdentityDb({ merchants: [MERCHANT], users: [USER] });
  const down = instance(db, { limiter: failingStore(db) });
  assert.equal(await down.service.mfaEnroll(ME, { password: 'x' }).then(() => 'OK', (e) => code(e)), 'UNAVAILABLE');
  assert.equal(down.mfa.calls.n, 0);
});

test('A7: the stored counters hold HMAC subjects only (no e-mail, no user id in clear)', async () => {
  const db = createIdentityDb({ merchants: [MERCHANT], users: [USER] });
  const a = instance(db);
  await change(a);
  const dump = JSON.stringify(db.table('identity_rate_limits')) + JSON.stringify(db.table('identity_auth_reservations'));
  assert.ok(!dump.includes(USER) && !dump.includes('owner.test@example.invalid'), 'no clear identifier in the store');
  assert.ok(db.table('identity_rate_limits').every((r) => /^[0-9a-f]{64}$/.test(r.subject_hmac)));
});

test('A8: without a shared store the in-memory counter still applies (single-process legacy path, unchanged behaviour)', async () => {
  const db = createIdentityDb({ merchants: [MERCHANT], users: [USER] });
  const legacy = createSecurityService({ supabase: fakeSupabase(), adminAuth: fakeAdmin(), verifier: verifier('INVALID'), events: fakeEvents(), sessions: {}, rules: {}, now: () => T0, recoveryCodes: fakeCodes(), context: { merchantId: MERCHANT, module: 'connections' }, features: { mfa: true } });
  const run = () => legacy.changePassword(ME, TOKEN, { current: 'mauvais', next: 'Nouveau-mot-de-passe-12' }).then(() => 'OK', (e) => code(e));
  for (let k = 0; k < 5; k += 1) assert.equal(await run(), 'BAD_CURRENT_PASSWORD');
  assert.equal(await run(), 'RATE_LIMITED');
  assert.equal(db.table('identity_rate_limits').length, 0, 'nothing written to the shared store on the legacy path');
});

test('A9: Sourcing wires the SAME shared limiter into its security service (recovery, password change and second factor), when its key is set', async () => {
  const { readFile } = await import('node:fs/promises');
  const src = await readFile(new URL('../src/sourcing/server/index.js', import.meta.url), 'utf8');
  assert.match(src, /limiter: env\.NORDLA_IDENTITY_RATE_LIMIT_KEY \? \(await import\('\.\.\/\.\.\/identity\/rate-limit\.js'\)\)\.createRateLimiter\(/);
});
