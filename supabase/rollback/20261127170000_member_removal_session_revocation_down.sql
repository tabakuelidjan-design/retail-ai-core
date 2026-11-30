-- Rollback of 20261127170000_member_removal_session_revocation (candidate, pending).
-- Removes only the trigger and its function. Sessions already revoked stay revoked (a revocation is final); journal entries stay (append-only).
drop trigger if exists merchant_members_removal_session_revoke_trg on public.merchant_members;
drop function if exists public.merchant_members_removal_session_revoke();
