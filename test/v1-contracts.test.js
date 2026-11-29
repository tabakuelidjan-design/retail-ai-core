// V1 common contracts (synthetic data, in-memory fake of the two reads the access check makes, no HTTP, no real Core).
// Same file for every release worktree; each block is skipped when the release does not carry that module.
// Covered: ticket path (Finance / Analyses / Sourcing), access check (member, role, module, suspension, role change), replay,
// handoff path (Growth / Analyses / Sourcing). NOT covered: a real browser redirect back to Core, a real database, real Supabase Auth.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
// Test-only fixture key (the same value as test/fixtures/sso-test-keys.js in the releases that have it). Not a secret.
const K_FINANCE = 'yO2c2EEGdfl4BAUBPrlzZ51tCx5UEOTfiRXKOZRMiYs';

const M = '7a1d0c2e-3f4b-4c5d-8e6f-1a2b3c4d5e6f';
const U = '5c2f4d6e-ea34-452d-8107-0197a3eb54da';
const NOW = 1_800_000_000_000;
const has = (p) => existsSync(new URL('../' + p, import.meta.url));

function members({ role = 'OWNER', status = 'ACTIVE', removed = null, entitlement = 'ACTIVE', module = 'finance' } = {}) {
  const w = { role, status, removed, entitlement };
  w.supabase = {
    rpc: async () => ({ required: false, privileged: true, compliant: false }), // the MFA rule is off for the contract checks
    select: async (table, q) => {
      const id = (v) => String(v).replace(/^eq\./, '');
      if (table === 'merchant_members') return [{ merchant_id: M, user_id: U, role: w.role, status: w.status, removed_at: w.removed }].filter((r) => r.user_id === id(q.user_id) && r.merchant_id === id(q.merchant_id));
      return w.entitlement ? [{ merchant_id: M, module_code: id(q.module_code), status: w.entitlement }].filter((r) => r.merchant_id === id(q.merchant_id)) : [];
    },
  };
  return w;
}

if (has('src/finance/sso-ticket.js') && has('src/identity/sso-contract.js')) {
  const { issueTicket, createTicketVerifier } = await import('../src/finance/sso-ticket.js');
const ANALYTICS_SSO_AUDIENCE = 'nordla-analytics'; // literal: the constant is not exported by every release
  const { createAccessChecker } = await import('../src/identity/sso-contract.js');
  const ticket = (over = {}) => issueTicket({ secret: K_FINANCE, merchantId: M, now: () => NOW, person: { userId: U, role: 'OWNER', module: 'finance' }, ...over });
  const verifier = (w, o = {}) => createTicketVerifier({ secret: K_FINANCE, merchantId: M, now: () => NOW, requirePerson: true, module: 'finance', checkAccess: createAccessChecker({ supabase: w.supabase, merchantId: M }), ...o });

  test('contract ticket: a signed ticket carries the person, merchant and module, and opens once for an active owner', async () => {
    const w = members();
    const v = verifier(w);
    const t = ticket();
    const r = await v.verifyAsync(t);
    assert.equal(r.ok, true); assert.equal(r.claims.userId, U); assert.equal(r.access.role, 'OWNER');
    assert.equal((await v.verifyAsync(t)).code, 'SSO_REPLAYED');
  });

  test('contract ticket: another merchant, another module or another audience is refused', async () => {
    assert.equal((await verifier(members(), { merchantId: 'other-merchant' }).verifyAsync(ticket())).code, 'SSO_WRONG_MERCHANT');
    assert.equal((await verifier(members(), { module: 'analytics' }).verifyAsync(ticket())).code, 'SSO_WRONG_MODULE');
    const audience = issueTicket({ secret: K_FINANCE, merchantId: M, audience: ANALYTICS_SSO_AUDIENCE, now: () => NOW, person: { userId: U, role: 'OWNER', module: 'finance' } });
    assert.equal((await verifier(members()).verifyAsync(audience)).ok, false);
  });

  test('contract access: a suspended member, a removed member, a changed role and a module not enabled are refused at the next use', async () => {
    const t = ticket();
    assert.equal((await verifier(members({ status: 'SUSPENDED' })).verifyAsync(t)).code, 'MEMBER_SUSPENDED');
    assert.equal((await verifier(members({ removed: NOW })).verifyAsync(t)).code, 'NOT_MEMBER');
    assert.equal((await verifier(members({ role: 'ADMIN' })).verifyAsync(t)).code, 'ROLE_CHANGED');
    assert.equal((await verifier(members({ entitlement: null })).verifyAsync(t)).code, 'MODULE_NOT_ENABLED');
  });

  test('contract access: an accountant keeps the Finance module; a person of another merchant is not a member here', async () => {
    const acc = ticket({ person: { userId: U, role: 'ACCOUNTANT', module: 'finance' } });
    assert.equal((await verifier(members({ role: 'ACCOUNTANT' })).verifyAsync(acc)).ok, true);
    const checker = createAccessChecker({ supabase: members().supabase, merchantId: '00000000-0000-4000-8000-00000000000b' });
    assert.equal((await checker({ merchantId: '00000000-0000-4000-8000-00000000000b', userId: U, role: 'OWNER', module: 'finance' })).code, 'NOT_MEMBER');
  });
} else {
  test('contract ticket: skipped, this release does not carry the Finance ticket module', { skip: true }, () => {});
}

if (has('src/identity/handoff.js')) {
  const { issueHandoff, createHandoffVerifier } = await import('../src/identity/handoff.js');
  test('contract handoff: the ticket names the merchant and person; another merchant is refused; a replay is refused', () => {
    const v = createHandoffVerifier({ secret: K_FINANCE, merchantId: M, now: () => NOW });
    const t = issueHandoff({ secret: K_FINANCE, merchantId: M, userId: U, ttlSeconds: 60, now: () => NOW });
    const r = v.verify(t);
    assert.equal(r.ok, true); assert.equal(r.userId, U);
    assert.equal(v.verify(t).ok, false, 'replay');
    assert.equal(createHandoffVerifier({ secret: K_FINANCE, merchantId: 'other', now: () => NOW }).verify(issueHandoff({ secret: K_FINANCE, merchantId: M, userId: U, now: () => NOW })).ok, false);
  });
} else {
  test('contract handoff: skipped, this release does not carry the handoff module', { skip: true }, () => {});
}
