// Migration 20261130120000 (NORDLA NOW): one session-revocation mechanism for production and staging. Static contract; the behaviour is proven
// offline on the production and staging schemas (docs/infrastructure/habb-now-production-runbook.md §2).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
const up = readFileSync(new URL('../supabase/migrations/20261130120000_member_session_revocation_unified.sql', import.meta.url), 'utf8');
const down = readFileSync(new URL('../supabase/rollback/20261130120000_member_session_revocation_unified_down.sql', import.meta.url), 'utf8');
const sql = (s) => s.replace(/--[^\n]*/g, '');
test('revokes on suspension AND on removal, only that member in that merchant, journalled with the cause and the count', () => {
  const u = sql(up);
  assert.match(u, /after update of status, removed_at on public\.merchant_members/);
  assert.match(u, /new\.status = 'SUSPENDED' and old\.status is distinct from 'SUSPENDED'/);
  assert.match(u, /new\.removed_at is not null and old\.removed_at is null/);
  assert.match(u, /where merchant_id = new\.merchant_id and user_id = new\.user_id and revoked_at is null/);
  assert.match(u, /'MEMBER_SESSIONS_REVOKED'/);
  assert.match(u, /'MEMBER_REMOVED' else 'MEMBER_SUSPENDED'/);
  assert.match(u, /jsonb_build_object\('revokedCount', closed, 'cause', cause\)/);
  assert.match(u, /security definer set search_path = ''/);
  assert.match(u, /revoke execute on function public\.merchant_members_sessions_revoke\(\) from public, anon, authenticated/);
});
test('replaces both older designs and touches no data row besides open sessions', () => {
  const u = sql(up);
  assert.match(u, /drop trigger if exists merchant_members_revoke_sessions_trg/);
  assert.match(u, /drop trigger if exists merchant_members_removal_session_revoke_trg/);
  assert.doesNotMatch(u, /\b(delete\s+from|truncate|drop\s+table)\b/i);
  assert.match(sql(down), /create trigger merchant_members_removal_session_revoke_trg/);
});
test('the staging-only designs are no longer in the replayed folder', () => {
  for (const f of ['20261118140500_member_suspension_revokes_sessions', '20261118220000_member_removal_revokes_sessions', '20261119000000_member_suspension_revokes_sessions']) {
    assert.equal(existsSync(new URL(`../supabase/migrations/${f}.sql`, import.meta.url)), false, f);
    assert.equal(existsSync(new URL(`../supabase/migrations-staging-only/${f}.sql`, import.meta.url)), true, f);
  }
});
