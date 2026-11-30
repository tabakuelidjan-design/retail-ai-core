-- CANDIDATE (local, NOT applied anywhere, NOT in supabase/migrations). Adds 'shopify' to the provider CHECK of connector_credentials, and nothing else.
-- Why: provider_vault_store / provider_vault_rotate write the Shopify token metadata into connector_credentials; its CHECK refused 'shopify'
-- (only instagram, tiktok, google_business_profile). R9 (20261125100000_shopify_per_merchant_oauth) allowed 'shopify' on provider_oauth_sessions only.
--
-- Dependencies: 20261009200000_provider_connections CREATES connector_credentials and its constraint. This candidate needs that table, not R9.
-- Position: after 20261009200000 and after 20261117120000 (grants). R9 (20261125100000) is independent: it may come before or after this file.
-- It does not depend on, and does not modify, the R6 / R8 files (their identity could not be established from the HABB repository).
-- The new CHECK is a strict superset of the old one: every existing row stays valid, so the change cannot fail on existing data.
-- Atomicity: the drop and the add are ONE ALTER TABLE statement. PostgreSQL applies a single statement all or nothing, whatever the runner's
-- transaction mode (a failed ADD leaves the old constraint in place). The precondition block runs before, and changes nothing.

do $pre$
begin
  if to_regclass('public.connector_credentials') is null then
    raise exception 'refused: connector_credentials is missing (apply 20261009200000_provider_connections first)' using errcode = 'P0001';
  end if;
  if not exists (select 1 from pg_constraint where conrelid = 'public.connector_credentials'::regclass and conname = 'connector_credentials_provider_check') then
    raise exception 'refused: connector_credentials_provider_check is not the expected constraint' using errcode = 'P0001';
  end if;
end
$pre$;

alter table public.connector_credentials
  drop constraint connector_credentials_provider_check,
  add constraint connector_credentials_provider_check check (provider in ('instagram', 'tiktok', 'google_business_profile', 'shopify'));
