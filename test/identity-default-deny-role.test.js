// Default deny for a person's own session: a missing or unknown role never opens a module, even one that restricts no role. Pure, offline.
import test from 'node:test';
import assert from 'node:assert/strict';
import { decideModuleOpen } from '../src/identity/module-catalog.js';

const active = new Set(['finance', 'analytics', 'growth', 'ecommerce', 'sourcing']);
test('DDR-1 requireRole: absent, empty or unknown roles are refused on Growth and Sourcing; known roles keep exactly their current access', () => {
  for (const role of [null, undefined, '', 'ROLE_INCONNU', 'owner', 42]) for (const key of ['growth', 'sourcing']) assert.deepEqual(decideModuleOpen({ key, role, activeCodes: active, requireRole: true }), { ok: false, code: 'FORBIDDEN' }, `${String(role)} on ${key}`);
  for (const role of ['OWNER', 'ADMIN', 'COLLABORATOR', 'VIEWER', 'ACCOUNTANT']) for (const key of ['growth', 'sourcing']) assert.equal(decideModuleOpen({ key, role, activeCodes: active, requireRole: true }).ok, true);
  assert.equal(decideModuleOpen({ key: 'finance', role: 'COLLABORATOR', activeCodes: active, requireRole: true }).ok, false, 'role restrictions unchanged');
  assert.equal(decideModuleOpen({ key: 'ecommerce', role: 'ACCOUNTANT', activeCodes: active, requireRole: true }).ok, true);
});

test('DDR-2 without the option the former behaviour is unchanged (the menu check for Sourcing passes role null on purpose)', () => {
  assert.equal(decideModuleOpen({ key: 'sourcing', role: null, activeCodes: active }).ok, true);
  assert.equal(decideModuleOpen({ key: 'growth', role: 'ROLE_INCONNU', activeCodes: active }).ok, true);
  assert.deepEqual(decideModuleOpen({ key: 'growth', role: 'ADMIN', activeCodes: new Set() }), { ok: false, code: 'MODULE_NOT_ENABLED' });
});
