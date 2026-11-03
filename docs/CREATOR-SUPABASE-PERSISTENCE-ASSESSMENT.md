# Nordla Créateur — Supabase persistence: integration assessment (2026-11-03)

Assessment only. Nothing is implemented, no migration is written or applied, no Supabase project is touched. Basis: `src/creative-jobs/*` (a9e424f), the existing creative ledger (`supabase/migrations/20261102120000_creative_media_policy_spend_ledger.sql`, `src/creative-autonomy/creative-ledger.js`, `docs/creative-autonomy/creative-ledger.md`) and the real-PostgreSQL bench (`test/pg/`).

## 1. Verdict
Feasible and low-risk **if it copies the pattern the creative ledger already proved** (additive tables, `SECURITY DEFINER` functions, advisory locks, RLS locked, a `test/pg` suite on real PostgreSQL 17). Three things are NOT a straight port and must be designed, not translated: **credits must become SQL functions** (not a JSON document), **recovery must move from "this process owns everything" to leases**, and **files (customer photo, deliverable) need a durable object store**, which the job layer does not have today.

## 2. What exists today and what each part needs

| Concern | Today (file/memory store, one process) | Supabase need |
|---|---|---|
| Idempotent create | job id = hash(tenant, idempotency key); `store.update` find-or-create serialised in memory | `unique (merchant_id, idempotency_key)` + `insert ... on conflict do nothing` returning the row; `request_hash` mismatch refused in SQL |
| Job updates | `store.update(key, fn)` read-modify-write, atomic only inside one process | **compare-and-swap** on a `version` column with bounded retry (PostgREST has no JS-function transaction); or one RPC per transition |
| Credits | JSON doc per tenant (`holds` map + `events` array) | **tables + RPCs**: a single JSON doc would be a write hot spot and grow without bound |
| Restart recovery | `recover()` treats EVERY `RUNNING` job as orphaned | **lease** (`lease_owner`, `lease_expires_at`, heartbeat); only expired leases are recovered; otherwise a second instance would kill a healthy job |
| In-flight paid call accounting | `cost.in_flight` written before/after each paid call | same field, written by the lease heartbeat path; recovery adds the worst case (€0.107 image, €0.01 text) exactly as now |
| Spend control | per-attempt `SpendGuard` in memory | **also reserve in the existing `creative_spend_reservations`** (run id = `job_id:attempt`) so monthly caps, `RECONCILE_REQUIRED` and stale reconciliation already proven there apply to Créateur jobs |
| History | `history[]` inside the job doc | append-only `creator_job_events` table (never a growing array) |
| Files | local paths (`photo_path`, `deliverable.image_path`, `workdir`) | **private Storage bucket** (or the existing output store), job rows keep `object_path + sha256`; local `workdir` stays a scratch/evidence folder |
| Tenant isolation | string tenant id | `merchant_id uuid references merchants(id)` first in every key; RLS on; `service_role` `execute` only, no `anon`/`authenticated` |

## 3. Proposed schema (additive, nothing existing touched)
- `creator_jobs(merchant_id, job_id, idempotency_key, kind, revision_of, request_hash, state, request jsonb, failure jsonb, credit_state, attempts jsonb, cost jsonb, deliverable jsonb, lease_owner, lease_expires_at, version int, created_at, updated_at)`; PK `(merchant_id, job_id)`; unique `(merchant_id, idempotency_key)`; trigger: `request`, `request_hash`, `idempotency_key` immutable, terminal states final except the one declared retry transition (`FAILED -> QUEUED`), no delete.
- `creator_job_events(merchant_id, job_id, seq, at, event, detail)` append-only trigger.
- `creator_credit_accounts(merchant_id pk, balance int check >= 0)`, `creator_credit_holds(merchant_id, job_id pk, state, since, settled_at, refunded_at)`, `creator_credit_events` append-only.
- Functions (all `security definer`, `set search_path = ''`, advisory lock per merchant like `creative_spend_lock`): `creator_credit_grant/hold/commit/release/refund` (identical semantics to `credits.js`: idempotent, `INSUFFICIENT_CREDIT`, never negative), `creator_job_create`, `creator_job_claim` (QUEUED to RUNNING with lease, one winner), `creator_job_heartbeat`, `creator_job_recover_expired` (marks INTERRUPTED, adds worst-case in-flight cost, releases credit in the same transaction).
- Application: `createSupabaseJobStore({ supabase })` (CAS `update`, same 4-method contract as `store.js`) and `createSupabaseCreditLedger({ supabase })` (RPC wrappers, same interface as `createCreditLedger`). `service.js` changes only where it assumed a single process (`recover()` becomes lease-based).

**Key design choice:** jobs as one document row with CAS (smallest change, `service.js` keeps its `update(key, fn)` style), credits as proper SQL (money). Per-transition RPCs for jobs are stronger but a larger rewrite; recommended only if the CAS retry rate proves problematic.

## 4. The four guarantees, and how each would be proven
1. **Durable jobs.** Rows survive restarts; the input photo and the deliverable are objects with a stored SHA-256 that is re-checked on read. Proof: kill the process mid-job (pg bench + the existing restart test run against the Supabase adapter) and assert the job is closed as interrupted, the input intact, a free retry succeeds.
2. **Credits.** Hold/commit/release/refund are SQL functions under a per-merchant advisory lock. Proof: 40 concurrent holds against a balance of 10 give exactly 10 holds; commit twice charges once; a crash between "delivered" and "committed" is repaired by recovery exactly once; balance can never go negative (check constraint), events are append-only.
3. **Restart recovery.** Lease TTL 90 s, heartbeat 30 s, recovery only for expired leases. Proof: two instances, one dies, the other recovers its job and only its job; a healthy long job (8-minute deadline) is never recovered because it heartbeats.
4. **Idempotency.** Unique key + `request_hash`. Proof: 50 concurrent creates with one key give one row and one hold; a different request under the same key is refused; claim races (20 concurrent) have one winner.
Plus tenant isolation (merchant A cannot see or touch B's rows through any function), grants test (no `anon`/`authenticated`), illegal-transition test.

**Method:** "same tests, two stores": parametrise the 20 job-layer tests of `test/creative-jobs.test.js` so they also run over the Supabase adapter on the PostgREST stand-in (`createPgRestClient`), exactly like `97-creative-ledger.pg.test.js` does for the spend ledger. New `98-creator-jobs.pg.test.js` for the concurrency and lease tests.

## 5. Risks and unknowns
- **The pg bench cannot run right now:** Docker Desktop's engine is not running on this machine (`dockerDesktopLinuxEngine` pipe missing). It must be started before any SQL is trusted. PGlite is explicitly not accepted by the bench README for concurrency proofs.
- **Files.** Biggest design gap: the job layer stores local paths. Needs the Storage decision below before the schema is final. Customer photos are personal/commercial data: retention and deletion rules are required (GDPR).
- **CAS contention** on a hot job (heartbeat vs. status update): keep heartbeat in its own columns/function so it never conflicts with the document version.
- **Credit grants** (purchase, plan renewal) come from billing, which does not exist; V1 would grant manually/administratively. Selling needs the billing hook.
- **Two spend ledgers** (job envelope in memory vs. `creative_spend_reservations`) must not disagree: the job reserves per attempt in the ledger and mirrors the settled amount into `cost`; the ledger stays the authority.
- **Production safety:** new tables only, additive, rollback = drop functions then tables (as the creative ledger). Per CLAUDE.md §6, applied first to a non-production Supabase branch, production only with your explicit approval.

## 6. Smallest reliable implementation path (not started)
1. Decisions below. 2. Start Docker; run `test/pg/run.mjs` to confirm the bench is green on the current migrations. 3. Migration `creator_credits` + RPCs + `98` credit tests (money first, smallest and highest value). 4. Migration `creator_jobs` + events + lease functions + CAS adapter + the shared-contract test run. 5. Storage adapter for photo/deliverable with hash re-check. 6. Switch `recover()` to leases. 7. Review, apply to a non-production Supabase branch, then your decision for production. Each step is separately committable and reversible.

## 7. Decisions needed from you before implementation
1. **Object storage** for the customer photo and the deliverable: Supabase Storage private bucket (recommended, same vendor, RLS-style policies) or another store?
2. **Retention and deletion** of customer photos and deliverables (proposal: photo and workdir deleted 30 days after the job ends, deliverable kept as long as the account, deletion on request).
3. **Which Supabase project/branch** may receive the migration for testing (non-production), and who applies it.
4. **Credit grants:** manual/administrative for V1, or a billing integration first?
5. **Lease timings** (90 s TTL / 30 s heartbeat proposed) and whether the Créateur may run on more than one instance in V1 (if not, lease logic can wait, at the cost of a hard single-instance rule).
