-- Rollback of 20261127150000_connector_credentials_shopify_provider (candidate, pending).
-- REFUSED while any connector_credentials row has provider 'shopify': removing the value would make those rows invalid.
-- Shopify credentials are not deleted here (the credential identity is immutable by connector_credentials_guard): revoke them through
-- provider_vault_revoke first, then this rollback is allowed only when no 'shopify' row remains.
do $pre$
begin
  if exists (select 1 from public.connector_credentials where provider = 'shopify') then
    raise exception 'rollback refused: connector_credentials rows with provider shopify exist' using errcode = 'P0001';
  end if;
end
$pre$;
alter table public.connector_credentials drop constraint connector_credentials_provider_check;
alter table public.connector_credentials add constraint connector_credentials_provider_check
  check (provider in ('instagram', 'tiktok', 'google_business_profile'));
