-- Rollback of 20261130100000_identity_module_codes_reconcile.sql, per database. Never deletes a row (module_entitlements forbids deletes).
-- PRODUCTION: restore the 'connections'-only state = re-run supabase/migrations/20261127160000_identity_module_connections.sql
--   (its CHECK refuses while a 'sourcing' entitlement row exists: suspend is not enough, so roll back only before any 'sourcing' row was created).
-- STAGING: restore the 'sourcing'-only state = re-run supabase/migrations/20261015093000_identity_module_sourcing.sql
--   (same rule for 'connections' rows).
-- Both files replace the CHECK and the two functions in one transaction; nothing else changes.
do $$
begin
  raise exception 'manual rollback: run the file named above for this database (see header); this guard file does nothing by itself';
end $$;
