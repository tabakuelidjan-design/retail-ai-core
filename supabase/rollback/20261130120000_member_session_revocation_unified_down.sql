-- Rollback of 20261130120000_member_session_revocation_unified.sql: back to the PRODUCTION design of 20261127170000
-- (revoke on removal only, journalled). Sessions already revoked stay revoked (app_sessions_guard). Same SQL as 20261127170000 minus its precondition.
begin;
drop trigger if exists merchant_members_sessions_revoke_trg on public.merchant_members;
drop function if exists public.merchant_members_sessions_revoke();

create function public.merchant_members_removal_session_revoke() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  closed integer := 0;
begin
  update public.app_sessions
     set revoked_at = new.updated_at, revoked_reason = 'MEMBER_REMOVED'
   where merchant_id = new.merchant_id and user_id = new.user_id and revoked_at is null;
  get diagnostics closed = row_count;
  insert into public.identity_events (occurred_at, merchant_id, user_id, module, event_type, outcome, correlation_id, entity_type, entity_id, detail)
  values (new.updated_at, new.merchant_id, null, 'core', 'MEMBER_SESSIONS_REVOKED', 'SUCCESS', gen_random_uuid(), 'user', new.user_id::text,
          jsonb_build_object('revokedCount', closed, 'cause', 'MEMBER_REMOVED'));
  return null;
end $$;

create trigger merchant_members_removal_session_revoke_trg
  after update of removed_at on public.merchant_members
  for each row
  when (new.removed_at is not null and old.removed_at is null)
  execute function public.merchant_members_removal_session_revoke();

revoke execute on function public.merchant_members_removal_session_revoke() from public, anon, authenticated;
commit;
