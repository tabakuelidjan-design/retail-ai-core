# NORDLA NOW — HABB production runbook (final, prepared 2026-11-30, nothing remote executed)

Release branch `release/habb-production-now` = `integration/nordla-now-n0` @ `aacbd323` (contains `88dc9482`) + merge of `prep/habb-production` @ `cbec9527`.
The deployable commit is the tip of `release/habb-production-now` (the owner report names its SHA). Every remote step below waits for the owner's
GO on the exact list (owner report `website habb/NORDLA-NOW-EXECUTION-PRODUCTION-HABB-2026-11-30.md`).

## 0. Facts

| Item | Value |
|---|---|
| Production database (P14, validated 2026-11-30) | Supabase `xbtzjabbseclmqfozjeo`, Pro plan, eu-west-1, Postgres 17.6 |
| Staging / dev / tests | Supabase `fvhiammdskpcnfodsnrc` only |
| HABB merchant | `36b1a1a7-2a48-416a-9dfe-ce66fe1ec2a5`, shop `gid://shopify/Shop/98815246684` (`zmb5jr-wf.myshopify.com`), connector `9005c3a7` (global client credentials) |
| Railway production before | Core deploy `f191ceb0` (7fb9079 archive), Finance `2e59beef` (21dc9241, start `node src/finance/server/index.js`), Analytics `6c08f418` (e5934755), `nordla` Bun "Hello world" `10ce0b0d` |
| Backups 2026-11-30 | `C:\Users\etaba\nordla-private\backups\2026-11-30-pre-production\` (DB 40 tables + 5 storage files, migration history, Railway config, variable fingerprints, Stock/Achats archive) — restore proven, see §1 |

## 1. Backups and restore proof (done 2026-11-30, local)

- Production DB: all 40 public tables exported through the service API (138 orders, 175 products, 340 variants, 23,796 stock snapshots, 6,294 syncs, ...)
  and the 5 `finance-inbox` files. **Restore drill**: production schema rebuilt from the 39 migrations in an isolated PGlite database, backup loaded,
  per-table `count` + `md5(string_agg(row::text order by pk))` = live production on all 18 non-empty tables (cutoff 2026-11-30T10:56:58Z).
- Stock et Achats (staging service data, no production copy exists yet): newest off-server archive `sourcing-20261130T005601Z.nsb` downloaded,
  decrypted and restored into an empty folder with `tools/sourcing-backup.mjs drill` → 77 files, SHA-256 verified, Core journal OK, `procurement.json` present.
- Migration history: 39 rows with raw and normalised SHA-256 (`migrations-history.json`).
- Railway: service settings (start commands, sources, regions, volumes, deployment ids) and variable names with value fingerprints only (no value stored).
- **Not done**: production Finance volume (`finance-volume`, 83 MB, `/app/data`). `railway ssh` needs an SSH key registered on the Railway account
  (owner decision) — or the owner creates a Railway volume backup in the dashboard (Volume → Backups). Required before step 7 (Finance switch).

## 2. Migrations — exactly 15, in this order, one at a time, `get_advisors` after each

| # | File | Why |
|---|---|---|
| 1 | `20261130100000_identity_module_codes_reconcile.sql` | production refuses `sourcing` (Core sign-in); keeps `connections` |
| 2 | `20261117150000_settings_general.sql` | Paramètres → Général (objectives read by the Core context) |
| 3 | `20261117180000_settings_general_objectives.sql` | Général 7th rubric |
| 4 | `20261116100000_growth_follow_up.sql` | Croissance follow-ups / missions store |
| 5 | `20261118140000_member_preferences.sql` | Paramètres → Préférences |
| 6 | `20261118150000_notifications.sql` | Paramètres → Notifications |
| 7 | `20261003090000_finance_integrity_p0.sql` | required by the Finance code of this release |
| 8 | `20261004090000_finance_essential_payments.sql` | idem |
| 9 | `20261005090000_finance_essential_bank.sql` | idem |
| 10 | `20261006090000_finance_belgium_peppol.sql` | idem |
| 11 | `20261119100000_finance_bank_twin_guard.sql` | idem |
| 12 | `20261120083356_fin_function_search_path.sql` | security hardening |
| 13 | `20261120085527_fin_function_execute_scope.sql` | security hardening |
| 14 | `20261130120000_member_session_revocation_unified.sql` | one revocation mechanism (suspension + removal, journalled) |
| 15 | `20261130110000_security_client_tenant_guards_refresh.sql` | tenant guards on the new tables — LAST |

Offline proof (PGlite 0.5.8): production state + 15 = 54/54, 0 failure; 54 tables, 108 policies; provisioning BOOTSTRAPPED + 4 × MODULE_ENABLED,
second bootstrap ALREADY_INITIALIZED, outsider NOT_MEMBER, 1 merchant; suspension closes the sessions, reactivation keeps them closed, removal
closes the new one, owner untouched, journal causes exact. Finance preflight on production data: 0 payments, 0 documents, 1 invoice TO_REVIEW.

Not applied in production (and why): Finance least-privilege pilot ×4 (only with `FINANCE_PILOT_DATABASE_URL`); Creator ×2 (paused); funnel /
personalizer ×3 (storefront patch not applied); `identity_module_sourcing` (superseded by #1, would drop `connections`); the staging revocation files
(moved to `supabase/migrations-staging-only/`, superseded by #14). Fresh replay of the whole folder: 60 applied; only the 4 pilot files fail, in the
PGlite stub only (they need real Supabase extension rights; they were applied on staging).

## 3. Owner account

1. Supabase production → Authentication: sign-ups OFF; URL configuration: site URL `https://app.nordla.app`, redirect allow-list `https://app.nordla.app/**`;
   the OWNER creates his own user (Add user, his password, never written anywhere).
2. After migration #1: `supabase/provisioning/habb-production-now.sql` with that user id → BOOTSTRAPPED + MODULE_ENABLED ×4 (sourcing, growth, finance, analytics).
3. First sign-in: Paramètres → Sécurité → enrol TOTP; Paramètres → Général → Établissements: HABB, Namur, Belgique.

## 4. Railway production — services, variables, start commands

Start command set **in each service's settings** (Railway CLI 5.62.1 says config files stop being read 2026-12-01; docs say 2027-01-01).
Copy the WHOLE deploy block into the dashboard, not only the command (config files carry more than the start command):
Core / Finance / Analytics / growth: restart policy ON_FAILURE, max 10 retries (as the 7fb9079 railway.json of the current Core);
nordla-app: builder Dockerfile `deploy/sourcing/Dockerfile`, healthcheck `/healthz` timeout 120 s, 1 replica, ON_FAILURE max 3, sleep off
(values of `deploy/sourcing/railway.json`). Note from the session "Nordla communication intermodules": the owner saw Core tracking branch
`feature/core-sync-cron` (its railway.json starts `node src/sync/scheduler.js`, no package.json start script); the running deployment `f191ceb0`
is the `railway up` of the 7fb9079 archive — either way the dashboard values above remove the dependency on any file.
Secrets: generated by Railway (`${{ secret(48) }}`) or shared by reference (`${{service.VAR}}`), never typed.

| Service | Action | Start command | Variables (add/change) |
|---|---|---|---|
| Core (`2b7a576a`) | redeploy release | `node src/service-start.js` | add `SHOPIFY_LEGACY_MERCHANT_ID=36b1a1a7-2a48-416a-9dfe-ce66fe1ec2a5`, **`NORDLA_SUPABASE_PROJECT_REF=xbtzjabbseclmqfozjeo` (required: the Supabase project guard refuses to start without it on Railway)**; set `SHOPIFY_API_VERSION=2026-10`; keep the rest |
| nordla-app (new, Core sign-in + shell + Stock/Achats + Sourcing + Parle à Nordla + Paramètres) | create, Dockerfile `deploy/sourcing/Dockerfile`, volume 1 GB `/app/data`, domain `app.nordla.app` | `/app/docker-entrypoint.sh node src/service-start.js` | `NORDLA_SERVICE=sourcing`, `NODE_ENV=production`, `PORT=8787`, `SOURCING_PORT=8787`, `SOURCING_HOST=0.0.0.0`, `SOURCING_HOSTED=1`, `SOURCING_MERCHANT_ID=habb`, `NORDLA_MERCHANT_ID=36b1a1a7-…`, `SUPABASE_URL`/`SERVICE_ROLE_KEY`/`ANON_KEY` (production, by reference), `NORDLA_SUPABASE_PROJECT_REF=xbtzjabbseclmqfozjeo`, `NORDLA_PUBLIC_ORIGIN`=`SOURCING_PUBLIC_ORIGIN`=`https://app.nordla.app`, `SOURCING_DATA_DIR=/app/data/sourcing`, `SOURCING_BACKUP_DIR=/app/data/sourcing-backups`, `SOURCING_BACKUP_KEEP=3`, `SOURCING_BACKUP_BUCKET=nordla-backups` (bucket to create, private, production), `SOURCING_BACKUP_PASSPHRASE` (owner, also in his password manager), `NORDLA_CSRF_KEY`, `NORDLA_IDENTITY_RATE_LIMIT_KEY` (two different secrets), `MERCHANT_TIMEZONE=Europe/Brussels`, `FINANCE_UPSTREAM_URL` (Finance private/public URL), `FINANCE_PUBLIC_URL=https://app.nordla.app`, `FINANCE_PROXY_SECRET`, `FINANCE_SSO_SECRET`, `ANALYTICS_UPSTREAM_URL`, `ANALYTICS_PUBLIC_URL=https://app.nordla.app/analyses`, `ANALYTICS_PROXY_SECRET`, `ANALYTICS_SSO_SECRET`, `ANALYTICS_ACCESS_TOKEN` (ref Analytics), `GROWTH_UPSTREAM_URL`, `GROWTH_PUBLIC_URL=https://app.nordla.app/growth`, `NORDLA_GROWTH_PUBLIC_URL`, `GROWTH_PROXY_SECRET`, `GROWTH_SSO_SECRET`, switches `NORDLA_GENERAL_MODULE`, `NORDLA_TEAM_MODULE`, `NORDLA_SECURITY_MODULE`, `NORDLA_MFA_MODULE`, `NORDLA_NOTIFICATIONS_MODULE`, `NORDLA_PREFERENCES_MODULE`, `NORDLA_CONNECTIONS_MODULE` = `1`; `NORDLA_RECOVERY_MODULE=1` after the redirect allow-list (§3.1). Creator / Video / GBP switches left off |
| Finance (`898ee3b6`) | redeploy release | replace `node src/finance/server/index.js` by `node src/service-start.js` | **`NORDLA_SUPABASE_PROJECT_REF=xbtzjabbseclmqfozjeo` (required)**, `NORDLA_SERVICE=finance`, `NORDLA_MERCHANT_ID`, `FINANCE_PROXY_SECRET` (= nordla-app's), `FINANCE_SSO_ENABLED=1`, `FINANCE_SSO_KEY` (= nordla-app `FINANCE_SSO_SECRET`), `NORDLA_SSO_ONLY=1`, `NORDLA_HOME_URL=https://app.nordla.app`, `SHOPIFY_API_VERSION=2026-10`, `SHOPIFY_LEGACY_MERCHANT_ID` |
| Analytics (`b1f20892`) | redeploy release | `node src/service-start.js` (today Railpack runs `node src/analytics-premium/server/serve.js` from the deployed railpack.json) | **`NORDLA_SUPABASE_PROJECT_REF=xbtzjabbseclmqfozjeo` (required)**, `NORDLA_SERVICE=analytics`, `NORDLA_MERCHANT_ID`, `NORDLA_PROXY_SECRET` (= nordla-app `ANALYTICS_PROXY_SECRET`), `ANALYTICS_SSO_KEY` (= nordla-app `ANALYTICS_SSO_SECRET`), `NORDLA_SSO_ONLY=1`, `NORDLA_MODULE_BASE=/analyses/`, `SHOPIFY_API_VERSION=2026-10`, `SHOPIFY_LEGACY_MERCHANT_ID` |
| growth (new, Croissance) | create, volume 1 GB `/app/data` | `node src/service-start.js` | `NORDLA_SERVICE=growth`, `GROWTH_HOSTED=1`, `NORDLA_MERCHANT_ID`, Supabase production (ref), `NORDLA_SUPABASE_PROJECT_REF`, `GROWTH_PUBLIC_ORIGIN=https://app.nordla.app`, `NORDLA_HOME_URL=https://app.nordla.app`, `NORDLA_MODULE_BASE=/growth/`, `GROWTH_PROXY_SECRET`, `GROWTH_SSO_SECRET` (both = nordla-app's; also sign the Core context), `NORDLA_CSRF_KEY`, `NORDLA_IDENTITY_RATE_LIMIT_KEY` (= nordla-app's), `NORDLA_SSO_ONLY=1`, `MERCHANT_TIMEZONE`, `GROWTH_AI_BUDGET_FILE=/app/data/growth/agent-budget.json`; agents OFF (no `GROWTH_AI_*` provider/key) until their own GO |
| nordla (Bun "Hello world") | `railway down` (reversible: redeploy), deletion later | — | none |

Disconnect the GitHub source of Core, Finance and Analytics (or point them at `release/habb-production-now`) before deploying: today a push to their
tracked branches would redeploy old code. Deploy with `railway up` from an exact `git archive` of the release commit (reproducible), as in September.

## 5. Order, checks, interruptions

1. Backups re-run just before (DB export + Finance volume backup) — §1.
2. Migrations 1–6, provisioning, owner sign-up — no service interruption (additive).
3. Core: variables + redeploy **right after a cycle ends** (cycles: 23.6 s average, 31 s max over 7 days; the scheduler starts a cycle at boot); watch two 15-min cycles: `sync_runs` SUCCESS, orders ≥ 138, products 175, no duplicate (`select source_id, count(*) from orders group by 1 having count(*)>1` = 0; same for products/variants). Interruption: ≤ 1 cycle.
4. nordla-app + growth: create, deploy, `/healthz`, sign-in, Croissance SSO, Core context, Parle à Nordla.
5. Migrations 7–14, then Finance and Analytics switch; then migration 15. Interruption: Finance and Analytics ~1–2 min each (internal tools; habb.be not affected).
6. DNS `app.nordla.app` → Railway target of nordla-app (Porkbun, owner). Checks desktop + 375 px, console, another-merchant refusal.

Rollback: first put back each service's previous start command field (Core: empty; Finance: `node src/finance/server/index.js`; Analytics: empty),
then Railway → service → Deployments → redeploy `f191ceb0` (Core), `2e59beef` (Finance), `6c08f418` (Analytics);
remove added variables; database: each migration has `supabase/rollback/…_down.sql` (additive objects only); restore from the 2026-11-30 backup only
for a data loss (never needed by these migrations).

## 6. Known non-blocking items

- Shopify deprecated fields still served in 2026-10: `Order.channelInformation` / `ChannelDefinition` (POS vs online split) and `Product.featuredImage`
  (replacement `featuredMedia`; for the channel the other session names `Order.attribution` — to verify before migrating). No removal date published.
- Supabase advisor: `public.nordla_is_active_member(uuid)` is SECURITY DEFINER and executable by `authenticated` (granted on purpose by
  `20261119150000` for the RLS guards; it only answers for `auth.uid()`); 6 `fin_*` functions without fixed search_path are fixed by migration #12.
- Storage objects are not in Supabase daily backups: the 5 `finance-inbox` files were downloaded in the 2026-11-30 backup; repeat before P2.
