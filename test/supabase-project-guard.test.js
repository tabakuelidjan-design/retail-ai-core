// Supabase project guard (Core sync, Finance, Analytics): fail-closed in hosted mode, compatible with local runs.
// Synthetic values only: fake project references and unsigned JWT-shaped keys whose payload names a project. No network, no database.
import test from 'node:test';
import assert from 'node:assert/strict';
import { assertSupabaseProject, ProjectGuardError } from '../src/supabase/project-guard.js';
import { startFinanceServer } from '../src/finance/server/index.js';
import { startAnalyticsServer } from '../src/analytics-premium/server/serve.js';
import { runSync } from '../src/sync/index.js';

const REF = 'abcdefghijklmnopqrst';   // the pinned project (synthetic)
const OTHER = 'zyxwvutsrqponmlkjihg'; // another project (synthetic)
const MERCHANT = '0000000a-0000-4000-8000-00000000000a';
const jwt = (ref, role = 'service_role') => `${Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url')}.${Buffer.from(JSON.stringify({ iss: 'supabase', ref, role })).toString('base64url')}.signature-test-only`;
const good = (over = {}) => ({
  NORDLA_SUPABASE_PROJECT_REF: REF, SUPABASE_URL: `https://${REF}.supabase.co`,
  SUPABASE_SERVICE_ROLE_KEY: jwt(REF), SUPABASE_ANON_KEY: jwt(REF, 'anon'), NORDLA_MERCHANT_ID: MERCHANT, ...over,
});
const hostedFlags = { RAILWAY_ENVIRONMENT_NAME: 'staging' };
const codeOf = (fn) => { try { fn(); return 'NO_ERROR'; } catch (e) { return e instanceof ProjectGuardError ? e.code : `OTHER:${e.message}`; } };

// ---- the guard itself
test('G1: correct configuration in hosted mode returns the pinned reference', () => {
  assert.equal(assertSupabaseProject({ ...good(), ...hostedFlags }, { hosted: true }), REF);
});

test('G2: hosted mode without NORDLA_SUPABASE_PROJECT_REF is refused (fail-closed)', () => {
  const env = good({ NORDLA_SUPABASE_PROJECT_REF: undefined });
  assert.equal(codeOf(() => assertSupabaseProject({ ...env, ...hostedFlags }, { hosted: true })), 'SUPABASE_PROJECT_REF_REQUIRED');
  assert.equal(codeOf(() => assertSupabaseProject({ ...env, RAILWAY_ENVIRONMENT_NAME: 'staging' })), 'SUPABASE_PROJECT_REF_REQUIRED', 'Railway markers count as hosted');
});

test('G3: SUPABASE_URL pointing to another project is refused', () => {
  assert.equal(codeOf(() => assertSupabaseProject(good({ SUPABASE_URL: `https://${OTHER}.supabase.co` }), { hosted: true })), 'HOSTED_SUPABASE_PROJECT_MISMATCH');
  assert.equal(codeOf(() => assertSupabaseProject(good({ SUPABASE_URL: `http://${REF}.supabase.co` }), { hosted: true })), 'HOSTED_SUPABASE_PROJECT_MISMATCH', 'plain http is refused too');
  assert.equal(codeOf(() => assertSupabaseProject(good({ SUPABASE_URL: `https://${REF}.supabase.co.evil.example` }), { hosted: true })), 'HOSTED_SUPABASE_PROJECT_MISMATCH', 'a look-alike host is refused');
});

test('G4: a service or anon key that belongs to another project is refused', () => {
  assert.equal(codeOf(() => assertSupabaseProject(good({ SUPABASE_SERVICE_ROLE_KEY: jwt(OTHER) }), { hosted: true })), 'HOSTED_SUPABASE_KEY_MISMATCH');
  assert.equal(codeOf(() => assertSupabaseProject(good({ SUPABASE_ANON_KEY: jwt(OTHER, 'anon') }), { hosted: true })), 'HOSTED_SUPABASE_KEY_MISMATCH');
});

test('G5: a malformed reference is refused', () => {
  assert.equal(codeOf(() => assertSupabaseProject(good({ NORDLA_SUPABASE_PROJECT_REF: 'PAS-UN-REF' }), { hosted: true })), 'HOSTED_SUPABASE_PROJECT_INVALID');
});

test('G6: local, non-hosted runs keep working without a pin (nothing is checked)', () => {
  assert.equal(assertSupabaseProject({ SUPABASE_URL: 'http://127.0.0.1:54321' }, { hosted: false }), null);
  assert.equal(assertSupabaseProject({}, {}), null);
});

test('G7: a pin set locally is still checked (a local run cannot silently use another project)', () => {
  assert.equal(codeOf(() => assertSupabaseProject(good({ SUPABASE_URL: `https://${OTHER}.supabase.co` }), { hosted: false })), 'HOSTED_SUPABASE_PROJECT_MISMATCH');
});

// ---- startup: the guard runs BEFORE any database access
function recordingStub() {
  const calls = [];
  const trap = (name) => async () => { calls.push(name); throw new Error(`database touched: ${name}`); };
  return { calls, select: trap('select'), insert: trap('insert'), update: trap('update'), rpc: trap('rpc'), delete: trap('delete'), upsert: trap('upsert') };
}
const financeHosted = (over = {}) => ({ FINANCE_HOSTED: '1', PORT: '4999', FINANCE_ALLOWED_HOSTS: 'finance.example.invalid', FINANCE_DASHBOARD_TOKEN: 'a'.repeat(32), RAILWAY_ENVIRONMENT_NAME: 'staging', NORDLA_MERCHANT_ID: MERCHANT, SUPABASE_URL: `https://${REF}.supabase.co`, SUPABASE_SERVICE_ROLE_KEY: jwt(REF), FINANCE_PROXY_SECRET: 'p'.repeat(32), ...over });
const analyticsHosted = (over = {}) => ({ ANALYTICS_HOSTED: '1', PORT: '4998', ANALYTICS_ALLOWED_HOSTS: 'analytics.example.invalid', ANALYTICS_ACCESS_TOKEN: 'b'.repeat(32), RAILWAY_ENVIRONMENT_NAME: 'staging', NORDLA_MERCHANT_ID: MERCHANT, SUPABASE_URL: `https://${REF}.supabase.co`, SUPABASE_SERVICE_ROLE_KEY: jwt(REF), ...over });

test('S1: Finance refuses to start in hosted mode without the pin, before any database access', async () => {
  const stub = recordingStub();
  await assert.rejects(startFinanceServer({ env: financeHosted(), runtimeDeps: { supabase: stub }, log: () => {} }), (e) => e.code === 'SUPABASE_PROJECT_REF_REQUIRED');
  assert.equal(stub.calls.length, 0, 'no database call');
});

test('S2: Finance refuses to start when SUPABASE_URL points to another project', async () => {
  const stub = recordingStub();
  const env = financeHosted({ NORDLA_SUPABASE_PROJECT_REF: REF, SUPABASE_URL: `https://${OTHER}.supabase.co` });
  await assert.rejects(startFinanceServer({ env, runtimeDeps: { supabase: stub }, log: () => {} }), (e) => e.code === 'HOSTED_SUPABASE_PROJECT_MISMATCH');
  assert.equal(stub.calls.length, 0);
});

test('S3: Analytics refuses to start in hosted mode without the pin, before any database access', async () => {
  const stub = recordingStub();
  await assert.rejects(startAnalyticsServer({ env: analyticsHosted(), supabase: stub, log: () => {} }), (e) => e.code === 'SUPABASE_PROJECT_REF_REQUIRED');
  assert.equal(stub.calls.length, 0);
});

test('S4: Analytics refuses a key of another project', async () => {
  const stub = recordingStub();
  const env = analyticsHosted({ NORDLA_SUPABASE_PROJECT_REF: REF, SUPABASE_SERVICE_ROLE_KEY: jwt(OTHER) });
  await assert.rejects(startAnalyticsServer({ env, supabase: stub, log: () => {} }), (e) => e.code === 'HOSTED_SUPABASE_KEY_MISMATCH');
  assert.equal(stub.calls.length, 0);
});

test('S5: the Core sync refuses to run in hosted mode without the pin, before any database access', async () => {
  const stub = recordingStub();
  const env = { RAILWAY_ENVIRONMENT_NAME: 'staging', NORDLA_MERCHANT_ID: MERCHANT, SUPABASE_URL: `https://${REF}.supabase.co`, SUPABASE_SERVICE_ROLE_KEY: jwt(REF) };
  await assert.rejects(runSync({ mode: 'catalog', env, supabase: stub, log: () => {}, logError: () => {} }), (e) => e.code === 'SUPABASE_PROJECT_REF_REQUIRED');
  assert.equal(stub.calls.length, 0);
});

test('S6: the Core sync with the right pin reaches the database (the guard lets a correct deployment through)', async () => {
  const stub = recordingStub();
  const env = { ...good(), RAILWAY_ENVIRONMENT_NAME: 'staging' };
  // the stub throws on first use: reaching it proves the guard passed; the run is refused by the stub, not by the guard
  const out = await runSync({ mode: 'catalog', env, supabase: stub, log: () => {}, logError: () => {} }).catch((e) => ({ thrown: e.message }));
  assert.ok(stub.calls.length >= 1 || (out && out.thrown && out.thrown.includes('database touched')), 'the database was reached after a correct guard');
});
