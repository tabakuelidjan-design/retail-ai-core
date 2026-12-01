// Sign-in return from a Supabase Auth e-mail link on the HOSTED Nordla app (invitation of an existing account, password recovery).
// The real code runs end to end: auth-return.js (root page), the security host + session gate (/api/auth/session, /reset-password,
// /api/auth/forgot, /api/auth/reset), the recovery provider and admin-auth, and the reset page script (reset.js, run in a minimal DOM).
// Only Supabase Auth (fetch) and the database are simulated. No network, no real account.
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { authReturnFragment, forwardAuthReturn, RESET_PATH } from '../src/sourcing/ui/auth-return.js';
import { createSecurityHost } from '../src/sourcing/server/security-host.js';
import { createSessionGate } from '../src/sourcing/server/session-gate.js';
import { createSecurityService } from '../src/settings-security/service.js';
import { createAdminAuth } from '../src/settings-security/admin-auth.js';
import { createRecoveryProvider } from '../src/settings-security/recovery.js';
import { createSessionStore } from '../src/identity/sessions.js';
import { createEventLog } from '../src/identity/events.js';
import { loadIdentityConfig } from '../src/identity/config.js';

const M1 = '11111111-1111-4111-8111-111111111111';
const ORIGIN = 'https://nordla.test';
const BASE = 'https://auth.example.test';
const CFG = { baseUrl: BASE, anonKey: 'anon-key-for-tests-0123456789' };
const NEW = 'a-brand-new-password';

// ---- fake Supabase Auth: users, one-time e-mail links (invite / recovery), sessions; the admin API sets a password
function fakeAuth() {
  const users = new Map(); const tokens = new Map(); const links = new Map(); const sent = []; let n = 1;
  const resp = (status, body) => ({ status, ok: status < 300, json: async () => body });
  const addUser = (email, password) => { const id = randomUUID(); users.set(id, { id, email, password, confirmed: false }); return id; };
  const issueLink = (id, type) => { const tok = `${type}-token-${n++}-${'x'.repeat(30)}`; links.set(tok, { userId: id, type, used: false }); return tok; };
  // the click on the e-mail link (GET /auth/v1/verify): one use; the address is confirmed; the provider redirects to <target>#access_token=...&type=...
  const click = (tok, target) => { const l = links.get(tok); if (!l || l.used) return `${target}#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired`; l.used = true; users.get(l.userId).confirmed = true; tokens.set(tok, { userId: l.userId }); return `${target}#access_token=${tok}&expires_at=1764600000&expires_in=3600&refresh_token=r-${n++}&token_type=bearer&type=${l.type}`; };
  const fetchImpl = async (url, init = {}) => {
    const u = new URL(url); const path = u.pathname.replace('/auth/v1', ''); const m = init.method ?? 'GET'; const body = init.body ? JSON.parse(init.body) : {};
    const bearer = String(init.headers?.Authorization ?? '').replace(/^Bearer /, ''); const sess = tokens.get(bearer);
    if (path === '/recover' && m === 'POST') { const x = [...users.values()].find((q) => q.email === body.email); sent.push({ redirect: u.searchParams.get('redirect_to'), token: x ? issueLink(x.id, 'recovery') : null }); return resp(200, {}); }
    if (path === '/user' && m === 'GET') return sess ? resp(200, { id: sess.userId, factors: [] }) : resp(401, {});
    if (path === '/logout') { if (sess) for (const [k, v] of tokens) if (v.userId === sess.userId) tokens.delete(k); return resp(204, null); }
    const a = /^\/admin\/users\/([^/]+)$/.exec(path);
    if (a && bearer.startsWith('service-')) { const x = users.get(a[1]); if (!x) return resp(404, {}); if (m === 'PUT') { if (String(body.password ?? '').length < 8) return resp(422, {}); x.password = body.password; } return resp(200, { id: x.id }); }
    return resp(404, {});
  };
  return { users, links, sent, addUser, issueLink, click, fetchImpl };
}

function fakeDb() {
  const t = { app_sessions: [], identity_events: [], merchants: [{ id: M1, name: 'Boutique A' }] };
  const match = (row, f) => Object.entries(f).every(([k, v]) => { if (['select', 'order', 'limit'].includes(k)) return true; const [op, ...rest] = String(v).split('.'); const arg = rest.join('.'); if (op === 'eq') return String(row[k]) === arg; if (op === 'is') return row[k] == null; if (op === 'gt') return new Date(row[k]) > new Date(arg); return true; });
  return { t, select: async (table, f = {}) => t[table].filter((x) => match(x, f)).map((x) => ({ ...x })),
    insert: async (table, rows) => rows.map((r) => { const row = { id: randomUUID(), revoked_at: null, revoked_reason: null, ...r }; t[table].push(row); return { ...row }; }),
    update: async (table, f, patch) => { const hit = t[table].filter((x) => match(x, f)); hit.forEach((x) => Object.assign(x, patch)); return hit.map((x) => ({ ...x })); },
    delete: async () => 0, rpc: async () => ({}) };
}

async function boot({ recovery = true } = {}) {
  const db = fakeDb(); const auth = fakeAuth(); const cfg = loadIdentityConfig({}); const store = createSessionStore({ supabase: db, config: cfg }); const features = { recovery };
  const identity = { context: { module: 'sourcing' }, authenticateAndOpenSession: async () => ({ ok: false }), logoutSession: async () => {}, resolveAccessSession: async () => ({ ok: false }) };
  const security = { module: 'sourcing', cookies: { read: () => ({ session: null }), sessionCookie: (x) => `sid=${x}`, csrfCookie: (x) => `csrf=${x}`, clearSessionCookie: () => 'sid=;', clearCsrfCookie: () => 'csrf=;' }, csrfTokenFor: (x) => `csrf-${x}`,
    guardRead: () => ({ ok: true }), guardLogin: (req) => (req.headers.origin === ORIGIN ? { ok: true, ctx: { clientIp: '203.0.113.9' } } : { ok: false, response: { status: 403, error: 'FORBIDDEN' } }), readLoginBody: async () => ({}), publicError: () => ({ status: 400 }),
    guardMutation: async () => ({ ok: false, code: 'SESSION_INVALID' }) };
  const gate = createSessionGate({ identity, security, features });
  const service = createSecurityService({ supabase: db, adminAuth: createAdminAuth({ url: BASE, serviceRoleKey: 'service-role-key', fetchImpl: auth.fetchImpl }), events: createEventLog({ supabase: db }), sessions: store,
    rules: { ...cfg, maxEmailFailures: 5, maxIpFailures: 20, blockSeconds: 900 }, idleMs: cfg.idleMs, recovery: createRecoveryProvider({ config: CFG, fetchImpl: auth.fetchImpl }), context: { merchantId: M1, module: 'sourcing' }, resetUrl: `${ORIGIN}${RESET_PATH}`, features });
  const host = await createSecurityHost({ gate, merchantId: M1, service, sessionCookie: 'sid', features });
  const server = http.createServer(async (req, res) => { const p = new URL(req.url, 'http://x').pathname; if (await host.handle(req, res, new URL(req.url, 'http://x'))) return; if (await gate.handle(req, res, p)) return; res.writeHead(404); res.end('nf'); });
  await new Promise((r) => server.listen(0, '127.0.0.1', r)); const base = `http://127.0.0.1:${server.address().port}`;
  // what the browser sends for a same-origin request of the page (relative path, Origin header on a POST)
  const pageFetch = (path, init = {}) => fetch(base + path, { ...init, headers: { ...(init.headers ?? {}), ...((init.method ?? 'GET') !== 'GET' ? { origin: ORIGIN } : {}) } });
  return { auth, db, base, pageFetch, close: () => server.close() };
}

// ---- the browser address bar and history, as auth-return.js and reset.js see them
function addressBar(href) {
  const u = new URL(href);
  const loc = { pathname: u.pathname, search: u.search, hash: u.hash, replacedWith: null, replace(to) { this.replacedWith = to; } };
  const hist = { calls: [], replaceState(_s, _t, url) { this.calls.push(url); const v = new URL(url, ORIGIN); loc.pathname = v.pathname; loc.search = v.search; loc.hash = v.hash; } };
  return { loc, hist };
}

// ---- reset.js in a minimal DOM: enough for its elements, inputs, buttons and messages
function runResetPage(href, pageFetch) {
  const { loc, hist } = addressBar(href);
  const el = (tag) => ({ tag, nodeType: 1, attrs: {}, kids: [], on: {}, value: '', hidden: false, disabled: false, textContent: '', setAttribute(k, v) { this.attrs[k] = v; if (k === 'hidden') this.hidden = true; }, addEventListener(ev, fn) { this.on[ev] = fn; }, append(...k) { this.kids.push(...k); }, replaceChildren(...k) { this.kids = k; }, focus() {} });
  const app = el('div');
  const document = { getElementById: (id) => (id === 'app' ? app : null), createElement: el, createTextNode: (s) => ({ nodeType: 3, textContent: s, kids: [] }) };
  vm.runInNewContext(readFileSync(new URL('../src/settings-security/ui/reset.js', import.meta.url), 'utf8'), { document, location: loc, history: hist, URLSearchParams, fetch: pageFetch, JSON, String, Object, console });
  const all = (n = app, out = []) => { out.push(n); for (const k of n.kids ?? []) all(k, out); return out; };
  const find = (pred) => all().find(pred);
  const text = () => all().map((n) => n.textContent).join(' | ');
  return { loc, hist, find, text, h1: () => find((n) => n.tag === 'h1')?.textContent };
}
const until = async (cond, ms = 3000) => { const t0 = Date.now(); while (!cond()) { if (Date.now() - t0 > ms) throw new Error('timeout'); await new Promise((r) => setTimeout(r, 10)); } };
async function choosePassword(page, password) {
  const [pw, pw2] = ['Nouveau mot de passe', 'Confirmer le nouveau mot de passe'].map((l) => page.find((n) => n.attrs['aria-label'] === l));
  pw.value = password; pw2.value = password;
  await page.find((n) => n.tag === 'button' && n.textContent === 'Changer le mot de passe').on.click();
  await until(() => page.h1() !== 'Nouveau mot de passe' || page.text().includes('gn-msg'));
}

test('AR-1 only a return from an Auth e-mail link is recognised; ordinary addresses are left alone', () => {
  for (const type of ['invite', 'recovery', 'signup', 'magiclink', 'email_change']) assert.ok(authReturnFragment(`#access_token=abc&token_type=bearer&type=${type}`));
  assert.ok(authReturnFragment('#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired'));
  for (const h of ['', '#', '#/cases', '#t=AbCdEfGhIjKlMnOpQrStUvWx12', '#access_token=abc', '#access_token=abc&type=other', '#error=x', `#access_token=${'a'.repeat(9000)}&type=invite`]) assert.equal(authReturnFragment(h), null, h);
});

test('AR-2 invitation of the owner: Supabase sends the link back to the Site URL (root); the fragment leaves the address bar, goes to /reset-password, a password is chosen, the link is single use', async () => {
  const { auth, db, pageFetch, close } = await boot();
  try {
    const id = auth.addUser('owner@example.test', null); // invited: no password yet
    const landing = auth.click(auth.issueLink(id, 'invite'), `${ORIGIN}/`); // dashboard "Invite user": no redirect address, so the Site URL
    const { loc, hist } = addressBar(landing);
    assert.equal(await forwardAuthReturn({ location: loc, history: hist, fetchImpl: pageFetch }), 'FORWARDED');
    assert.deepEqual(hist.calls, ['/'], 'the token left the address bar first');
    assert.ok(loc.replacedWith.startsWith(`${RESET_PATH}#access_token=invite-token-`) && loc.replacedWith.endsWith('&type=invite'));
    assert.equal((await pageFetch(RESET_PATH)).status, 200, 'the page that receives it exists');
    const page = runResetPage(`${ORIGIN}${loc.replacedWith}`, pageFetch);
    assert.deepEqual(page.hist.calls, [RESET_PATH], 'reset.js removes the token from the address bar too');
    assert.equal(page.h1(), 'Nouveau mot de passe');
    await choosePassword(page, NEW);
    assert.equal(page.h1(), 'Mot de passe changé'); assert.equal(auth.users.get(id).password, NEW); assert.equal(auth.users.get(id).confirmed, true);
    const again = runResetPage(`${ORIGIN}${loc.replacedWith}`, pageFetch); await choosePassword(again, 'another-password-9');
    assert.equal(again.h1(), 'Mot de passe oublié', 'a used link is refused and a new one is offered'); assert.equal(auth.users.get(id).password, NEW);
    assert.ok(db.t.identity_events.some((e) => e.event_type === 'PASSWORD_RESET' && e.user_id === id));
    assert.ok(!JSON.stringify(db.t.identity_events).includes('invite-token-'), 'no token in the journal');
  } finally { close(); }
});

test('AR-3 an owner ALREADY confirmed (invitation link spent) gets a password with "Mot de passe oublié": no new invitation; works with the allowed redirect AND with the Site URL fallback', async () => {
  const { auth, pageFetch, close } = await boot();
  try {
    const id = auth.addUser('owner@example.test', null); auth.click(auth.issueLink(id, 'invite'), `${ORIGIN}/`); // confirmed, still no password
    assert.equal(auth.users.get(id).confirmed, true);
    const r = await pageFetch('/api/auth/forgot', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: 'owner@example.test' }) });
    assert.equal(r.status, 200); assert.equal(auth.sent[0].redirect, `${ORIGIN}${RESET_PATH}`, 'Nordla asks the provider to come back to /reset-password');
    // (a) https://<app>/reset-password is on the provider's allow list: the link lands on the page directly
    const direct = runResetPage(auth.click(auth.sent[0].token, `${ORIGIN}${RESET_PATH}`), pageFetch); await choosePassword(direct, NEW);
    assert.equal(direct.h1(), 'Mot de passe changé'); assert.equal(auth.users.get(id).password, NEW);
    // (b) not on the list: the provider falls back to the Site URL (root); auth-return.js forwards it
    await pageFetch('/api/auth/forgot', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: 'owner@example.test' }) });
    const { loc, hist } = addressBar(auth.click(auth.sent[1].token, `${ORIGIN}/`));
    assert.equal(await forwardAuthReturn({ location: loc, history: hist, fetchImpl: pageFetch }), 'FORWARDED');
    const viaRoot = runResetPage(`${ORIGIN}${loc.replacedWith}`, pageFetch); await choosePassword(viaRoot, 'second-new-password-1');
    assert.equal(viaRoot.h1(), 'Mot de passe changé'); assert.equal(auth.users.get(id).password, 'second-new-password-1');
  } finally { close(); }
});

test('AR-4 an expired or already used invitation lands on the root with an error: forwarded, the page asks for a new link', async () => {
  const { auth, pageFetch, close } = await boot();
  try {
    const id = auth.addUser('owner@example.test', null); const tok = auth.issueLink(id, 'invite'); auth.click(tok, `${ORIGIN}/`);
    const { loc, hist } = addressBar(auth.click(tok, `${ORIGIN}/`)); // second click: otp_expired
    assert.equal(await forwardAuthReturn({ location: loc, history: hist, fetchImpl: pageFetch }), 'FORWARDED');
    const page = runResetPage(`${ORIGIN}${loc.replacedWith}`, pageFetch);
    assert.equal(page.h1(), 'Mot de passe oublié'); assert.match(page.text(), /expiré ou a déjà été utilisé/);
  } finally { close(); }
});

test('AR-5 recovery not offered by the server (features off) or server silent: the fragment is dropped from the address bar, nothing is forwarded', async () => {
  const { auth, pageFetch, close } = await boot({ recovery: false });
  try {
    const id = auth.addUser('owner@example.test', null);
    const a = addressBar(auth.click(auth.issueLink(id, 'invite'), `${ORIGIN}/`));
    assert.equal(await forwardAuthReturn({ location: a.loc, history: a.hist, fetchImpl: pageFetch }), 'DROPPED'); assert.equal(a.loc.replacedWith, null); assert.equal(a.loc.hash, '');
    const b = addressBar(`${ORIGIN}/#access_token=abc&type=invite`);
    assert.equal(await forwardAuthReturn({ location: b.loc, history: b.hist, fetchImpl: async () => { throw new Error('offline'); } }), 'DROPPED'); assert.equal(b.loc.hash, '');
    const c = addressBar(`${ORIGIN}/#t=AbCdEfGhIjKlMnOpQrStUvWx12`); let called = false;
    assert.equal(await forwardAuthReturn({ location: c.loc, history: c.hist, fetchImpl: async () => { called = true; } }), 'NONE'); assert.equal(c.loc.hash, '#t=AbCdEfGhIjKlMnOpQrStUvWx12'); assert.equal(called, false, 'the phone pairing link is untouched');
  } finally { close(); }
});

test('AR-6 wiring: auth-return.js is the FIRST import of the app and is served as a UI module', () => {
  const app = readFileSync(new URL('../src/sourcing/ui/app.js', import.meta.url), 'utf8');
  assert.match(app.split('\n')[0], /^import '\.\/auth-return\.js';/);
  const server = readFileSync(new URL('../src/sourcing/server/app.js', import.meta.url), 'utf8');
  const uiModule = new RegExp(/const UI_MODULE = \/(.+)\/;/.exec(server)[1]);
  assert.ok(uiModule.test('/auth-return.js'));
});
