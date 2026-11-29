// Creator customer credits on a REAL PostgreSQL 17 with many simultaneous connections: hold / commit / release / refund / administrative grant, idempotency, tenant isolation,
// append-only audit, never-negative balances, no double charge, abandoned transactions. The merchants are generic and independent; nothing here depends on any particular one.
// Run: node --test test/pg/98-creator-credits.pg.test.js  (needs the bench database, see README).
import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { freshDatabase } from './lib/db.js';
import { createPgRestClient } from './lib/pgrest.js';
import { rng } from '../../src/creative-brain/contract.js';
import { createCreditLedger, CreditError } from '../../src/creative-jobs/credits.js';
import { createMemoryStore } from '../../src/creative-jobs/store.js';

const A = randomUUID(); const B = randomUUID(); const C = randomUUID();
const NOW = new Date('2026-11-03T10:00:00Z'); const iso = NOW.toISOString();

let db; let admin; const clients = [];
// a thin test-side wrapper over the SQL functions (the production adapter is a later step); one connection per call site
const creditsOn = async () => {
  const c = await createPgRestClient(db.name); clients.push(c);
  return {
    grant: (m, n, ref, actor = 'admin:test', reason = 'TEST') => c.rpc('creator_credit_grant', { p_merchant: m, p_amount: n, p_grant_ref: ref, p_actor: actor, p_reason: reason, p_now: iso }),
    hold: (m, j) => c.rpc('creator_credit_hold', { p_merchant: m, p_job_id: j, p_now: iso }),
    commit: (m, j) => c.rpc('creator_credit_commit', { p_merchant: m, p_job_id: j, p_now: iso }),
    release: (m, j, reason = 'TEST') => c.rpc('creator_credit_release', { p_merchant: m, p_job_id: j, p_reason: reason, p_now: iso }),
    refund: (m, j, reason = 'TEST') => c.rpc('creator_credit_refund', { p_merchant: m, p_job_id: j, p_reason: reason, p_now: iso }),
    summary: (m) => c.rpc('creator_credit_summary', { p_merchant: m }),
    state: (m, j) => c.rpc('creator_credit_state', { p_merchant: m, p_job_id: j }),
  };
};
const pool = (n) => Promise.all(Array.from({ length: n }, creditsOn));
const status = (o) => o.status;

// the invariants that must hold for EVERY merchant after ANY sequence of operations
async function assertInvariants(merchants, label = '') {
  for (const m of merchants) {
    const acc = (await admin.query('select balance, held from creator_credit_accounts where merchant_id = $1', [m])).rows[0] ?? { balance: 0, held: 0 };
    const ev = (await admin.query('select coalesce(sum(delta_balance),0)::int b, coalesce(sum(delta_held),0)::int h from creator_credit_events where merchant_id = $1', [m])).rows[0];
    const held = (await admin.query(`select count(*)::int n from creator_credit_holds where merchant_id = $1 and state = 'HELD'`, [m])).rows[0].n;
    assert.equal(acc.balance, ev.b, `${label} balance == sum(events)`); assert.equal(acc.held, ev.h, `${label} held == sum(events)`); assert.equal(acc.held, held, `${label} held == number of HELD holds`);
    assert.ok(acc.balance >= 0 && acc.held >= 0 && acc.held <= acc.balance, `${label} 0 <= held <= balance`);
    const dup = (await admin.query(`select job_id from creator_credit_events where merchant_id = $1 and event = 'COMMIT' group by job_id having count(*) > 1`, [m])).rows;
    assert.deepEqual(dup, [], `${label} a job is never charged twice`);
    const bad = (await admin.query(`select h.job_id, h.state, (select count(*) from creator_credit_events e where e.merchant_id = h.merchant_id and e.job_id = h.job_id and e.event = 'COMMIT')::int c,
      (select count(*) from creator_credit_events e where e.merchant_id = h.merchant_id and e.job_id = h.job_id and e.event = 'REFUND')::int r from creator_credit_holds h where h.merchant_id = $1`, [m])).rows
      .filter((h) => (h.state === 'COMMITTED' && !(h.c === 1 && h.r === 0)) || (h.state === 'REFUNDED' && !(h.c === 1 && h.r === 1)) || (['HELD', 'RELEASED'].includes(h.state) && h.c !== h.r));
    assert.deepEqual(bad, [], `${label} every hold state is explained by its events`);
  }
}

test.before(async () => {
  db = await freshDatabase();
  admin = await db.open();
  await admin.query(`insert into merchants (id, name, source_system, source_id) values ($1,'Merchant A','shopify','gid://credits-A'), ($2,'Merchant B','shopify','gid://credits-B'), ($3,'Merchant C','shopify','gid://credits-C')`, [A, B, C]);
});
test.after(async () => { for (const c of clients) await c.close(); await admin?.end(); await db?.drop(); });

test('the migration is generic: it names no merchant, brand or product, and every table is keyed by a merchant foreign key', async () => {
  const sql = readFileSync(fileURLToPath(new URL('../../supabase/migrations/20261103100000_creator_credits.sql', import.meta.url)), 'utf8');
  assert.doesNotMatch(sql, /habb|batterie|power ?bank|namur/i, 'no merchant-specific content in shared infrastructure');
  for (const t of ['creator_credit_accounts', 'creator_credit_holds', 'creator_credit_events']) {
    const fk = (await admin.query(`select count(*)::int n from information_schema.table_constraints tc join information_schema.key_column_usage k using (constraint_name, table_schema)
      where tc.table_name = $1 and tc.constraint_type = 'FOREIGN KEY' and k.column_name = 'merchant_id'`, [t])).rows[0].n;
    assert.ok(fk >= 1, `${t}: merchant_id references merchants`);
  }
});

test('access: RLS on, the service role may only SELECT tables and call the functions; anon / authenticated can do nothing; lock and trigger helpers are not callable', async () => {
  const TABLES = ['creator_credit_accounts', 'creator_credit_holds', 'creator_credit_events'];
  for (const t of TABLES) {
    const grants = (await admin.query(`select grantee, privilege_type from information_schema.role_table_grants where table_name = $1 and grantee in ('service_role','anon','authenticated') order by 1, 2`, [t])).rows;
    assert.deepEqual(grants, [{ grantee: 'service_role', privilege_type: 'SELECT' }], `${t}: only SELECT for service_role`);
    assert.equal((await admin.query('select relrowsecurity from pg_class where oid = $1::regclass', [t])).rows[0].relrowsecurity, true, `${t}: RLS enabled`);
  }
  const exec = (await admin.query(`select p.proname, r.rolname from pg_proc p cross join (values ('anon'),('authenticated'),('service_role')) v(rolname) join pg_roles r on r.rolname = v.rolname
    where p.proname like 'creator\\_credit\\_%' and p.pronamespace = 'public'::regnamespace and has_function_privilege(r.oid, p.oid, 'EXECUTE')`)).rows;
  assert.deepEqual(exec.filter((x) => x.rolname !== 'service_role'), [], 'anon / authenticated execute nothing');
  assert.deepEqual([...new Set(exec.map((x) => x.proname))].sort(), ['creator_credit_commit', 'creator_credit_grant', 'creator_credit_hold', 'creator_credit_refund', 'creator_credit_release', 'creator_credit_state', 'creator_credit_summary']);
  const secdef = (await admin.query(`select count(*)::int n from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname like 'creator\\_credit\\_%' and p.proname not in ('creator_credit_lock','creator_credit_append_only','creator_credit_accounts_guard','creator_credit_holds_guard') and p.prosecdef`)).rows[0].n;
  assert.equal(secdef, 7, 'all seven public operations are SECURITY DEFINER');
});

test('database guards hold even for a superuser writing directly: no negative balance, no held > balance, no illegal transition, no delete, audit append-only, only the ADMIN_INTERNAL grant source', async () => {
  const L = await creditsOn();
  assert.equal((await L.grant(C, 2, 'guard-seed')).status, 'GRANTED'); assert.equal((await L.hold(C, 'guard-job')).status, 'HELD');
  await assert.rejects(() => admin.query('update creator_credit_accounts set balance = -1 where merchant_id = $1', [C]), /check constraint/);
  await assert.rejects(() => admin.query('update creator_credit_accounts set held = 3 where merchant_id = $1', [C]), /check constraint/);
  await assert.rejects(() => admin.query('delete from creator_credit_accounts where merchant_id = $1', [C]), /never deleted/);
  await assert.rejects(() => admin.query(`update creator_credit_accounts set merchant_id = $1 where merchant_id = $2`, [A, C]), /immutable/);
  await assert.rejects(() => admin.query(`update creator_credit_holds set state = 'REFUNDED', settled_at = now(), refunded_at = now() where merchant_id = $1 and job_id = 'guard-job'`, [C]), /illegal transition/);
  await assert.rejects(() => admin.query(`update creator_credit_holds set job_id = 'other' where merchant_id = $1`, [C]), /immutable/);
  await assert.rejects(() => admin.query('delete from creator_credit_holds where merchant_id = $1', [C]), /never deleted/);
  await assert.rejects(() => admin.query(`update creator_credit_events set reason = 'x' where merchant_id = $1`, [C]), /append-only/);
  await assert.rejects(() => admin.query('delete from creator_credit_events where merchant_id = $1', [C]), /append-only/);
  await assert.rejects(() => admin.query('truncate creator_credit_events'), /append-only/);
  await assert.rejects(() => admin.query('truncate creator_credit_holds'), /append-only/);
  await assert.rejects(() => admin.query('truncate creator_credit_accounts'), /append-only/);
  await assert.rejects(() => admin.query(`insert into creator_credit_events (merchant_id, event, delta_balance, delta_held, grant_ref, grant_source, actor, at) values ($1,'GRANT',5,0,'x1','STRIPE','a',now())`, [C]), /check constraint/);
  await assert.rejects(() => admin.query(`insert into creator_credit_events (merchant_id, event, delta_balance, delta_held, at) values ($1,'GRANT',5,0,now())`, [C]), /check constraint/, 'a grant without reference, source and actor is refused');
  await assert.rejects(() => admin.query(`insert into creator_credit_events (merchant_id, job_id, event, delta_balance, delta_held, at) values ($1,'j','COMMIT',-2,-1,now())`, [C]), /check constraint/, 'an event cannot carry a different effect than its kind');
  await assertInvariants([C], 'guards');
});

test('CONTRACT PARITY: the SQL functions answer exactly like the in-memory ledger the job layer already uses, step by step', async () => {
  const sql = await creditsOn(); const mem = createCreditLedger({ store: createMemoryStore(), now: () => NOW });
  const T = 'tenant-parity'; const M = B;
  await mem.grant(T, 2); assert.equal((await sql.grant(M, 2, 'parity-1')).status, 'GRANTED');
  const same = async (label, fm, fs) => {
    let a; let b;
    try { a = { ok: await fm() }; } catch (e) { a = { err: e instanceof CreditError ? e.code : e.message }; }
    const r = await fs(); b = r.status === 'REFUSED' ? { err: r.reason } : { ok: r.status };
    const map = { ALREADY_HELD: 'ALREADY_HELD', HELD: 'HELD', COMMITTED: 'COMMITTED', ALREADY_COMMITTED: 'ALREADY_COMMITTED', RELEASED: 'RELEASED', ALREADY_RELEASED: 'ALREADY_RELEASED', NOTHING_TO_RELEASE: 'NOTHING_TO_RELEASE', REFUNDED: 'REFUNDED', ALREADY_REFUNDED: 'ALREADY_REFUNDED' };
    if (b.ok) b.ok = map[b.ok];
    assert.deepEqual(b, a, label);
  };
  await same('hold j1', () => mem.hold(T, 'j1'), () => sql.hold(M, 'j1'));
  await same('hold j1 again', () => mem.hold(T, 'j1'), () => sql.hold(M, 'j1'));
  await same('hold j2', () => mem.hold(T, 'j2'), () => sql.hold(M, 'j2'));
  await same('hold j3 (no credit left)', () => mem.hold(T, 'j3'), () => sql.hold(M, 'j3'));
  await same('commit j1', () => mem.commit(T, 'j1'), () => sql.commit(M, 'j1'));
  await same('commit j1 again', () => mem.commit(T, 'j1'), () => sql.commit(M, 'j1'));
  await same('release a committed credit is refused', () => mem.release(T, 'j1'), () => sql.release(M, 'j1'));
  await same('release j2', () => mem.release(T, 'j2'), () => sql.release(M, 'j2'));
  await same('release j2 again', () => mem.release(T, 'j2'), () => sql.release(M, 'j2'));
  await same('commit a released hold', () => mem.commit(T, 'j2'), () => sql.commit(M, 'j2'));
  await same('commit with no hold', () => mem.commit(T, 'nope'), () => sql.commit(M, 'nope'));
  await same('release with no hold', () => mem.release(T, 'nope'), () => sql.release(M, 'nope'));
  await same('re-hold a released job (customer retry)', () => mem.hold(T, 'j2'), () => sql.hold(M, 'j2'));
  await same('hold a committed job is refused', () => mem.hold(T, 'j1'), () => sql.hold(M, 'j1'));
  await same('refund a held (not committed) job is refused', () => mem.refund(T, 'j2'), () => sql.refund(M, 'j2'));
  await same('refund j1', () => mem.refund(T, 'j1'), () => sql.refund(M, 'j1'));
  await same('refund j1 again', () => mem.refund(T, 'j1'), () => sql.refund(M, 'j1'));
  await same('hold a refunded job is refused', () => mem.hold(T, 'j1'), () => sql.hold(M, 'j1'));
  assert.deepEqual(await sql.summary(M), await mem.summary(T), 'same final balance / held / available');
  assert.equal(await sql.state(M, 'j1'), await mem.state(T, 'j1')); assert.equal(await sql.state(M, 'j2'), await mem.state(T, 'j2')); assert.equal(await sql.state(M, 'nope'), null);
  await assertInvariants([M], 'parity');
});

test('grants are administrative, auditable and idempotent: the same reference never credits twice; another amount under it is refused; bad input is refused', async () => {
  const L = await creditsOn();
  assert.equal((await L.grant(A, 0, 'g0')).reason, 'AMOUNT_INVALID'); assert.equal((await L.grant(A, -3, 'g0')).reason, 'AMOUNT_INVALID'); assert.equal((await L.grant(A, 100001, 'g0')).reason, 'AMOUNT_INVALID');
  await assert.rejects(() => L.grant(A, 1.5, 'g0'), /invalid input syntax for type integer/, 'a fractional amount never becomes a credit');
  assert.equal((await L.grant(A, 5, '')).reason, 'GRANT_REF_INVALID'); assert.equal((await L.grant(A, 5, 'bad ref!')).reason, 'GRANT_REF_INVALID');
  assert.equal((await L.grant(A, 5, 'g1', '')).reason, 'ACTOR_REQUIRED');
  assert.equal((await L.grant(randomUUID(), 5, 'g1')).reason, 'UNKNOWN_MERCHANT');
  assert.equal((await L.grant(A, 5, 'g1', 'admin:alice', 'initial test credits')).status, 'GRANTED');
  assert.equal((await L.grant(A, 5, 'g1')).status, 'DUPLICATE'); assert.equal((await L.grant(A, 6, 'g1')).reason, 'GRANT_REF_REUSED_WITH_OTHER_AMOUNT');
  assert.deepEqual(await L.summary(A), { balance: 5, held: 0, available: 5 });
  const ev = (await admin.query(`select actor, reason, grant_source, delta_balance from creator_credit_events where merchant_id = $1 and event = 'GRANT'`, [A])).rows;
  assert.deepEqual(ev, [{ actor: 'admin:alice', reason: 'initial test credits', grant_source: 'ADMIN_INTERNAL', delta_balance: 5 }], 'who granted what, and why');
  assert.deepEqual(await L.summary(randomUUID()), { balance: 0, held: 0, available: 0 }, 'an unknown merchant has nothing');
  await assertInvariants([A], 'grants');
});

test('CONCURRENCY: 40 simultaneous holds on 20 connections against 10 credits: exactly 10 succeed, the other 30 are INSUFFICIENT_CREDIT, never more, never negative', async () => {
  const L = await pool(20);
  await L[0].grant(B, 10 - (await L[0].summary(B)).available, 'conc-fill'); // top the merchant up to exactly 10 available
  const before = await L[0].summary(B); assert.equal(before.available, 10);
  const out = await Promise.all(Array.from({ length: 40 }, (_, i) => L[i % 20].hold(B, `conc-${i}`)));
  assert.equal(out.filter((o) => o.status === 'HELD').length, 10, JSON.stringify(out.map(status)));
  assert.ok(out.filter((o) => o.status === 'REFUSED').every((o) => o.reason === 'INSUFFICIENT_CREDIT')); assert.equal(out.filter((o) => o.status === 'REFUSED').length, 30);
  assert.deepEqual(await L[0].summary(B), { balance: before.balance, held: before.held + 10, available: 0 });
  await assertInvariants([B], 'holds');
});

test('IDEMPOTENCY: 50 concurrent holds of the SAME job on 25 connections are one hold; 30 concurrent commits of it charge exactly once', async () => {
  const L = await pool(25);
  await L[0].grant(A, 3, 'idem-fill'); const before = await L[0].summary(A);
  const holds = await Promise.all(Array.from({ length: 50 }, (_, i) => L[i % 25].hold(A, 'idem-job')));
  assert.equal(holds.filter((o) => o.status === 'HELD').length, 1); assert.equal(holds.filter((o) => o.status === 'ALREADY_HELD').length, 49);
  assert.equal((await L[0].summary(A)).held, before.held + 1);
  const commits = await Promise.all(Array.from({ length: 30 }, (_, i) => L[i % 25].commit(A, 'idem-job')));
  assert.equal(commits.filter((o) => o.status === 'COMMITTED').length, 1); assert.equal(commits.filter((o) => o.status === 'ALREADY_COMMITTED').length, 29);
  assert.deepEqual(await L[0].summary(A), { balance: before.balance - 1, held: before.held, available: before.available - 1 }, 'one credit consumed, once');
  const refunds = await Promise.all(Array.from({ length: 20 }, (_, i) => L[i % 25].refund(A, 'idem-job')));
  assert.equal(refunds.filter((o) => o.status === 'REFUNDED').length, 1); assert.equal(refunds.filter((o) => o.status === 'ALREADY_REFUNDED').length, 19);
  assert.equal((await L[0].summary(A)).balance, before.balance, 'refunded exactly once');
  await assertInvariants([A], 'idempotency');
});

test('CONCURRENT GRANTS: 30 simultaneous grants under one reference credit once; 30 under distinct references credit all', async () => {
  const L = await pool(15); const start = (await L[0].summary(C)).balance;
  const same = await Promise.all(Array.from({ length: 30 }, (_, i) => L[i % 15].grant(C, 7, 'same-ref')));
  assert.equal(same.filter((o) => o.status === 'GRANTED').length, 1); assert.equal(same.filter((o) => o.status === 'DUPLICATE').length, 29);
  assert.equal((await L[0].summary(C)).balance, start + 7);
  const distinct = await Promise.all(Array.from({ length: 30 }, (_, i) => L[i % 15].grant(C, 1, `distinct-${i}`)));
  assert.ok(distinct.every((o) => o.status === 'GRANTED')); assert.equal((await L[0].summary(C)).balance, start + 7 + 30);
  await assertInvariants([C], 'grants-concurrent');
});

test('RACE: commit against release on the same held job, 40 times: exactly one wins, the other is told why, the account always matches the events', async () => {
  const L = await pool(12); await L[0].grant(A, 40, 'race-fill');
  for (let i = 0; i < 40; i += 1) {
    const job = `race-${i}`; assert.equal((await L[0].hold(A, job)).status, 'HELD');
    const calls = [L[1].commit(A, job), L[2].release(A, job), L[3].commit(A, job), L[4].release(A, job), L[5].commit(A, job), L[6].release(A, job)];
    if (i % 2) calls.reverse();
    const out = await Promise.all(calls);
    const state = await L[0].state(A, job);
    assert.ok(state === 'COMMITTED' || state === 'RELEASED', state);
    const wins = out.filter((o) => o.status === 'COMMITTED' || o.status === 'RELEASED'); assert.equal(wins.length, 1, `${job}: ${JSON.stringify(out)}`);
    assert.equal(wins[0].status, state, 'the winner is the state');
    for (const o of out.filter((x) => x !== wins[0])) assert.ok(['ALREADY_COMMITTED', 'ALREADY_RELEASED'].includes(o.status) || ['CREDIT_ALREADY_SETTLED', 'HOLD_NOT_ACTIVE'].includes(o.reason), JSON.stringify(o));
  }
  await assertInvariants([A], 'race');
});

test('TENANT ISOLATION: the same job id in two tenants is two jobs; one tenant cannot commit, release, refund or see another tenant\'s hold; one tenant running dry does not touch another', async () => {
  const L = await pool(4); const J = 'shared-job-id';
  await L[0].grant(A, 2, 'iso-a'); await L[0].grant(B, 2, 'iso-b'); const a0 = await L[0].summary(A); const b0 = await L[0].summary(B);
  assert.equal((await L[0].hold(A, J)).status, 'HELD'); assert.equal(await L[1].state(B, J), null, 'B sees nothing of A\'s job'); assert.equal(await L[1].state(C, J), null);
  assert.equal((await L[1].commit(B, J)).reason, 'NO_HOLD', 'B cannot commit a job only A holds'); assert.equal((await L[1].release(B, J)).status, 'NOTHING_TO_RELEASE'); assert.equal((await L[1].refund(B, J)).reason, 'NOT_COMMITTED');
  assert.equal(await L[0].state(A, J), 'HELD', 'A\'s hold is untouched');
  assert.equal((await L[1].hold(B, J)).status, 'HELD', 'the same id in another tenant is another job'); assert.equal((await L[2].commit(B, J)).status, 'COMMITTED'); assert.equal(await L[0].state(A, J), 'HELD');
  assert.deepEqual(await L[0].summary(A), { ...a0, held: a0.held + 1, available: a0.available - 1 }); assert.equal((await L[0].summary(B)).balance, b0.balance - 1);
  for (let i = 0; i < a0.available + 3; i += 1) await L[3].hold(A, `drain-${i}`); assert.equal((await L[0].summary(A)).available, 0, 'A is drained');
  assert.equal((await L[0].hold(B, 'b-still-works')).status, 'HELD', 'B is unaffected by A running dry');
  const cNone = await L[0].hold(randomUUID(), 'c-has-nothing'); assert.equal(cNone.reason, 'INSUFFICIENT_CREDIT', 'a merchant with no account cannot hold');
  await assertInvariants([A, B, C], 'isolation');
});

test('ABANDONED WORK: a transaction rolled back, and a connection killed mid-transaction while holding the tenant lock, leave no trace and block nobody', async () => {
  const L = await creditsOn(); await L.grant(B, 3, 'abandon-fill'); const before = await L.summary(B);
  const c1 = await db.open();
  await c1.query('begin'); assert.equal((await c1.query(`select creator_credit_hold($1, 'abandoned-1', $2) r`, [B, iso])).rows[0].r.status, 'HELD'); await c1.query('rollback'); await c1.end();
  assert.equal(await L.state(B, 'abandoned-1'), null); assert.deepEqual(await L.summary(B), before, 'a rolled-back hold leaves nothing');
  const c2 = await db.open(); const pid = (await c2.query('select pg_backend_pid() pid')).rows[0].pid;
  await c2.query('begin'); assert.equal((await c2.query(`select creator_credit_hold($1, 'abandoned-2', $2) r`, [B, iso])).rows[0].r.status, 'HELD');
  const waiter = L.hold(B, 'waiting-job'); // blocks on the tenant lock held by the open transaction
  const early = await Promise.race([waiter.then(() => 'done'), new Promise((r) => setTimeout(() => r('blocked'), 300))]); assert.equal(early, 'blocked', 'a second operation of the SAME tenant waits for the lock');
  const other = await (await creditsOn()).hold(A, 'other-tenant-while-locked'); assert.ok(['HELD', 'REFUSED'].includes(other.status), 'another tenant is not blocked by this tenant\'s lock');
  await admin.query('select pg_terminate_backend($1)', [pid]); c2.end().catch(() => {});
  assert.equal((await waiter).status, 'HELD', 'once the dead connection\'s lock is gone the waiting operation proceeds');
  assert.equal(await L.state(B, 'abandoned-2'), null, 'the killed transaction never happened'); assert.equal(await L.state(B, 'waiting-job'), 'HELD');
  await assertInvariants([A, B], 'abandoned');
});

test('STORM: 600 random operations from 30 connections over three tenants (seeded): every invariant holds afterwards, for each tenant, and nothing was charged twice', async () => {
  const L = await pool(30); const random = rng(11); const M = [A, B, C];
  for (const m of M) await L[0].grant(m, 25, `storm-${m.slice(0, 8)}`);
  const ops = Array.from({ length: 600 }, (_, i) => {
    const m = M[Math.floor(random() * 3)]; const job = `storm-${Math.floor(random() * 40)}`; const k = Math.floor(random() * 10); const c = L[i % 30];
    if (k < 4) return () => c.hold(m, job); if (k < 6) return () => c.commit(m, job); if (k < 8) return () => c.release(m, job); if (k < 9) return () => c.refund(m, job);
    return () => c.grant(m, 1 + Math.floor(random() * 3), `storm-g-${i}`);
  });
  const out = await Promise.all(ops.map((f) => f()));
  assert.ok(out.every((o) => o && typeof o.status === 'string'), 'every operation got an answer (no deadlock, no error)');
  assert.ok(out.some((o) => o.status === 'HELD') && out.some((o) => o.status === 'COMMITTED') && out.some((o) => o.status === 'RELEASED'), 'the storm really exercised the lifecycle');
  await assertInvariants(M, 'storm');
});

test('AUDIT: every state change of a job left exactly one event, in order, with its own effect; the trail alone rebuilds each account', async () => {
  const L = await creditsOn(); await L.grant(A, 2, 'audit-fill');
  await L.hold(A, 'audit-job'); await L.commit(A, 'audit-job'); await L.refund(A, 'audit-job', 'customer dispute upheld');
  const ev = (await admin.query(`select event, delta_balance, delta_held, reason from creator_credit_events where merchant_id = $1 and job_id = 'audit-job' order by id`, [A])).rows;
  assert.deepEqual(ev.map((e) => [e.event, e.delta_balance, e.delta_held]), [['HOLD', 0, 1], ['COMMIT', -1, -1], ['REFUND', 1, 0]]); assert.equal(ev[2].reason, 'customer dispute upheld');
  await L.hold(A, 'audit-retry'); await L.release(A, 'audit-retry', 'PROVIDER_FAILED'); await L.hold(A, 'audit-retry');
  assert.deepEqual((await admin.query(`select event from creator_credit_events where merchant_id = $1 and job_id = 'audit-retry' order by id`, [A])).rows.map((e) => e.event), ['HOLD', 'RELEASE', 'HOLD']);
  await assertInvariants([A, B, C], 'audit');
});
