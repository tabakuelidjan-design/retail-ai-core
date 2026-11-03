# Nordla Créateur — commercial delivery reliability: readiness assessment (2026-11-03)

Scope: audit only. No code change, no paid call, no new plan, no Shopify change, no deployment. Evidence: the code in `retail-ai-core-creator-benchmark-wt` at `bb9d695`, the six real attempts, and `docs/creative-autonomy/*`.

## 0. Verdict
**Not sellable today.** Real track record: **0 deliveries in 6 real runs**, no run has reached the image provider since the current scene engine. Every failure so far was an *ordinary contract/format* problem, none was a safety stop. The pipeline's safety side is strong; its delivery side (job, credit, history, recovery, metrics) mostly does not exist as a product yet. The Créateur screen (`src/creative-autonomy/creator/app.js`) is explicitly a **simulated-providers demonstration server holding creations in memory**.

## 1. The workflow, request to usable image, and what stops it

| # | Phase | Can stop delivery | Class | Today |
|---|---|---|---|---|
| 1 | Intake: product + variant, verified photo, objective, locale | brief incomplete, unverified claim, photo not usable or not cleared, media authorisation missing | SAFETY / INPUT | stops cleanly (`STOPPED_BRIEF_INCOMPLETE`, clearance refused). No customer message, no credit concept |
| 2 | Examination (local cut-out) | photo unusable | INPUT | concept-only result |
| 3 | FRAME / IDEATE / SELECT (text model) | JSON unreadable, field too long/format, wrong concept count, tie, no concept above the bar | TECHNICAL (all but "no concept") | tie, length, local JSON slips now recovered locally; 1 protocol re-ask; 2 repairs per job; "no concept above the bar" = honest stop |
| 4 | ART_DIRECT / STAGE (text model) | forbidden decor, invented capability, headline >8 words or figure, prop reason outside concept, repair budget exhausted | MIXED: brand rules are SAFETY; headline/reason wording is TECHNICAL | 1 repair naming all violations; 1 fallback concept; headline still a hard stop (see 4) |
| 5 | Text provider | 429/5xx/timeout (120 s, 240 s director), call cap (7), spend cap | PROVIDER / BUDGET | **no retry**: any provider error ends the job |
| 6 | Image provider (one paid call, 3 variants) | 429/5xx/timeout, content refusal, bad response, expired result URL, spend cap | PROVIDER | **no retry by design** ("attempts: 1"); failure settles conservatively in the ledger |
| 7 | Local variant checks | product not found / moved / ghost edge / duplicate; unmeasurable | SAFETY (fail closed) | all three variants rejected = `SCENE_NO_VARIANT_PASSED`, paid and nothing delivered |
| 8 | Compose + fidelity proof | pixels of the product differ | SAFETY | reported, never waived |
| 9 | Critic / refine | critic down, weak concept | TECHNICAL / OPINION | non-fatal (delivered flagged "not measured") |
| 10 | Output handling | store/download failure, file integrity | TECHNICAL | URL fetch uses `redirect: error` + timeout; no retry, no durable store in the demo |
| 11 | Owner review | none (human) | n/a | accept / revise / reject recorded, `published: false` |

### Separation
- **Mandatory safety stops (never auto-recovered by relaxing a rule):** brief/claims, media authorisation and clearance, brand-forbidden elements, invented capabilities, product not found/moved/duplicated/ghost, fidelity proof, spend and call caps, ledger unavailable (fail closed).
- **Ordinary technical problems that must recover automatically:** malformed/oversized/mis-wrapped model output, tie between valid concepts, transient 429/5xx/timeouts, a weak concept, a crashed batch check, an unreachable result URL, critic failure, a worker/process crash mid-job.
- **Special case, commercially the largest leak:** all three paid variants rejected on quality/safety. The rejection must stay (no weakening); the *recovery* (one bounded regeneration) and the *credit treatment* are what is missing.

## 2. What exists / what is missing

| Need | State |
|---|---|
| Stage-level recovery (patch repair, tie-break, fallback concept, local fit of prose/JSON, full-violation repair) | **Implemented, offline-proven**; real-model proof only for ART_DIRECT repair |
| Spend control: per-run ceiling, reservation ledger (Supabase RPC, atomic, fail closed), call caps, one-attempt registry | **Implemented** |
| Evidence per run: `trace.json`, every model request/response, repair journal, ledger events | **Implemented** (strong audit trail) |
| Replay of recorded answers offline | **Implemented** (`creative-autonomy-replay.mjs`) |
| Job envelope (max wall time, max internal cost, max attempts per **job**) | **Partial**: per-call timeouts and per-run cost ceiling exist; no job deadline, no job-level attempt budget |
| Provider retry policy | **Missing** (none by design for trials) |
| Durable job record, immutable request snapshot, resumable progress | **Missing**: the Creator app keeps creations in an in-memory `Map`; the runner has `progress` per stage but nothing persists or resumes |
| Customer deliverable credit (hold / commit / release) | **Missing**: no entitlement or credit code outside finance/activation |
| Failure taxonomy as data + customer-facing messages | **Missing** (error codes exist, no category field, no customer wording) |
| Production metrics (completion, time, cost per approved image, recovery, categories) | **Missing as aggregation**; raw data exists in traces and ledger |
| Release gate harness (fault injection, language/product matrix, real shadow runs) | **Missing** (unit/e2e tests exist, 1,051 pass; no gate) |
| Image stage proven on the real provider with current code | **Not demonstrated** |
| Concurrency / queue | **Missing** (demo runs one job at a time) |

## 3. Bounded recovery strategy (proposal, per job)

| Bound | Proposed V1 value | Notes |
|---|---|---|
| Wall time | 8 min hard deadline; progress visible; at expiry the job ends `FAILED_TIMEOUT`, credit released | measured so far: ~97 s to STAGE; image duration unmeasured |
| Internal cost | job ceiling **€0.25** (expected ≈ €0.11 per the plan; today's per-run ledger ceiling is €0.50 and conservative) | revise after real data |
| Text calls | ≤ 9 (today 7, too tight once a fallback follows repairs) | |
| Repairs | ≤ 2 per job (unchanged), each naming every violation | |
| Fallback concept | ≤ 1, before any image (unchanged) | |
| Provider transient errors (text) | ≤ 2 retries, exponential 2 s / 8 s, only for 429/5xx/timeout, never for contract errors | counts against time and cost |
| Image provider transient errors | ≤ 1 retry **only when the provider reports no generation happened** (4xx throttle, connect error); a timeout after send is settled as spent and not retried | owner decision on cost risk |
| All variants rejected (non-fidelity reasons) | ≤ 1 regeneration (one more paid call, 3 variants) inside the cost ceiling; fidelity/ghost/duplicate rejections do **not** loosen thresholds | owner decision |
| Total image purchases | ≤ 2 per job | |
| Candidate-pool pattern for hard-rule copy | ask for 3 headline candidates in the same STAGE call, pick the first that passes all rules deterministically | zero extra cost; removes the most likely remaining stop (headline) without cutting customer copy |

Terminal states: `DELIVERED`, `FAILED_SAFETY` (explained, no credit), `FAILED_TECHNICAL` (after bounds, no credit, retry offered at no charge), `REJECTED_INPUT` (before any spend, no credit), `CANCELLED`. Every state keeps the full history.

## 4. Credit and history rules (essential)
1. **Credit hold** when the job is created, **commit only at `DELIVERED`** (image passed every automated check and was shown to the customer), **release in every other terminal state**, idempotent on `job_id` (a duplicate call never charges twice). The existing reservation ledger (`RESERVED/SUCCEEDED/FAILED/CANCELLED`) is the pattern to copy for a second counter.
2. A customer-visible retry of a failed job reuses the **same request snapshot** and the saved stage answers (replay), so nothing is retyped and no credit is taken twice.
3. Immutable request snapshot: product id, variant, photo sha-256, objective, locale, brand, plan limits. History: status transitions with timestamps, step outcomes, costs, repair journal, failure category, delivered images.
4. Internal cost of failed jobs is a business cost, tracked per category, never billed.

## 5. Metrics (definitions)
- **Completion rate** = DELIVERED / (jobs from supported, valid requests). Denominator excludes `REJECTED_INPUT`, which is reported separately.
- **Time to delivery** = created → DELIVERED; report p50 / p95.
- **Internal cost per job** and **per approved image** = total job cost (incl. failed and retried work) / images the customer accepted.
- **Recovery rate** = jobs that hit ≥ 1 automatic recovery and still delivered / jobs that hit ≥ 1 recovery.
- **Failure categories:** SAFETY_*, CONTRACT_*, PROVIDER_*, QUALITY_*, BUDGET_*, INPUT_*, INTERNAL_* (each existing error code mapped to exactly one).
- **Safety escapes** (a delivered image that violates fidelity or brand): target **0**, tracked separately and absolute.
- **First-pass acceptance rate** (customer accepts without revision): measured, no target until data exists. Completion is not aesthetic satisfaction.
All sources already exist (trace, ledger, journals); only aggregation is missing.

## 6. Commercial release gate
Targets apply to valid, supported requests; no gate may be passed by weakening fidelity or safety.
- **G0 offline (free):** every injected fault (429, 5xx, timeout, malformed JSON, oversized text, truncated image, expired URL, process crash mid-job, ledger down, duplicate submit) ends in a defined terminal state with the correct credit outcome; all recorded real answers replay with 0 uncontrolled stops; property/mutation tests on every stage contract.
- **G1 simulated matrix (free):** ≥ 3 products (existing: black power bank, TYESO bottle, a gift box), languages FR / NL / EN, ≥ 200 jobs, with realistic model responses (including the six real failure shapes), ≥ 99.5% completion, 0 safety escapes.
- **G2 real shadow (paid, needs your GO and a budget):** 30 real jobs first (≈ €3.3 expected; ≈ €14 at today's conservative ledger) to expose systematic problems, then 300. **Statistics:** 0 failures in 300 gives ≈ 99% as the 95% lower bound; 2 failures in 300 gives about 97.6%. So "99%" is only *demonstrable* with ~300 runs and essentially no failures; with fewer runs it is an estimate, not proof. Expected cost of 300 jobs ≈ €33 (ledger-conservative up to ≈ €140).
- **G3 limited release:** a few paying customers, credits enforced, metrics live, kill switch.

## 7. Prioritised plan

### V1 essential (minimum before selling)
1. **Job envelope** in the runner: deadline, cost, attempt budget, terminal states (small).
2. **Failure taxonomy** field + customer wording (small).
3. **Candidate-pool for the headline** (small, free, removes the likeliest remaining stop).
4. **Durable job record** with immutable request snapshot, step checkpoints, resume from saved answers (medium; Supabase, same pattern as the ledger).
5. **Credit hold / commit / release** tied to the job (medium; depends on 4).
6. **Retry policy** for transient provider errors and **one bounded regeneration** when all variants are rejected (small-medium; owner decision on cost).
7. **Intake validation** of supported requests before any spend (small; partly exists).
8. **Metrics aggregation** report from traces and ledger (small).
9. **Gate harness** G0/G1 with fault injection (medium), then G2.
10. **Customer failure screen**: reason in plain words, one-click retry, nothing retyped (small).
11. Proof of the **image stage on the real provider with the current code** (inside G2).

### V2 optional
Second image provider or model fallback; job queue and concurrency; cheaper text model after quality data; critique-driven automatic refinement; prompt tuning from accepted/rejected data; per-tier SLAs; alerting on category drift; caching beyond the existing examination cache.

## 8. Smallest reliable path
Items 1, 2, 3, 7, 8 are small and independent and do not touch safety. Items 4 → 5 are the real build and unlock selling (credits and history). Item 6 needs your cost decision. Then G0/G1 (free), then G2 at 30 jobs, then 300. No large rewrite is needed: the runner, ledger, trace and replay are reusable.

## 9. Decisions needed from you (none block this assessment)
1. Per-job internal cost ceiling (proposed €0.25) and time ceiling (8 min).
2. Allow one automatic image retry on a transient error and one regeneration when all variants are rejected?
3. Credit commit moment: at delivery of an image passing automated checks (proposed) or at customer acceptance?
4. Budget for G2 (30 then 300 real jobs).
5. Languages and products that count as "supported" for the 99% target.
