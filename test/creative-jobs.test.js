// COMMERCIAL JOB LAYER (V1), offline. Fast: the runner is a scripted double that obeys the same contract as createCreatorRunner (the real pipeline is exercised end to end in
// creative-scene.test.js). Covers: completion, duplicate requests, credits (hold / commit / release / refund, idempotent), job budget and time, automatic recovery, free retry, restart and
// crash between steps, revision and dispute policy, metrics, failure classification, billing-safe retry classification.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, existsSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { createFileStore, createMemoryStore } from '../src/creative-jobs/store.js';
import { createCreditLedger, CREDIT, CreditError } from '../src/creative-jobs/credits.js';
import { createJobService, jobIdFor, JobError } from '../src/creative-jobs/service.js';
import { classifyFailure, customerMessage, FAILURE, JOB_POLICY, JOB_STATE } from '../src/creative-jobs/policy.js';
import { computeMetrics } from '../src/creative-jobs/metrics.js';
import { isRetrySafeImageError } from '../src/creative-autonomy/scene-engine.js';
import { AlibabaProviderError } from '../src/marketing-creative/alibaba/http.js';
import { RUN_STATUS } from '../src/creative-autonomy/run.js';

const sha = (b) => createHash('sha256').update(b).digest('hex');
const tmp = (p) => mkdtempSync(join(tmpdir(), p));
/** A byte-faithful stand-in for a finished 1080x1350 PNG: the service reads the signature and the IHDR size only. */
const fakePng = (w = 1080, h = 1350, salt = 0) => { const b = Buffer.alloc(64, salt); Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(b, 0); b.writeUInt32BE(13, 8); b.write('IHDR', 12); b.writeUInt32BE(w, 16); b.writeUInt32BE(h, 20); return b; };

function world({ credits = 5, deadline_ms = 5000, runner, store = createMemoryStore(), creditStore = createMemoryStore(), root = tmp('jobs-root-'), now = () => Date.now(), policy = {} } = {}) {
  const ledger = createCreditLedger({ store: creditStore, now: () => new Date(now()) });
  const calls = [];
  const photo = join(tmp('photo-'), 'photo.jpg'); writeFileSync(photo, Buffer.from('original customer photograph bytes'));
  const run = runner ?? (async ({ workdir }) => deliver(workdir));
  const service = createJobService({ jobs: store, credits: ledger, root, now, policy: { ...JOB_POLICY, deadline_ms, ...policy }, runner: async (ctx) => { calls.push({ attempt: ctx.attempt, job: ctx.job.job_id, max: ctx.budget.maxSpendEur }); return run(ctx); } });
  const request = (over = {}) => ({ category: 'POWER_BANK', locale: 'fr', objective: 'Donner envie de découvrir la batterie noire chez HABB', run_input: { product: { id: 'p1' }, brand: 'habb' }, photo_path: photo, ...over });
  return { store, creditStore, ledger, service, calls, photo, request, root, grant: (n) => ledger.grant('t1', n), submit: (over = {}, key) => service.submit({ tenant: 't1', idempotency_key: key ?? `k-${Math.random()}`, request: request(over) }) };
}
function deliver(workdir, { fidelity = true, state = 'PASS', size = [1080, 1350] } = {}) {
  const image = join(workdir, 'final.png'); writeFileSync(image, fakePng(...size, 7));
  return { status: RUN_STATUS.PROPOSALS_READY_FOR_OWNER, proposals: [{ image, concept: { concept_id: 'cnc_x' }, technical_quality: { state, product_fidelity: { pass: fidelity, max_level_difference_after_removing_layers: 0 } } }] };
}
const stopped = (code) => ({ status: RUN_STATUS.STOPPED_ERROR, error: { code }, proposals: [] });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ------------------------------------------------------------------ completion and the customer's input
test('job completion: delivered, the credit committed exactly once, the input copied and hashed, a full history kept', async () => {
  const w = world(); await w.grant(3);
  const job = await w.submit({}, 'happy');
  assert.equal(job.state, JOB_STATE.QUEUED); assert.equal(job.credit_state, 'HELD'); assert.deepEqual(await w.ledger.summary('t1'), { balance: 3, available: 2, held: 1 });
  const done = await w.service.execute(job.job_id);
  assert.equal(done.state, JOB_STATE.DELIVERED); assert.equal(done.credit_state, 'COMMITTED');
  assert.deepEqual(await w.ledger.summary('t1'), { balance: 2, available: 2, held: 0 });
  assert.equal(sha(readFileSync(done.deliverable.image_path)), done.deliverable.sha256); assert.deepEqual([done.deliverable.width, done.deliverable.height], [1080, 1350]);
  assert.equal(done.request.photo_sha256, sha(readFileSync(w.photo)), 'the original input is kept, fixed by its hash'); assert.ok(existsSync(done.request.photo_path));
  assert.deepEqual(done.history.map((h) => h.event), ['CREATED', 'CREDIT_HELD', 'ATTEMPT_STARTED', 'DELIVERED', 'CREDIT_COMMITTED']);
  assert.equal((await w.service.execute(job.job_id)).state, JOB_STATE.DELIVERED); assert.equal(w.calls.length, 1, 'executing a finished job runs nothing');
});

test('a non-compliant result is never delivered and never charged: fidelity not proven, wrong format, no image', async () => {
  for (const [name, res] of [['fidelity', (d) => deliver(d, { fidelity: false })], ['technical state', (d) => deliver(d, { state: 'FAIL' })], ['format', (d) => deliver(d, { size: [1000, 1000] })], ['no image', () => ({ status: RUN_STATUS.PROPOSALS_READY_FOR_OWNER, proposals: [] })]]) {
    const w = world({ runner: async ({ workdir }) => res(workdir) }); await w.grant(1);
    const done = await w.service.execute((await w.submit({}, name)).job_id);
    assert.equal(done.state, JOB_STATE.FAILED, name); assert.equal(done.deliverable, null); assert.deepEqual(await w.ledger.summary('t1'), { balance: 1, available: 1, held: 0 }, name);
  }
});

// ------------------------------------------------------------------ duplicate requests
test('duplicates: the same key is the same job, one hold, one run; a different request under the same key is refused', async () => {
  let release; const gate = new Promise((r) => { release = r; });
  const w = world({ runner: async ({ workdir }) => { await gate; return deliver(workdir); } }); await w.grant(2);
  const results = await Promise.all(Array.from({ length: 6 }, () => w.submit({}, 'same-key')));
  assert.equal(new Set(results.map((r) => r.job_id)).size, 1); assert.equal(results[0].job_id, jobIdFor('t1', 'same-key'));
  assert.deepEqual(await w.ledger.summary('t1'), { balance: 2, available: 1, held: 1 }, 'ONE credit held for six identical requests');
  const runs = [w.service.execute(results[0].job_id), w.service.execute(results[0].job_id), w.service.execute(results[0].job_id)];
  await sleep(50); release();
  const outs = await Promise.all(runs);
  assert.deepEqual(outs.map((o) => o.state), ['DELIVERED', 'DELIVERED', 'DELIVERED']); assert.equal(w.calls.length, 1, 'three concurrent executions, ONE run');
  assert.equal((await w.ledger.summary('t1')).balance, 1, 'charged once');
  await assert.rejects(w.submit({ objective: 'Un autre objectif complètement différent' }, 'same-key'), (e) => e.code === 'IDEMPOTENCY_CONFLICT');
  const again = await w.submit({}, 'same-key'); assert.equal(again.state, JOB_STATE.DELIVERED, 'a late duplicate sees the finished job');
});

// ------------------------------------------------------------------ intake
test('intake: out-of-scope or credit-less requests are rejected before any spend and consume no credit', async () => {
  const w = world(); await w.grant(1);
  for (const [over, code] of [[{ category: 'JEWELLERY' }, 'UNSUPPORTED_CATEGORY'], [{ locale: 'nl' }, 'UNSUPPORTED_LOCALE'], [{ objective: '   ' }, 'OBJECTIVE_INVALID'], [{ photo_path: '/nope/missing.jpg' }, 'PHOTO_MISSING']]) {
    const j = await w.submit(over, `bad-${code}`);
    assert.equal(j.state, JOB_STATE.REJECTED_INPUT); assert.equal(j.failure.code, code); assert.equal(j.credit_state, 'NONE');
    assert.equal((await w.service.execute(j.job_id)).state, JOB_STATE.REJECTED_INPUT);
  }
  for (const category of ['POWER_BANK', 'TUMBLER', 'GIFT_BOX', 'UV_PERSONALIZED_GIFT']) for (const locale of ['fr', 'en']) assert.equal((await w.submit({ category, locale }, `ok-${category}-${locale}`)).state === JOB_STATE.REJECTED_INPUT ? 'no credit left' : 'queued', category === 'POWER_BANK' && locale === 'fr' ? 'queued' : 'no credit left');
  assert.equal(w.calls.length, 0, 'nothing ran');
  const none = world(); const j = await none.submit({}, 'nocredit');
  assert.equal(j.state, JOB_STATE.REJECTED_INPUT); assert.equal(j.failure.code, 'INSUFFICIENT_CREDIT'); assert.equal(j.customer_message, customerMessage('NO_CREDIT', 'fr'));
});

// ------------------------------------------------------------------ credits
test('credits: hold / commit / release / refund are idempotent and never contradict each other', async () => {
  const l = createCreditLedger({ store: createMemoryStore() });
  await l.grant('a', 2);
  assert.equal(await l.hold('a', 'j1'), 'HELD'); assert.equal(await l.hold('a', 'j1'), 'ALREADY_HELD');
  assert.equal(await l.hold('a', 'j2'), 'HELD'); await assert.rejects(l.hold('a', 'j3'), (e) => e instanceof CreditError && e.code === 'INSUFFICIENT_CREDIT');
  assert.equal(await l.commit('a', 'j1'), 'COMMITTED'); assert.equal(await l.commit('a', 'j1'), 'ALREADY_COMMITTED'); assert.equal((await l.summary('a')).balance, 1);
  assert.equal(await l.release('a', 'j2'), 'RELEASED'); assert.equal(await l.release('a', 'j2'), 'ALREADY_RELEASED'); assert.equal(await l.release('a', 'nothing'), 'NOTHING_TO_RELEASE');
  await assert.rejects(l.release('a', 'j1'), (e) => e.code === 'CREDIT_ALREADY_SETTLED'); await assert.rejects(l.commit('a', 'j2'), (e) => e.code === 'HOLD_NOT_ACTIVE');
  assert.equal(await l.hold('a', 'j2'), 'HELD', 'a released hold may be held again by a retry');
  assert.equal(await l.refund('a', 'j1'), 'REFUNDED'); assert.equal(await l.refund('a', 'j1'), 'ALREADY_REFUNDED'); assert.equal((await l.summary('a')).balance, 2);
  await assert.rejects(l.refund('a', 'j2'), (e) => e.code === 'NOT_COMMITTED');
  const many = await Promise.allSettled(Array.from({ length: 20 }, (_, i) => l.hold('a', `race-${i}`)));
  assert.equal(many.filter((r) => r.status === 'fulfilled').length, 1, '2 credits, one held by j2: exactly ONE more hold under 20 concurrent requests');
});

test('failure categories release the credit with a customer message that says nothing was charged (FR and EN)', async () => {
  for (const [code, category] of [['BRAIN_RULE_VIOLATION', FAILURE.CONTRACT], ['SCENE_NO_VARIANT_PASSED', FAILURE.QUALITY], ['EXTERNAL_MEDIA_SHARING_NOT_AUTHORIZED', FAILURE.SAFETY], ['BRAIN_PORT_FAILED', FAILURE.PROVIDER], ['STOPPED_BRIEF_INCOMPLETE', FAILURE.INPUT]]) {
    for (const locale of ['fr', 'en']) {
      const w = world({ runner: async () => { throw Object.assign(new Error('boom'), { code }); }, policy: { max_attempts: 1 } }); await w.grant(1);
      const done = await w.service.execute((await w.submit({ locale }, 'f')).job_id);
      assert.equal(done.state, JOB_STATE.FAILED); assert.equal(done.failure.category, category); assert.equal(done.credit_state, 'RELEASED');
      assert.deepEqual(await w.ledger.summary('t1'), { balance: 1, available: 1, held: 0 });
      assert.match(done.customer_message, locale === 'fr' ? /Aucun crédit/ : /No credit/);
    }
  }
});

// ------------------------------------------------------------------ recovery, retry, budget, time
test('automatic recovery: a technical failure gets ONE more attempt, same request, one credit; a safety failure gets none', async () => {
  let n = 0;
  const w = world({ runner: async ({ workdir }) => { n += 1; if (n === 1) throw Object.assign(new Error('x'), { code: 'BRAIN_RULE_VIOLATION' }); return deliver(workdir); } }); await w.grant(1);
  const done = await w.service.execute((await w.submit({}, 'rec')).job_id);
  assert.equal(done.state, JOB_STATE.DELIVERED); assert.equal(done.attempts.length, 2); assert.deepEqual(done.attempts.map((a) => a.outcome), ['FAILED', 'DELIVERED']);
  assert.ok(done.history.some((h) => h.event === 'AUTO_RECOVERY')); assert.deepEqual(await w.ledger.summary('t1'), { balance: 0, available: 0, held: 0 });
  assert.deepEqual(w.calls.map((c) => c.job), [done.job_id, done.job_id]);
  const safe = world({ runner: async () => { throw Object.assign(new Error('x'), { code: 'EXTERNAL_MEDIA_SHARING_NOT_AUTHORIZED' }); } }); await safe.grant(1);
  const s = await safe.service.execute((await safe.submit({}, 'safety')).job_id);
  assert.equal(s.attempts.length, 1); assert.equal(s.state, JOB_STATE.FAILED); assert.equal(s.failure.retryable, false);
  await assert.rejects(safe.service.retry(s.job_id), (e) => e.code === 'NOT_RETRYABLE');
});

test('the attempt limit is two: after two failed attempts nothing runs again, the customer can neither loop nor be charged', async () => {
  const w = world({ runner: async () => { throw Object.assign(new Error('x'), { code: 'BRAIN_PORT_FAILED' }); } }); await w.grant(1);
  const done = await w.service.execute((await w.submit({}, 'two')).job_id);
  assert.equal(done.attempts.length, 2); assert.equal(w.calls.length, 2); await assert.rejects(w.service.retry(done.job_id), (e) => e.code === 'ATTEMPTS_EXHAUSTED');
  assert.deepEqual(await w.ledger.summary('t1'), { balance: 1, available: 1, held: 0 });
});

test('job budget: EUR 0.25 across all attempts, enforced by the spend guard BEFORE each paid operation; held amounts count as spent', async () => {
  const w = world({ runner: async ({ budget, attempt }) => {
    if (attempt === 1) {
      budget.reserveImages({ id: 'i1', n: 3, size: '1080x1350', inputImages: 1 }); budget.hold({ id: 'i1' }); // a failed paid call: held, still counted
      budget.reserveImages({ id: 'i2', n: 3, size: '1080x1350', inputImages: 1 }); budget.hold({ id: 'i2' });
      assert.throws(() => budget.reserveImages({ id: 'i3', n: 3, size: '1080x1350', inputImages: 1 }), /BUDGET_EXCEEDED|IMAGE_LIMIT_EXCEEDED/, 'a third image call cannot start');
      throw Object.assign(new Error('x'), { code: 'SCENE_NO_VARIANT_PASSED' });
    }
    throw new Error('attempt 2 must not run');
  } }); await w.grant(1);
  const done = await w.service.execute((await w.submit({}, 'budget')).job_id);
  assert.equal(done.state, JOB_STATE.FAILED); assert.equal(done.attempts.length, 1, 'the remaining budget cannot cover another attempt');
  assert.ok(done.cost.spent_eur > 0.21 && done.cost.spent_eur <= JOB_POLICY.max_cost_eur, `spent ${done.cost.spent_eur}`);
  await assert.rejects(w.service.retry(done.job_id), (e) => e.code === 'JOB_BUDGET_EXHAUSTED');
  assert.equal(done.credit_state, 'RELEASED');
});

test('a second attempt only gets what the job has left', async () => {
  const seen = [];
  const w = world({ runner: async ({ budget, attempt, workdir }) => { seen.push(budget.maxSpendEur); if (attempt === 1) { budget.reserveCost({ id: 'a', eur: 0.05 }); budget.settle({ id: 'a' }); throw Object.assign(new Error('x'), { code: 'BRAIN_RULE_VIOLATION' }); } return deliver(workdir); } }); await w.grant(1);
  const done = await w.service.execute((await w.submit({}, 'left')).job_id);
  assert.deepEqual(seen, [0.25, 0.2]); assert.equal(done.state, JOB_STATE.DELIVERED); assert.equal(done.cost.spent_eur, 0.05);
});

test('time limit: an attempt past its deadline ends as TIMEOUT, releases the credit, starts no new paid operation, and the customer retries for free', async () => {
  let started = 0;
  const w = world({ deadline_ms: 120, runner: async ({ attempt, workdir, guard }) => {
    started += 1;
    if (attempt === 1) { await sleep(300); await assert.rejects(guard.paid('TEXT', async () => 'never'), (e) => e.code === 'JOB_DEADLINE'); return deliver(workdir); }
    return deliver(workdir);
  } }); await w.grant(1);
  const failed = await w.service.execute((await w.submit({}, 'slow')).job_id);
  assert.equal(failed.state, JOB_STATE.FAILED); assert.equal(failed.failure.category, FAILURE.TIMEOUT); assert.equal(failed.credit_state, 'RELEASED'); assert.equal(failed.attempts.length, 1, 'no automatic second wait');
  assert.match(failed.customer_message, /trop de temps/);
  await sleep(300); // the zombie runner of attempt 1 finished: it changed nothing
  assert.equal((await w.service.get(failed.job_id)).state, JOB_STATE.FAILED);
  const again = await w.service.retry(failed.job_id);
  assert.equal(again.state, JOB_STATE.DELIVERED); assert.equal(again.attempts.length, 2); assert.equal(started, 2); assert.equal((await w.ledger.summary('t1')).balance, 0);
});

test('the paid image render needs time for the provider timeout: refused before it starts, nothing spent', async () => {
  let paid = 0;
  const w = world({ deadline_ms: 100_000, policy: { min_ms_before_image_call: 200_000 }, runner: async ({ guard }) => { await guard.paid('IMAGE', async () => { paid += 1; }, { minMs: 200_000 }); return stopped('x'); } }); await w.grant(1);
  const done = await w.service.execute((await w.submit({}, 'late')).job_id);
  assert.equal(paid, 0); assert.equal(done.failure.category, FAILURE.TIMEOUT); assert.equal(done.cost.spent_eur, 0);
});

// ------------------------------------------------------------------ restart and crash between steps
test('restart: an orphaned RUNNING job is closed as interrupted, its credit released, an in-flight image call accounted at worst case; the customer retries without retyping', async () => {
  const dir = tmp('store-'); const cdir = tmp('cstore-'); const root = tmp('root-');
  const gate = new Promise(() => {}); // the process "dies" while the paid call is in flight
  const w1 = world({ store: createFileStore(dir), creditStore: createFileStore(cdir), root, runner: async ({ guard }) => guard.paid('IMAGE', () => gate) }); await w1.grant(2);
  const job = await w1.submit({}, 'crash'); w1.service.execute(job.job_id); await sleep(150);
  assert.equal((await w1.service.get(job.job_id)).state, JOB_STATE.RUNNING); assert.equal((await w1.service.get(job.job_id)).cost.in_flight.kind, 'IMAGE');
  // a NEW process on the same directories
  const w2 = world({ store: createFileStore(dir), creditStore: createFileStore(cdir), root, runner: async ({ workdir }) => deliver(workdir) });
  const report = await w2.service.recover();
  assert.deepEqual(report.interrupted, [job.job_id]);
  const j = await w2.service.get(job.job_id);
  assert.equal(j.state, JOB_STATE.FAILED); assert.equal(j.failure.code, 'JOB_INTERRUPTED'); assert.equal(j.credit_state, 'RELEASED');
  assert.ok(j.cost.spent_eur >= JOB_POLICY.worst_case_image_call_eur && j.cost.images === 3, JSON.stringify(j.cost));
  assert.deepEqual(await w2.ledger.summary('t1'), { balance: 2, available: 2, held: 0 }); assert.equal(sha(readFileSync(j.request.photo_path)), j.request.photo_sha256, 'the input survived');
  assert.deepEqual((await w2.service.recover()).interrupted, [], 'recovering twice changes nothing');
  const again = await w2.service.retry(job.job_id);
  assert.equal(again.state, JOB_STATE.DELIVERED); assert.equal(again.attempts.length, 2); assert.equal((await w2.ledger.summary('t1')).balance, 1);
});

test('crash between "delivered" and "credit committed": recovery commits exactly once; the reverse crash on a failure releases', async () => {
  const dir = tmp('store-'); const cdir = tmp('cstore-'); const root = tmp('root-');
  const w1 = world({ store: createFileStore(dir), creditStore: createFileStore(cdir), root }); await w1.grant(2);
  const realCommit = w1.ledger.commit; let armed = true;
  const flaky = { ...w1.ledger, commit: async (...a) => { if (armed) { armed = false; throw new Error('process died'); } return realCommit(...a); } };
  const service = createJobService({ jobs: createFileStore(dir), credits: flaky, root, policy: { ...JOB_POLICY }, runner: async ({ workdir }) => deliver(workdir) });
  const job = await service.submit({ tenant: 't1', idempotency_key: 'between', request: w1.request() });
  await assert.rejects(service.execute(job.job_id), /process died/);
  const mid = await service.get(job.job_id);
  assert.equal(mid.state, JOB_STATE.DELIVERED); assert.equal(mid.credit_state, 'COMMIT_PENDING'); assert.equal((await w1.ledger.summary('t1')).balance, 2, 'not charged yet');
  const w2 = world({ store: createFileStore(dir), creditStore: createFileStore(cdir), root });
  assert.deepEqual((await w2.service.recover()).credits_settled, [job.job_id]);
  assert.equal((await w2.service.get(job.job_id)).credit_state, 'COMMITTED'); assert.equal((await w2.ledger.summary('t1')).balance, 1);
  await w2.service.recover(); assert.equal((await w2.ledger.summary('t1')).balance, 1, 'a second recovery never charges twice');
});

test('a corrupted job document is an error, never an empty default', async () => {
  const dir = tmp('store-'); const s = createFileStore(dir); await s.put('job-x', { a: 1 }); writeFileSync(join(dir, 'job-x.json'), '{ not json');
  await assert.rejects(s.get('job-x'), (e) => e.code === 'STORE_CORRUPT');
});

// ------------------------------------------------------------------ revision and dispute policy
test('revision policy: ONE free revision per delivered job, no credit, no second one', async () => {
  const w = world(); await w.grant(1);
  const done = await w.service.execute((await w.submit({}, 'rev')).job_id);
  const child = await w.service.requestRevision(done.job_id, 'texte plus à gauche');
  assert.equal(child.kind, 'REVISION'); assert.equal(child.revision_of, done.job_id); assert.equal(child.credit_state, 'INCLUDED'); assert.equal(child.request.photo_sha256, done.request.photo_sha256);
  assert.deepEqual(await w.ledger.summary('t1'), { balance: 0, available: 0, held: 0 }, 'no new hold');
  const ran = await w.service.execute(child.job_id); assert.equal(ran.state, JOB_STATE.DELIVERED); assert.equal((await w.ledger.summary('t1')).balance, 0, 'a revision never consumes a credit');
  await assert.rejects(w.service.requestRevision(done.job_id, 'encore'), (e) => e.code === 'REVISION_LIMIT');
  const failed = world({ runner: async () => { throw Object.assign(new Error('x'), { code: 'EXTERNAL_MEDIA_SHARING_NOT_AUTHORIZED' }); } }); await failed.grant(1);
  await assert.rejects(failed.service.requestRevision((await failed.service.execute((await failed.submit({}, 'nf')).job_id)).job_id, 'x'), (e) => e.code === 'NOT_REVISABLE');
});

test('dispute policy: one per delivered job inside 7 days; PRODUCT_ALTERED refunds at once and flags safety review; others wait for the operator', async () => {
  let t = Date.parse('2026-11-03T10:00:00Z'); const clock = () => t;
  const w = world({ now: clock }); await w.grant(3);
  const a = await w.service.execute((await w.submit({}, 'd1')).job_id);
  const altered = await w.service.openDispute(a.job_id, 'PRODUCT_ALTERED', 'la vis est différente');
  assert.equal(altered.dispute.state, 'RESOLVED_REFUNDED'); assert.equal(altered.credit_state, 'REFUNDED'); assert.equal(altered.flags.safety_review, true); assert.equal((await w.ledger.summary('t1')).balance, 3);
  await assert.rejects(w.service.openDispute(a.job_id, 'OTHER'), (e) => e.code === 'DISPUTE_LIMIT');
  assert.equal((await w.service.resolveDispute(a.job_id, { decision: 'REFUND' })).credit_state, 'REFUNDED'); assert.equal((await w.ledger.summary('t1')).balance, 3, 'a refund is never paid twice');
  const b = await w.service.execute((await w.submit({}, 'd2')).job_id);
  const open = await w.service.openDispute(b.job_id, 'NOT_AS_BRIEFED', 'pas ce que je voulais'); assert.equal(open.dispute.state, 'OPEN'); assert.equal((await w.ledger.summary('t1')).balance, 2);
  const rejected = await w.service.resolveDispute(b.job_id, { decision: 'REJECT', reason: 'conforme à la demande' }); assert.equal(rejected.dispute.state, 'RESOLVED_REJECTED'); assert.equal(rejected.credit_state, 'COMMITTED');
  const c = await w.service.execute((await w.submit({}, 'd3')).job_id); t += 8 * 86400000;
  await assert.rejects(w.service.openDispute(c.job_id, 'OTHER'), (e) => e.code === 'DISPUTE_WINDOW_CLOSED');
});

// ------------------------------------------------------------------ metrics
test('metrics: completion, time, cost per approved image, recovery and failure categories come out of the durable jobs', async () => {
  let t = Date.parse('2026-11-03T10:00:00Z'); const clock = () => t; let n = 0;
  const w = world({ now: clock, runner: async ({ workdir, budget, attempt }) => {
    n += 1; t += 1000 * n; budget.reserveCost({ id: `c${n}`, eur: 0.02 }); budget.settle({ id: `c${n}` });
    if (n === 2) throw Object.assign(new Error('x'), { code: 'BRAIN_RULE_VIOLATION' }); // job 2: attempt 1 fails, attempt 2 recovers
    if (n === 4) throw Object.assign(new Error('x'), { code: 'EXTERNAL_MEDIA_SHARING_NOT_AUTHORIZED' });
    return deliver(workdir);
  } }); await w.grant(10);
  const ids = []; for (const k of ['m1', 'm2', 'm3', 'm4']) ids.push((await w.submit({}, k)).job_id);
  for (const id of ids) await w.service.execute(id);
  await w.service.decide(ids[0], 'ACCEPTED'); await w.service.decide(ids[1], 'REJECTED'); await w.submit({ category: 'JEWELLERY' }, 'm5');
  const m = computeMetrics(await w.service.list());
  assert.deepEqual(m.jobs, { creations: 5, delivered: 3, failed: 1, rejected_input: 1, cancelled: 0, unfinished: 0 });
  assert.equal(m.completion_rate, 0.75); assert.equal(m.recovery.jobs_with_recovery, 1); assert.equal(m.recovery.recovery_rate, 1);
  assert.deepEqual(m.failures.final_by_category, { SAFETY: 1 }); assert.deepEqual(m.failures.attempt_failures_by_category, { CONTRACT: 1, SAFETY: 1 });
  assert.equal(m.cost_eur.total, 0.1); assert.equal(m.cost_eur.per_accepted_image, 0.1, 'all internal cost, failed work included, over the one accepted image');
  assert.equal(m.acceptance.first_pass_rate, 0.5); assert.ok(m.time_to_delivery_ms.p50 > 0 && m.time_to_delivery_ms.p95 >= m.time_to_delivery_ms.p50);
  assert.equal(m.safety_escapes, 0); assert.deepEqual(m.credits, { committed_without_delivery: 0, held_on_terminal_failure: 0 });
});

// ------------------------------------------------------------------ classification
test('failure classification: every code lands in exactly one category; unknown codes are INTERNAL, never "safe"', () => {
  const table = { BRAIN_RULE_VIOLATION: FAILURE.CONTRACT, BRAIN_TEXT_INVALID: FAILURE.CONTRACT, REPAIR_MALFORMED_PATCH: FAILURE.CONTRACT, REPAIR_BUDGET_EXHAUSTED: FAILURE.CONTRACT,
    BRAIN_PORT_FAILED: FAILURE.PROVIDER, TIMEOUT: FAILURE.PROVIDER, 'Throttling.RateQuota': FAILURE.PROVIDER, HTTP_503: FAILURE.PROVIDER, INVALID_PROVIDER_RESPONSE: FAILURE.PROVIDER,
    SCENE_NO_VARIANT_PASSED: FAILURE.QUALITY, STOPPED_NO_CONCEPT_SELECTED: FAILURE.QUALITY, EXTERNAL_MEDIA_SHARING_NOT_AUTHORIZED: FAILURE.SAFETY, CREATIVE_LEDGER_UNAVAILABLE: FAILURE.SAFETY,
    BUDGET_EXCEEDED: FAILURE.BUDGET, IMAGE_LIMIT_EXCEEDED: FAILURE.BUDGET, SCENE_IMAGE_CALL_LIMIT: FAILURE.BUDGET, JOB_BUDGET_EXHAUSTED: FAILURE.BUDGET, JOB_DEADLINE: FAILURE.TIMEOUT,
    STOPPED_BRIEF_INCOMPLETE: FAILURE.INPUT, CONCEPTS_ONLY_ASSET_NOT_USABLE: FAILURE.INPUT, SCENE_NOT_MEASURABLE: FAILURE.INTERNAL, SOMETHING_NEW: FAILURE.INTERNAL };
  for (const [code, category] of Object.entries(table)) assert.equal(classifyFailure(code).category, category, code);
  for (const code of ['EXTERNAL_MEDIA_SHARING_NOT_AUTHORIZED', 'BUDGET_EXCEEDED', 'STOPPED_BRIEF_INCOMPLETE']) assert.equal(classifyFailure(code).retryable, false, code);
});

test('billing-safe image retry: only a definitive provider failure BEFORE generation; never a timeout, a 504, a quota block or a post-response failure', () => {
  const err = (status, code, name = 'AlibabaProviderError') => Object.assign(new AlibabaProviderError('x', { status, code }), { name });
  for (const [s, c] of [[429, 'Throttling.RateQuota'], [429, 'HTTP_429'], [429, 'LimitRequests'], [500, 'InternalError'], [502, 'HTTP_502'], [503, 'ServiceUnavailable']]) assert.equal(isRetrySafeImageError(err(s, c)), true, `${s} ${c}`);
  for (const [s, c] of [[429, 'Throttling.AllocationQuota'], [429, 'PostpaidBillOverdue'], [429, 'PrepaidBillOverdue'], [401, 'InvalidApiKey'], [403, 'AccessDenied'], [504, 'HTTP_504'], [400, 'InvalidParameter'], [null, 'TIMEOUT'], [null, 'INVALID_PROVIDER_RESPONSE']]) assert.equal(isRetrySafeImageError(err(s, c)), false, `${s} ${c}`);
  assert.equal(isRetrySafeImageError(new Error('download failed')), false); assert.equal(isRetrySafeImageError(Object.assign(new Error('abort'), { name: 'AbortError' })), false); assert.equal(isRetrySafeImageError(null), false);
  assert.equal(JOB_POLICY.max_image_calls, 2); assert.ok(JOB_POLICY.max_image_calls * 0.106 + 0.038 <= JOB_POLICY.max_cost_eur + 1e-9, 'two image calls plus the text of a run fit EUR 0.25');
});
