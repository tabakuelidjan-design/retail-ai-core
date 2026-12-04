// CROISSANCE for the real HABB account: the production-shaped Growth service (hosted, SSO-only, ONE merchant, NO AI variable at all) opened by HTTP, plus the money guards.
// What is proven here: nothing can spend money with the production environment (no provider -> 503 before any source, quota or budget; zero outgoing call),
// a provider set by mistake is still stopped by the budget (no ceiling, no price, a ceiling too small), only the authorised agent can ever run, a viewer or another
// merchant cannot run an agent, and the Core opens Croissance on a screen that exists in production. Fakes only: a fake identity under the REAL session gate, a fake
// provider, a counting fetch. No network, no credential, no paid call. The test harness below is the one of test/growth-hosted.test.js (extracted, not rewritten).
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { createHostedGrowth } from '../src/growth/server/hosted.js';
import { createGrowthApp } from '../src/growth/server/app.js';
import { createMemoryFollowUpStore } from '../src/growth/server/follow-up-store.js';
import { createSessionGate } from '../src/sourcing/server/session-gate.js';
import { providerFromEnv, agentConfigFromEnv } from '../src/growth/agents/provider.js';
import { createAgentBudget, createMemoryBudgetStore } from '../src/growth/agents/budget.js';
import { hostedBudgetConfig } from '../src/growth/server/hosted-main.js';
import { HANDOFF_DESTINATIONS } from '../src/identity/handoff.js';

const M = '36b1a1a7-2a48-416a-9dfe-ce66fe1ec2a5'; const OTHER = '11111111-1111-4111-8111-111111111111';
const scopeOf = (id) => createHash('sha256').update(id).digest('hex');

const SESSIONS = {
  'tok-owner': { merchantId: M, userId: 'u-owner', role: 'OWNER', module: 'growth' },
  'tok-collab': { merchantId: M, userId: 'u-collab', role: 'COLLABORATOR', module: 'growth' },
  'tok-viewer': { merchantId: M, userId: 'u-viewer', role: 'VIEWER', module: 'growth' },
  'tok-other': { merchantId: OTHER, userId: 'u-other', role: 'OWNER', module: 'growth' },
};
const LOGINS = { 'owner@nordla-test.example': 'tok-owner', 'collab@nordla-test.example': 'tok-collab', 'viewer@nordla-test.example': 'tok-viewer', 'other@nordla-test.example': 'tok-other' };
const CSRF = '__Host-nordla_growth_csrf';

/** The real session gate over a fake identity (sessions by token) and a fake HTTP security (the cookie is the token; a change needs x-nordla-csrf = 'csrf-' + token). */
function gateOver(sessions = SESSIONS, moduleCode = 'growth', features = {}) {
  const identity = { context: { module: moduleCode },
    resolveAccessSession: async (t) => (sessions[t] ? { ok: true, ...sessions[t] } : { ok: false }),
    authenticateAndOpenSession: async ({ email, password }) => (LOGINS[email] && password === 'right' ? { ok: true, token: LOGINS[email], session: { role: sessions[LOGINS[email]].role } } : { ok: false, status: 401, error: 'LOGIN_FAILED', message: 'Connexion impossible.' }),
    logoutSession: async () => {} };
  const security = { module: moduleCode, cookies: { read: (c) => ({ session: /sid=([^;]+)/.exec(c ?? '')?.[1] ?? null }), sessionCookie: (t) => `sid=${t}; HttpOnly`, csrfCookie: (t) => `${CSRF}=${t}`, clearSessionCookie: () => 'sid=; Max-Age=0', clearCsrfCookie: () => `${CSRF}=; Max-Age=0` },
    csrfTokenFor: (t) => `csrf-${t}`,
    guardRead: () => ({ ok: true }), guardLogin: () => ({ ok: true, ctx: { requestId: 'r', clientIp: '127.0.0.1' } }),
    readLoginBody: async (req) => { const c = []; for await (const x of req) c.push(x); return JSON.parse(Buffer.concat(c).toString()); },
    normalizeLogin: async (fn) => fn(), publicError: () => ({ status: 400, error: 'BAD' }),
    guardMutation: async (req, resolve) => {
      const t = /sid=([^;]+)/.exec(req.headers.cookie ?? '')?.[1]; const a = t ? await resolve(t) : null;
      if (!a?.ok) return { ok: false, code: 'SESSION_INVALID' };
      if (req.headers['x-nordla-csrf'] !== `csrf-${t}`) return { ok: false, code: 'CSRF_INVALID', response: { status: 403, error: 'CSRF_INVALID' } };
      return { ok: true, access: a, sessionToken: t };
    } };
  return createSessionGate({ identity, security, moduleCode, features });
}

async function boot({ merchantId = M, store = createMemoryFollowUpStore(), sessions = SESSIONS, ssoOnly = false, appOpts = {} } = {}) {
  const app = createGrowthApp({ merchantId, hosted: true, ...appOpts });
  const handler = createHostedGrowth({ gate: gateOver(sessions, 'growth', { ssoOnly }), merchantId, historyScope: scopeOf(merchantId), app, store, ssoOnly });
  // the gateway strips the /growth prefix before Growth sees a request (as in production)
  const s = http.createServer((req, res) => { if (req.url === '/growth' || req.url.startsWith('/growth/')) req.url = req.url.slice('/growth'.length) || '/'; return handler(req, res); });
  await new Promise((r) => s.listen(0, '127.0.0.1', r)); const base = `http://127.0.0.1:${s.address().port}`;
  const req = async (path, { token = null, method = 'GET', body = null, csrf = token ? `csrf-${token}` : null } = {}) => {
    const headers = { ...(token ? { cookie: `sid=${token}` } : {}), ...(csrf && method !== 'GET' ? { 'x-nordla-csrf': csrf } : {}), ...(body ? { 'content-type': 'application/json' } : {}) };
    const r = await fetch(base + path, { method, headers, body: body ? JSON.stringify(body) : undefined });
    const raw = await r.text(); let json = null; try { json = JSON.parse(raw); } catch { /* not json */ } return { status: r.status, json, raw, headers: r.headers };
  };
  return { base, req, store, close: () => new Promise((r) => s.close(r)) };
}

/** The Growth service variables that exist in production (names from the audit; values here are placeholders). NO GROWTH_AI_* provider, key, model or price. */
const PROD_ENV = Object.freeze({ GROWTH_HOSTED: '1', NORDLA_SERVICE: 'growth', NORDLA_SSO_ONLY: '1', GROWTH_AI_BUDGET_FILE: '/app/data/growth/agent-budget.json' });
const RUN = (agentId = 'strategist') => ({ agentId, question: 'Que me conseilles-tu cette semaine ?' });
const stubs = () => { const one = async () => ({ value: 1 }); return { productPotential: one, audience: one, content: one, store: one }; };

/** Counts every outgoing call to anything that is not this machine: with the production environment the count must stay 0. */
function watchEgress() {
  const real = globalThis.fetch; const out = [];
  globalThis.fetch = (url, init) => { const u = String(url?.url ?? url); if (!/^https?:\/\/127\.0\.0\.1[:/]/.test(u)) out.push(u); return real(url, init); };
  return { out, restore: () => { globalThis.fetch = real; } };
}

test('HG-1 production environment (no AI variable): the agents answer "not configured" over HTTP, before any source, quota or budget, with ZERO outgoing call', async () => {
  const eg = watchEgress();
  const provider = providerFromEnv(PROD_ENV); assert.equal(provider, null, 'no provider is built without GROWTH_AI_PROVIDER / KEY / MODEL');
  const srv = await boot({ appOpts: { ...stubs(), agentProvider: provider, agentBudget: createAgentBudget({ config: hostedBudgetConfig(PROD_ENV), store: createMemoryBudgetStore() }), agentConfig: agentConfigFromEnv(PROD_ENV) } });
  try {
    const st = await srv.req('/api/growth/agents', { token: 'tok-owner' }); assert.equal(st.status, 200); assert.equal(st.json.configured, false);
    assert.doesNotMatch(st.raw, /api[-_]?key/i);
    for (const id of ['strategist', 'products', 'audience', 'content', 'store', 'conversion', 'ads', 'experiments']) {
      const r = await srv.req('/api/growth/agents/run', { token: 'tok-owner', method: 'POST', body: RUN(id) });
      assert.equal(r.status, 503, id); assert.equal(r.json.error.code, 'AI_NOT_CONFIGURED', id);
    }
    const market = await srv.req('/api/growth/agents/run', { token: 'tok-owner', method: 'POST', body: RUN('market') });
    assert.ok([400, 503].includes(market.status), 'the e-commerce market agent is refused too'); assert.notEqual(market.status, 200);
    assert.deepEqual(eg.out, [], 'not one call left the machine');
  } finally { eg.restore(); await srv.close(); }
});

test('HG-2 the page and the API are closed to everyone but a signed-in HABB member: no session, a viewer, another merchant', async () => {
  const srv = await boot({ ssoOnly: true, appOpts: { ...stubs() } });
  try {
    assert.equal((await srv.req('/api/growth/overview')).status, 401, 'no session');
    assert.equal((await srv.req('/api/growth/agents/run', { method: 'POST', body: RUN() })).status, 401);
    const login = await srv.req('/api/auth/login', { method: 'POST', body: { email: 'owner@nordla-test.example', password: 'right' }, csrf: null });
    assert.ok([403, 404].includes(login.status), `SSO-only: the sign-in form is closed (got ${login.status})`);
    const viewer = await srv.req('/api/growth/agents/run', { token: 'tok-viewer', method: 'POST', body: RUN() });
    assert.equal(viewer.status, 403, 'a viewer cannot run an agent');
    const other = await srv.req('/api/growth/overview', { token: 'tok-other' });
    assert.equal(other.status, 403); assert.equal(other.json?.error?.code ?? other.json?.error, 'TENANT_MISMATCH', 'another merchant\'s session reads nothing');
  } finally { await srv.close(); }
});

function agentGateway(env, sent) {
  const fetchImpl = async (url, init) => { sent.push({ url: String(url), model: JSON.parse(init.body).model }); return new Response(JSON.stringify({ content: [{ type: 'text', text: JSON.stringify({ draft: 'Brouillon à valider.', reason: 'Données minces.', limits: ['Audience indisponible.'] }) }], usage: { input_tokens: 900, output_tokens: 200 } }), { status: 200 }); };
  return { provider: providerFromEnv(env, { fetchImpl }), budget: createAgentBudget({ config: hostedBudgetConfig(env), store: createMemoryBudgetStore() }) };
}

test('HG-3 a provider set by mistake is still stopped by the money guards over HTTP: no ceiling, no price, a ceiling too small -> nothing is sent', async () => {
  const MISTAKE = { ...PROD_ENV, GROWTH_AI_PROVIDER: 'anthropic', GROWTH_AI_API_KEY: 'placeholder-not-a-key', GROWTH_AI_MODEL: 'placeholder-model' };
  const cases = [
    ['no ceiling, no price', MISTAKE, 503],
    ['a ceiling but no price for the model', { ...MISTAKE, GROWTH_AI_MONTHLY_BUDGET_EUR: '5' }, 503],
    ['no budget file (a reset spending could let the ceiling be crossed)', { ...MISTAKE, GROWTH_AI_MONTHLY_BUDGET_EUR: '5', GROWTH_AI_PRICES_EUR_PER_MTOK: '{"placeholder-model":[1,5]}', GROWTH_AI_BUDGET_FILE: '' }, 503],
    ['a ceiling too small for even one worst-case call', { ...MISTAKE, GROWTH_AI_MONTHLY_BUDGET_EUR: '0.000001', GROWTH_AI_PRICES_EUR_PER_MTOK: '{"placeholder-model":[1,5]}' }, 402],
  ];
  for (const [label, env, status] of cases) {
    const sent = []; const { provider, budget } = agentGateway(env, sent);
    const srv = await boot({ appOpts: { ...stubs(), agentProvider: provider, agentBudget: budget } });
    try {
      const r = await srv.req('/api/growth/agents/run', { token: 'tok-owner', method: 'POST', body: RUN() });
      assert.equal(r.status, status, `${label}: ${r.status} ${r.raw}`); assert.match(r.json?.error?.code ?? '', /^AI_BUDGET_|^AGENT_NO_DATA$/, label);
      assert.equal(sent.length, 0, `${label}: nothing was sent to the provider`);
    } finally { await srv.close(); }
  }
});

test('HG-4 only the authorised agent can ever run: with ONE model priced, the other agents are refused before anything is sent', async () => {
  const ENV = { ...PROD_ENV, GROWTH_AI_PROVIDER: 'anthropic', GROWTH_AI_API_KEY: 'placeholder-not-a-key', GROWTH_AI_MODEL: 'agent-non-active', GROWTH_AI_MODEL_STRATEGIST: 'claude-test-model', GROWTH_AI_PRICES_EUR_PER_MTOK: '{"claude-test-model":[1,5]}', GROWTH_AI_MONTHLY_BUDGET_EUR: '1' };
  const sent = []; const { provider, budget } = agentGateway(ENV, sent);
  const srv = await boot({ appOpts: { ...stubs(), agentProvider: provider, agentBudget: budget } });
  try {
    for (const id of ['products', 'audience', 'content', 'store', 'conversion', 'experiments']) {
      const r = await srv.req('/api/growth/agents/run', { token: 'tok-owner', method: 'POST', body: RUN(id) });
      assert.notEqual(r.status, 200, id); assert.match(r.json?.error?.code ?? '', /^AI_BUDGET_PRICE_UNKNOWN$|^AGENT_NO_DATA$/, id);
    }
    assert.equal(sent.length, 0, 'not one byte left for another agent');
    // positive control: the test CAN see a call. The authorised agent does reach the (fake) provider, on its own priced model only.
    const ok = await srv.req('/api/growth/agents/run', { token: 'tok-owner', method: 'POST', body: RUN('strategist') });
    assert.equal(ok.status, 200, ok.raw); assert.equal(sent.length, 1); assert.equal(sent[0].model, 'claude-test-model');
  } finally { await srv.close(); }
});

test('HG-5 the Core opens Croissance on a screen that exists in production (opportunities, computed from the synced orders and stock), not on the funnel tables that are not there', () => {
  assert.ok(HANDOFF_DESTINATIONS.opportunities, 'opportunities is an allowed destination of the Core handoff');
  const home = readFileSync(new URL('../src/sourcing/ui/screens/nordla-home.js', import.meta.url), 'utf8');
  const app = readFileSync(new URL('../src/sourcing/ui/app.js', import.meta.url), 'utf8');
  for (const line of home.split('\n').filter((l) => /m\.key === 'growth'/.test(l))) assert.doesNotMatch(line, /dropoff/, 'the home entry of Croissance');
  assert.match(home, /to: 'opportunities'/); assert.match(home, /\/growth\/#\/opportunities/);
  assert.match(app, /growth: \{ title: 'Développement des ventes', url: '\/growth\/#\/opportunities'/);
  assert.match(app, /JSON\.stringify\(\{ to: 'opportunities' \}\)/);
});
