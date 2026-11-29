# Nordla Creator — V1 delivery plan and V2 backlog (2026-11-05)

Status: PLAN, nothing built from it yet. No spend, merge or deployment is authorised by this file.

## V1 scope (owner mandate)
Select a product from the Shopify catalog -> see the concept -> authorise the cost -> generate -> view -> approve -> export. Reuse the Alibaba engine and everything already built.
Kept as they are: product-fidelity proof (opaque pixels identical to the photo), spend ceiling (0.60 EUR per run), human validation, no automatic publication, standing media policy (no per-run rights question).

## Real V1 blockers (verified in the code)
| # | Blocker | Where | Minimal fix |
|---|---|---|---|
| B1 | The screen and the hub refuse any real provider (NDR-D02) | `creator/app.js` (`mode !== 'SIMULATED'` throws), `integration/index.js` (`providers.simulated !== true` -> PROVIDER_CALL_REFUSED) | OWNER decision on NDR-D02, then a `LIVE_LOCAL` mode: loopback only, one tenant (HABB), real providers, ceiling kept. No change for the hosted mode. |
| B2 | No real "world" for the screen: the demo world builds a gourde double, 3 variants, no environment-first mode | `scripts/creator-demo-world.mjs` | A `creator-live-world` builder reusing the trial's configuration: real Shopify read-only connector + catalog, `config/merchants/habb/creative-brand.json`, scene engine with `productless: true`, 2 variants, 0.60 EUR guard, Alibaba keys from the private env file (never printed). |
| B3 | A click runs the whole pipeline: no concept before the cost, no cost gate | `creator/app.js` (POST /creations -> start), `ui/creator.js` | Two steps: (1) concept = existing text-only `IDEATION_ONLY` path (a few cents, shown with its cap); (2) "Autoriser jusqu'à X EUR" button -> full run. The shown concept must be the produced one: reuse the journaled FRAME/IDEATE/SELECT responses (replay port) so the paid run does not re-draw another concept. |
| B4 | The monthly cap is lost at each restart (memory ledger) | `creative-ledger.js` (`createMemoryCreativeLedger`, `durable: false`) | Local file-backed ledger with the same interface (append-only JSON lines), loaded at start. No Supabase needed for V1 local. |
| B5 | Verified variant photo may refuse real HABB products (strict variant-exact rule) | `product-media.js` | Free read-only check of HABB's catalog: list which variants resolve. Fix only what blocks (e.g. product-level photo for a single-colour product), never loosen the rule globally. |
| B6 | Engine improvements are on the Creator branch, not in the delivery candidate | branch `creator-benchmark` (71f74667 + layout engine, uncommitted) | Merge decision by the owner (not done here). |
| B7 | Product facts shown on the ad do not come from the Shopify sheet | `run.js` writes `faits.json` without `features` | Pass 2-3 verified features (from the description, brand-guard checked) to `faits.json`. |

Not blockers: upload of a photo (HABB photos live in Shopify; upload only if a product has no verified photo -> V2), export (exists), accept/revise/reject (exists), history (exists).

## Delivery steps (each ends with a free check; any paid call needs the owner's explicit plan-and-ceiling authorisation)
1. Decide NDR-D02 for a local live mode (owner).
2. B5 read-only catalog check (free).
3. B2 + B1 live world and mode (loopback, no hosted change) + tests on doubles.
4. B4 durable local ledger + restart test.
5. B3 concept step then cost gate + UI + tests on doubles.
6. B7 features line.
7. Merge Creator branch into the delivery candidate (owner decision), full targeted suites.
8. ONE real run from the screen (owner authorises the plan id and the 0.60 EUR ceiling) -> view -> approve -> export.

## V2 backlog (explicitly NOT in V1)
- OpenAI (or other) image provider integration for higher creative quality.
- Photo upload with rights capture; multi-photo products; transparent-background supplier files as a first-class input.
- Learning loop from accepted/rejected results; ad variants for several formats at once.
- Lightning/USB-C plug-face recovery and other cut-out refinements (needs a clean asset or a segmentation provider).
- Auto-extraction of features beyond the 2-3 verified lines; multilingual copy.
- Hosted multi-tenant live mode (identity, migrations, deployment).
- Wider benchmarks.
