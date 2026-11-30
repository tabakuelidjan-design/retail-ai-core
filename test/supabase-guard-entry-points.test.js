// Project guard on the entry points that reach client data: refusal BEFORE any database access, and the same code path for
// correct configurations. Synthetic values only (fake references, unsigned JWT-shaped keys). No network, no real database.
// Opaque keys (sb_secret_ / sb_publishable_) cannot be checked by shape: that limit is asserted explicitly below.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createRuntime } from '../src/finance/runtime.js';
import { startSourcingServer } from '../src/sourcing/server/index.js';
import { assertSupabaseProject, ProjectGuardError } from '../src/supabase/project-guard.js';

const REF = 'abcdefghijklmnopqrst';
const OTHER = 'zyxwvutsrqponmlkjihg';
const MERCHANT = '0000000a-0000-4000-8000-00000000000a';
const jwt = (ref, role = 'service_role') => `${Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url')}.${Buffer.from(JSON.stringify({ iss: 'supabase', ref, role })).toString('base64url')}.signature-test-only`;

/** A database stand-in that records every use. Any use is a test failure when the guard should have refused first. */
function recordingDb() {
  const calls = [];
  const trap = (name) => async () => { calls.push(name); throw new Error(`database touched: ${name}`); };
  return { calls, select: trap('select'), insert: trap('insert'), update: trap('update'), rpc: trap('rpc'), delete: trap('delete'), upsert: trap('upsert'), from: trap('from') };
}
const railwayHosted = { RAILWAY_ENVIRONMENT_NAME: 'staging' };
const correct = (over = {}) => ({ NORDLA_SUPABASE_PROJECT_REF: REF, SUPABASE_URL: `https://${REF}.supabase.co`, SUPABASE_SERVICE_ROLE_KEY: jwt(REF), SUPABASE_ANON_KEY: jwt(REF, 'anon'), NORDLA_MERCHANT_ID: MERCHANT, ...over });
const codeOf = async (p) => { try { await p; return 'NO_ERROR'; } catch (e) { return e.code ?? `OTHER:${e.message}`; } };

// ---- configuration accepted
test('E1: correct configuration passes the guard (hosted and local)', () => {
  assert.equal(assertSupabaseProject({ ...correct(), ...railwayHosted }, { hosted: true }), REF);
  assert.equal(assertSupabaseProject({ ...correct() }, { hosted: false }), REF);
});

// ---- entry points: refusal before any database access
const finHosted = (over = {}) => ({ FINANCE_HOSTED: '1', PORT: '4999', FINANCE_ALLOWED_HOSTS: 'finance.example.invalid', FINANCE_DASHBOARD_TOKEN: 'a'.repeat(32), FINANCE_PROXY_SECRET: 'p'.repeat(32), NORDLA_MERCHANT_ID: MERCHANT, RAILWAY_ENVIRONMENT_NAME: 'staging', ...over });

test('E2: Finance runtime refuses without the pin, before any database access', async () => {
  const db = recordingDb();
  const env = finHosted({ SUPABASE_URL: `https://${REF}.supabase.co`, SUPABASE_SERVICE_ROLE_KEY: jwt(REF) });
  assert.equal(await codeOf(createRuntime({ env, supabase: db })), 'SUPABASE_PROJECT_REF_REQUIRED');
  assert.equal(db.calls.length, 0);
});

test('E3: Finance runtime refuses a URL of another project, before any database access', async () => {
  const db = recordingDb();
  const env = finHosted({ ...correct({ SUPABASE_URL: `https://${OTHER}.supabase.co` }) });
  assert.equal(await codeOf(createRuntime({ env, supabase: db })), 'HOSTED_SUPABASE_PROJECT_MISMATCH');
  assert.equal(db.calls.length, 0);
});

test('E4: Finance runtime refuses a service key of another project, before any database access', async () => {
  const db = recordingDb();
  const env = finHosted({ ...correct({ SUPABASE_SERVICE_ROLE_KEY: jwt(OTHER) }) });
  assert.equal(await codeOf(createRuntime({ env, supabase: db })), 'HOSTED_SUPABASE_KEY_MISMATCH');
  assert.equal(db.calls.length, 0);
});

test('E7: Sourcing hosted ON RAILWAY refuses to start without the pin, before any database access', async () => {
  const db = recordingDb();
  const env = { RAILWAY_ENVIRONMENT: 'production', SOURCING_HOSTED: '1', SOURCING_PUBLIC_ORIGIN: 'https://sourcing.example.invalid', NORDLA_MERCHANT_ID: MERCHANT, SUPABASE_URL: `https://${REF}.supabase.co`, SUPABASE_SERVICE_ROLE_KEY: jwt(REF), SUPABASE_ANON_KEY: jwt(REF, 'anon'), NORDLA_IDENTITY_RATE_LIMIT_KEY: 'r'.repeat(40), NORDLA_CSRF_KEY: 'k'.repeat(40), SOURCING_MERCHANT_ID: MERCHANT, ...railwayHosted };
  assert.equal(await codeOf(startSourcingServer({ env, log: () => {}, services: { db } })), 'SUPABASE_PROJECT_REF_REQUIRED');
  assert.equal(db.calls.length, 0);
});

// ---- local runs are untouched
test('E8: a local Finance run with no pin keeps working without the guard blocking it', async () => {
  const db = recordingDb();
  // no pin, not hosted: the guard does nothing; the stub then refuses the first query (that is the only database use)
  const env = { NORDLA_MERCHANT_ID: MERCHANT };
  const out = await codeOf(createRuntime({ env, supabase: db }));
  assert.notEqual(out, 'SUPABASE_PROJECT_REF_REQUIRED');
  assert.notEqual(out, 'HOSTED_SUPABASE_PROJECT_MISMATCH');
});

// ---- limit: opaque keys
test('E9: opaque keys are NOT checked by shape (documented limit, asserted so it cannot be forgotten)', () => {
  assert.equal(assertSupabaseProject({ NORDLA_SUPABASE_PROJECT_REF: REF, SUPABASE_URL: `https://${REF}.supabase.co`, SUPABASE_SERVICE_ROLE_KEY: 'sb_secret_opaque_value_not_a_jwt_0123456789', ...railwayHosted }, { hosted: true }), REF, 'an opaque key passes the shape check; the network check in Sourcing covers it');
});

test('E10: the guard error is the project-guard error type (callers can tell it apart)', () => {
  try { assertSupabaseProject({ ...railwayHosted }, { hosted: true }); assert.fail('expected a refusal'); } catch (e) { assert.ok(e instanceof ProjectGuardError); }
});

// ---- static: the entry points that run as scripts call the guard before creating a client
test('E11: scripts that create a client call the guard first (static check of the source order)', async () => {
  const growth = await readFile(new URL('../src/growth/server/serve.js', import.meta.url), 'utf8');
  assert.ok(growth.indexOf('assertSupabaseProject(process.env)') > 0 && growth.indexOf('assertSupabaseProject(process.env)') < growth.indexOf('await buildGrowthSources(') /* the release builds the Supabase client inside buildGrowthSources (sources.js) */, 'Growth: guard before the client');
  const cli = await readFile(new URL('../src/finance/cli.js', import.meta.url), 'utf8');
  assert.ok(cli.indexOf('assertSupabaseProject(process.env)') < cli.indexOf('createSupabaseClient(loadSupabaseConfigFromEnv())'), 'Finance CLI: guard before the client');
  const boot = await readFile(new URL('../src/identity/bootstrap-owner.js', import.meta.url), 'utf8');
  assert.ok(boot.indexOf('assertSupabaseProject(process.env)') < boot.indexOf('createSupabaseClient(cfg)'), 'bootstrap-owner: guard before the client');
});
