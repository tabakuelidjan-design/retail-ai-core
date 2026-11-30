# NORDLA NOW — HABB production runbook (prepared 2026-11-30, nothing executed)

Branch `prep/habb-production` (from `integration/nordla-now-n0` @ `a3cd8b50`, which contains the reference `88dc9482`).
Every step marked **GO** waits for the owner's explicit go for *that* step. Nothing here has been run against any remote system.
Owner report: `website habb/NORDLA-NOW-PLAN-PRODUCTION-HABB-2026-11-30.md`.

## 1. Fixed facts (read-only checks of 2026-11-30)

| Item | Value |
|---|---|
| Production database | Supabase `xbtzjabbseclmqfozjeo` (named "retail-ai-core-dev"), eu-west-1, Postgres 17.6, org on **Pro** plan (daily backups kept 7 days, no auto-pause) |
| HABB merchant | `36b1a1a7-2a48-416a-9dfe-ce66fe1ec2a5`, shop `gid://shopify/Shop/98815246684` / `zmb5jr-wf.myshopify.com`, connector `9005c3a7` CONFIGURED (global client-credentials app, no `provisioned_via: oauth`) |
| Data to preserve | 138 orders (123 POS, 15 web), 175 products, 340 variants, 1 location, 1,300 product costs, 6,284 successful syncs, 1 supplier invoice (TO_REVIEW), 4 fin_events, 5 storage objects |
| Identity in production | 0 auth users, 0 members, 0 entitlements, 0 sessions |
| Staging | Supabase `fvhiammdskpcnfodsnrc`; HABB **test** merchant `67646dbb` stays a test account |
| Railway production | Core (7fb9079 archive, 2026-09-29), Finance (21dc9241, dashboard start `node src/finance/server/index.js`), Analytics (e5934755), `nordla` (sleeping "Hello world" Bun function) |

## 2. Migrations

Content check (2026-11-30): for each of the 39 production migrations, `sha256(statements)` was compared with the repository file
(comments and whitespace ignored). Result: 35 identical; 4 September files differ by documentation only
(`catalog_demand_dimensions`, `order_attribution`: the repository adds `comment on` statements; `merchant_id_gap_tables`: comment wording;
`order_shipping_and_reference`: production has `add column if not exists`). The 3 production-only files are now in
`supabase/migrations/`, byte-identical to production (raw sha256 `c45b4520…`, `beb7cee7…`, `999e03e4…`).

Offline replay (PGlite 0.5.8, in memory, Supabase stubs): production order 39/39 = live production (40 tables, 55 public functions,
80 policies, 17 triggers, same `merchant_members` triggers, same module CHECK).

### Order to apply in production — one file at a time, `get_advisors` after each

| Lot | # | File | Why NOW | Rollback |
|---|---|---|---|---|
| 0 | — | Manual backup check: Dashboard → Database → Backups shows today's daily backup; plus `supabase db dump` (schema + data) kept off Railway | safety | restore |
| 1 | 1 | `20261130100000_identity_module_codes_reconcile.sql` | production refuses `sourcing` (`MODULE_UNKNOWN`), and the Core sign-in runs inside the sourcing service | `supabase/rollback/20261130100000_…_down.sql` (re-run `20261127160000`) |
| 1 | 2 | `20261117150000_settings_general.sql` | Général (objectives read by the N1 Core context) | `drop table` of the 2 new tables (empty) |
| 1 | 3 | `20261117180000_settings_general_objectives.sql` | 7th Général rubric | restore the 4-value CHECK |
| 1 | 4 | `20261116100000_growth_follow_up.sql` | Croissance follow-ups and missions (server store) | `drop table growth_follow_up` (empty) |
| 2 | 5 | `20261003090000_finance_integrity_p0.sql` | required by the N0 Finance code (payment registry/allocations) | see file header |
| 2 | 6 | `20261004090000_finance_essential_payments.sql` | idem | see file header |
| 2 | 7 | `20261005090000_finance_essential_bank.sql` | idem (treasury) | see file header |
| 2 | 8 | `20261006090000_finance_belgium_peppol.sql` | idem (artifacts, seller profile) | header: drops the 3 NEW tables only |
| 2 | 9 | `20261119100000_finance_bank_twin_guard.sql` | idem | see file |
| 2 | 10 | `20261120083356_fin_function_search_path.sql` | security hardening (search_path) | see file |
| 2 | 11 | `20261120085527_fin_function_execute_scope.sql` | security hardening (EXECUTE) | see file |
| 3 | 12 | `20261130110000_security_client_tenant_guards_refresh.sql` | extends the tenant guards to the 10 new tables (80 → 100 policies) | drop the added restrictive policies |

Lot 1 is enough for sign-in + Croissance; Lot 2 is needed only before the Finance service switches to the N0 code.
Offline proof: production state + lots 1–3 = 51/51, 0 failure; `sourcing` and `connections` accepted; 50 tables, 84 functions, 100 policies.
Finance P0 preflight on production data: 0 payments, 0 documents, the only supplier invoice is TO_REVIEW, so no existing row can trip a new guard.

### Deferred (not needed for NOW; files kept where they are, per D33)

| Files | Reason |
|---|---|
| `20261118140500_member_suspension_revokes_sessions`, `20261118220000_member_removal_revokes_sessions`, `20261119000000_member_suspension_revokes_sessions` | staging design of session revocation; **incompatible** with the production design `20261127170000` (which refuses if `merchant_members_revoke_sessions_trg` exists). A fresh replay of the folder fails on them (2 failures). One design must be chosen: owner decision, separate security task |
| `20261120110000_fin_issuer_narrow_role`, `…120000_fin_reader_narrow_role`, `…130000_fin_pilot_audit_hardening`, `…140000_fin_archive_narrow_role` | Finance least-privilege PILOT; only used with `FINANCE_PILOT_DATABASE_URL` / `FINANCE_RUNTIME_DB` |
| `20261102120000_creative_media_policy_spend_ledger`, `20261103100000_creator_credits` | Creator paused |
| `20261118151000_growth_funnel_snapshot`, `…200000_growth_personalizer_events`, `…210000_growth_personalizer_provenance` | "Où les visiteurs abandonnent" needs the storefront events patch (not applied) |
| `20261118140000_member_preferences`, `20261118150000_notifications` | only with `NORDLA_PREFERENCES_MODULE` / `NORDLA_NOTIFICATIONS_MODULE`; keep the flags off at first |
| `20261015093000_identity_module_sourcing` | superseded by `20261130100000` (do **not** apply it in production: it would drop `connections`) |

## 3. Owner account (no copy between databases)

1. **GO** Supabase production → Authentication: public sign-ups **off**; the owner creates his own user (Add user, his password, never in a chat).
2. **GO** Run `supabase/provisioning/habb-production-now.sql` with that user id (after Lot 1). Expected: `BOOTSTRAPPED`, then `MODULE_ENABLED` ×4.
   Offline proof: second bootstrap → `ALREADY_INITIALIZED` (no duplicate possible), sessions open for sourcing/growth/finance/analytics,
   outsider → `NOT_MEMBER`, 1 merchant only, merchant_profile Europe/Brussels / EUR / BE.
3. MFA: enrol TOTP in Paramètres → Sécurité once signed in (the "require MFA" rule stays off until enrolled).

## 4. Railway production — services and variables (names only; secrets entered by the owner, never in a chat)

Start command: set **explicitly in each service's settings** (`node src/service-start.js`). Reason: N0 has no `railway.json`;
Railway docs say config-as-code files stop being read on **2027-01-01**, while Railway CLI 5.62.1 on this PC warns **2026-12-01**.
The `railpack.json` deploy.startCommand is not confirmed to be honoured by Railway; a dashboard start command is.
The Finance dashboard start command `node src/finance/server/index.js` must be **replaced** (N0 refuses to start without `NORDLA_SERVICE`).

| Service | Exists? | Add / change |
|---|---|---|
| Core (sync) | yes | **add** `SHOPIFY_LEGACY_MERCHANT_ID=36b1a1a7-2a48-416a-9dfe-ce66fe1ec2a5` (without it N0 skips every sync: `SHOPIFY_NOT_CONNECTED`). Keep `SHOPIFY_*`, `NORDLA_SERVICE=core`, `NORDLA_MERCHANT_ID`, `MERCHANT_TIMEZONE`, `CUSTOMER_HASH_KEY`, `SYNC_*`. Disconnect the GitHub source or point it at the release branch (risk noted 2026-09-29: a push to its tracked branch redeploys old code) |
| nordla-app (Core sign-in + shell) | **no** — new service `nordla-app` (the existing `nordla` name is the sleeping Bun function) with `NORDLA_SERVICE=sourcing`, Dockerfile `deploy/sourcing/Dockerfile`, Node 24, 1 GB volume `/app/data` | same names as staging `sourcing-staging`: `SUPABASE_URL/SERVICE_ROLE_KEY/ANON_KEY` (production), `NORDLA_SUPABASE_PROJECT_REF=xbtzjabbseclmqfozjeo`, `NORDLA_MERCHANT_ID=36b1a1a7-…`, `SOURCING_MERCHANT_ID`, `SOURCING_HOSTED=1`, `SOURCING_PUBLIC_ORIGIN`, `NORDLA_PUBLIC_ORIGIN`, `SOURCING_DATA_DIR`, `SOURCING_BACKUP_DIR/BUCKET/KEEP/PASSPHRASE`, `NORDLA_CSRF_KEY`, `NORDLA_IDENTITY_RATE_LIMIT_KEY`, `MERCHANT_TIMEZONE`, `FINANCE_UPSTREAM_URL/PUBLIC_URL/PROXY_SECRET/SSO_SECRET`, `ANALYTICS_UPSTREAM_URL/PUBLIC_URL/PROXY_SECRET/SSO_SECRET`, `GROWTH_UPSTREAM_URL/PUBLIC_URL/PROXY_SECRET/SSO_SECRET`, `NORDLA_GROWTH_PUBLIC_URL`, `NORDLA_GENERAL_MODULE=1`, `NORDLA_TEAM_MODULE=1`, `NORDLA_SECURITY_MODULE=1`, `NORDLA_MFA_MODULE=1`. Leave off at first: Creator, GBP drafts, Video, Connections, Notifications, Preferences, Recovery |
| Finance | yes | `NORDLA_SERVICE=finance`, `NORDLA_MERCHANT_ID`, `FINANCE_PROXY_SECRET` (= nordla-app's), `FINANCE_SSO_ENABLED=1`, `FINANCE_SSO_KEY` (= nordla-app's `FINANCE_SSO_SECRET`), `NORDLA_SSO_ONLY=1`, `NORDLA_HOME_URL`; keep `FINANCE_ALLOWED_HOSTS`, `FINANCE_DASHBOARD_TOKEN`, Supabase |
| Analytics | yes | `NORDLA_SERVICE=analytics`, `NORDLA_MERCHANT_ID`, `NORDLA_PROXY_SECRET` (= nordla-app's `ANALYTICS_PROXY_SECRET`), `ANALYTICS_SSO_KEY` (= nordla-app's `ANALYTICS_SSO_SECRET`), `NORDLA_SSO_ONLY=1`, `NORDLA_MODULE_BASE` |
| Croissance (growth) | **no** — new service, 1 GB volume for `GROWTH_AI_BUDGET_FILE` | `NORDLA_SERVICE=growth`, `GROWTH_HOSTED=1`, `NORDLA_MERCHANT_ID`, Supabase (prod), `NORDLA_SUPABASE_PROJECT_REF`, `GROWTH_PUBLIC_ORIGIN`, `GROWTH_PROXY_SECRET`, `GROWTH_SSO_SECRET` (both = nordla-app's; also signs the N1 Core context), `NORDLA_CSRF_KEY`, `NORDLA_IDENTITY_RATE_LIMIT_KEY`, `NORDLA_HOME_URL`, `NORDLA_MODULE_BASE`, `NORDLA_SSO_ONLY=1`, `MERCHANT_TIMEZONE`, `GROWTH_AI_BUDGET_FILE=/app/data/growth/agent-budget.json`. Agents stay OFF (no `GROWTH_AI_*` provider/key) until the separate GO (Q21/P13) |

Every pair of shared secrets is set with Railway **references** (`${{service.VAR}}`), never by retyping a value.

## 5. Order and checks

1. Lot 0 backup → Lot 1 (+ advisors) → provisioning (§3) → Lot 3 guard refresh.
2. Core: add `SHOPIFY_LEGACY_MERCHANT_ID`, deploy N0 Core, watch **two** 15-minute cycles: `sync_runs` SUCCESS, counts unchanged or growing (orders ≥ 138, products 175).
3. Create `nordla-app` (sign-in) and `growth` services; sign in as owner; Croissance via SSO; Core context to Croissance (`/api/core/context/growth`).
4. Lot 2, then switch Finance (start command + variables) and Analytics (variables), each checked through the Nordla SSO.
5. Desktop and 375 px checks of sign-in, home, Croissance, Finance, Analyses; console errors; another-merchant refusal.

Rollback per service: redeploy the previous deployment in Railway (Core f191ceb0, Finance 21dc9241, Analytics e5934755) and remove the added
variables; the database keeps additive objects only (each lot has its own rollback).

## 6. Per-merchant Shopify OAuth (separate, not blocking)

Already in production schema (`shopify_per_merchant_oauth`, `connector_credentials_shopify_provider`, `connections` code). Needs later:
`NORDLA_CONNECTIONS_MODULE=1`, `SHOPIFY_APP_CLIENT_ID/SECRET`, `SHOPIFY_REDIRECT_URI`, the `connections` entitlement, and an owner consent.
Until then the current client-credentials connection keeps running unchanged.
