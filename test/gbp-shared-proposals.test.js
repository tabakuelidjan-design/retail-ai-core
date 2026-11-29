// The Google Business drafts use the SHARED proposals (src/shared/proposals.js) for their approval rules, and nothing they do sends anything outside.
// Proofs: (1) the files import and call the shared module, (2) the approval of one version does not cover a changed version, (3) on the real HTTP route
// a stale version is refused and approve / revoke / attest only write events: no request leaves the process. Fakes only.
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { stateOf, proposalOf } from '../src/gbp-drafts/drafts.js';
import { createGbpHost } from '../src/sourcing/server/gbp-host.js';
import { createSessionGate } from '../src/sourcing/server/session-gate.js';

const M = '67646dbb-5e2e-4cd7-aad6-0ab289b068cb';
const SESSIONS = { 'tok-owner': { merchantId: M, userId: 'u-owner', role: 'OWNER', module: 'sourcing' }, 'tok-viewer': { merchantId: M, userId: 'u-viewer', role: 'VIEWER', module: 'sourcing' } };
const A = 'a'.repeat(64); const B = 'b'.repeat(64);
const draft = (version) => ({ id: 'GBP-POST-11', version });

test('G-1 the GBP drafts use the shared module: drafts.js and gbp-host.js import it, and the host asks it for every approve and revoke', () => {
  const drafts = readFileSync(new URL('../src/gbp-drafts/drafts.js', import.meta.url), 'utf8');
  const host = readFileSync(new URL('../src/sourcing/server/gbp-host.js', import.meta.url), 'utf8');
  assert.match(drafts, /from '\.\.\/shared\/proposals\.js'/, 'drafts.js imports the shared module');
  assert.match(host, /from '\.\.\/\.\.\/shared\/proposals\.js'/, 'gbp-host.js imports the shared module');
  assert.match(host, /decide\(proposalOf\(events, d\), \{ decision: 'approve'/, 'approve goes through decide()');
  assert.match(host, /revoke\(proposalOf\(events, d\), \{ actor: human/, 'revoke goes through revoke()');
});

test('G-2 an approval covers ONE version: a changed draft (another version) is back to REVIEW, and a decision on an old version changes nothing', () => {
  const events = [{ id: 'e1', draft: 'GBP-POST-11', type: 'approve', version: A, by: 'u-owner', at: '2026-11-28T09:00:00.000Z' }];
  assert.equal(stateOf(events, draft(A)).state, 'APPROVED');
  assert.equal(stateOf(events, draft(B)).state, 'REVIEW', 'the same approval does not cover the changed version');
  const stale = [{ id: 'e2', draft: 'GBP-POST-11', type: 'approve', version: B, by: 'u-owner', at: '2026-11-28T09:01:00.000Z' }];
  assert.equal(stateOf(stale, draft(A)).state, 'REVIEW', 'an approval naming another version is ignored');
  assert.equal(proposalOf(stale, draft(A)).state, 'PROPOSED');
});

test('G-3 revoke returns to REVIEW; an attestation counts only on an approved version and is cleared by a later change of approval', () => {
  const ev = [
    { id: 'e1', draft: 'GBP-POST-11', type: 'approve', version: A, by: 'u-owner', at: '2026-11-28T09:00:00.000Z' },
    { id: 'e2', draft: 'GBP-POST-11', type: 'published', version: A, by: 'u-owner', at: '2026-11-28T09:05:00.000Z', url: 'https://g.page/habb' },
  ];
  assert.equal(stateOf(ev, draft(A)).state, 'PUBLISHED');
  assert.equal(stateOf([ev[0], { id: 'e3', draft: 'GBP-POST-11', type: 'revoke', version: A, by: 'u-owner', at: '2026-11-28T09:06:00.000Z' }], draft(A)).state, 'REVIEW');
  assert.equal(stateOf([{ id: 'x', draft: 'GBP-POST-11', type: 'published', version: A, by: 'u-owner', at: 't' }], draft(A)).state, 'REVIEW', 'no attestation without an approval');
});

async function boot(dataDir) {
  const identity = { context: { module: 'sourcing' }, resolveAccessSession: async (t) => (SESSIONS[t] ? { ok: true, ...SESSIONS[t] } : { ok: false }), authenticateAndOpenSession: async () => ({ ok: false, status: 401 }), logoutSession: async () => {} };
  const security = { module: 'sourcing', cookies: { read: (c) => ({ session: /sid=([^;]+)/.exec(c ?? '')?.[1] ?? null }), sessionCookie: (t) => `sid=${t}`, csrfCookie: (t) => `csrf=${t}`, clearSessionCookie: () => 'sid=;', clearCsrfCookie: () => 'csrf=;' },
    csrfTokenFor: (t) => `csrf-${t}`, guardRead: () => ({ ok: true }), guardLogin: () => ({ ok: true, ctx: {} }), readLoginBody: async () => ({}), normalizeLogin: async (fn) => fn(), publicError: () => ({ status: 400, error: 'BAD' }),
    guardMutation: async (req, resolve) => {
      const t = /sid=([^;]+)/.exec(req.headers.cookie ?? '')?.[1]; const a = t ? await resolve(t) : null;
      if (!a?.ok) return { ok: false, code: 'SESSION_INVALID' };
      if (req.headers['x-nordla-csrf'] !== `csrf-${t}`) return { ok: false, code: 'CSRF_INVALID', response: { status: 403, error: 'CSRF_INVALID' } };
      return { ok: true, access: a, sessionToken: t };
    } };
  const host = await createGbpHost({ gate: createSessionGate({ identity, security, moduleCode: 'sourcing' }), merchantId: M, dataDir });
  const s = http.createServer(async (req, res) => { const u = new URL(req.url, 'http://x'); if (!(await host.handle(req, res, u))) { res.writeHead(404); res.end('{}'); } });
  await new Promise((r) => s.listen(0, '127.0.0.1', r)); const base = `http://127.0.0.1:${s.address().port}`;
  const req = async (path, { token = 'tok-owner', body } = {}) => {
    const post = body !== undefined;
    const headers = { cookie: `sid=${token}`, ...(post ? { 'content-type': 'application/json', 'x-nordla-csrf': `csrf-${token}` } : {}) };
    const r = await fetch(base + path, { method: post ? 'POST' : 'GET', headers, body: post ? JSON.stringify(body) : undefined });
    return { status: r.status, json: await r.json().catch(() => null) };
  };
  return { req, close: () => new Promise((r) => s.close(r)) };
}

test('G-4 on the HTTP route: a stale version is refused, approve / revoke / attest only write events, and NO request leaves the process', async () => {
  const realFetch = globalThis.fetch; const external = [];
  const s = await boot(mkdtempSync(join(tmpdir(), 'gbp-sp-')));
  globalThis.fetch = (u, o) => { if (!String(u).startsWith('http://127.0.0.1:')) external.push(String(u)); return realFetch(u, o); };
  try {
    const v = (await s.req('/api/gbp/drafts')).json.drafts.find((d) => d.id === 'GBP-POST-11');
    const stale = await s.req('/api/gbp/drafts/GBP-POST-11/approve', { body: { expected_version: 'f'.repeat(64) } });
    assert.equal(stale.status, 409); assert.equal(stale.json.error.code, 'VERSION_CHANGED');
    const ok = await s.req('/api/gbp/drafts/GBP-POST-11/approve', { body: { expected_version: v.version } });
    assert.equal(ok.status, 200); assert.equal(ok.json.drafts.find((d) => d.id === 'GBP-POST-11').state, 'APPROVED');
    const pub = await s.req('/api/gbp/drafts/GBP-POST-11/published', { body: { url: '' } });
    assert.equal(pub.status, 200); assert.equal(pub.json.drafts.find((d) => d.id === 'GBP-POST-11').state, 'PUBLISHED');
    const back = await s.req('/api/gbp/drafts/GBP-POST-11/revoke', { body: {} });
    assert.equal(back.status, 200); assert.equal(back.json.drafts.find((d) => d.id === 'GBP-POST-11').state, 'REVIEW');
    assert.equal((await s.req('/api/gbp/drafts/GBP-POST-11/revoke', { body: {} })).json.error.code, 'NOT_APPROVED');
    assert.equal((await s.req('/api/gbp/drafts/GBP-POST-11/approve', { token: 'tok-viewer', body: { expected_version: v.version } })).json.error.code, 'FORBIDDEN_ROLE');
    assert.deepEqual(external, [], `no external request: ${external.join(', ')}`);
  } finally { globalThis.fetch = realFetch; await s.close(); }
});
