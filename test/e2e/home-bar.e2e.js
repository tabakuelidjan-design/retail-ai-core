// REAL-BROWSER proof of the Core home top bar (search, news bell, account menu, company name) on a server like the production host of 2026-12-02
// (Security ON; Général / Notifications OFF, so /api/core/status carries no company name and /api/notifications/inbox does not exist).
// Part A runs on that server as it is; part B adds, IN THE PAGE ONLY, answers of the two sources the production host does not have yet
// (company name, unread alerts) so the rendering of their data is proven too. Nothing here reaches the network, Railway or Supabase.   node test/e2e/home-bar.e2e.js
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
import { createHttpSecurity } from '../../src/security/index.js';
import { startSourcingServer } from '../../src/sourcing/server/index.js';
import { Browser, findBrowser, freePort } from './cdp.js';

const exe = findBrowser(); if (!exe) { console.log('NO BROWSER FOUND: the home-bar e2e was NOT run.'); process.exit(2); }
const results = []; const check = async (name, fn) => { try { await fn(); results.push([name, 'PASS']); console.log(`PASS  ${name}`); } catch (e) { results.push([name, `FAIL: ${e.message}`]); console.log(`FAIL  ${name}\n      ${e.message}`); } };
const ok = (c, m) => { if (!c) throw new Error(m ?? 'assertion failed'); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const M = '0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d';
const OWNER = { id: '00000001-2222-4222-8222-000000000001', email: 'owner@nordla-test.example', password: 'synthetic passphrase for owner' };
const HOST = 'sourcing.nordla-test.example';

const db = createIdentityDb({ merchants: [M], users: [OWNER.id] });
const gotrue = createFakeGoTrue({ users: [OWNER] });
const rlKey = randomBytes(32).toString('hex'); const csrfKey = randomBytes(32).toString('hex');
await createMemberService({ supabase: db.supabase, merchantId: M }).bootstrapOwner({ userId: OWNER.id });
await createModuleProvisioning({ supabase: db.supabase }).enableModule({ merchantId: M, moduleCode: 'sourcing', source: 'provisioning:manual' });
const tmp = mkdtempSync(join(tmpdir(), 'nordla-home-bar-e2e-'));
const proxyPort = await freePort(); const ORIGIN = `https://${HOST}:${proxyPort}`;
const identity = createIdentityService({ merchantId: M, moduleCode: 'sourcing', supabase: db.supabase, auth: { baseUrl: 'https://ref.supabase.example', anonKey: 'anon-test' }, sessions: loadIdentityConfig({}), rateLimits: loadRateLimitConfig({}), rateLimitKey: rlKey, fetchImpl: gotrue.fetchImpl });
const security = createHttpSecurity({ environment: 'hosted', proxy: 'railway', allowedHosts: [`${HOST}:${proxyPort}`], allowedOrigins: [ORIGIN], moduleCode: 'sourcing', csrfKey, rateLimitKey: rlKey, loginTiming: { minMs: 200, jitterMs: 0 } });
// production-like switches: Security ON, Connections OFF (NORDLA_CONNECTIONS_MODULE absent), Général OFF
const env = { SOURCING_HOSTED: '1', NORDLA_MERCHANT_ID: M, SOURCING_PUBLIC_ORIGIN: `https://${HOST}`, SUPABASE_URL: 'https://ref.supabase.example', SUPABASE_SERVICE_ROLE_KEY: 'x', SUPABASE_ANON_KEY: 'anon-test-synthetic-key-0123456789', NORDLA_IDENTITY_RATE_LIMIT_KEY: rlKey, NORDLA_CSRF_KEY: csrfKey, SOURCING_MERCHANT_ID: 'habb', SOURCING_HOST: '127.0.0.1', SOURCING_DATA_DIR: join(tmp, 'data'), NORDLA_SECURITY_MODULE: '1' };
// the Security page's own API answers are not under test (only the page route, its frame headers and the Core frame around it)
const srv = await startSourcingServer({ env, log: process.env.E2E_LOG ? console.log : () => {}, port: 0, services: { identity, security, readers: {} }, fetchImpl: async () => { throw new Error('no network'); }, ecb: async () => ({}) });

execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', join(tmp, 'k.pem'), '-out', join(tmp, 'c.pem'), '-days', '1', '-subj', `/CN=${HOST}`], { stdio: 'ignore' });
const proxy = https.createServer({ key: readFileSync(join(tmp, 'k.pem')), cert: readFileSync(join(tmp, 'c.pem')) }, (req, res) => {
  const up = http.request({ host: '127.0.0.1', port: srv.port, path: req.url, method: req.method, headers: { ...req.headers, host: HOST, 'x-forwarded-host': `${HOST}:${proxyPort}`, 'x-forwarded-proto': 'https', 'x-real-ip': '203.0.113.7' } }, (r) => { res.writeHead(r.statusCode, r.headers); r.pipe(res); });
  up.on('error', () => { res.writeHead(502); res.end(); }); req.pipe(up);
});
await new Promise((r) => proxy.listen(proxyPort, '127.0.0.1', r));

const HELPERS = `window.__t = { sleep: (ms) => new Promise((r) => setTimeout(r, ms)) }; 'ok'`;
const ready = async (t) => { await t.waitFor("document.readyState === 'complete' && document.body.innerText.length > 20", 20000); await t.eval(HELPERS); };
const browser = await new Browser(exe, null, ['--ignore-certificate-errors', '--no-proxy-server', `--host-resolver-rules=MAP ${HOST} 127.0.0.1`]).launch(); let tab;
console.log(`Browser engine: ${exe}`);
const SHOTS = process.env.NORDLA_E2E_SHOTS || null;
const shot = async (t, name) => { if (!SHOTS) return; const { mkdirSync, writeFileSync } = await import('node:fs'); mkdirSync(SHOTS, { recursive: true }); await sleep(300); const r = await t.b.send('Page.captureScreenshot', { format: 'png' }, t.sessionId); writeFileSync(join(SHOTS, `${name}.png`), Buffer.from(r.data, 'base64')); };
// ---- helpers: real keyboard and mouse events (Input.dispatch*), and a page-only simulation of the two sources the production host does not have
const KEYS = { ArrowDown: 40, ArrowUp: 38, Enter: 13, Escape: 27, Tab: 9 };
const press = async (t, key) => { const vk = KEYS[key]; const base = { key, code: key, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk }; await t.b.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', ...base, ...(key === 'Enter' ? { text: '\r' } : {}) }, t.sessionId); await t.b.send('Input.dispatchKeyEvent', { type: 'keyUp', ...base }, t.sessionId); await sleep(150); };
const typeText = async (t, text) => { await t.b.send('Input.insertText', { text }, t.sessionId); await sleep(200); };
const clickEl = async (t, sel) => {
  const r = await t.eval(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); if (!e) return null; e.scrollIntoView({ block: 'center' }); const b = e.getBoundingClientRect(); return { x: b.x + b.width / 2, y: b.y + b.height / 2 }; })()`);
  ok(r, `not found: ${sel}`);
  for (const type of ['mouseMoved', 'mousePressed', 'mouseReleased']) await t.b.send('Input.dispatchMouseEvent', { type, x: r.x, y: r.y, button: 'left', clickCount: 1, buttons: type === 'mousePressed' ? 1 : 0 }, t.sessionId);
  await sleep(250);
};
const SIM = `(() => {
  window.__errs = []; window.addEventListener('error', (e) => window.__errs.push(String(e.message))); window.addEventListener('unhandledrejection', (e) => window.__errs.push(String(e.reason)));
  const f = window.fetch.bind(window);
  window.fetch = async (u, o) => {
    const s = typeof u === 'string' ? u : u.url;
    if (localStorage.getItem('__sim') === '1') {
      if (s.endsWith('/api/core/status')) { const r = await f(u, o); const j = await r.json(); return new Response(JSON.stringify({ ...j, merchant: { name: 'Atelier Dupont & Fils', context: null } }), { status: 200, headers: { 'content-type': 'application/json' } }); }
      if (s.endsWith('/api/core/modules')) { const r = await f(u, o); const j = await r.json(); return new Response(JSON.stringify({ ...j, modules: j.modules.map((m) => (m.key === 'core' ? { ...m, notifications_inbox: true } : m)) }), { status: 200, headers: { 'content-type': 'application/json' } }); }
      if (s.endsWith('/api/notifications/inbox')) return new Response(JSON.stringify({ unread: 2, items: [
        { id: 'a1', title: 'Facture fournisseur à vérifier', body: 'Une facture attend votre validation.', link: '/?ouvrir=settings', linkLabel: 'Voir', moduleLabel: 'Finance', createdAt: '2026-12-01T09:30:00Z', read: false },
        { id: 'a2', title: 'Connexion Shopify à renouveler', body: 'Reconnectez votre boutique.', link: 'https://evil.example/x', moduleLabel: 'Connexions', createdAt: '2026-11-30T10:00:00Z', read: false },
        { id: 'a3', title: 'Rapport hebdomadaire prêt', body: '', link: null, moduleLabel: 'Analyses', createdAt: '2026-11-29T08:00:00Z', read: true }] }), { status: 200, headers: { 'content-type': 'application/json' } });
      if (s.endsWith('/api/notifications/open') || s.endsWith('/api/notifications/read-all')) return new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } });
    }
    return f(u, o);
  };
})()`;
const DESK = { bar: '.nx-h-bar', bell: '.nx-h-bar [data-hb="bell"]', acct: '.nx-h-bar [data-hb="account"]' };
const PHONE = { bell: '.nx-h-top [data-hb="bell"]', acct: '.nx-h-top [data-hb="account"]', toggle: '.nx-h-top [data-hb="search-toggle"]' };
const homeReady = async (t) => { await ready(t); await t.waitFor("!!document.querySelector('#nx-hq') && window.nordlaSourcing?.state().online === true && !document.querySelector('.nx-h-note')", 25000).catch(async (e) => { throw new Error(e.message + ' :: ' + await tab.eval("JSON.stringify({ note: document.querySelector('.nx-h-note')?.textContent, hq: !!document.querySelector('#nx-hq'), body: document.body.innerText.slice(0, 200), errs: window.__errs })")); }); };
const login = async (t) => {
  await t.goto(`${ORIGIN}/`); await ready(t); await t.waitFor("!!document.querySelector('#login-email')", 15000);
  await t.run(`document.querySelector('#login-email').value = ${JSON.stringify(OWNER.email)}; document.querySelector('#login-password').value = ${JSON.stringify(OWNER.password)}; document.querySelector('[data-act="login-go"]').click(); await __t.sleep(1500); return 1;`);
  await t.waitFor('window.nordlaSourcing?.state().online === true', 15000);
};
const popText = (t, kind) => t.eval(`document.querySelector('[data-hb-pop="${kind}"]')?.innerText ?? null`);
const frameOpen = (t) => t.waitFor("!!document.querySelector('.nx-module-frame')", 20000);
const inView = (t, sel) => t.eval(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); if (!e) return false; const b = e.getBoundingClientRect(); return b.width > 0 && b.left >= 0 && b.right <= innerWidth + 0.5 && b.top >= 0; })()`);

try {
  await check('A0. sign in; production-like host (no company name, no Notifications source)', async () => {
    tab = await browser.tab('about:blank', { width: 1280, height: 800 }); await tab.b.send('Page.addScriptToEvaluateOnNewDocument', { source: SIM }, tab.sessionId);
    await tab.resize(1280, 800); await login(tab); await tab.goto(`${ORIGIN}/`); await homeReady(tab);
    const r = await tab.run(`const m = await (await fetch('/api/core/modules')).json(); const c = m.modules.find((x) => x.key === 'core'); return { n: c.notifications_inbox, p: c.preferences_api };`);
    ok(r.n === false && r.p === false, JSON.stringify(r)); // this host does not offer the Notifications source
  });
  await check('A1. company name: no name known -> generic title (never "Nordla Core", never a built-in company)', async () => {
    const h = await tab.eval("document.querySelector('.nx-h-hero h1').textContent");
    ok(h === 'Tableau de bord', `h1: ${h}`);
    ok(!(await tab.eval("document.body.innerText")).includes('Nordla Core'), 'the words "Nordla Core" are still shown on the home');
    ok(await tab.eval("document.querySelector('.nx-home').getAttribute('aria-label')") === 'Tableau de bord', 'aria-label');
    await shot(tab, 'A1-desktop-generic');
  });
  await check('A2. search (computer, keyboard): accents ignored, arrows + Enter open the page', async () => {
    await tab.eval("document.querySelector('#nx-hq').focus()"); await typeText(tab, 'parametres');
    const t1 = await tab.eval("(() => { const l = document.querySelector('#nx-hq-list'); return { hidden: l.hidden, opts: [...l.querySelectorAll('[role=option]')].map((o) => o.textContent), expanded: document.querySelector('#nx-hq').getAttribute('aria-expanded') }; })()");
    ok(!t1.hidden && t1.expanded === 'true' && t1.opts.some((o) => o.startsWith('Paramètres')), JSON.stringify(t1));
    await shot(tab, 'A2-desktop-search');
    await press(tab, 'ArrowDown'); ok((await tab.eval("document.querySelector('#nx-hq').getAttribute('aria-activedescendant')")) === 'nx-hq-o0', 'aria-activedescendant after ArrowDown');
    await press(tab, 'Enter'); await frameOpen(tab);
    ok(await tab.eval("document.querySelector('#nx-hq-list')?.hidden !== false"), 'the list must close after choosing');
  });
  await check('A3. search (computer, mouse): module found by what it does, a click opens it; no result says so; Escape clears', async () => {
    await tab.goto(`${ORIGIN}/`); await homeReady(tab);
    await clickEl(tab, '#nx-hq'); await typeText(tab, 'sourcing');
    const opts = await tab.eval("[...document.querySelectorAll('#nx-hq-list [role=option]')].map((o) => o.textContent)"); ok(opts.some((o) => o.startsWith('Sourcing')), JSON.stringify(opts));
    await clickEl(tab, '#nx-hq-list [role=option]'); await frameOpen(tab);
    await tab.goto(`${ORIGIN}/`); await homeReady(tab);
    await clickEl(tab, '#nx-hq'); await typeText(tab, 'zzqqxx');
    ok((await tab.eval("document.querySelector('#nx-hq-list').innerText")).includes('Aucun résultat pour « zzqqxx »'), 'no-result message');
    await press(tab, 'Escape'); ok(await tab.eval("document.querySelector('#nx-hq').value === '' && document.querySelector('#nx-hq-list').hidden"), 'Escape clears and closes');
    await typeText(tab, 'a'); ok(await tab.eval("document.querySelector('#nx-hq-list').hidden"), 'one letter shows nothing (no noisy results)');
  });
  await check('A4. bell (computer): empty state when the server has no news; Escape closes and returns the focus', async () => {
    await tab.goto(`${ORIGIN}/`); await homeReady(tab);
    await clickEl(tab, DESK.bell); await tab.waitFor("!!document.querySelector('[data-hb-pop=bell]') && !/Chargement/.test(document.querySelector('[data-hb-pop=bell]').innerText)", 8000);
    const txt = await popText(tab, 'bell'); ok(txt.includes('Les nouveautés ne sont pas disponibles pour cet espace.'), txt);
    ok(await tab.eval("performance.getEntriesByType('resource').every((e) => !e.name.includes('/api/notifications') && !e.name.includes('/api/preferences'))"), 'no request to a route this host does not have (no 404)');
    ok((await tab.eval(`document.querySelector('${DESK.bell}').getAttribute('aria-expanded')`)) === 'true', 'aria-expanded');
    await shot(tab, 'A4-desktop-bell-empty');
    await press(tab, 'Escape'); ok(await tab.eval("!document.querySelector('[data-hb-pop]')"), 'closed');
    ok(await tab.eval(`document.activeElement === document.querySelector('${DESK.bell}')`), 'focus returned to the bell');
    await clickEl(tab, DESK.bell); await clickEl(tab, 'h1'); ok(await tab.eval("!document.querySelector('[data-hb-pop]')"), 'a click outside closes it');
  });
  await check('A5. account menu (computer): role shown, arrows move, Paramètres opens the settings page, Escape closes', async () => {
    await clickEl(tab, DESK.acct);
    const m = await popText(tab, 'account'); ok(/Propriétaire/.test(m) && /Paramètres/.test(m) && /Se déconnecter/.test(m), m);
    await tab.waitFor("/Sécurité du compte/.test(document.querySelector('[data-hb-pop=account]')?.innerText ?? '')", 8000); // the entry appears because /settings/security is served here
    await shot(tab, 'A5-desktop-account');
    ok(await tab.eval("document.activeElement?.dataset?.hb === 'settings'"), 'the first item takes the focus');
    await press(tab, 'ArrowDown'); ok(await tab.eval("document.activeElement?.dataset?.hb === 'security'"), 'ArrowDown moves to the next item');
    await press(tab, 'ArrowUp'); await press(tab, 'Enter'); await frameOpen(tab);
    await tab.waitFor("(() => { const f = document.querySelector('.nx-module-frame'); try { return (f.contentDocument?.body?.innerText ?? '').includes('Sécurité'); } catch { return false; } })()", 20000);
  });
  await check('A6. sign out (computer, mouse): the session is revoked, the login page comes back, the API refuses', async () => {
    await tab.goto(`${ORIGIN}/`); await homeReady(tab);
    await clickEl(tab, DESK.acct); await tab.waitFor("!!document.querySelector('[data-hb=logout]')", 8000); await clickEl(tab, '[data-hb=logout]');
    await tab.waitFor("!!document.querySelector('#login-email')", 15000);
    const r = await tab.run(`const s = await (await fetch('/api/auth/session')).json(); const c = await fetch('/api/core/status'); return { authenticated: s.authenticated, status: c.status };`);
    ok(r.authenticated === false && r.status === 401, JSON.stringify(r));
  });
  await check('A7. phone (390 px): the three controls are in the top bar, the search row opens, the panels fit the screen', async () => {
    await tab.resize(390, 844); await login(tab); await tab.goto(`${ORIGIN}/`); await homeReady(tab);
    ok(await inView(tab, PHONE.toggle) && await inView(tab, PHONE.bell) && await inView(tab, PHONE.acct), 'the three buttons fit in the top bar');
    ok(!(await tab.eval("document.body.innerText")).includes('JD'), 'the fake "JD" initials are gone');
    ok(await tab.eval("document.documentElement.scrollWidth <= innerWidth"), 'no horizontal scroll');
    await clickEl(tab, PHONE.toggle); await tab.waitFor("!!document.querySelector('.nx-hb-search-open')", 5000);
    ok(await tab.eval("document.activeElement?.id === 'nx-hq'"), 'the field takes the focus'); await typeText(tab, 'param');
    ok(await tab.eval("[...document.querySelectorAll('#nx-hq-list [role=option]')].some((o) => o.textContent.startsWith('Paramètres'))"), 'results on the phone');
    await shot(tab, 'A7-phone-search');
    ok(await inView(tab, '#nx-hq-list'), 'the result list fits the screen');
    await press(tab, 'Escape');
    await clickEl(tab, PHONE.bell); await tab.waitFor("/ne sont pas disponibles/.test(document.querySelector('[data-hb-pop=bell]')?.innerText ?? '')", 8000);
    ok(await inView(tab, '[data-hb-pop=bell]'), 'the bell panel fits the screen'); await shot(tab, 'A7-phone-bell'); await press(tab, 'Escape');
    await clickEl(tab, PHONE.acct); await tab.waitFor("/Se déconnecter/.test(document.querySelector('[data-hb-pop=account]')?.innerText ?? '')", 8000);
    ok(await inView(tab, '[data-hb-pop=account]'), 'the account menu fits the screen'); await shot(tab, 'A7-phone-account');
    await clickEl(tab, '[data-hb=settings]'); await frameOpen(tab);
  });
  await check('A8. phone, from a module view: the bar is still there and works', async () => {
    ok(await inView(tab, PHONE.bell) && await inView(tab, PHONE.acct), 'bell and account in the module view');
    await clickEl(tab, '#overlay [data-hb=account]'); await tab.waitFor("/Se déconnecter/.test(document.querySelector('[data-hb-pop=account]')?.innerText ?? '')", 8000); await press(tab, 'Escape');
  });
  await check('A10. a late repaint keeps the focus, the text and the caret of the search field (computer and phone)', async () => {
    for (const [w, h] of [[1280, 800], [390, 844]]) {
      await tab.resize(w, h); await tab.goto(`${ORIGIN}/`); await homeReady(tab);
      if (w < 900) { await clickEl(tab, PHONE.toggle); }
      await tab.eval("document.querySelector('#nx-hq').focus()"); await typeText(tab, 'sour');
      await tab.eval("window.dispatchEvent(new Event('offline'))"); await sleep(300); await tab.eval("window.dispatchEvent(new Event('online'))"); await sleep(600); // the page repaints the home
      const s = await tab.eval("({ focused: document.activeElement?.id === 'nx-hq', value: document.querySelector('#nx-hq')?.value, caret: document.querySelector('#nx-hq')?.selectionStart, open: !!document.querySelector('#nx-hq-list [role=option]') })");
      ok(s.focused && s.value === 'sour' && s.caret === 4 && s.open, `${w}px: ${JSON.stringify(s)}`);
      await typeText(tab, 'c'); ok((await tab.eval("document.querySelector('#nx-hq').value")) === 'sourc', 'typing goes on after the repaint');
    }
  });
  await check('A9. no script error on the page during part A', async () => { const e = await tab.eval('window.__errs ?? []'); ok(e.length === 0, JSON.stringify(e)); });

  await check('B1. company name and unread news (simulated sources, in the page only): the title is the client’s company, escaped', async () => {
    await tab.resize(1280, 800); await tab.goto(`${ORIGIN}/`); await tab.eval("localStorage.setItem('__sim', '1')"); await tab.goto(`${ORIGIN}/`); await homeReady(tab);
    await tab.waitFor("document.querySelector('.nx-h-hero h1')?.textContent === 'Atelier Dupont & Fils'", 8000);
    ok(await tab.eval("document.querySelector('.nx-home').getAttribute('aria-label')") === 'Atelier Dupont & Fils', 'aria-label');
    ok(!(await tab.eval('document.body.innerText')).includes('Nordla Core'), 'no "Nordla Core" title');
    ok(await tab.eval("!!document.querySelector('.nx-h-logo-img[alt^=Nordla]')"), 'the Nordla logo stays');
    await tab.waitFor("(document.querySelector('.nx-h-bar .nx-hb-badge')?.textContent ?? '') === '2'", 8000); await shot(tab, 'B1-desktop-company');
  });
  await check('B2. bell with news: list, unread marks, a foreign link is never offered, a link opens its page', async () => {
    await clickEl(tab, DESK.bell); await tab.waitFor("/Facture fournisseur/.test(document.querySelector('[data-hb-pop=bell]')?.innerText ?? '')", 8000);
    const t = await popText(tab, 'bell'); ok(t.includes('Connexion Shopify') && t.includes('Rapport hebdomadaire') && t.includes('Tout marquer comme lu'), t);
    const btns = await tab.eval("[...document.querySelectorAll('[data-hb=news-open]')].map((b) => b.dataset.link)"); ok(btns.length === 1 && btns[0] === '/?ouvrir=settings', JSON.stringify(btns));
    await shot(tab, 'B2-desktop-bell-news');
    await clickEl(tab, '[data-hb=news-open]'); await frameOpen(tab);
  });
  await check('B3. phone with news: panel fits, long company name does not overflow', async () => {
    await tab.resize(390, 844); await tab.goto(`${ORIGIN}/`); await homeReady(tab); await tab.waitFor("document.querySelector('.nx-h-hero h1')?.textContent === 'Atelier Dupont & Fils'", 8000);
    ok(await tab.eval("document.documentElement.scrollWidth <= innerWidth"), 'no horizontal scroll'); await shot(tab, 'B3-phone-company');
    await clickEl(tab, PHONE.bell); await tab.waitFor("/Facture fournisseur/.test(document.querySelector('[data-hb-pop=bell]')?.innerText ?? '')", 8000);
    ok(await inView(tab, '[data-hb-pop=bell]'), 'fits'); await shot(tab, 'B3-phone-bell-news');
    ok((await tab.eval('window.__errs ?? []')).length === 0, 'no script error');
  });
} finally {
  await browser.close(); await new Promise((r) => proxy.close(r)); proxy.closeAllConnections?.(); await new Promise((r) => srv.server.close(r)); srv.server.closeAllConnections?.(); try { rmSync(tmp, { recursive: true, force: true }); } catch { /* temp folder */ }
}
const failed = results.filter(([, r]) => r !== 'PASS'); console.log(`\n${results.length - failed.length}/${results.length} passed${failed.length ? `; FAILED: ${failed.map(([n]) => n.split('.')[0]).join(', ')}` : ''}`);
process.exitCode = failed.length ? 1 : 0;
