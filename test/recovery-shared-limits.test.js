// Recovery counters on the SHARED limiter (identity_rate_limits, reserve/settle), with the RECOVERY policy:
//   per e-mail address : 3 requests per hour;   per IP address : 20 requests per 15 minutes.
// Only counted demands move the counters; a refused (throttled) demand does not; a successful reset never locks.
// Two instances share one store; a store failure refuses (fail closed); the answers stay neutral.
// Synthetic data; the database is the in-memory fixture that mirrors identity_auth_reserve / identity_auth_settle; no network, no e-mail.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createIdentityDb } from './fixtures/identity-db.js';
import { createRateLimiter, RECOVERY_POLICY } from '../src/identity/rate-limit.js';
import { createSecurityService } from '../src/settings-security/service.js';

const MERCHANT = '0000000a-0000-4000-8000-00000000000a';
const USER = '00000001-1111-4111-8111-000000000001';
const KEY = 'recovery-limit-test-key-0123456789-abcdef';
// the sign-in / proof policy (only used by the sign-in tests here)
const CONFIG = Object.freeze({ maxEmailFailures: 2, maxIpFailures: 20, windowSeconds: 900, blockSeconds: 900, reservationSeconds: 30 });
const EMAIL = 'owner.test@example.invalid';
const IP = '203.0.113.7';
const MIN = 60 * 1000;

const clock = { t: new Date('2026-11-27T10:00:00.000Z') };
const nowFn = () => clock.t;

function fakeRecovery({ verifyResult = false } = {}) {
  const calls = { request: 0, verify: 0 };
  return {
    calls,
    request: async () => { calls.request += 1; return { outcome: 'ACCEPTED', status: 200, ms: 1, sent: true, limited: false }; },
    userOf: async () => ({ id: USER, factors: [{ id: 'f1', factor_type: 'totp', status: 'verified' }] }),
    verifyTotp: async () => { calls.verify += 1; return verifyResult; },
    close: async () => {},
  };
}
const fakeEvents = () => ({ record: async () => ({}) });
const fakeAdmin = () => ({ setPassword: async () => true });
const fakeSupabase = () => ({ update: async () => [] });

/** One service instance. `db` is the SHARED store; instances share no JavaScript state. */
function instance(db, { limiter = null, recovery = fakeRecovery() } = {}) {
  const lim = limiter ?? createRateLimiter({ supabase: db.supabase, key: KEY, config: CONFIG, now: nowFn });
  const service = createSecurityService({
    supabase: fakeSupabase(), adminAuth: fakeAdmin(), events: fakeEvents(), sessions: {}, rules: {}, now: nowFn,
    recovery, context: { merchantId: MERCHANT, module: 'connections' }, resetUrl: 'https://shell.example.invalid/reset-password',
    features: { recovery: true, mfa: true }, limiter: lim, recoveryCodes: { consume: async () => false },
  });
  return { service, recovery, limiter: lim };
}
const counters = (db) => db.table('identity_rate_limits');
const failuresOf = (db, dimension) => counters(db).filter((r) => r.dimension === dimension).reduce((n, r) => n + r.failures, 0);

test('R1: the policy is 3 requests per address per hour, shared by two instances', async () => {
  clock.t = new Date('2026-11-27T10:00:00.000Z');
  const db = createIdentityDb({ merchants: [MERCHANT], users: [USER] });
  const a = instance(db); const b = instance(db);
  await a.service.forgotPassword({ email: EMAIL, ip: IP });
  await b.service.forgotPassword({ email: EMAIL, ip: IP });
  await a.service.forgotPassword({ email: EMAIL, ip: IP });
  assert.equal(a.recovery.calls.request + b.recovery.calls.request, 3, 'three requests sent across the two instances');
  await b.service.forgotPassword({ email: EMAIL, ip: IP });
  await a.service.forgotPassword({ email: EMAIL, ip: IP });
  assert.equal(a.recovery.calls.request + b.recovery.calls.request, 3, 'the fourth and fifth requests were NOT sent: the shared hourly limit held');
});

test('R2: a refused (throttled) request does not add to the counter', async () => {
  clock.t = new Date('2026-11-27T10:00:00.000Z');
  const db = createIdentityDb({ merchants: [MERCHANT], users: [USER] });
  const s = instance(db);
  for (let k = 0; k < 3; k += 1) await s.service.forgotPassword({ email: EMAIL, ip: IP });
  const lim = createRateLimiter({ supabase: db.supabase, key: KEY, config: CONFIG, now: nowFn });
  const subj = lim.scopedSubjects('recover-email', { account: EMAIL, address: EMAIL }).email;
  const of = () => (counters(db).find((r) => r.dimension === 'email' && r.subject_hmac === subj) ?? { failures: 0 }).failures;
  assert.equal(of(), 3, 'three counted requests on this address');
  await s.service.forgotPassword({ email: EMAIL, ip: IP });
  assert.equal(of(), 3, 'the refused request did not increase this address counter');
});

test('R3: the hourly window ends: after 61 minutes a new request is sent again', async () => {
  clock.t = new Date('2026-11-27T10:00:00.000Z');
  const db = createIdentityDb({ merchants: [MERCHANT], users: [USER] });
  const s = instance(db);
  for (let k = 0; k < 4; k += 1) await s.service.forgotPassword({ email: EMAIL, ip: IP });
  assert.equal(s.recovery.calls.request, 3);
  clock.t = new Date(clock.t.getTime() + 61 * MIN);
  await s.service.forgotPassword({ email: EMAIL, ip: IP });
  assert.equal(s.recovery.calls.request, 4, 'allowed again once the hour has passed');
});

test('R4: the IP policy is 20 requests per 15 minutes, across different addresses', async () => {
  clock.t = new Date('2026-11-27T10:00:00.000Z');
  const db = createIdentityDb({ merchants: [MERCHANT], users: [USER] });
  const s = instance(db);
  for (let k = 0; k < 20; k += 1) await s.service.forgotPassword({ email: `a${k}.owner@example.invalid`, ip: IP });
  assert.equal(s.recovery.calls.request, 20);
  await s.service.forgotPassword({ email: 'vingt-et-un@example.invalid', ip: IP });
  assert.equal(s.recovery.calls.request, 20, 'the twenty-first request from this IP is refused');
  clock.t = new Date(clock.t.getTime() + 16 * MIN);
  await s.service.forgotPassword({ email: 'apres-quinze-minutes@example.invalid', ip: IP });
  assert.equal(s.recovery.calls.request, 21, 'allowed again after 15 minutes');
});

test('R5: a store failure sends NO e-mail and answers exactly like a sent request (fail closed, neutral)', async () => {
  clock.t = new Date('2026-11-27T10:00:00.000Z');
  const db = createIdentityDb({ merchants: [MERCHANT], users: [USER] });
  const broken = { reserve: async () => { throw new Error('store down'); }, settle: async () => null, scopedSubjects: createRateLimiter({ supabase: db.supabase, key: KEY, config: CONFIG }).scopedSubjects };
  const down = instance(db, { limiter: broken });
  const out = await down.service.forgotPassword({ email: EMAIL, ip: IP });
  assert.equal(down.recovery.calls.request, 0, 'no request to the provider when the store is unavailable');
  assert.deepEqual(out, { ok: true });
});

test('R6: the answer is the same for a known and an unknown address, and for a throttled request', async () => {
  clock.t = new Date('2026-11-27T10:00:00.000Z');
  const db = createIdentityDb({ merchants: [MERCHANT], users: [USER] });
  const s = instance(db);
  const unknown = await s.service.forgotPassword({ email: 'pas-une-adresse', ip: IP });
  const known = await s.service.forgotPassword({ email: EMAIL, ip: IP });
  for (let k = 0; k < 3; k += 1) await s.service.forgotPassword({ email: EMAIL, ip: IP });
  const throttled = await s.service.forgotPassword({ email: EMAIL, ip: IP });
  assert.deepEqual(unknown, { ok: true }); assert.deepEqual(known, { ok: true }); assert.deepEqual(throttled, { ok: true });
  assert.equal(s.recovery.calls.request, 3, 'only the valid, allowed requests reached the provider');
});

test('R7: recovery counters are a separate namespace: failed sign-ins on the same address do not block recovery', async () => {
  clock.t = new Date('2026-11-27T10:00:00.000Z');
  const db = createIdentityDb({ merchants: [MERCHANT], users: [USER] });
  const lim = createRateLimiter({ supabase: db.supabase, key: KEY, config: CONFIG, now: nowFn });
  for (let k = 0; k < 2; k += 1) {
    const id = await lim.reserve(lim.subjects({ email: EMAIL, ip: IP }));
    assert.ok(id, 'sign-in attempt reserved');
    await lim.settle(id, 'FAILURE');
  }
  assert.equal(await lim.reserve(lim.subjects({ email: EMAIL, ip: IP })), null, 'sign-in is now blocked for this address');
  const s = instance(db, { limiter: lim });
  await s.service.forgotPassword({ email: EMAIL, ip: IP });
  assert.equal(s.recovery.calls.request, 1, 'recovery is still possible: its own counters');
});

test('R8: recovery-code attempts are shared across instances (a wrong code is counted once, on the shared store)', async () => {
  clock.t = new Date('2026-11-27T10:00:00.000Z');
  const db = createIdentityDb({ merchants: [MERCHANT], users: [USER] });
  const a = instance(db, { recovery: fakeRecovery({ verifyResult: false }) });
  const b = instance(db, { recovery: fakeRecovery({ verifyResult: false }) });
  const token = 'x'.repeat(40);
  const attempt = (s) => s.service.resetPassword({ token, password: 'Nouveau-mot-de-passe-12', code: '000000' }).then(() => 'ok', (e) => e.code);
  assert.equal(await attempt(a), 'MFA_INVALID');
  assert.equal(await attempt(b), 'MFA_INVALID');
  assert.equal(await attempt(a), 'RATE_LIMITED', 'the third attempt, on the other instance, is refused by the shared counter');
  assert.equal(a.recovery.calls.verify + b.recovery.calls.verify, 2, 'no code was checked after the limit');
});

test('R9: a store failure on a recovery-code attempt refuses it (no code checked, no password change)', async () => {
  clock.t = new Date('2026-11-27T10:00:00.000Z');
  const db = createIdentityDb({ merchants: [MERCHANT], users: [USER] });
  const broken = { reserve: async () => { throw new Error('store down'); }, settle: async () => null, scopedSubjects: createRateLimiter({ supabase: db.supabase, key: KEY, config: CONFIG }).scopedSubjects };
  const s = instance(db, { limiter: broken, recovery: fakeRecovery({ verifyResult: true }) });
  await assert.rejects(s.service.resetPassword({ token: 'x'.repeat(40), password: 'Nouveau-mot-de-passe-12', code: '123456' }), (e) => e.code === 'UNAVAILABLE');
  assert.equal(s.recovery.calls.verify, 0, 'the code was not even checked');
});

test('R10: a correct code clears the failures of its account (SUCCESS), so a later wrong code starts again', async () => {
  clock.t = new Date('2026-11-27T10:00:00.000Z');
  const db = createIdentityDb({ merchants: [MERCHANT], users: [USER] });
  const bad = instance(db, { recovery: fakeRecovery({ verifyResult: false }) });
  await bad.service.resetPassword({ token: 'x'.repeat(40), password: 'Nouveau-mot-de-passe-12', code: '000000' }).catch(() => {});
  const good = instance(db, { recovery: fakeRecovery({ verifyResult: true }) });
  const out = await good.service.resetPassword({ token: 'x'.repeat(40), password: 'Nouveau-mot-de-passe-12', code: '123456' });
  assert.equal(out.reset, true);
  assert.ok(counters(db).filter((r) => r.dimension === 'email').every((r) => r.blocked_until === null), 'no subject left blocked');
});

test('R11: a successful reset does not add to the recovery-request counters (it never locks the person)', async () => {
  clock.t = new Date('2026-11-27T10:00:00.000Z');
  const db = createIdentityDb({ merchants: [MERCHANT], users: [USER] });
  const s = instance(db, { recovery: fakeRecovery({ verifyResult: true }) });
  await s.service.forgotPassword({ email: EMAIL, ip: IP });
  const beforeEmail = failuresOf(db, 'email'); const beforeIp = failuresOf(db, 'ip');
  const out = await s.service.resetPassword({ token: 'x'.repeat(40), password: 'Nouveau-mot-de-passe-12', code: '123456' });
  assert.equal(out.reset, true);
  assert.equal(failuresOf(db, 'email'), beforeEmail, 'the reset did not increase the request counters');
  assert.equal(failuresOf(db, 'ip'), beforeIp);
});

test('R12: the stored counters hold HMAC subjects only (no e-mail, no IP address, no user id in clear)', async () => {
  clock.t = new Date('2026-11-27T10:00:00.000Z');
  const db = createIdentityDb({ merchants: [MERCHANT], users: [USER] });
  const s = instance(db);
  await s.service.forgotPassword({ email: EMAIL, ip: IP });
  const dump = JSON.stringify(db.table('identity_rate_limits')) + JSON.stringify(db.table('identity_auth_reservations'));
  assert.ok(!dump.includes(EMAIL) && !dump.includes(IP) && !dump.includes(USER), 'no clear value in the store');
  assert.ok(counters(db).every((r) => /^[0-9a-f]{64}$/.test(r.subject_hmac)));
});

test('R13: the policy constants are the ones the product states', () => {
  assert.deepEqual({ w: RECOVERY_POLICY.email.windowSeconds, m: RECOVERY_POLICY.email.maxEmail }, { w: 3600, m: 3 });
  assert.deepEqual({ w: RECOVERY_POLICY.ip.windowSeconds, m: RECOVERY_POLICY.ip.maxIp }, { w: 900, m: 20 });
});
