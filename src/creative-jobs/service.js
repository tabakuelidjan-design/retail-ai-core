// NORDLA CRÉATEUR — THE COMMERCIAL JOB SERVICE (V1). One customer request = one durable JOB around the EXISTING runner (runAutonomous), ledger, trace and replay. It adds, and only adds:
//   * a durable, idempotent job with an immutable copy of the customer's input (photo bytes included) and a complete history: a failure never forces the customer to start again
//   * a job-level envelope enforced BEFORE every paid operation: 8 minutes per attempt, EUR 0.25 in total (held amounts count as spent), 2 attempts, 2 image calls
//   * one customer credit per job: HELD at creation, COMMITTED only when a compliant deliverable exists, RELEASED in every other end; all idempotent
//   * bounded automatic recovery (one more attempt for technical failures) and a safe restart (interrupted jobs are closed, credits released, in-flight paid calls accounted at worst case)
// Nothing here relaxes a safety rule: product fidelity, brand and authorisation checks stay in the runner and the scene engine; this layer only decides what happens AFTER them.
import { createHash, randomUUID } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readFileSync, statSync } from 'node:fs';
import { extname, join } from 'node:path';
import { SpendGuard } from '../marketing-creative/alibaba/budget.js';
import { RUN_STATUS, runAutonomous } from '../creative-autonomy/run.js';
import { CREDIT, CreditError } from './credits.js';
import {
  classifyFailure, customerMessage, DISPUTE_REASON, FAILURE, JOB_POLICY, JOB_STATE, SUPPORTED_SCOPE, TERMINAL,
} from './policy.js';

const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');
const canonical = (v) => JSON.stringify(v, (k, x) => (x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.keys(x).sort().map((key) => [key, x[key]])) : x));
const iso = (ms) => new Date(ms).toISOString();
const round4 = (x) => Math.round(x * 10000) / 10000;
const jobKey = (id) => `job-${id}`;

export class JobError extends Error {
  constructor(code, message) { super(message); this.name = 'JobError'; this.code = code; }
}

/** The deterministic id of a job: the same tenant + idempotency key is the same job, always (so a duplicate request can never create a second one). */
export const jobIdFor = (tenant, idempotencyKey) => `job_${sha256(`${tenant}|${idempotencyKey}`).slice(0, 24)}`;

function pngSize(bytes) {
  return bytes.length > 24 && bytes.readUInt32BE(0) === 0x89504e47 ? { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) } : null;
}

/**
 * @param {object} o
 *  jobs, credits   a store (createFileStore) and a credit ledger (createCreditLedger over a store)
 *  runner          async ({ job, attempt, workdir, budget, guard }) -> a runAutonomous result (see createCreatorRunner)
 *  root            the directory that keeps every job's input copy, work directories and traces
 */
export function createJobService({ jobs, credits, runner, root, now = () => Date.now(), policy = JOB_POLICY, onEvent = null }) {
  if (!jobs?.update || !credits?.hold || typeof runner !== 'function' || !root) throw new TypeError('jobs, credits, runner and root are required');
  mkdirSync(root, { recursive: true });
  const running = new Map(); // job_id -> promise (one execution per job per process)

  const event = (job, name, detail = null) => { job.history.push({ at: iso(now()), event: name, ...(detail ? { detail } : {}) }); onEvent?.({ job_id: job.job_id, event: name, detail }); };
  const save = (id, fn) => jobs.update(jobKey(id), (doc) => { if (!doc) throw new JobError('JOB_NOT_FOUND', id); const next = structuredClone(doc); const out = fn(next); next.updated_at = iso(now()); return out ?? next; });
  const load = async (id) => { const j = await jobs.get(jobKey(id)); if (!j) throw new JobError('JOB_NOT_FOUND', id); return j; };

  // ---------------------------------------------------------------------------------------------------- intake
  function validate(request) {
    const problems = [];
    if (!SUPPORTED_SCOPE.categories.includes(request?.category)) problems.push('UNSUPPORTED_CATEGORY');
    if (!SUPPORTED_SCOPE.locales.includes(request?.locale)) problems.push('UNSUPPORTED_LOCALE');
    if (typeof request?.objective !== 'string' || !request.objective.trim() || request.objective.length > 600) problems.push('OBJECTIVE_INVALID');
    if (!request?.run_input || typeof request.run_input !== 'object') problems.push('RUN_INPUT_MISSING');
    if (!request?.photo_path || !existsSync(request.photo_path)) problems.push('PHOTO_MISSING');
    else if (!['.jpg', '.jpeg', '.png'].includes(extname(request.photo_path).toLowerCase())) problems.push('PHOTO_TYPE_UNSUPPORTED');
    return problems;
  }

  /**
   * Create (or find) the job of this request. Idempotent on (tenant, idempotency_key): a duplicate returns the SAME job, holds no second credit, copies nothing twice.
   * A request outside the supported scope, or without credit, is REJECTED before any spend and consumes no credit.
   */
  async function submit({ tenant, idempotency_key: idempotencyKey = randomUUID(), request, kind = 'CREATION', revision_of: revisionOf = null, revision_note: revisionNote = null }) {
    const id = jobIdFor(tenant, idempotencyKey);
    const problems = validate(request);
    // the customer's original input is copied ONCE into the job's own folder and fixed by its hash: whatever happens later, the request can be replayed exactly
    let snapshot = null;
    if (!problems.length) {
      const dir = join(root, id, 'source'); mkdirSync(dir, { recursive: true });
      const dest = join(dir, `photo${extname(request.photo_path).toLowerCase()}`);
      if (!existsSync(dest)) copyFileSync(request.photo_path, dest);
      const bytes = readFileSync(dest);
      snapshot = { category: request.category, locale: request.locale, objective: request.objective.trim(), run_input: request.run_input, photo_path: dest, photo_sha256: sha256(bytes), photo_bytes: bytes.length };
    }
    const hash = sha256(canonical(snapshot ?? { rejected: problems, category: request?.category ?? null, locale: request?.locale ?? null, objective: request?.objective ?? null }));
    let created = false;
    const doc = await jobs.update(jobKey(id), (existing) => {
      if (existing) {
        if (existing.request_hash !== hash && existing.kind === kind) throw new JobError('IDEMPOTENCY_CONFLICT', 'this idempotency key was used with a different request');
        return existing;
      }
      created = true;
      const at = iso(now());
      return {
        job_id: id, tenant, idempotency_key: idempotencyKey, kind, revision_of: revisionOf, revision_note: revisionNote, request_hash: hash,
        request: snapshot, state: problems.length ? JOB_STATE.REJECTED_INPUT : JOB_STATE.QUEUED,
        failure: problems.length ? { category: FAILURE.INPUT, code: problems[0], retryable: false, message_key: 'UNSUPPORTED', problems } : null,
        credit_state: kind === 'REVISION' ? 'INCLUDED' : (problems.length ? 'NONE' : 'PENDING'),
        attempts: [], cost: { spent_eur: 0, images: 0, in_flight: null }, created_at: at, updated_at: at, deadline_at: null,
        history: [{ at, event: problems.length ? 'REJECTED_INPUT' : 'CREATED', ...(problems.length ? { detail: problems } : {}) }],
        deliverable: null, delivered_at: null, decision: null, revisions_used: 0, dispute: null, flags: {},
      };
    });
    if (!created) return view(doc); // duplicate: the existing job, unchanged
    if (!problems.length && kind !== 'REVISION') await ensureHold(doc);
    return view(await load(id));
  }

  /** Reserve the credit (idempotent). No credit: the job is rejected, nothing was spent, nothing is charged. */
  async function ensureHold(job) {
    if (job.credit_state === 'HELD' || job.credit_state === 'INCLUDED' || job.credit_state === 'COMMITTED') return true;
    try {
      await credits.hold(job.tenant, job.job_id);
    } catch (error) {
      if (!(error instanceof CreditError)) throw error;
      await save(job.job_id, (j) => { j.state = JOB_STATE.REJECTED_INPUT; j.credit_state = 'NONE'; j.failure = { category: FAILURE.INPUT, code: error.code, retryable: false, message_key: 'NO_CREDIT' }; event(j, 'REJECTED_NO_CREDIT'); });
      return false;
    }
    await save(job.job_id, (j) => { j.credit_state = 'HELD'; event(j, 'CREDIT_HELD'); });
    return true;
  }

  // ---------------------------------------------------------------------------------------------------- the envelope
  /** What a runner may do. Every paid operation asks first: time left, then (inside the lane) the spend guard. */
  function makeGuard(jobId, attemptDeadline, budget) {
    const assertTime = (minMs = 0) => { if (now() + minMs > attemptDeadline) throw Object.assign(new Error('JOB_DEADLINE: the attempt has no time left for this operation'), { code: 'JOB_DEADLINE' }); };
    const mark = (kind) => save(jobId, (j) => { j.cost.in_flight = kind ? { kind, at: iso(now()) } : null; });
    const checkpoint = () => save(jobId, (j) => { const s = budget.snapshot(); j.cost.attempt_spent_eur = round4(s.reserved_eur + s.settled_eur); j.cost.attempt_images = s.images; });
    return {
      deadline_at: attemptDeadline, assertTime,
      async paid(kind, task, { minMs = 0 } = {}) {
        assertTime(minMs); await mark(kind);
        try { return await task(); } finally { await mark(null); await checkpoint(); }
      },
      /** Wraps the language/vision port: no call starts after the deadline; each call is marked in flight (a crash during it is accounted at worst case). */
      ports(ports) {
        const wrap = (fn) => (typeof fn === 'function' ? (...args) => this.paid('TEXT', () => fn(...args)) : fn);
        return { ...ports, text: wrap(ports.text), vision: wrap(ports.vision) };
      },
      /** Wraps the engines: the PAID render needs time for the provider timeout and the local checks; examine and compose are local and free. */
      engines(engines) {
        return { ...engines, render: (a) => this.paid('IMAGE', () => engines.render(a), { minMs: policy.min_ms_before_image_call }) };
      },
    };
  }

  // ---------------------------------------------------------------------------------------------------- execution
  function interpret(result, job, workdir) {
    const status = result?.status;
    if (status === RUN_STATUS.PROPOSALS_READY_FOR_OWNER) {
      const p = result.proposals?.find((x) => x.image);
      const tq = p?.technical_quality;
      if (!p || tq?.state !== 'PASS' || tq?.product_fidelity?.pass !== true || !existsSync(p.image)) return { failure: { ...classifyFailure('SCENE_NO_VARIANT_PASSED'), code: 'NO_COMPLIANT_DELIVERABLE' } };
      const bytes = readFileSync(p.image); const size = pngSize(bytes);
      if (!size || size.width !== 1080 || size.height !== 1350) return { failure: { ...classifyFailure('INTERNAL'), code: 'DELIVERABLE_FORMAT' } };
      const keep = join(root, job.job_id, 'deliverable'); mkdirSync(keep, { recursive: true });
      const dest = join(keep, `${job.job_id}.png`); copyFileSync(p.image, dest);
      return { deliverable: { image_path: dest, sha256: sha256(bytes), width: size.width, height: size.height, fidelity: { pass: true, max_level_difference: tq.product_fidelity.max_level_difference_after_removing_layers ?? null }, concept_id: p.concept?.concept_id ?? null, run_status: status, trace_path: join(workdir, 'trace.json') } };
    }
    const code = result?.error?.code ?? status ?? 'UNKNOWN';
    return { failure: { ...classifyFailure(code), code } };
  }

  async function attemptOnce(jobId) {
    // claim: QUEUED -> RUNNING, atomically; a second caller finds it claimed and does nothing
    let claimed = null;
    const t0 = now();
    await save(jobId, (j) => {
      if (j.state !== JOB_STATE.QUEUED) return j;
      const n = j.attempts.length + 1; const deadline = t0 + policy.deadline_ms;
      j.state = JOB_STATE.RUNNING; j.deadline_at = iso(deadline);
      j.attempts.push({ n, started_at: iso(t0), ended_at: null, outcome: null, failure: null, cost_eur: 0, workdir: join(root, j.job_id, `attempt-${n}`) });
      event(j, 'ATTEMPT_STARTED', { attempt: n });
      claimed = { n, deadline, workdir: j.attempts.at(-1).workdir, spentBefore: j.cost.spent_eur, imagesBefore: j.cost.images };
      return j;
    });
    if (!claimed) return null;
    const job = await load(jobId);
    const remaining = round4(policy.max_cost_eur - claimed.spentBefore);
    if (remaining < (claimed.n === 1 ? 0 : policy.min_budget_for_attempt_eur)) {
      return finishAttempt(jobId, claimed, { failure: { ...classifyFailure('JOB_BUDGET'), code: 'JOB_BUDGET_EXHAUSTED' } }, 0, 0);
    }
    mkdirSync(claimed.workdir, { recursive: true });
    const budget = new SpendGuard({ maxSpendEur: remaining, maxImages: Math.max(0, policy.max_image_calls * policy.variants - claimed.imagesBefore), maxVideoSeconds: 0 });
    const guard = makeGuard(jobId, claimed.deadline, budget);
    let outcome; let timer;
    const deadlineHit = new Promise((resolve) => { timer = setTimeout(() => resolve({ failure: { ...classifyFailure('JOB_DEADLINE'), code: 'JOB_DEADLINE' } }), Math.max(1, claimed.deadline - now())); timer.unref?.(); });
    try {
      outcome = await Promise.race([
        runner({ job, attempt: claimed.n, workdir: claimed.workdir, budget, guard }).then((result) => interpret(result, job, claimed.workdir), (error) => ({ failure: { ...classifyFailure(error?.code ?? error?.name), code: String(error?.code ?? error?.name ?? 'RUNNER_ERROR').slice(0, 80) } })),
        deadlineHit,
      ]);
    } finally { clearTimeout(timer); }
    const s = budget.snapshot();
    return finishAttempt(jobId, claimed, outcome, round4(s.reserved_eur + s.settled_eur), s.images);
  }

  async function finishAttempt(jobId, claimed, outcome, spentThisAttempt, imagesThisAttempt) {
    if (outcome.deliverable) {
      await save(jobId, (j) => {
        const a = j.attempts.at(-1); Object.assign(a, { ended_at: iso(now()), outcome: 'DELIVERED', cost_eur: spentThisAttempt });
        j.cost = { spent_eur: round4(claimed.spentBefore + spentThisAttempt), images: claimed.imagesBefore + imagesThisAttempt, in_flight: null };
        j.state = JOB_STATE.DELIVERED; j.deliverable = outcome.deliverable; j.delivered_at = iso(now()); j.failure = null; j.credit_state = j.kind === 'REVISION' ? 'INCLUDED' : 'COMMIT_PENDING';
        event(j, 'DELIVERED', { attempt: claimed.n });
      });
      await settleCredit(jobId);
      return 'DELIVERED';
    }
    const f = outcome.failure;
    await save(jobId, (j) => {
      const a = j.attempts.at(-1); Object.assign(a, { ended_at: iso(now()), outcome: 'FAILED', failure: { category: f.category, code: f.code }, cost_eur: spentThisAttempt });
      j.cost = { spent_eur: round4(claimed.spentBefore + spentThisAttempt), images: claimed.imagesBefore + imagesThisAttempt, in_flight: null };
      j.state = JOB_STATE.FAILED; j.failure = { category: f.category, code: f.code, retryable: f.retryable, message_key: f.category };
      event(j, 'ATTEMPT_FAILED', { attempt: claimed.n, category: f.category, code: f.code });
    });
    await settleCredit(jobId);
    return 'FAILED';
  }

  /** Finish the credit operation a terminal job still owes (also run by recover() after a crash): delivered -> commit, any other end -> release. Idempotent. */
  async function settleCredit(jobId) {
    const j = await load(jobId);
    if (j.kind === 'REVISION' || j.credit_state === 'NONE' || j.credit_state === 'INCLUDED') return;
    if (j.state === JOB_STATE.DELIVERED && j.credit_state !== 'COMMITTED') {
      await credits.commit(j.tenant, j.job_id);
      await save(jobId, (x) => { x.credit_state = 'COMMITTED'; event(x, 'CREDIT_COMMITTED'); });
    } else if ((j.state === JOB_STATE.FAILED || j.state === JOB_STATE.CANCELLED) && j.credit_state !== 'RELEASED') {
      await credits.release(j.tenant, j.job_id);
      await save(jobId, (x) => { x.credit_state = 'RELEASED'; event(x, 'CREDIT_RELEASED'); });
    }
  }

  /** Run the job to a terminal state: the first attempt, then ONE automatic further attempt for a technical failure the budget and the attempt limit allow. Idempotent per job. */
  function execute(jobId) {
    if (running.has(jobId)) return running.get(jobId);
    const task = (async () => {
      let job = await load(jobId);
      if (TERMINAL.has(job.state)) return view(job);
      if (job.kind !== 'REVISION' && !(await ensureHold(job))) return view(await load(jobId));
      for (;;) {
        const outcome = await attemptOnce(jobId);
        job = await load(jobId);
        if (outcome === null) return view(job); // claimed elsewhere
        if (job.state !== JOB_STATE.FAILED || !job.failure.retryable || job.failure.category === FAILURE.TIMEOUT) return view(job);
        if (job.attempts.length >= policy.max_attempts || policy.max_cost_eur - job.cost.spent_eur < policy.min_budget_for_attempt_eur) return view(job);
        // the credit was released with the failed attempt: hold it again for the next one, or stop (never run an attempt without a held credit)
        if (job.kind !== 'REVISION') { try { await credits.hold(job.tenant, job.job_id); } catch (e) { if (e instanceof CreditError) return view(job); throw e; } }
        await save(jobId, (j) => { j.state = JOB_STATE.QUEUED; j.credit_state = j.kind === 'REVISION' ? 'INCLUDED' : 'HELD'; event(j, 'AUTO_RECOVERY', { next_attempt: j.attempts.length + 1 }); });
      }
    })().finally(() => running.delete(jobId));
    running.set(jobId, task);
    return task;
  }

  /** The customer's free retry of a failed job: the same request, the same input copy, a fresh credit hold; bounded by the attempt limit and what is left of the job budget. */
  async function retry(jobId) {
    const j = await load(jobId);
    if (j.state !== JOB_STATE.FAILED) throw new JobError('NOT_RETRYABLE', 'only a failed job can be retried');
    if (!j.failure?.retryable) throw new JobError('NOT_RETRYABLE', `this failure (${j.failure?.category}) cannot be retried`);
    if (j.attempts.length >= policy.max_attempts) throw new JobError('ATTEMPTS_EXHAUSTED', 'the attempt limit of this job is reached');
    if (policy.max_cost_eur - j.cost.spent_eur < policy.min_budget_for_attempt_eur) throw new JobError('JOB_BUDGET_EXHAUSTED', 'the job budget cannot cover another attempt');
    await save(jobId, (x) => { x.state = JOB_STATE.QUEUED; x.credit_state = x.kind === 'REVISION' ? 'INCLUDED' : 'PENDING'; x.failure = null; event(x, 'RETRY_REQUESTED'); });
    return execute(jobId);
  }

  async function cancel(jobId) {
    await save(jobId, (j) => { if (j.state === JOB_STATE.QUEUED) { j.state = JOB_STATE.CANCELLED; event(j, 'CANCELLED'); } });
    await settleCredit(jobId);
    return view(await load(jobId));
  }

  // ---------------------------------------------------------------------------------------------------- restart
  /**
   * Safe restart. Called when the process starts, BEFORE any new work: this process owns the store, so every job still RUNNING is an orphan. It is closed as interrupted (its credit released,
   * its in-flight paid call accounted at worst case, the customer may retry for free), and every terminal job that still owes a credit operation gets it. Returns the QUEUED job ids to resume.
   */
  async function recover() {
    const report = { interrupted: [], credits_settled: [], queued: [] };
    for (const key of await jobs.keys('job-')) {
      const id = key.slice(4); const j = await jobs.get(key);
      if (j.state === JOB_STATE.RUNNING) {
        const inFlight = j.cost.in_flight;
        await save(id, (x) => {
          const worst = inFlight ? (inFlight.kind === 'IMAGE' ? policy.worst_case_image_call_eur : policy.worst_case_text_call_eur) : 0;
          const a = x.attempts.at(-1); const attemptSpent = round4((x.cost.attempt_spent_eur ?? 0) + worst);
          Object.assign(a, { ended_at: iso(now()), outcome: 'INTERRUPTED', failure: { category: FAILURE.INTERNAL, code: 'JOB_INTERRUPTED' }, cost_eur: attemptSpent });
          x.cost = { spent_eur: round4((x.cost.spent_eur ?? 0) + attemptSpent), images: (x.cost.images ?? 0) + (x.cost.attempt_images ?? 0) + (inFlight?.kind === 'IMAGE' ? policy.variants : 0), in_flight: null };
          x.state = JOB_STATE.FAILED; x.failure = { category: FAILURE.INTERNAL, code: 'JOB_INTERRUPTED', retryable: true, message_key: FAILURE.INTERNAL };
          event(x, 'INTERRUPTED_BY_RESTART', inFlight ? { in_flight: inFlight.kind } : null);
        });
        report.interrupted.push(id);
      }
      const fresh = await jobs.get(key);
      if (TERMINAL.has(fresh.state) && fresh.kind !== 'REVISION' && ((fresh.state === JOB_STATE.DELIVERED && fresh.credit_state !== 'COMMITTED') || ((fresh.state === JOB_STATE.FAILED || fresh.state === JOB_STATE.CANCELLED) && fresh.credit_state !== 'RELEASED' && fresh.credit_state !== 'NONE'))) {
        await settleCredit(id); report.credits_settled.push(id);
      }
      if (fresh.state === JOB_STATE.QUEUED) report.queued.push(id);
    }
    return report;
  }

  // ---------------------------------------------------------------------------------------------------- after delivery
  /** The customer's decision on a delivered image (feeds "cost per approved image"). */
  async function decide(jobId, decision) {
    if (!['ACCEPTED', 'REJECTED'].includes(decision)) throw new TypeError('decision');
    await save(jobId, (j) => { if (j.state !== JOB_STATE.DELIVERED) throw new JobError('NOT_DELIVERED', 'only a delivered job can be decided'); j.decision = decision; event(j, `DECISION_${decision}`); });
    return view(await load(jobId));
  }

  /** ONE free revision per delivered job: a child job that costs no credit. Its content (deterministic adjustments inside the paid scene) is the runner's business. */
  async function requestRevision(jobId, note) {
    let allowed = false;
    await save(jobId, (j) => {
      if (j.state !== JOB_STATE.DELIVERED || j.kind !== 'CREATION') throw new JobError('NOT_REVISABLE', 'only a delivered creation can be revised');
      if (j.dispute) throw new JobError('NOT_REVISABLE', 'a disputed job cannot be revised');
      if (j.revisions_used >= policy.max_revisions_per_job) throw new JobError('REVISION_LIMIT', 'the free revision of this job was already used');
      j.revisions_used += 1; allowed = true; event(j, 'REVISION_REQUESTED');
    });
    if (!allowed) return null;
    const parent = await load(jobId);
    return submit({ tenant: parent.tenant, idempotency_key: `revision-${jobId}-${parent.revisions_used}`, kind: 'REVISION', revision_of: jobId, revision_note: String(note ?? '').slice(0, 500),
      request: { category: parent.request.category, locale: parent.request.locale, objective: parent.request.objective, run_input: parent.request.run_input, photo_path: parent.request.photo_path } });
  }

  /** ONE dispute per delivered job, inside the window. PRODUCT_ALTERED is refunded at once and flagged for safety review; the others wait for the operator. */
  async function openDispute(jobId, reason, detail = '') {
    if (!Object.values(DISPUTE_REASON).includes(reason)) throw new TypeError('dispute reason');
    await save(jobId, (j) => {
      if (j.state !== JOB_STATE.DELIVERED || j.kind !== 'CREATION') throw new JobError('NOT_DISPUTABLE', 'only a delivered creation can be disputed');
      if (j.dispute) throw new JobError('DISPUTE_LIMIT', 'this job already has a dispute');
      if (now() > Date.parse(j.delivered_at) + policy.dispute_window_days * 86400000) throw new JobError('DISPUTE_WINDOW_CLOSED', 'the dispute window is closed');
      j.dispute = { reason, detail: String(detail).slice(0, 500), opened_at: iso(now()), state: 'OPEN', resolution: null };
      event(j, 'DISPUTE_OPENED', { reason });
    });
    if (reason === DISPUTE_REASON.PRODUCT_ALTERED) return resolveDispute(jobId, { decision: 'REFUND', reason: 'AUTOMATIC: product alteration claimed', flagSafetyReview: true });
    return view(await load(jobId));
  }

  async function resolveDispute(jobId, { decision, reason = '', flagSafetyReview = false }) {
    if (!['REFUND', 'REJECT'].includes(decision)) throw new TypeError('decision');
    const j = await load(jobId);
    if (!j.dispute) throw new JobError('NO_DISPUTE', 'no dispute on this job');
    if (decision === 'REFUND') await credits.refund(j.tenant, j.job_id);
    await save(jobId, (x) => {
      x.dispute.state = decision === 'REFUND' ? 'RESOLVED_REFUNDED' : 'RESOLVED_REJECTED'; x.dispute.resolution = { decision, reason: String(reason).slice(0, 500), at: iso(now()) };
      if (decision === 'REFUND') x.credit_state = 'REFUNDED';
      if (flagSafetyReview) x.flags.safety_review = true;
      event(x, 'DISPUTE_RESOLVED', { decision });
    });
    return view(await load(jobId));
  }

  // ---------------------------------------------------------------------------------------------------- reading
  function view(job) {
    const locale = job.request?.locale ?? 'fr';
    const key = job.state === JOB_STATE.DELIVERED ? 'DELIVERED' : job.failure?.message_key ?? null;
    return { ...job, customer_message: key ? customerMessage(key, locale) : null };
  }

  return Object.freeze({ submit, execute, retry, cancel, recover, decide, requestRevision, openDispute, resolveDispute, get: async (id) => view(await load(id)), list: async () => Promise.all((await jobs.keys('job-')).map((k) => jobs.get(k))) });
}

/**
 * The production runner over the EXISTING pipeline. `build` assembles one attempt from the job's immutable request: { input, ports, engines, runOptions } (the ports and engines of
 * connectProviders / createSceneEngine, constructed with `budget`, the attempt's spend guard). This function only adds the envelope guards and calls runAutonomous.
 */
export function createCreatorRunner({ build, run = runAutonomous }) {
  return async ({ job, attempt, workdir, budget, guard }) => {
    const built = await build({ job, attempt, workdir, budget });
    return run({ input: built.input, ports: guard.ports(built.ports), engines: guard.engines(built.engines), workdir, produce: 'SELECTED', maxRepairCalls: JOB_POLICY.max_repairs, reservedRepairs: JOB_POLICY.reserved_repairs, maxHeadlineCalls: JOB_POLICY.max_headline_calls, ...(built.runOptions ?? {}) });
  };
}

export { CREDIT };
