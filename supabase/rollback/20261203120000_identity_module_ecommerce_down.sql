-- Rollback of 20261203120000_identity_module_ecommerce.sql. Never deletes a row (module_entitlements forbids deletes).
-- Re-run supabase/migrations/20261130100000_identity_module_codes_reconcile.sql: it restores the five-code CHECK and the two functions.
-- Its CHECK refuses while an 'ecommerce' entitlement row exists: this module has no other trace, so roll back only before any 'ecommerce' row was created
-- (or delete such a row by hand with the owner's approval, as module_entitlements forbids deletes through the application).
do $$
begin
  raise exception 'manual rollback: run the file named above (see header); this guard file does nothing by itself';
end $$;
