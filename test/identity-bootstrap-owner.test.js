// Premier propriétaire (amorçage) : commande opérateur, marchand fixé par la configuration serveur, aucune route HTTP.
// Compte Auth vérifié AVANT toute écriture (adresse confirmée, non bloqué, fournisseur joignable). Données synthétiques uniquement ;
// base en mémoire fidèle à la fonction SQL identity_member_bootstrap_owner ; fournisseur Auth simulé (aucun réseau).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createIdentityDb } from './fixtures/identity-db.js';
import { parseBootstrapArgs, merchantFromEnv, runBootstrapOwner, createAccountReader, BootstrapError } from '../src/identity/bootstrap-owner.js';
import { createEventLog } from '../src/identity/events.js';

const A = '0000000a-0000-4000-8000-00000000000a';
const B = '0000000b-0000-4000-8000-00000000000b';
const OWNER = '00000001-1111-4111-8111-000000000001';
const OTHER = '00000002-1111-4111-8111-000000000002';
const UNCONFIRMED = '00000003-1111-4111-8111-000000000003';
const BANNED = '00000004-1111-4111-8111-000000000004';
const UNKNOWN = '00000009-1111-4111-8111-000000000009';
const T0 = new Date('2026-11-27T08:00:00.000Z');
const env = { NORDLA_MERCHANT_ID: A };

// Simulated provider answers (the real endpoint shape: email_confirmed_at, banned_until)
const ACCOUNTS = {
  [OWNER]: { emailConfirmed: true, banned: false },
  [OTHER]: { emailConfirmed: true, banned: false },
  [UNCONFIRMED]: { emailConfirmed: false, banned: false },
  [BANNED]: { emailConfirmed: true, banned: true },
};
const accountOf = async (id) => (ACCOUNTS[id] ? ACCOUNTS[id] : null);

function world() {
  const db = createIdentityDb({ merchants: [A, B], users: [OWNER, OTHER, UNCONFIRMED, BANNED] });
  return { db, members: () => db.table('merchant_members'), events: () => db.table('identity_events') };
}
const run = (w, argv, extra = {}) => runBootstrapOwner({ argv, env, supabase: w.db.supabase, accountOf, now: () => T0, ...extra });

test('B1: only "--user-id <uuid>" is accepted; --merchant and any other argument are refused', () => {
  assert.deepEqual(parseBootstrapArgs(['--user-id', OWNER]), { userId: OWNER });
  for (const argv of [[], ['--merchant', A], ['--user-id'], ['--user-id', OWNER, '--merchant', B], ['--user-id', 'pas-un-uuid'], ['--user-id', OWNER, 'extra']]) {
    assert.throws(() => parseBootstrapArgs(argv), BootstrapError, `refused: ${JSON.stringify(argv)}`);
  }
});

test('B2: the merchant comes from NORDLA_MERCHANT_ID only; missing or invalid = refused', () => {
  assert.equal(merchantFromEnv(env), A);
  assert.throws(() => merchantFromEnv({}), (e) => e.code === 'MERCHANT_NOT_CONFIGURED');
  assert.throws(() => merchantFromEnv({ NORDLA_MERCHANT_ID: 'HABB' }), (e) => e.code === 'MERCHANT_NOT_CONFIGURED');
});

test('B3: first call = BOOTSTRAPPED as OWNER of the configured merchant; second call = ALREADY_INITIALIZED, no second owner', async () => {
  const w = world();
  assert.deepEqual(await run(w, ['--user-id', OWNER]), { ok: true, code: 'BOOTSTRAPPED' });
  assert.equal(w.members().length, 1);
  assert.equal(w.members()[0].merchant_id, A);
  assert.equal(w.members()[0].role, 'OWNER');
  assert.deepEqual(await run(w, ['--user-id', OTHER]), { ok: false, code: 'ALREADY_INITIALIZED' });
  assert.equal(w.members().length, 1, 'no second member written');
});

test('B4: a user unknown to Supabase Auth is refused; nothing is written', async () => {
  const w = world();
  assert.deepEqual(await run(w, ['--user-id', UNKNOWN]), { ok: false, code: 'USER_UNKNOWN' });
  assert.equal(w.members().length, 0);
});

test('B5: a merchant unknown to the database is refused', async () => {
  const w = world();
  const out = await run(w, ['--user-id', OWNER], { env: { NORDLA_MERCHANT_ID: '0000000c-0000-4000-8000-00000000000c' } });
  assert.deepEqual(out, { ok: false, code: 'MERCHANT_UNKNOWN' });
  assert.equal(w.members().length, 0);
});

test('B6: a refusal by the database is journalled (ALREADY_INITIALIZED)', async () => {
  const w = world();
  await run(w, ['--user-id', OWNER]);
  await run(w, ['--user-id', OTHER]);
  const denied = w.events().filter((e) => e.event_type === 'MEMBER_ACTION_DENIED' && JSON.stringify(e).includes('ALREADY_INITIALIZED'));
  assert.ok(denied.length >= 1, 'refusal journalled');
});

test('B8: an UNCONFIRMED e-mail address is refused, nothing is written, and the refusal is journalled (code only)', async () => {
  const w = world();
  const journal = createEventLog({ supabase: w.db.supabase, now: () => T0 });
  const out = await run(w, ['--user-id', UNCONFIRMED], { events: journal });
  assert.deepEqual(out, { ok: false, code: 'EMAIL_NOT_CONFIRMED' });
  assert.equal(w.members().length, 0, 'no membership written');
  const denied = w.events().filter((e) => e.event_type === 'MEMBER_ACTION_DENIED' && JSON.stringify(e).includes('EMAIL_NOT_CONFIRMED'));
  assert.equal(denied.length, 1, 'refusal journalled once');
  assert.equal(denied[0].outcome, 'DENIED');
  assert.ok(!JSON.stringify(denied[0]).includes('@'), 'no address in the journal');
});

test('B9: a banned account is refused without any write', async () => {
  const w = world();
  assert.deepEqual(await run(w, ['--user-id', BANNED]), { ok: false, code: 'ACCOUNT_BLOCKED' });
  assert.equal(w.members().length, 0);
});

test('B10: Auth provider unavailable = closed refusal (AUTH_UNAVAILABLE), nothing is written', async () => {
  const w = world();
  const down = async () => { throw Object.assign(new Error('down'), { code: 'AUTH_UNAVAILABLE' }); };
  assert.deepEqual(await run(w, ['--user-id', OWNER], { accountOf: down }), { ok: false, code: 'AUTH_UNAVAILABLE' });
  assert.equal(w.members().length, 0);
});

test('B11: without the account check the command refuses to write at all', async () => {
  const w = world();
  await assert.rejects(runBootstrapOwner({ argv: ['--user-id', OWNER], env, supabase: w.db.supabase, now: () => T0 }), (e) => e.code === 'ACCOUNT_CHECK_REQUIRED');
  assert.equal(w.members().length, 0);
});

test('B12: the account reader calls only the admin endpoint with the service key, and returns two facts only', async () => {
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push({ url: String(url), headers: init.headers });
    const u = String(url);
    if (u.endsWith(`/admin/users/${OWNER}`)) return new Response(JSON.stringify({ id: OWNER, email: 'x@example.invalid', email_confirmed_at: '2026-11-01T00:00:00Z', banned_until: null, factors: [] }), { status: 200 });
    if (u.endsWith(`/admin/users/${UNCONFIRMED}`)) return new Response(JSON.stringify({ id: UNCONFIRMED, email_confirmed_at: null }), { status: 200 });
    if (u.endsWith(`/admin/users/${BANNED}`)) return new Response(JSON.stringify({ id: BANNED, email_confirmed_at: '2026-11-01T00:00:00Z', banned_until: '2099-01-01T00:00:00Z' }), { status: 200 });
    if (u.endsWith(`/admin/users/${UNKNOWN}`)) return new Response('{}', { status: 404 });
    return new Response('{}', { status: 500 });
  };
  const read = createAccountReader({ url: 'https://example-project.invalid', serviceRoleKey: 'service-key-test-only-0123456789abcdef', fetchImpl });
  const ok = await read(OWNER);
  assert.deepEqual(ok, { emailConfirmed: true, banned: false });
  assert.deepEqual(Object.keys(ok).sort(), ['banned', 'emailConfirmed'], 'no e-mail and no factor returned');
  assert.equal((await read(UNCONFIRMED)).emailConfirmed, false);
  assert.equal((await read(BANNED)).banned, true);
  assert.equal(await read(UNKNOWN), null);
  await assert.rejects(read('00000005-1111-4111-8111-000000000005'), (e) => e.code === 'AUTH_UNAVAILABLE');
  assert.equal(calls[0].headers.apikey, 'service-key-test-only-0123456789abcdef');
  assert.ok(calls.every((c) => c.url.startsWith('https://example-project.invalid/auth/v1/admin/users/')));
});

test('B13: the module contains no HTTP route, no scheduler and no synchronisation', () => {
  const src = readFileSync(new URL('../src/identity/bootstrap-owner.js', import.meta.url), 'utf8');
  for (const forbidden of ['node:http', 'node:https', 'express', 'setInterval', 'schedule', 'sync/', 'listen(']) {
    assert.ok(!src.includes(forbidden), `forbidden in bootstrap-owner.js: ${forbidden}`);
  }
});
