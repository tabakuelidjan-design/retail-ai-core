-- NORDLA NOW - ONE session-revocation mechanism for every database (prepared 2026-11-30, NOT APPLIED anywhere). Owner decision 2026-11-30:
-- "retenir le mécanisme le plus sécurisé, compatible avec tous les modules et permettant une révocation effective des accès".
--
-- Before this file two incompatible designs existed:
--   production (20261127170000_member_removal_session_revocation): revokes on REMOVAL only, journals MEMBER_SESSIONS_REVOKED;
--   staging    (20261119000000 + 20261118220000, now in supabase/migrations-staging-only/): revokes on SUSPENSION or REMOVAL, journals nothing.
-- This file keeps the strongest of each: revoke on suspension AND on removal, in the same transaction, with one journal entry
-- (MEMBER_SESSIONS_REVOKED, cause MEMBER_SUSPENDED | MEMBER_REMOVED, exact count). Both older triggers and functions are removed, whichever exists.
-- Effect on every module: app_sessions is the one Core session table (all modules); Finance and Analyses (SSO-only) and Croissance re-check the
-- person's membership, role, MFA and Core session on every request, so a revoked or suspended person loses every module at the next request.
-- A revoked session can never be un-revoked (app_sessions_guard): a re-activated or re-invited person must sign in again.
-- Nothing is weakened: membership is still re-read on every request; this only closes the sessions that stayed "open" in the table.
-- Rollback: supabase/rollback/20261130120000_member_session_revocation_unified_down.sql (restores the production design).
begin;

do $pre$
begin
  if not exists (select 1 from information_schema.columns
                 where table_schema = 'public' and table_name = 'merchant_members' and column_name = 'removed_at') then
    raise exception 'refused: merchant_members.removed_at is missing (apply 20261118090000_team_access first)' using errcode = 'P0001';
  end if;
end
$pre$;

drop trigger if exists merchant_members_revoke_sessions_trg on public.merchant_members;
drop trigger if exists merchant_members_removal_session_revoke_trg on public.merchant_members;
drop function if exists public.merchant_members_revoke_sessions();
drop function if exists public.merchant_members_removal_session_revoke();

create or replace function public.merchant_members_sessions_revoke() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  closed integer := 0;
  cause text := case when new.removed_at is not null and old.removed_at is null then 'MEMBER_REMOVED' else 'MEMBER_SUSPENDED' end;
begin
  update public.app_sessions
     set revoked_at = new.updated_at, revoked_reason = cause
   where merchant_id = new.merchant_id and user_id = new.user_id and revoked_at is null;
  get diagnostics closed = row_count;
  insert into public.identity_events (occurred_at, merchant_id, user_id, module, event_type, outcome, correlation_id, entity_type, entity_id, detail)
  values (new.updated_at, new.merchant_id, null, 'core', 'MEMBER_SESSIONS_REVOKED', 'SUCCESS', gen_random_uuid(), 'user', new.user_id::text,
          jsonb_build_object('revokedCount', closed, 'cause', cause));
  return null;
end $$;

create trigger merchant_members_sessions_revoke_trg
  after update of status, removed_at on public.merchant_members
  for each row
  when ((new.status = 'SUSPENDED' and old.status is distinct from 'SUSPENDED')
     or (new.removed_at is not null and old.removed_at is null))
  execute function public.merchant_members_sessions_revoke();

revoke execute on function public.merchant_members_sessions_revoke() from public, anon, authenticated;

commit;
