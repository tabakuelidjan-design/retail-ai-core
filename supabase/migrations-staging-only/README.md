# Staging-only migrations (kept for history, never to be applied to production)

Moved here on 2026-11-30 from `supabase/migrations/` (owner decision: one session-revocation mechanism, NORDLA NOW plan).

| File | Where it was applied | Why it is here |
|---|---|---|
| `20261119000000_member_suspension_revokes_sessions.sql` | staging `fvhiammdskpcnfodsnrc` (recorded as `member_suspension_revokes_sessions`, same SQL) | staging design, superseded by `migrations/20261130120000_member_session_revocation_unified.sql` |
| `20261118220000_member_removal_revokes_sessions.sql` | staging (`member_removal_revokes_sessions`, same SQL) | idem |
| `20261118140500_member_suspension_revokes_sessions.sql` | **nowhere** (duplicate reconstruction of the staging trigger) | idem |

In `supabase/migrations/` they made a fresh replay fail: the third created an existing trigger, and the production file
`20261127170000_member_removal_session_revocation` refuses to run while their trigger exists. Fresh order now:
`20261127170000` (production design) then `20261130120000` (unified). On staging, `20261130120000` replaces their trigger directly.
