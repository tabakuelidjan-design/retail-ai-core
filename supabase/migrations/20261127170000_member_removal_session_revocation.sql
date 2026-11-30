-- CANDIDATE (local, NOT applied anywhere, NOT in supabase/migrations). Revokes a member's open sessions when the member is REMOVED.
-- Must run AFTER 20261118090000_team_access (R11), which adds merchant_members.removed_at and team_member_remove.
--
-- Gap closed: team_member_remove (R11) sets status SUSPENDED and removed_at, but revokes no app_sessions. After a removal the old session
-- stayed open, and a re-invitation (team_invitation_accept sets status ACTIVE and removed_at null) made it valid again.
--
-- Rule: when removed_at BECOMES set (removal only), the open app_sessions of THAT member in THAT merchant are revoked in the SAME transaction
-- as the removal, and ONE journal entry (MEMBER_SESSIONS_REVOKED, cause MEMBER_REMOVED) records the exact number revoked.
-- Other members and other merchants are untouched. A re-invitation sets removed_at back to null: this trigger does not run then, and a
-- revoked session can never be un-revoked (app_sessions_guard), so the old session stays refused; a new sign-in is required.
--
-- Scope: suspension is NOT handled here (candidate 20261127140000 covers suspension only). The two triggers do not overlap: a removal
-- changes removed_at, and the suspension trigger requires removed_at to be null. A removal of an already-suspended member is covered here.
--
-- Mechanism: AFTER UPDATE trigger on merchant_members, the same pattern as the suspension candidate. The journal insert is in the same
-- transaction: if it fails, the removal (the UPDATE of team_member_remove) is rolled back with it.

do $pre$
begin
  if to_regclass('public.merchant_members') is null or not exists (
       select 1 from information_schema.columns where table_schema = 'public' and table_name = 'merchant_members' and column_name = 'removed_at') then
    raise exception 'refused: merchant_members.removed_at is missing (apply 20261118090000_team_access first)' using errcode = 'P0001';
  end if;
  if exists (select 1 from pg_trigger t join pg_class c on c.oid = t.tgrelid
              where c.relname = 'merchant_members' and t.tgname = 'merchant_members_revoke_sessions_trg' and not t.tgisinternal) then
    raise exception 'refused: trigger merchant_members_revoke_sessions_trg exists; reconcile it before applying this candidate' using errcode = 'P0001';
  end if;
end
$pre$;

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
