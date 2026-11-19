// Brand review in Nordla Core, on SYNTHETIC data: the HABB proposal is read as DATA, is never official until the OWNER approves it,
// the approval is refused to any other role (server side) and is per merchant, and Marketing stays closed in the catalogue.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createBrandingService, loadBrandProposal } from '../src/core-pilot/branding.js';
import { decideModuleOpen, catalogOf, MODULE_STATUS } from '../src/identity/module-catalog.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const M = '36b1a1a7-2a48-416a-9dfe-ce66fe1ec2a5';
const OTHER = '7c1d2e3f-4a5b-4c6d-8e7f-901234567890';
const OWNER = { userId: '11111111-1111-4111-8111-111111111111', role: 'OWNER' };
const ADMIN = { userId: '22222222-2222-4222-8222-222222222222', role: 'ADMIN' };
const COLLAB = { userId: '33333333-3333-4333-8333-333333333333', role: 'COLLABORATOR' };
const NO_ID_OWNER = { role: 'OWNER' };
const TEXT_FORBIDDEN = 'Dernière chance !!! Le meilleur cadeau de Namur.';
const TEXT_OK = 'Un cadeau personnalisé, imprimé avec soin dans notre boutique de Namur.';

const withDir = async (fn) => { const dir = await mkdtemp(join(tmpdir(), 'brand-review-')); try { return await fn(dir); } finally { await rm(dir, { recursive: true, force: true }); } };
const proposal = () => loadBrandProposal({ SOURCING_MERCHANT_ID: 'habb' }, ROOT);

test('the HABB proposal is data only: PROPOSED_NOT_APPROVED, no approver, and checks are indicative previews', async () => {
  await withDir(async (dir) => {
    const p = await proposal(); assert.equal(p.status, 'PROPOSED_NOT_APPROVED', 'the file is a proposal');
    const b = createBrandingService({ merchantId: M, proposal: p, file: join(dir, 'brand-approved.json') });
    const s = await b.status();
    assert.equal(s.status, 'PROPOSED_NOT_APPROVED'); assert.equal(s.approvedBy, null); assert.equal(s.approvedAt, null);
    assert.ok(s.rules.some((r) => r.forbidden === 'dernière chance'), 'the rule is shown for review');
    const pre = await b.checkText(TEXT_FORBIDDEN);
    assert.equal(pre.official, false); assert.equal(pre.status, 'RULES_NOT_APPROVED'); assert.equal(pre.preview, 'WOULD_FLAG');
    assert.equal(existsSync(join(dir, 'brand-approved.json')), false, 'nothing written without approval');
  });
});

test('only the OWNER can approve, server side: other roles and an OWNER without a person id are refused and nothing is written', async () => {
  await withDir(async (dir) => {
    const file = join(dir, 'brand-approved.json');
    const b = createBrandingService({ merchantId: M, proposal: await proposal(), file });
    for (const [who, code] of [[ADMIN, 'APPROVAL_ROLE_REQUIRED'], [COLLAB, 'APPROVAL_ROLE_REQUIRED'], [NO_ID_OWNER, 'APPROVAL_ROLE_REQUIRED'], [null, 'APPROVAL_ROLE_REQUIRED']]) {
      await assert.rejects(() => b.approve(who), (e) => e.code === code && e.status === 403, `refused for ${who?.role ?? 'no actor'}`);
    }
    assert.equal(existsSync(file), false, 'no approval file after refusals');
    assert.equal((await b.status()).status, 'PROPOSED_NOT_APPROVED');
  });
});

test('OWNER approval makes the verdict official; a second approval is refused; the verdict explains the outcome', async () => {
  await withDir(async (dir) => {
    const b = createBrandingService({ merchantId: M, proposal: await proposal(), file: join(dir, 'brand-approved.json') });
    const approved = await b.approve(OWNER);
    assert.equal(approved.status, 'APPROVED'); assert.equal(approved.approvedBy, `user:${OWNER.userId}`);
    await assert.rejects(() => b.approve(OWNER), (e) => e.code === 'ALREADY_APPROVED' && e.status === 409);
    const fail = await b.checkText(TEXT_FORBIDDEN);
    assert.equal(fail.official, true); assert.equal(fail.status, 'CHECKED'); assert.equal(fail.outcome, 'FAIL');
    const pass = await b.checkText(TEXT_OK);
    assert.equal(pass.official, true); assert.equal(pass.outcome, 'PASS');
  });
});

test('approval is per merchant: another merchant with its own file is not approved, and without a proposal it has nothing to approve', async () => {
  await withDir(async (dir) => {
    const a = createBrandingService({ merchantId: M, proposal: await proposal(), file: join(dir, 'a', 'brand-approved.json') });
    const o = createBrandingService({ merchantId: OTHER, proposal: await proposal(), file: join(dir, 'b', 'brand-approved.json') });
    await a.approve(OWNER);
    assert.equal((await a.status()).status, 'APPROVED');
    assert.equal((await o.status()).status, 'PROPOSED_NOT_APPROVED', 'the other merchant stays unapproved');
    const none = createBrandingService({ merchantId: OTHER, proposal: null, file: join(dir, 'c', 'brand-approved.json') });
    assert.equal((await none.status()).status, 'NO_PROPOSAL');
    await assert.rejects(() => none.approve(OWNER), (e) => e.code === 'NO_PROPOSAL');
  });
});

test('Marketing stays closed in the catalogue whatever the role or the entitlement set: no module door opens it', () => {
  const m = catalogOf('marketing');
  assert.equal(m.status, MODULE_STATUS.PLANNED); assert.equal(m.entitlement, null);
  for (const role of ['OWNER', 'ADMIN', 'ACCOUNTANT', 'COLLABORATOR', 'VIEWER']) {
    const d = decideModuleOpen({ key: 'marketing', role, activeCodes: new Set(['marketing', 'finance', 'analytics']) });
    assert.deepEqual(d, { ok: false, code: 'MODULE_NOT_AVAILABLE' }, `closed for ${role}`);
  }
  assert.equal(catalogOf('brand').status, MODULE_STATUS.PLANNED, 'Brand is not made available in the catalogue by this change');
});
