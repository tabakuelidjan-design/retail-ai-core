// Nordla Growth - A4: a decision is strictly bound to the content the person SAW. The server sends the version of each draft as shown (draft_versions),
// the page sends it back, and a decision on another content is refused with nothing written. An approval recorded without a verifiable version is pending.
// Hosted server, real session gate over fake identity, in-memory store, synthetic data only. No model call, no external request.
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createHash } from 'node:crypto';
import { createHostedGrowth } from '../src/growth/server/hosted.js';
import { createGrowthApp } from '../src/growth/server/app.js';
import { createMemoryFollowUpStore, agentDraftKey } from '../src/growth/server/follow-up-store.js';
import { createSessionGate } from '../src/sourcing/server/session-gate.js';

const M = '36b1a1a7-2a48-416a-9dfe-ce66fe1ec2a5';
const S = createHash('sha256').update(M).digest('hex');
const KEY = agentDraftKey(S);
const AT = '2026-11-28T10:00:00.000Z';
const HEX = (c) => c.repeat(64);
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
  const req = async (path, { token = 'tok-owner', method = 'GET', body = null, csrf = `csrf-${token}` } = {}) => {
    const headers = { cookie: `sid=${token}`, ...(method !== 'GET' && csrf ? { 'x-nordla-csrf': csrf } : {}), ...(method !== 'GET' ? { 'content-type': 'application/json' } : {}) };
    const r = await fetch(base + path, { method, headers, body: body ? JSON.stringify(body) : undefined });
    let json = null; try { json = JSON.parse(await r.text()); } catch { /* not json */ } return { status: r.status, json };
  };
  return { req, close: () => new Promise((r) => s.close(r)) };
}
const rowOf = async (store) => (await store.list(M)).find((r) => r.key === KEY);
const seed = (store, drafts) => store.put(M, KEY, { v: 1, drafts }, 0, 'u-owner', new Date(AT));
/** What the page shows: the follow-up as the server sends it. */
const shown = async (srv) => (await srv.req('/api/growth/follow-up')).json;
const decide = (srv, body, token = 'tok-owner') => srv.req('/api/growth/agents/review', { method: 'POST', token, body });

test('V-1 an approval recorded WITHOUT a verifiable version is pending: it is shown so, and a new decision with the shown version is needed', async () => {
  const store = createMemoryFollowUpStore();
  await seed(store, [draft({ state: 'validated', reviewedAt: AT, reviewedBy: 'u-owner' })]);
  const srv = await boot(store);
  try {
    const f = await shown(srv);
    const d = f.entries[0].value.drafts[0];
    assert.equal(d.state, 'pending', 'an old approval without a version is not an approval');
    assert.match(f.draft_versions['draft-0001'], /^[0-9a-f]{64}$/, 'the version of the content is sent');
    assert.equal((await decide(srv, { id: 'draft-0001', status: 'validated' })).json.error.code, 'VERSION_REQUIRED', 'no decision without the version');
    const ok = await decide(srv, { id: 'draft-0001', status: 'validated', version: f.draft_versions['draft-0001'] });
    assert.equal(ok.status, 200); assert.equal((await rowOf(store)).value.drafts[0].reviewedVersion, f.draft_versions['draft-0001']);
  } finally { await srv.close(); }
});

test('V-2 the text changed between the display and the decision: the decision is refused with the current version, and nothing is written', async () => {
  const store = createMemoryFollowUpStore(); await seed(store, [draft()]);
  const srv = await boot(store);
  try {
    const seen = (await shown(srv)).draft_versions['draft-0001'];
    const row = await rowOf(store);
    const edited = [{ ...row.value.drafts[0], draft: 'Texte modifié entre-temps.' }];
    assert.equal((await srv.req('/api/growth/follow-up', { method: 'PUT', body: { key: KEY, value: { v: 1, drafts: edited }, expected_version: row.version } })).status, 200);
    const after = await rowOf(store);
    const refused = await decide(srv, { id: 'draft-0001', status: 'validated', version: seen });
    assert.equal(refused.status, 409); assert.equal(refused.json.error.code, 'VERSION_CHANGED');
    assert.notEqual(refused.json.current.version, seen, 'the answer names the current version');
    assert.equal(refused.json.current.version, (await shown(srv)).draft_versions['draft-0001']);
    const stored = await rowOf(store);
    assert.equal(stored.version, after.version, 'no write');
    assert.equal(stored.value.drafts[0].state, 'pending', 'nothing is approved');
    const rejectStale = await decide(srv, { id: 'draft-0001', status: 'rejected', version: seen });
    assert.equal(rejectStale.json.error.code, 'VERSION_CHANGED', 'a rejection of another content is refused too');
  } finally { await srv.close(); }
});

test('V-3 the normal path: the shown version is recorded with the decision, the same version revokes it, and a second revocation is refused', async () => {
  const store = createMemoryFollowUpStore(); await seed(store, [draft()]);
  const srv = await boot(store);
  try {
    const v = (await shown(srv)).draft_versions['draft-0001'];
    const ok = await decide(srv, { id: 'draft-0001', status: 'validated', version: v });
    assert.equal(ok.status, 200); assert.equal(ok.json.draft.state, 'validated');
    const stored = (await rowOf(store)).value.drafts[0];
    assert.equal(stored.reviewedVersion, v); assert.equal(stored.reviewedBy, 'u-owner');
    assert.equal((await shown(srv)).draft_versions['draft-0001'], v, 'the content version did not change with the review');
    const rev = await srv.req('/api/growth/agents/revoke', { method: 'POST', body: { id: 'draft-0001', version: v } });
    assert.equal(rev.status, 200); assert.equal((await rowOf(store)).value.drafts[0].state, 'pending');
    assert.equal((await srv.req('/api/growth/agents/revoke', { method: 'POST', body: { id: 'draft-0001', version: v } })).json.error.code, 'NOT_APPROVED');
  } finally { await srv.close(); }
});

test('V-4 refusals that write nothing: no version, a malformed version, a stale rejection, a revocation with another version', async () => {
  const store = createMemoryFollowUpStore(); await seed(store, [draft()]);
  const srv = await boot(store);
  try {
    const v = (await shown(srv)).draft_versions['draft-0001'];
    const before = (await rowOf(store)).version;
    assert.equal((await decide(srv, { id: 'draft-0001', status: 'validated' })).json.error.code, 'VERSION_REQUIRED');
    assert.equal((await decide(srv, { id: 'draft-0001', status: 'validated', version: 'abc' })).json.error.code, 'VERSION_REQUIRED');
    assert.equal((await decide(srv, { id: 'draft-0001', status: 'rejected', version: HEX('e') })).json.error.code, 'VERSION_CHANGED');
    assert.equal((await rowOf(store)).version, before, 'nothing written by a refused decision');
    assert.equal((await rowOf(store)).value.drafts[0].state, 'pending');
    assert.equal((await decide(srv, { id: 'draft-0001', status: 'validated', version: v })).status, 200);
    const wrong = await srv.req('/api/growth/agents/revoke', { method: 'POST', body: { id: 'draft-0001', version: HEX('f') } });
    assert.equal(wrong.json.error.code, 'VERSION_CHANGED'); assert.equal((await rowOf(store)).value.drafts[0].state, 'validated', 'still approved');
  } finally { await srv.close(); }
});

test('V-5 a draft over 16 KB cannot be approved: a clear answer (413 DRAFT_TOO_LARGE), no approval, no version shown for it', async () => {
  const store = createMemoryFollowUpStore(); await seed(store, [draft({ draft: 'x'.repeat(20000) })]);
  const srv = await boot(store);
  try {
    const f = await shown(srv);
    assert.equal(f.draft_versions['draft-0001'], null, 'it cannot be versioned, so the page has nothing to send');
    const r = await decide(srv, { id: 'draft-0001', status: 'validated', version: HEX('a') });
    assert.equal(r.status, 413); assert.equal(r.json.error.code, 'DRAFT_TOO_LARGE'); assert.match(r.json.error.message, /16 Ko/);
    const stored = (await rowOf(store)).value.drafts[0];
    assert.equal(stored.state, 'pending'); assert.equal(stored.reviewedVersion, undefined, 'no partial approval');
  } finally { await srv.close(); }
});

test('V-6 roles and CSRF are unchanged: a viewer is refused, a decision without the CSRF token is refused, and nothing is written', async () => {
  const store = createMemoryFollowUpStore(); await seed(store, [draft()]);
  const srv = await boot(store);
  try {
    const v = (await shown(srv)).draft_versions['draft-0001'];
    const before = (await rowOf(store)).version;
    const viewer = await decide(srv, { id: 'draft-0001', status: 'validated', version: v }, 'tok-viewer');
    assert.equal(viewer.status, 403); assert.equal(viewer.json.error.code, 'FORBIDDEN_ROLE');
    const noCsrf = await srv.req('/api/growth/agents/review', { method: 'POST', body: { id: 'draft-0001', status: 'validated', version: v }, csrf: null });
    assert.equal(noCsrf.status, 403); assert.match(JSON.stringify(noCsrf.json), /CSRF_INVALID/);
    assert.equal((await rowOf(store)).version, before);
  } finally { await srv.close(); }
});

test('V-7 no external effect: decisions and revocations send nothing outside the server and write only the agent-draft row', async () => {
  const realFetch = globalThis.fetch; const external = [];
  globalThis.fetch = (u, o) => { if (!String(u).startsWith('http://127.0.0.1:')) external.push(String(u)); return realFetch(u, o); };
  const store = createMemoryFollowUpStore(); await seed(store, [draft()]);
  const srv = await boot(store);
  try {
    const v = (await shown(srv)).draft_versions['draft-0001'];
    await decide(srv, { id: 'draft-0001', status: 'validated', version: v });
    await srv.req('/api/growth/agents/revoke', { method: 'POST', body: { id: 'draft-0001', version: v } });
    assert.deepEqual(external, [], `no external request: ${external.join(', ')}`);
    assert.deepEqual((await store.list(M)).map((r) => r.key), [KEY]);
  } finally { globalThis.fetch = realFetch; await srv.close(); }
});
