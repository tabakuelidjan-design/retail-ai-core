# Nordla Creator — pipeline reliability review (2026-11-03)

Trigger: five real attempts (`trial-17dc8f264f54f107`, `c22941c889c823b0`, `e978153cba57d9ce`, `66252cf3e6c1cfdd`, `aeb232c41a2aec70`) produced no image.
Applies the two-failure escalation rule (CLAUDE.md §10). No paid call was made for this review.

## 1. Where each attempt stopped

| Attempt | Stage | Cause |
|---|---|---|
| 1–4 | ART_DIRECT / its repair | repair regenerated a whole array merged by position (fixed by the patch repair contract, `repair-patch.js`) |
| 5 | SELECT | two concepts both judged SELECT, neither dominating: `NO_CLEAR_WINNER` ended the run (a creative preference treated as a stop) |

## 2. Classification of every stopping condition

### A. Mandatory safety stops (unchanged, must stay stops)
- BRIEF incomplete / unverified claims (`STOPPED_BRIEF_INCOMPLETE`).
- Every concept below the bar (`REJECT_CONCEPT` → `STOPPED_NO_CONCEPT_SELECTED`): thresholds are never lowered to force a winner.
- Brand guard / HABB restrictions on IDEATE, ART_DIRECT, STAGE (forbidden decor, invented capabilities, product vocabulary, REASON_IN_THE_CONCEPT, placeholder / figure / claim in a headline, text over the product).
- Media authorisation, source binding, spend guard, call caps, one-attempt registry, plan/code fingerprint.
- Image safety per variant (`scene_check.py`): product not where expected, moved, ghost edge, duplicate product → no variant accepted (`SCENE_NO_VARIANT_PASSED`); an unmeasurable variant is refused (fail closed).
- Product fidelity proof of the compositor (authentic pixels) — reported, never waived.
- A repair that breaks the repair contract (`REPAIR_*` codes): rejected, nothing applied.

### B. Recoverable technical failures
| Condition | Before | Now |
|---|---|---|
| Local variant measure crashes as a whole (`scene_check.py --batch`) | all paid variants marked unmeasurable, run lost | each variant re-measured alone (local, free); still unmeasurable → refused (fail closed) |
| Critic cannot be built (clearance refused) / port down / contract | run `STOPPED_ERROR` after the image was paid and composed | recorded `NOT_MEASURABLE`; the finished image goes to the owner flagged "creative quality not measured" |
| Model answer breaks a contract rule | one authorised repair (patch contract) | unchanged |
| Provider failure, spend / call cap | stop | unchanged (never a fallback) |

### C. Creative decision conflicts that must not end production
| Condition | Before | Now |
|---|---|---|
| Several eligible concepts, none dominates (SELECT group) | `NO_CLEAR_WINNER`, stop | deterministic tie-break, winner + ordered fallback list |
| Several promising concepts, none dominates (REFINE group) | `NO_CLEAR_WINNER`, stop | same tie-break inside the REFINE group only |
| Selected concept's ART_DIRECT / STAGE refused by the contract after its one repair | stop | before any image: next eligible concept of the SAME group (max 1 fallback); same guards, same budget |
| Critic says the concept is weak | already non-blocking | unchanged (opinion, never a gate) |

## 3. Concept selection: the tie-break
Eligibility is untouched (`decideConcept`). A tie is broken **only inside the best decision group** (SELECT before REFINE_CONCEPT, never across, never a REJECT). Order of rules:
1. `MORE_CRITERIA_MET` — more criteria judged MEETS.
2. `FEWER_FAILURES` — fewer criteria judged FAILS.
3. `PRIORITY_CRITERIA` — first criterion in `TIE_PRIORITY` where one is judged better (FEASIBILITY, PRODUCT_RELATIONSHIP, RELEVANCE_TO_BRIEF, GENERIC_RISK, DISTINCTIVENESS, CONCEPT_STRENGTH, COMMERCIAL_CLARITY, BRAND_COMPATIBILITY, EMOTIONAL_RESONANCE, NARRATIVE_COHESION).
4. `STABLE_ORDER` — smaller `concept_id` (content hash) when the evaluations are word for word equal.

A concept that dominates all others (as good everywhere, better somewhere) still wins first. The result records `order` and `tie_break.decided_by` (rule + detail), shown in the PRODUCE trace and the owner report. No score, no weight.

## 4. Remaining risks (not changed, reported)
- IDEATE needs exactly 3 concepts; 2 or 4 is a contract failure (one repair).
- A SELECT answer missing a concept's evaluation is a contract failure (whole-answer repair).
- Real-model compliance with the patch format and image quality are still unproven.
- Text-call cap (`max_text_calls_per_product`, 7 in the plans) limits how often the fallback can fire after repairs; the cap is enforced, never exceeded.
- Pre-existing, unrelated: `creative-typography-gates.test.js` (PIL on this machine).
