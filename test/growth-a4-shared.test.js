// Nordla Growth - A4 on the SHARED proposals (src/shared/proposals.js): the decision is bound to the CONTENT of the draft (canonical sha-256),
// a change of the content after an approval puts the draft back to pending, a client cannot set a review, a validated draft can be revoked,
// and no decision reaches anything outside the server. Hosted server, real session gate over fake identity, in-memory store, synthetic data only.
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { createHostedGrowth } from '../src/growth/server/hosted.js';
import { createGrowthApp } from '../src/growth/server/app.js';
import { createMemoryFollowUpStore, agentDraftKey } from '../src/growth/server/follow-up-store.js';
import { contentVersion, reviewDraft } from '../src/growth/server/draft-review.js';
import { createSessionGate } from '../src/sourcing/server/session-gate.js';

const M = '36b1a1a7-2a48-416a-9dfe-ce66fe1ec2a5';
const S = createHash('sha256').update(M).digest('hex');
const KEY = agentDraftKey(S);
const AT = '2026-11-28T10:00:00.000Z';
const draft = (over = {}) => ({ id: 'draft-0001', at: AT, period: 'weeks8', draft: 'Texte de test synthétique.', reason: 'Raison de test.', limits: ['limite de test'], sources: [], confirmations: ['plan_review'], state: 'pending', ...over });
const SESSIONS = {
  'tok-owner': { merchantId: M, userId: 'u-owner', role: 'OWNER', module: 'growth' },
  'tok-viewer': { merchantId: M, userId: 'u-viewer', role: 'VIEWER', module: 'growth' },
};

function gate() {
  const identity = { context: { module: 'growth' }, resolveAccessSession: async (t) => (SESSIONS[t] ? { ok: true, ...SESSIONS[t] } : { ok: false }), authenticateAndOpenSession: async () => ({ ok: false, status: 401 }), logoutSession: async () => {} };
  const security = { module: 'growth', cookies: { read: (c) => ({ session: /sid=([^;]+)/.exec(c ?? '')?.[1] ?? null }), sessionCookie: (t) => `sid=${t}; HttpOnly`, csrfCookie: (t) => `__Host-nordla_growth_csrf=${t}`, clearSessionCookie: () => '', clearCsrfCookie: () => '' },
    csrfTokenFor: (t) => `csrf-${t}`, guardRead: () => ({ ok: true }), guardLogin: () => ({ ok: true, ctx: { requestId: 'r', clientIp: '127.0.0.1' } }),
    readLoginBody: async () => ({}), normalizeLogin: async (fn) => fn(), publicError: () => ({ status: 400, error: 'BAD' }),
    guardMutation: async (req, resolve) => {
      const t = /sid=([^;]+)/.exec(req.headers.cookie ?? '')?.[1]; const a = t ? await resolve(t) : null;
      if (!a?.ok) return { ok: false, code: 'SESSION_INVALID' };
      if (req.headers['x-nordla-csrf'] !== `csrf-${t}`) return { ok: false, code: 'CSRF_INVALID', response: { status: 403, error: 'CSRF_INVALID' } };
      return { ok: true, access: a, sessionToken: t };
    } };
  return createSessionGate({ identity, security, moduleCode: 'growth' });
}

async function boot(store) {
  const app = createGrowthApp({ merchantId: M, hosted: true });
  const handler = createHostedGrowth({ gate: gate(), merchantId: M, historyScope: S, app, store, now: () => new Date(AT) });
  const s = http.createServer(handler); await new Promise((r) => s.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${s.address().port}`;
  const req = async (path, { token = 'tok-owner', method = 'GET', body = null } = {}) => {
    const headers = { cookie: `sid=${token}`, ...(method !== 'GET' ? { 'x-nordla-csrf': `csrf-${token}`, 'content-type': 'application/json' } : {}) };
    if (method === 'POST' && /\/agents\/(review|revoke)$/.test(path) && body && body.version === undefined) { // the version AS SHOWN, as the page sends it
      body = { ...body, version: ((await req('/api/growth/follow-up', { token })).json?.draft_versions ?? {})[body.id] ?? null };
    }
    const r = await fetch(base + path, { method, headers, body: body ? JSON.stringify(body) : undefined });
    let json = null; try { json = JSON.parse(await r.text()); } catch { /* not json */ } return { status: r.status, json };
  };
  return { req, close: () => new Promise((r) => s.close(r)) };
}
const rowOf = async (store) => (await store.list(M)).find((r) => r.key === KEY);
const seed = (store, drafts) => store.put(M, KEY, { v: 1, drafts }, 0, 'u-owner', new Date(AT));

test('B-1 the wiring: the A4 routes call the shared rules, and the review is never taken from a client', () => {
  const hosted = readFileSync(new URL('../src/growth/server/hosted.js', import.meta.url), 'utf8');
  const dr = readFileSync(new URL('../src/growth/server/draft-review.js', import.meta.url), 'utf8');
  assert.match(dr, /from '\.\.\/\.\.\/shared\/proposals\.js'/);
  assert.match(hosted, /reviewDraft\(cur, \{/);
  assert.match(hosted, /revokeDraft\(effectiveDraft\(drafts\[idx\]\)/);
  assert.match(hosted, /sanitizeAgentDrafts\(value\.drafts/);
});

test('B-2 the version is the canonical content: same text, same version; a changed text, period or limit gives another; the review fields do not count', () => {
  const v = contentVersion(draft());
  assert.match(v, /^[0-9a-f]{64}$/);
  assert.equal(contentVersion(draft({ state: 'validated', reviewedAt: AT, reviewedBy: 'u-owner', reviewedVersion: 'x' })), v, 'the review is not content');
  assert.equal(contentVersion(draft({ id: 'other-id-000' })), v, 'the id is not content');
  assert.notEqual(contentVersion(draft({ draft: 'Autre texte.' })), v);
  assert.notEqual(contentVersion(draft({ limits: [] })), v);
  const r = reviewDraft(draft(), { status: 'validated', userId: 'u-owner', at: AT, canDecide: () => true, expectedVersion: v });
  assert.equal(r.reviewedVersion, v, 'the decision names the content version it applies to');
  assert.throws(() => reviewDraft(draft(), { status: 'validated', userId: 'u-viewer', at: AT, canDecide: () => false, expectedVersion: v }), { code: 'DECISION_FORBIDDEN' });
});

test('B-3 a change of the text after an approval puts the draft back to pending (even when the client still says validated)', async () => {
  const store = createMemoryFollowUpStore(); await seed(store, [draft()]);
  const srv = await boot(store);
  try {
    const ok = await srv.req('/api/growth/agents/review', { method: 'POST', body: { id: 'draft-0001', status: 'validated' } });
    assert.equal(ok.status, 200); assert.equal((await rowOf(store)).value.drafts[0].state, 'validated');
    const tampered = (await rowOf(store)).value.drafts.map((d) => ({ ...d, draft: 'Texte modifié après approbation.', state: 'validated' }));
    const put = await srv.req('/api/growth/follow-up', { method: 'PUT', body: { key: KEY, value: { v: 1, drafts: tampered }, expected_version: 2 } });
    assert.equal(put.status, 200);
    const stored = (await rowOf(store)).value.drafts[0];
    assert.equal(stored.state, 'pending', 'the approval of the old text does not cover the new one');
    assert.equal(stored.reviewedVersion, undefined);
  } finally { await srv.close(); }
});

test('B-4 a client cannot approve: a validated state sent without a stored review is stored as pending; an unchanged approval survives a normal save', async () => {
  const store = createMemoryFollowUpStore(); await seed(store, [draft()]);
  const srv = await boot(store);
  try {
    const forged = await srv.req('/api/growth/follow-up', { method: 'PUT', body: { key: KEY, value: { v: 1, drafts: [draft({ state: 'validated', reviewedAt: AT, reviewedBy: 'u-owner' })] }, expected_version: 1 } });
    assert.equal(forged.status, 200);
    assert.equal((await rowOf(store)).value.drafts[0].state, 'pending', 'no approval from the client');
    await srv.req('/api/growth/agents/review', { method: 'POST', body: { id: 'draft-0001', status: 'validated' } });
    const row = await rowOf(store);
    const save = await srv.req('/api/growth/follow-up', { method: 'PUT', body: { key: KEY, value: { v: 1, drafts: [draft({ state: 'pending' })] }, expected_version: row.version } });
    assert.equal(save.status, 200);
    assert.equal((await rowOf(store)).value.drafts[0].state, 'validated', 'a normal save of the same content keeps the approval');
  } finally { await srv.close(); }
});

test('B-5 revocation: a validated draft goes back to pending, can be approved again, a rejected one cannot be revoked, a viewer cannot revoke', async () => {
  const store = createMemoryFollowUpStore(); await seed(store, [draft(), draft({ id: 'draft-0002', draft: 'Deuxième brouillon.' })]);
  const srv = await boot(store);
  try {
    await srv.req('/api/growth/agents/review', { method: 'POST', body: { id: 'draft-0001', status: 'validated' } });
    await srv.req('/api/growth/agents/review', { method: 'POST', body: { id: 'draft-0002', status: 'rejected' } });
    assert.equal((await srv.req('/api/growth/agents/revoke', { method: 'POST', token: 'tok-viewer', body: { id: 'draft-0001' } })).json.error.code, 'FORBIDDEN_ROLE');
    const rev = await srv.req('/api/growth/agents/revoke', { method: 'POST', body: { id: 'draft-0001' } });
    assert.equal(rev.status, 200); assert.equal(rev.json.draft.state, 'pending');
    const d1 = (await rowOf(store)).value.drafts[0];
    assert.equal(d1.state, 'pending'); assert.equal(d1.reviewedVersion, undefined);
    assert.equal((await srv.req('/api/growth/agents/revoke', { method: 'POST', body: { id: 'draft-0001' } })).json.error.code, 'NOT_APPROVED', 'nothing to revoke twice');
    assert.equal((await srv.req('/api/growth/agents/revoke', { method: 'POST', body: { id: 'draft-0002' } })).json.error.code, 'NOT_APPROVED', 'a rejection is final');
    assert.equal((await srv.req('/api/growth/agents/review', { method: 'POST', body: { id: 'draft-0001', status: 'validated' } })).status, 200, 'approvable again');
  } finally { await srv.close(); }
});

test('B-6 no external effect: the decisions send nothing outside the server and change only the agent-draft row', async () => {
  const realFetch = globalThis.fetch; const external = [];
  globalThis.fetch = (u, o) => { if (!String(u).startsWith('http://127.0.0.1:')) external.push(String(u)); return realFetch(u, o); };
  const store = createMemoryFollowUpStore(); await seed(store, [draft()]);
  const srv = await boot(store);
  try {
    await srv.req('/api/growth/agents/review', { method: 'POST', body: { id: 'draft-0001', status: 'validated' } });
    await srv.req('/api/growth/agents/revoke', { method: 'POST', body: { id: 'draft-0001' } });
    await srv.req('/api/growth/agents/review', { method: 'POST', body: { id: 'draft-0001', status: 'rejected' } });
    assert.deepEqual(external, [], `no external request: ${external.join(', ')}`);
    const rows = await store.list(M);
    assert.deepEqual(rows.map((r) => r.key), [KEY], 'only the agent-draft row exists: nothing else was written');
  } finally { globalThis.fetch = realFetch; await srv.close(); }
});
