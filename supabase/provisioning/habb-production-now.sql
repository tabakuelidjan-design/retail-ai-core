-- PROVISIONING (not a migration) - NORDLA NOW, HABB production account. Prepared 2026-11-30, NOT RUN anywhere.
-- Run ONCE, by hand, after the owner's explicit go, on the PRODUCTION project (xbtzjabbseclmqfozjeo) and only AFTER
-- supabase/migrations/20261130100000_identity_module_codes_reconcile.sql (without it 'sourcing' answers MODULE_UNKNOWN).
-- Supersedes habb-owner-sourcing.sql for NOW (same first two calls, plus the other modules and the business profile).
--
--   :owner_user_id = id of the owner's Supabase Auth account in PRODUCTION, created by the OWNER himself
--                    (Authentication > Users > Add user, password chosen by him, never written in a chat or a file).
--                    No identity, session or member row is copied from staging: the staging account stays a test account.
--
-- No duplicate is possible: identity_member_bootstrap_owner refuses (ALREADY_INITIALIZED, journalled) as soon as HABB has ANY member;
-- HABB (36b1a1a7-2a48-416a-9dfe-ce66fe1ec2a5) is the existing merchant: no merchant row is created, its 138 orders, 175 products,
-- connector 9005c3a7 and sync history are not touched.
-- Every membership/module change goes through the identity functions, each writing its identity_events entry in the same transaction.
-- Expected answers, in order: BOOTSTRAPPED, then MODULE_ENABLED x4. Anything else: ROLLBACK, nothing is kept.
-- Rollback after commit: suspend a module with identity_module_set(..., 'SUSPENDED', ...); a membership is never deleted
-- (identity_member_apply SUSPEND). The merchant_profile row can be deleted (no other table references it).
begin;
select identity_member_bootstrap_owner('36b1a1a7-2a48-416a-9dfe-ce66fe1ec2a5'::uuid, :'owner_user_id'::uuid, now(), gen_random_uuid(), 'sourcing');
select identity_module_set('36b1a1a7-2a48-416a-9dfe-ce66fe1ec2a5'::uuid, 'sourcing',  'ACTIVE', 'provisioning:manual', now(), gen_random_uuid());
select identity_module_set('36b1a1a7-2a48-416a-9dfe-ce66fe1ec2a5'::uuid, 'growth',    'ACTIVE', 'provisioning:manual', now(), gen_random_uuid());
select identity_module_set('36b1a1a7-2a48-416a-9dfe-ce66fe1ec2a5'::uuid, 'finance',   'ACTIVE', 'provisioning:manual', now(), gen_random_uuid());
select identity_module_set('36b1a1a7-2a48-416a-9dfe-ce66fe1ec2a5'::uuid, 'analytics', 'ACTIVE', 'provisioning:manual', now(), gen_random_uuid());
-- Business profile (Analyses / Croissance / Core sync read it first; today MERCHANT_TIMEZONE is the only source and the table is empty).
-- Same values as the staging HABB test merchant; channel handles left NULL = the defaults already used for pos / web.
insert into public.merchant_profile (merchant_id, timezone, currency, country, channel_aliases, fiscal_year_start_month)
values ('36b1a1a7-2a48-416a-9dfe-ce66fe1ec2a5', 'Europe/Brussels', 'EUR', 'BE', '{}'::jsonb, 1)
on conflict (merchant_id) do nothing;
commit;
-- Modules the owner asked for (decision 2026-11-30) and what opens each one in this code (src/identity/module-catalog.js, modules.js):
--   Core, Parle à Nordla, Paramètres, Stock et Achats, Sourcing  -> entitlement 'sourcing' (Core sign-in and shell live in the sourcing service)
--   Finance -> 'finance'   Analyses -> 'analytics'   Croissance -> 'growth'
--   Connexions Shopify -> no entitlement in this code (module catalogue: entitlement null); shown in Paramètres to OWNER/ADMIN when the
--     service variable NORDLA_CONNECTIONS_MODULE=1 is set. The existing HABB connector is shown as linked with its real last sync.
--   Paramètres sections -> service variables NORDLA_GENERAL/TEAM/SECURITY/MFA/NOTIFICATIONS/PREFERENCES_MODULE=1 (+ RECOVERY after the
--     Supabase redirect allow-list is set).
--   The 'connections' entitlement code (accepted by the database since 2026-11-27) is not read by this code: it is not enabled here.
--   Creator, Vidéo, Marketing, GBP: available according to their state (DEMO / PLANNED), never required.
-- Business profile: name 'HABB' is merchants.name (already set); country BE, EUR, Europe/Brussels are inserted above; the town (Namur) and
-- the address belong to Paramètres > Général > Établissements, entered in the interface so the module validates them (not forced here).
