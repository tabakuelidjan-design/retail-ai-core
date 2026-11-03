# Nordla Créateur — commercial V1 reliability layer (2026-11-03)

Implements the minimal V1 essentials of `CREATOR-COMMERCIAL-READINESS-ASSESSMENT.md` with the owner's provisional policies. Offline only: no paid call, no Shopify change, no deployment. Code: `src/creative-jobs/` (new, isolated), `src/creative-autonomy/scene-engine.js` (two opt-in switches, off by default), tests `test/creative-jobs.test.js`, `test/creative-scene.test.js`.

## 1. Billing check (done before coding)
Source: Alibaba Cloud Model Studio image FAQ (searched 2026-11-03): *only successfully generated images are billed; failed requests are not*. The page does not define "failed request" for 429/5xx, so the retry rule is deliberately narrower than the documented rule.

| Event | Billed? | Retry? |
|---|---|---|
| HTTP 429 throttle (`Throttling*`, `LimitRequests`) | no generation happened | **yes, once** |
| HTTP 500 / 502 / 503 error response | no output returned | **yes, once** |
| 429 `AllocationQuota`, `*Overdue`, 401/403, 400 | account/request problem | no |
| Client timeout, dropped request, HTTP 504 | **unknown: generation may have finished** | **no** (accounted as spent) |
| Failure after the response (download, validation, storage) | **yes, generated** | **no** |

Worst case per job, with the repo's price table (1080x1350 = 1K tier, USD 0.03438/image + 0.00275/input, USD = EUR, i.e. conservative): one image call of 3 variants = **EUR 0.106**; observed text of a full run ≈ EUR 0.016 (7 calls). Two image calls + text = 0.212 + ≤ 0.038 = **0.25**. A failed call stays *held* in the spend guard (counted as spent), so a retry and a regeneration can never both happen, and a third image call is refused by the guard before it is sent. Policies are therefore financially compatible with the EUR 0.25 ceiling *only because the guard counts held amounts*; that is tested.

## 2. Policies (as implemented, `src/creative-jobs/policy.js`)
- Deadline **8 min per attempt** (cooperative: no paid operation starts after it; the paid image render also needs 180 s left; a hard race ends the attempt as TIMEOUT).
- Cost **EUR 0.25 per job**, all attempts, failed and interrupted work included; each attempt gets only what is left; a further attempt needs ≥ 0.14 left.
- **2 attempts** (one automatic for technical failures, TIMEOUT excluded; or one free customer retry), **2 image calls**, 2 repairs per attempt.
- Transient image error: **1 retry**, only for the billing-safe set above. All variants rejected: **1 regeneration** (another seed, the same checks, no threshold relaxed), only if at least one variant was really measured and the guard accepts the cost.
- Credit: **held at job creation, committed only when a compliant deliverable exists** (passed fidelity proof, technical PASS, 1080x1350 file with hash), **released in every other end**, all idempotent on the job id; revisions never consume one.
- Scope: POWER_BANK, TUMBLER, GIFT_BOX, UV_PERSONALIZED_GIFT; fr, en. Anything else is rejected before any spend, no credit.
- **Revision policy:** one free revision per delivered creation (deterministic adjustments inside the paid scene, no credit, no image call); a new scene is a new job.
- **Dispute policy:** one per delivered creation, within 7 days. `PRODUCT_ALTERED`: credit refunded at once, job flagged for safety review. `UNUSABLE_QUALITY`, `NOT_AS_BRIEFED`, `OTHER`: operator decision (target 2 working days), refund or reject with a reason in the history.

## 3. What was built
| Piece | File | Notes |
|---|---|---|
| Durable store (atomic write, serialised update, corrupt = error) | `store.js` | file store + memory store, one contract |
| Credit ledger (hold / commit / release / refund) | `credits.js` | idempotent, concurrency-safe in one process |
| Job service: idempotent submit (deterministic id), immutable input copy + hash, envelope guards, auto-recovery, free retry, cancel, restart recovery, revision, dispute, decision | `service.js` | wraps the EXISTING `runAutonomous`; `createCreatorRunner` is the production adapter |
| Failure taxonomy + customer messages FR/EN | `policy.js` | every code → exactly one category |
| Billing-safe retry + bounded regeneration | `scene-engine.js` | opt-in (`retryTransient`, `regenerate`), default behaviour unchanged |
| Metrics (completion, time p50/p95, cost per job / approved image, recovery, categories, safety escapes) | `metrics.js`, `scripts/creator-job-metrics.mjs` | from the job documents |

Reused unchanged: runner, spend guard, ledger events, traces, replay, all fidelity and brand checks.

## 4. Remaining commercial blockers (honest list)
1. **Production store.** The job and credit stores are files owned by ONE process. Selling needs the Supabase implementation of the same two contracts (atomic credit RPCs like `creative-ledger`), because several instances or a restart on another machine would break the single-writer assumption.
2. **No real-provider proof.** Retry and regeneration are proven against a simulated provider only. The image stage has not run with the current code on the real provider (0 of 6 real runs reached it). Needs your GO for a first paid run, then the 30/300-job shadow gate.
3. **Wiring.** `createCreatorRunner` needs a production `build` that assembles connectProviders + createSceneEngine for a job (with `retryTransient` and `regenerate` on, `maxImageCalls: 2`, the job's spend guard). The Créateur screen still uses its in-memory demo store and simulated mode (NDR-D02).
4. **Revision execution.** The revision job is created, budgeted and free of credit, but the runner that performs a deterministic revision inside the paid scene is not wired to `kind: REVISION`.
5. **Customer surface.** No screen shows job state, history, the failure message or a "retry" button yet; no operator screen for disputes.
6. **Headline candidate pool** (free, removes the most likely remaining STAGE stop) is not built; a nine-word headline still costs a repair.
7. **Metrics are computed on demand**, not exported to a dashboard or alert.
8. **Unmeasured:** real image-stage duration and cost, real first-pass acceptance, how often all variants are rejected on real products. The 8-minute and EUR 0.25 limits are provisional until measured.
9. Test state (full repository, 4047 tests): 4024 pass, 16 fail, all pre-existing and unrelated, verified on the committed baseline where checked: 6 typography tests (Pillow on this machine), 8 China Sourcing files/tests (Node 24 required), and the Creator demo test (local ECONNRESET, fails identically without these changes). New: 20 job-layer tests (`creative-jobs.test.js`) and 9 real-pipeline tests (`creative-scene.test.js`: retry, regeneration, job completion, recovery, failure, duplicates).
