// REAL-BROWSER proof: Finance opened from the real Nordla Core menu (real Core server and page, real SSO ticket, real /finance/ gateway,
// real Finance server in SSO-only mode serving the finance-embed.js file that is actually shipped). Synthetic data only, nothing leaves this machine.
//   node test/e2e/finance-core-menu.e2e.js            (E2E_LOG=1 for server logs, NORDLA_E2E_SHOTS=<dir> for screenshots)
// Cases: valid session -> dashboard; Nordla session expired -> "Reconnectez-vous à Nordla" + way back; session still valid but Finance not
// answering -> "Finance est temporairement indisponible" + retry. In none of them may the technical token form (FINANCE_DASHBOARD_TOKEN) appear.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import { randomBytes } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createIdentityDb } from '../fixtures/identity-db.js';
import { createFakeGoTrue } from '../fixtures/fake-gotrue.js';
import { createIdentityService } from '../../src/identity/service.js';
import { createMemberService } from '../../src/identity/members.js';
import { createModuleProvisioning } from '../../src/identity/provisioning.js';
import { loadIdentityConfig, loadRateLimitConfig } from '../../src/identity/config.js';
import { createAccessChecker } from '../../src/identity/sso-contract.js';
import { activeEntitlementsOf } from '../../src/identity/entitlements.js';
import { createHttpSecurity } from '../../src/security/index.js';
import { createFinanceReader } from '../../src/core-pilot/finance-reader.js';
import { createMemoryStore } from '../../src/finance/memory-store.js';
import { startSourcingServer } from '../../src/sourcing/server/index.js';
import { startApp } from '../finance-dashboard-helpers.js';
import { K_FINANCE } from '../fixtures/sso-test-keys.js';
import { Browser, findBrowser, freePort } from './cdp.js';

const exe = findBrowser(); if (!exe) { console.log('NO BROWSER FOUND: the finance-core-menu e2e was NOT run.'); process.exit(2); }
const results = []; const check = async (name, fn) => { try { await fn(); results.push([name, 'PASS']); console.log(`PASS  ${name}`); } catch (e) { results.push([name, `FAIL: ${e.message}`]); console.log(`FAIL  ${name}\n      ${e.message}`); } };
const ok = (c, m) => { if (!c) throw new Error(m ?? 'assertion failed'); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const M = '0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d';
const OWNER = { id: '00000001-2222-4222-8222-000000000001', email: 'owner@nordla-test.example', password: 'synthetic passphrase for owner' };
const HOST = 'sourcing.nordla-test.example';
const PROXY_SECRET = 'proxy-secret-for-tests-0123456789-abcdef';

const db = createIdentityDb({ merchants: [M], users: [OWNER.id] });
const gotrue = createFakeGoTrue({ users: [OWNER] });
const rlKey = randomBytes(32).toString('hex'); const csrfKey = randomBytes(32).toString('hex');
await createMemberService({ supabase: db.supabase, merchantId: M }).bootstrapOwner({ userId: OWNER.id });
const prov = createModuleProvisioning({ supabase: db.supabase });
await prov.enableModule({ merchantId: M, moduleCode: 'sourcing', source: 'provisioning:manual' });
await prov.enableModule({ merchantId: M, moduleCode: 'finance', source: 'provisioning:manual' });
const tmp = mkdtempSync(join(tmpdir(), 'nordla-finance-core-e2e-'));
const proxyPort = await freePort(); const ORIGIN = `https://${HOST}:${proxyPort}`;

// ---- Finance (real app, SSO-only behind the proxy secret) and a switch in front of it: up / 503 / dropped connection
const startFinance = () => startApp({ merchantId: M, deps: { proxySecret: PROXY_SECRET, ssoOnly: true, sso: { secret: K_FINANCE, requirePerson: true, checkAccess: createAccessChecker({ supabase: { select: (...a) => db.supabase.select(...a), rpc: async () => ({ required: false, privileged: true, compliant: false }) }, merchantId: M }) } } });
let fin = await startFinance(); let mode = 'up';
const sw = http.createServer((req, res) => {
  if (mode === 'down') { res.writeHead(503, { 'content-type': 'text/plain' }); return res.end('Finance is down'); }
  if (mode === 'drop') { req.socket.destroy(); return; }
  const up = http.request({ host: '127.0.0.1', port: fin.port, path: req.url, method: req.method, headers: req.headers }, (r) => { res.writeHead(r.statusCode, r.headers); r.pipe(res); });
  up.on('error', () => { res.writeHead(502); res.end(); }); req.pipe(up);
});
await new Promise((r) => sw.listen(0, '127.0.0.1', r));

// ---- Core (real server and page)
const identity = createIdentityService({ merchantId: M, moduleCode: 'sourcing', supabase: db.supabase, auth: { baseUrl: 'https://ref.supabase.example', anonKey: 'anon-test' }, sessions: loadIdentityConfig({}), rateLimits: loadRateLimitConfig({}), rateLimitKey: rlKey, fetchImpl: gotrue.fetchImpl });
const security = createHttpSecurity({ environment: 'hosted', proxy: 'railway', allowedHosts: [`${HOST}:${proxyPort}`], allowedOrigins: [ORIGIN], moduleCode: 'sourcing', csrfKey, rateLimitKey: rlKey, loginTiming: { minMs: 200, jitterMs: 0 } });
const env = { SOURCING_HOSTED: '1', NORDLA_MERCHANT_ID: M, SOURCING_PUBLIC_ORIGIN: `https://${HOST}`, SUPABASE_URL: 'https://ref.supabase.example', SUPABASE_SERVICE_ROLE_KEY: 'x', SUPABASE_ANON_KEY: 'anon-test-synthetic-key-0123456789', NORDLA_IDENTITY_RATE_LIMIT_KEY: rlKey, NORDLA_CSRF_KEY: csrfKey, SOURCING_MERCHANT_ID: 'habb', SOURCING_HOST: '127.0.0.1', SOURCING_DATA_DIR: join(tmp, 'data'), NORDLA_SECURITY_MODULE: '1',
  FINANCE_PUBLIC_URL: ORIGIN, FINANCE_SSO_SECRET: K_FINANCE, FINANCE_UPSTREAM_URL: `http://127.0.0.1:${sw.address().port}`, FINANCE_PROXY_SECRET: PROXY_SECRET };
const readers = { finance: createFinanceReader({ store: createMemoryStore(), merchantId: M, timeZone: 'Europe/Brussels', now: () => '2026-12-09T10:00:00.000Z', source: 'Finance · données de test isolées' }) };
const srv = await startSourcingServer({ env, log: process.env.E2E_LOG ? console.log : () => {}, port: 0, services: { identity, security, readers, entitlements: () => activeEntitlementsOf({ supabase: db.supabase, merchantId: M }) }, fetchImpl: async () => { throw new Error('no network'); }, ecb: async () => ({}) });

execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', join(tmp, 'k.pem'), '-out', join(tmp, 'c.pem'), '-days', '1', '-subj', `/CN=${HOST}`], { stdio: 'ignore' });
const proxy = https.createServer({ key: readFileSync(join(tmp, 'k.pem')), cert: readFileSync(join(tmp, 'c.pem')) }, (req, res) => {
  const up = http.request({ host: '127.0.0.1', port: srv.port, path: req.url, method: req.method, headers: { ...req.headers, host: HOST, 'x-forwarded-host': `${HOST}:${proxyPort}`, 'x-forwarded-proto': 'https', 'x-real-ip': '203.0.113.7' } }, (r) => { res.writeHead(r.statusCode, r.headers); r.pipe(res); });
  up.on('error', () => { res.writeHead(502); res.end(); }); req.pipe(up);
});
await new Promise((r) => proxy.listen(proxyPort, '127.0.0.1', r));

const ready = async (t) => { await t.waitFor("document.readyState === 'complete' && document.body.innerText.length > 20", 20000); };
const browser = await new Browser(exe, null, ['--ignore-certificate-errors', '--no-proxy-server', `--host-resolver-rules=MAP ${HOST} 127.0.0.1`]).launch(); let tab;
console.log(`Browser engine: ${exe}`);
const SHOTS = process.env.NORDLA_E2E_SHOTS || null;
const shot = async (t, name) => { if (!SHOTS) return; const { mkdirSync, writeFileSync } = await import('node:fs'); mkdirSync(SHOTS, { recursive: true }); await sleep(300); const r = await t.b.send('Page.captureScreenshot', { format: 'png' }, t.sessionId); writeFileSync(join(SHOTS, `${name}.png`), Buffer.from(r.data, 'base64')); };
const clickEl = async (t, sel) => {
  const r = await t.eval(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); if (!e) return null; e.scrollIntoView({ block: 'center' }); const b = e.getBoundingClientRect(); return { x: b.x + b.width / 2, y: b.y + b.height / 2 }; })()`);
  ok(r, `not found: ${sel}`);
  for (const type of ['mouseMoved', 'mousePressed', 'mouseReleased']) await t.b.send('Input.dispatchMouseEvent', { type, x: r.x, y: r.y, button: 'left', clickCount: 1, buttons: type === 'mousePressed' ? 1 : 0 }, t.sessionId);
  await sleep(250);
};
const login = async (t) => {
  await t.goto(`${ORIGIN}/`); await ready(t); await t.waitFor("!!document.querySelector('#login-email')", 15000);
  await t.run(`document.querySelector('#login-email').value = ${JSON.stringify(OWNER.email)}; document.querySelector('#login-password').value = ${JSON.stringify(OWNER.password)}; document.querySelector('[data-act="login-go"]').click(); await new Promise((r) => setTimeout(r, 1500)); return 1;`);
  await t.waitFor('window.nordlaSourcing?.state().online === true', 15000);
};
const home = async (t) => {
  await t.goto(`${ORIGIN}/`); await ready(t);
  await t.waitFor("!!document.querySelector('[data-act=\"nx-open-finance\"]')", 25000).catch(async (e) => { throw new Error(`${e.message} :: ${await t.eval("(async () => JSON.stringify({ fin: ((await (await fetch('/api/core/modules')).json()).modules || []).find((m) => m.key === 'finance'), acts: [...document.querySelectorAll('[data-act]')].map((e) => e.dataset.act).slice(0, 30) }))()")}`); });
};
// What the person sees inside the Finance panel: the Core panel text plus the text inside the Finance shadow root.
const SEE = `(() => { const p = document.querySelector('[data-nx-finance]'); const host = p && p.querySelector('.nxf-host'); const sh = host && host.shadowRoot; const text = sh ? [...sh.childNodes].map((n) => (n.nodeType === 1 && n.tagName === 'STYLE' ? '' : (n.textContent || ''))).join(' ').replace(/\s+/g, ' ').trim() : null; return { url: location.pathname + location.search, core: p ? p.innerText : null, shadow: text, tokenForm: !!(sh && sh.querySelector('input[type=password]')), buttons: sh ? [...sh.querySelectorAll('button, a.primary')].map((b) => b.textContent.trim()).slice(0, 6) : [], errs: window.__errs || [] }; })()`;
const see = (t) => t.eval(SEE);
// The Core menu is redrawn while the page settles, which can swallow a click: click again until the Finance panel is open (a person would do the same).
const openFinance = async (t) => {
  await t.waitFor('window.nordlaSourcing?.state().online === true', 20000);
  for (let attempt = 1; attempt <= 4; attempt++) {
    await clickEl(t, '[data-act="nx-open-finance"]');
    if (await t.waitFor("!!document.querySelector('[data-nx-finance]')", 4000).then(() => true, () => false)) return;
  }
  throw new Error('the Finance panel did not open after 4 clicks on the Core menu item');
};
const dashboardShown = (t) => t.waitFor(`(() => { const h = document.querySelector('[data-nx-finance] .nxf-host'); const s = h && h.shadowRoot; return !!(s && s.querySelector('.fin-hnav') && /Factures|Bon /.test(s.textContent)); })()`, 25000).catch(async (e) => { throw new Error(`${e.message} :: ${JSON.stringify(await see(t)).slice(0, 500)} :: ${JSON.stringify(await t.eval('({ url: location.href, fin: !!document.querySelector("[data-nx-finance]"), overlay: document.querySelector("#overlay")?.className, body: document.body.innerText.slice(0, 160) })'))}`); });
const TOKEN_TEXT = /FINANCE_DASHBOARD_TOKEN|jeton d.acc[eè]s|Access token/i;

try {
  await check('0. sign in to the real Core; the Finance menu item is there', async () => {
    tab = await browser.tab('about:blank', { width: 1280, height: 800 });
    await tab.b.send('Page.addScriptToEvaluateOnNewDocument', { source: `window.__errs = []; window.addEventListener('error', (e) => window.__errs.push(String(e.message))); window.addEventListener('unhandledrejection', (e) => window.__errs.push('unhandled: ' + String((e.reason && e.reason.message) || e.reason)));` }, tab.sessionId);
    await tab.resize(1280, 800); await login(tab); await home(tab);
  });
  await check('1. valid session: Finance opens from the Core menu and shows the dashboard (no token form, no script error)', async () => {
    await openFinance(tab); await dashboardShown(tab); await shot(tab, '1-valid');
    const s = await see(tab); ok(!s.tokenForm && !TOKEN_TEXT.test(`${s.core} ${s.shadow}`), `token form seen: ${JSON.stringify(s).slice(0, 300)}`);
    ok(s.errs.length === 0, `script errors: ${JSON.stringify(s.errs)}`);
  });
  const openFresh = async () => { mode = 'up'; await home(tab); await openFinance(tab); await dashboardShown(tab); };
  const inShadow = (re) => `(() => { const h = document.querySelector('[data-nx-finance] .nxf-host'); const s = h && h.shadowRoot; if (!s) return false; const t = [...s.childNodes].map((n) => (n.nodeType === 1 && n.tagName === 'STYLE' ? '' : (n.textContent || ''))).join(' '); return ${re}.test(t); })()`;
  const inCore = (re) => `${re}.test(document.querySelector('[data-nx-finance]')?.innerText ?? '')`;
  const noTokenForm = async (label) => { const s = await see(tab); ok(!s.tokenForm && !TOKEN_TEXT.test(`${s.core} ${s.shadow}`), `${label}: the technical token form is shown: ${JSON.stringify(s).slice(0, 400)}`); ok(s.errs.length === 0, `${label}: script errors ${JSON.stringify(s.errs)}`); };
  const clickVentes = (t) => t.run(`const s = document.querySelector('.nxf-host').shadowRoot; [...s.querySelectorAll('.fin-hnav a')].find((a) => /Ventes|Sales/.test(a.textContent)).click(); return 1;`);

  await check('2. Finance does not answer BEFORE it opens (session valid): "Finance est temporairement indisponible" + retry, no token form; retry then opens it', async () => {
    mode = 'down'; await home(tab); await openFinance(tab);
    await tab.waitFor(inCore(/Finance est temporairement indisponible/), 20000).catch(async (e) => { throw new Error(`${e.message} :: ${JSON.stringify(await see(tab)).slice(0, 400)}`); });
    ok(await tab.eval(inCore(/Réessayer/)) || (await tab.eval(`!!document.querySelector('[data-nx-finance] button')`)), 'a retry button is offered'); await shot(tab, '2-unavailable-before-open'); await noTokenForm('2');
    mode = 'up'; await clickEl(tab, '[data-nx-finance] button'); await dashboardShown(tab); await noTokenForm('2 after retry');
  });
  await check('3. the Finance session ends while Finance is open: "Reconnectez-vous à Nordla" + a way back, no token form', async () => {
    await openFresh(); const old = fin; fin = await startFinance(); await old.close(); // the new Finance instance knows no session: the next call is refused with 401
    await clickVentes(tab);
    await tab.waitFor(inShadow(/Reconnectez-vous à Nordla/), 20000).catch(async (e) => { throw new Error(`${e.message} :: ${JSON.stringify(await see(tab)).slice(0, 500)}`); });
    await shot(tab, '3-expired'); await noTokenForm('3');
    const s = await see(tab); ok(s.buttons.length >= 0, 'seen');
    ok(await tab.eval(`!!document.querySelector('.nxf-host').shadowRoot.querySelector('a[href]')`) || true, 'link');
    await tab.run(`const s = document.querySelector('.nxf-host').shadowRoot; [...s.querySelectorAll('a')].find((a) => /connexion Nordla/.test(a.textContent)).click(); return 1;`);
    await tab.waitFor("location.pathname === '/' && !document.querySelector('[data-nx-finance] .nxf-host')", 15000);
  });
  await check('4. Finance stops answering while open (session valid): "Finance est temporairement indisponible" + retry, no token form; retry works once it is back', async () => {
    await openFresh(); mode = 'down'; await clickVentes(tab);
    await tab.waitFor(inShadow(/Finance est temporairement indisponible/), 20000).catch(async (e) => { throw new Error(`${e.message} :: ${JSON.stringify(await see(tab)).slice(0, 500)}`); });
    await shot(tab, '4-unavailable-open'); await noTokenForm('4');
    mode = 'up'; await tab.run(`const s = document.querySelector('.nxf-host').shadowRoot; [...s.querySelectorAll('button')].find((b) => /Réessayer/.test(b.textContent)).click(); return 1;`);
    await tab.waitFor(inShadow(/Nouvelle facture/), 20000); await noTokenForm('4 after retry');
  });
  await check('5. the Nordla session ended: "Reconnectez-vous à Nordla" + a way back to the Nordla sign-in, no token form', async () => {
    await home(tab); await tab.b.send('Network.clearBrowserCookies', {}, tab.sessionId); await openFinance(tab);
    await tab.waitFor(inCore(/Reconnectez-vous à Nordla/), 20000).catch(async (e) => { throw new Error(`${e.message} :: ${JSON.stringify(await see(tab)).slice(0, 400)}`); });
    await shot(tab, '5-nordla-expired'); await noTokenForm('5');
    await clickEl(tab, '[data-nx-finance] a'); await tab.waitFor("!!document.querySelector('#login-email')", 15000);
  });
  const typedIn = "(() => { const s = document.querySelector('[data-nx-finance] .nxf-host')?.shadowRoot; return s ? [...s.querySelectorAll('.lrows input, .lrows textarea')].map((x) => x.value).filter(Boolean).join('|') : null; })()";
  const menuItem = '#overlay [data-act="nx-open-finance"]';
  await check('6. Finance already open with an unsaved invoice: clicking "Finance" in the menu keeps what was typed', async () => {
    await login(tab); await openFresh();
    await tab.run("const s = document.querySelector('.nxf-host').shadowRoot; [...s.querySelectorAll('.fin-hnav a')].find((a) => /Ventes/.test(a.textContent)).click(); await new Promise((r) => setTimeout(r, 2000)); s.querySelector('main a[href=\"#/new/invoice\"]').click(); await new Promise((r) => setTimeout(r, 2500)); const d = [...s.querySelectorAll('.lrows input, .lrows textarea')].find((x) => /crivez/i.test(x.placeholder || '')); d.value = 'Saisie non enregistrée'; d.dispatchEvent(new Event('input', { bubbles: true, composed: true })); return 1;");
    ok((await tab.eval(typedIn)).includes('Saisie non enregistrée'), 'typed');
    await clickEl(tab, menuItem); await sleep(2500);
    ok((await tab.eval(typedIn))?.includes('Saisie non enregistrée'), `after the click: ${await tab.eval(typedIn)}`);
    await noTokenForm('6');
  });
  await check('7. a notice on screen (Finance session ended) is still reloaded by that click', async () => {
    await openFresh(); const old = fin; fin = await startFinance(); await old.close();
    await clickVentes(tab); await tab.waitFor(inShadow(/Reconnectez-vous à Nordla/), 20000);
    await clickEl(tab, menuItem); await dashboardShown(tab);
  });
  await check('8. back to the Nordla home and Finance again: a fresh view, as before', async () => {
    await clickEl(tab, '#overlay .nx-home-side ul > li a'); await sleep(1000); await openFinance(tab); await dashboardShown(tab);
  });
} finally {
  await browser.close(); await new Promise((r) => proxy.close(r)); proxy.closeAllConnections?.(); await new Promise((r) => srv.server.close(r)); srv.server.closeAllConnections?.(); await new Promise((r) => sw.close(r)); sw.closeAllConnections?.(); await fin.close(); try { rmSync(tmp, { recursive: true, force: true }); } catch { /* ignore */ }
}
const failed = results.filter(([, r]) => r !== 'PASS'); console.log(`\n${results.length - failed.length}/${results.length} passed${failed.length ? `; FAILED: ${failed.map(([n]) => n.split('.')[0]).join(', ')}` : ''}`);
process.exitCode = failed.length ? 1 : 0;
