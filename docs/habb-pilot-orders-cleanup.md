# HABB staging: pilot orders (procedure, not executed)

## What was found (read-only, 20 Nov 2026)
- Staging project `nordla-finance-staging`, merchant `HABB (test staging)` (id `67646dbb-5e2e-4cd7-aad6-0ab289b068cb`).
- 31 orders, all with `source_id` `gid://shopify/Order/PILOT-<n>`. These are NOT Shopify's immutable ids (Shopify gives #1054 the id `gid://shopify/Order/13009413439836`).
- 0 real Shopify orders in that merchant. Lines: 39, refunds: 2, attribution rows: 0.
- Creation path: not in this repository (no code emits `PILOT-`). The rows were inserted directly in the staging database.

## Why it matters
- The order sync upserts on `(merchant_id, source_system, source_id)`. Real Shopify ids never match `PILOT-` ids, so a real sync would ADD orders next to the pilots: the indicators would double-count.
- Until the real sync runs, the HABB indicators must show no data, not the pilot figures.

## Step 1 (done, local): exclusion from the indicators
- `src/metrics/load.js`: the order queries (merchant orders and context orders) exclude `source_id` matching `*PILOT-*`.
- No row is deleted. Test: `test/metrics-pilot-exclusion.test.js`. Metrics regression: 82/82 passing.

## Step 2 (prepared, NOT executed): archive the pilot rows
Only after explicit approval, for merchant `67646dbb-…` only:
1. Preview (read-only): count and list the rows of `orders`, `order_lines`, `refunds`, `refund_lines` whose order `source_id` contains `PILOT-`.
2. Back up: copy those rows into a table `pilot_archive_20261120` (same columns) in the same project.
3. Verify the copy row counts (orders 31, lines 39, refunds 2 at the time of the preview).
4. Only then delete them from the live tables, in one transaction, scoped by `merchant_id` and `source_id`. Never delete by `ordered_at` alone.

## Step 3: real sync checks
- The sync key is `(merchant_id, source_system, source_id)` with Shopify GIDs: a re-run updates, it does not duplicate.
- Run `sync:orders` for HABB only, once Railway access and the environment are confirmed.

## Not done
- No deletion, no archive, no sync, no deployment. Waiting for approval and the Railway connection.
