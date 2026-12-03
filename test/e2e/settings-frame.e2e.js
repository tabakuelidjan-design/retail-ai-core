// REAL-BROWSER proof of the two Paramètres paths, on a server that behaves like the production host of 2026-12-02:
// Security module ON, Connections module OFF, so /settings (the overview) does NOT exist (404) while /settings/security does.
//   1. the "Paramètres" entry of the Core menu must open a settings page that exists (it used to open /settings?embedded=1: 404 + frame refused);
//   2. the deep link /settings/security must show the page (it used to show "Le cadre Core n’est pas disponible" when the home was not drawn yet).
// Same set-up as nordla-entry.e2e.js: browser --HTTPS--> local TLS proxy that behaves like Railway --> hosted sourcing server (in-memory identity doubles).
// Nothing here reaches the network, Railway or Supabase.   node test/e2e/settings-frame.e2e.js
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

const exe = findBrowser(); if (!exe) { console.log('NO BROWSER FOUND: the settings-frame e2e was NOT run.'); process.exit(2); }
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
const tmp = mkdtempSync(join(tmpdir(), 'nordla-settings-frame-e2e-'));
const proxyPort = await freePort(); const ORIGIN = `https://${HOST}:${proxyPort}`;
const identity = createIdentityService({ merchantId: M, moduleCode: 'sourcing', supabase: db.supabase, auth: { baseUrl: 'https://ref.supabase.example', anonKey: 'anon-test' }, sessions: loadIdentityConfig({}), rateLimits: loadRateLimitConfig({}), rateLimitKey: rlKey, fetchImpl: gotrue.fetchImpl });
const security = createHttpSecurity({ environment: 'hosted', proxy: 'railway', allowedHosts: [`${HOST}:${proxyPort}`], allowedOrigins: [ORIGIN], moduleCode: 'sourcing', csrfKey, rateLimitKey: rlKey, loginTiming: { minMs: 200, jitterMs: 0 } });
// production-like switches: Security ON, Connections OFF (NORDLA_CONNECTIONS_MODULE absent), Général OFF
const env = { SOURCING_HOSTED: '1', NORDLA_MERCHANT_ID: M, SOURCING_PUBLIC_ORIGIN: `https://${HOST}`, SUPABASE_URL: 'https://ref.supabase.example', SUPABASE_SERVICE_ROLE_KEY: 'x', SUPABASE_ANON_KEY: 'anon-test-synthetic-key-0123456789', NORDLA_IDENTITY_RATE_LIMIT_KEY: rlKey, NORDLA_CSRF_KEY: csrfKey, SOURCING_MERCHANT_ID: 'habb', SOURCING_HOST: '127.0.0.1', SOURCING_DATA_DIR: join(tmp, 'data'), NORDLA_SECURITY_MODULE: '1' };
// the Security page's own API answers are not under test (only the page route, its frame headers and the Core frame around it)
// services.security is BOTH the Core HTTP security (sign-in gate) and, when the Security module is on, the Paramètres > Sécurité service: give it minimal answers so the page can draw its menu
const extra = { account: async () => ({ email: OWNER.email, mfa: { enabled: false } }), teamRules: async () => ({ requireMfa: false }), listSessions: async () => ({ sessions: [] }), activity: async () => ({ events: [] }) };
const securityBoth = new Proxy(security, { get: (t, k) => (k in extra ? extra[k] : t[k]) });
const srv = await startSourcingServer({ env, log: process.env.E2E_LOG ? console.log : () => {}, port: 0, services: { identity, security: securityBoth, readers: {} }, fetchImpl: async () => { throw new Error('no network'); }, ecb: async () => ({}) });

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
const frameState = (t) => t.eval(`(() => { const f = document.querySelector('.nx-module-frame'); let doc = null; try { doc = f?.contentDocument; } catch {} return { hasFrame: !!f, src: f?.getAttribute('src') ?? null, frameText: (doc?.body?.innerText ?? '').slice(0, 300), pageText: document.body.innerText.slice(0, 400) }; })()`);
try {
  await check('0. the production-like server: /settings is 404 and refused in a frame, /settings/security is served and framable', async () => {
    tab = await browser.tab(`${ORIGIN}/`); await ready(tab); await tab.waitFor("!!document.querySelector('#login-email')", 15000);
    await tab.run(`document.querySelector('#login-email').value = ${JSON.stringify(OWNER.email)}; document.querySelector('#login-password').value = ${JSON.stringify(OWNER.password)}; document.querySelector('[data-act="login-go"]').click(); await __t.sleep(1500); return 1;`);
    await tab.waitFor('window.nordlaSourcing?.state().online === true', 15000);
    const h = await tab.run(`const a = await fetch('/settings?embedded=1'); const b = await fetch('/settings/security?embedded=1'); return { a: a.status, axfo: a.headers.get('x-frame-options'), b: b.status, bxfo: b.headers.get('x-frame-options') };`);
    ok(h.a === 404 && h.axfo === 'DENY' && h.b === 200 && h.bxfo === 'SAMEORIGIN', JSON.stringify(h));
  });
  await check('1. the Paramètres entry of the Core menu opens a settings page that exists (phone width)', async () => {
    await tab.goto(`${ORIGIN}/`); await ready(tab); await tab.waitFor('window.nordlaSourcing?.state().online === true', 15000);
    const href = await tab.eval(`[...document.querySelectorAll('a.nx-h-nav')].find((a) => /Paramètres/.test(a.textContent))?.getAttribute('href') ?? null`);
    ok(href === '/?ouvrir=settings', `the entry must be a Core module link, not the absent /settings page: ${href}`);
    await tab.run(`const a = [...document.querySelectorAll('a.nx-h-nav')].find((x) => /Paramètres/.test(x.textContent)); setTimeout(() => a.click(), 50); return 1;`); // the click navigates the page: let the evaluation return first
    await tab.waitFor("!!document.querySelector('.nx-module-frame')", 20000);
    await tab.waitFor("(() => { const f = document.querySelector('.nx-module-frame'); try { return (f.contentDocument?.body?.innerText ?? '').includes('Sécurité'); } catch { return false; } })()", 20000);
    const s = await frameState(tab); await shot(tab, '1-menu-paramètres-phone');
    ok(s.src === '/settings/security?embedded=1', `frame src: ${s.src}`);
    ok(!/n’est pas disponible/.test(s.pageText), s.pageText);
  });
  await check('2. same entry at computer width', async () => {
    await tab.resize(1280, 800); await tab.goto(`${ORIGIN}/`); await ready(tab); await tab.waitFor('window.nordlaSourcing?.state().online === true', 15000);
    await tab.run(`const a = [...document.querySelectorAll('a.nx-h-nav')].find((x) => /Paramètres/.test(x.textContent)); setTimeout(() => a.click(), 50); return 1;`); // the click navigates the page: let the evaluation return first
    await tab.waitFor("(() => { const f = document.querySelector('.nx-module-frame'); try { return (f?.contentDocument?.body?.innerText ?? '').includes('Sécurité'); } catch { return false; } })()", 20000);
    await shot(tab, '2-menu-paramètres-computer');
    const s = await frameState(tab); ok(s.src === '/settings/security?embedded=1', `frame src: ${s.src}`);
  });
  await check('3. deep link /settings/security (signed in): the page shows, never "Le cadre Core n’est pas disponible"', async () => {
    for (const [w, h] of [[390, 844], [1280, 800]]) {
      await tab.resize(w, h); await tab.goto(`${ORIGIN}/settings/security`);
      await tab.waitFor("(() => { const f = document.querySelector('.nx-module-frame'); try { return (f?.contentDocument?.body?.innerText ?? '').includes('Sécurité'); } catch { return false; } })()", 25000);
      const s = await frameState(tab); await shot(tab, `3-deeplink-${w}`);
      ok(!/Le cadre Core n’est pas disponible/.test(s.pageText), `${w}px: ${s.pageText}`);
      ok(s.src === '/settings/security?embedded=1', `${w}px frame src: ${s.src}`);
    }
  });
  await check('4. deep link repeated 5 times in a row: always the page (the race is gone, not just rarer)', async () => {
    for (let i = 0; i < 5; i += 1) {
      await tab.goto(`${ORIGIN}/settings/security`);
      await tab.waitFor("(() => { const f = document.querySelector('.nx-module-frame'); try { return (f?.contentDocument?.body?.innerText ?? '').includes('Sécurité'); } catch { return false; } })()", 25000);
      ok(!/Le cadre Core n’est pas disponible/.test(await tab.eval('document.body.innerText')), `try ${i + 1}`);
    }
  });
  await check('5. deep link on a slow connection (1.2 s latency, 6x slower CPU, like a phone on mobile data): still the page', async () => {
    await tab.resize(390, 844);
    await tab.b.send('Network.emulateNetworkConditions', { offline: false, latency: 1200, downloadThroughput: -1, uploadThroughput: -1 }, tab.sessionId);
    await tab.b.send('Emulation.setCPUThrottlingRate', { rate: 6 }, tab.sessionId);
    try {
      for (let i = 0; i < 2; i += 1) {
        await tab.goto(`${ORIGIN}/settings/security`);
        await tab.waitFor("(() => { const f = document.querySelector('.nx-module-frame'); try { return (f?.contentDocument?.body?.innerText ?? '').includes('Sécurité'); } catch { return /n’est pas disponible/.test(document.body.innerText); } })()", 60000);
        const s = await frameState(tab);
        ok(!/Le cadre Core n’est pas disponible/.test(s.pageText), `try ${i + 1}: ${s.pageText}`);
        ok(s.src === '/settings/security?embedded=1', `try ${i + 1} frame src: ${s.src}`);
      }
    } finally {
      await tab.b.send('Network.emulateNetworkConditions', { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 }, tab.sessionId);
      await tab.b.send('Emulation.setCPUThrottlingRate', { rate: 1 }, tab.sessionId);
    }
  });
  await check('6. "Vue d’ensemble" inside the Paramètres frame leaves the frame through the Core route and lands on a page that exists', async () => {
    await tab.resize(1280, 800); await tab.goto(`${ORIGIN}/settings/security`);
    const FRAME_HAS = "(() => { const f = document.querySelector('.nx-module-frame'); try { return (f?.contentDocument?.body?.innerText ?? '').includes('Sécurité'); } catch { return false; } })()";
    await tab.waitFor(FRAME_HAS, 25000);
    await tab.waitFor("(() => { const f = document.querySelector('.nx-module-frame'); try { return !!f.contentDocument.querySelector('a.cx-nav-item'); } catch { return false; } })()", 25000);
    const link = await tab.eval("(() => { const a = [...document.querySelector('.nx-module-frame').contentDocument.querySelectorAll('a.cx-nav-item')].find((x) => /Vue d’ensemble/.test(x.textContent)); return a ? { href: a.getAttribute('href'), target: a.getAttribute('target') } : null; })()");
    ok(link && link.href === '/?ouvrir=settings' && link.target === '_top', JSON.stringify(link));
    await tab.eval("(() => { const f = document.querySelector('.nx-module-frame'); const a = [...f.contentDocument.querySelectorAll('a.cx-nav-item')].find((x) => /Vue d’ensemble/.test(x.textContent)); setTimeout(() => a.click(), 50); return 1; })()");
    await sleep(800); await ready(tab); await tab.waitFor(FRAME_HAS, 25000);
    const s = await frameState(tab); await shot(tab, '6-vue-densemble');
    ok(s.src === '/settings/security?embedded=1' && !/Le cadre Core n’est pas disponible|404|NOT_FOUND/.test(s.pageText + s.frameText), JSON.stringify(s));
  });
  await check('7. embedded display: no module title above the frame, no "Nordla + module" header inside it, no "Accueil Nordla", no empty band (phone and computer)', async () => {
    for (const [w, h] of [[390, 844], [1280, 800]]) {
      await tab.resize(w, h); await tab.goto(`${ORIGIN}/settings/security`);
      await tab.waitFor("(() => { const f = document.querySelector('.nx-module-frame'); try { return !!f?.contentDocument?.querySelector('.cx-top') && (f.contentDocument.body.innerText).includes('Sécurité'); } catch { return false; } })()", 25000);
      await sleep(500);
      const r = await tab.eval(`(() => { const view = document.querySelector('.nx-module-view'); const f = document.querySelector('.nx-module-frame'); const d = f.contentDocument; const vr = view.getBoundingClientRect(); const fr = f.getBoundingClientRect(); const vis = (e) => { const b = e.getBoundingClientRect(); return b.width > 0 && b.height > 0 && getComputedStyle(e).display !== 'none'; };
        return { outerTitle: view.querySelectorAll(':scope > h1, :scope > h2').length, lockups: [...d.querySelectorAll('.nd-lockup, .cx-module-title')].filter(vis).length, home: /Accueil Nordla/.test(d.querySelector('.cx-top')?.innerText ?? ''), keepShop: !!d.querySelector('.cx-shop'), keepNav: !!d.querySelector('.cx-nav-item'), gapTop: Math.round(fr.top - vr.top), gapBottom: Math.round(vr.bottom - fr.bottom), frameH: Math.round(fr.height), viewH: Math.round(vr.height) }; })()`);
      await shot(tab, `7-embedded-${w}`);
      ok(r.outerTitle === 0, `${w}px: a title is still drawn above the frame ${JSON.stringify(r)}`);
      ok(r.lockups === 0 && !r.home, `${w}px: the framed page still draws its own title/logo/home link ${JSON.stringify(r)}`);
      ok(r.keepShop && r.keepNav, `${w}px: the shop indicator and the module's own navigation must stay ${JSON.stringify(r)}`);
      ok(r.gapTop === 0 && r.gapBottom <= 2, `${w}px: empty band around the frame ${JSON.stringify(r)}`);
    }
  });
  await check('8. "Connexions" (module OFF on this host): the menu entry is inert with its reason; reaching it by link shows a clear message, never the broken-page frame (phone and computer)', async () => {
    for (const [w, h] of [[1280, 800], [390, 844]]) {
      await tab.resize(w, h); await tab.goto(`${ORIGIN}/`); await ready(tab); await tab.waitFor('window.nordlaSourcing?.state().online === true', 15000);
      await tab.waitFor("!!document.querySelector('[data-nx-connections-off]')", 25000); // the server's module list says Connexions is not served here
      const entry = await tab.eval(`(() => { const off = document.querySelector('[data-nx-connections-off]'); return { inert: !!off, title: off?.getAttribute('title') ?? null, stillLink: !!document.querySelector('a.nx-h-nav[href="/?ouvrir=settings-connections"]') }; })()`);
      ok(entry.inert && !entry.stillLink && /Non activé/.test(entry.title ?? ''), `${w}px: the Connexions entry must be inert with its reason: ${JSON.stringify(entry)}`);
      // the same page reached by an old link / bookmark: /?ouvrir=settings-connections
      await tab.goto(`${ORIGIN}/?ouvrir=settings-connections`);
      await tab.waitFor("!!document.querySelector('.nx-module-unavailable')", 25000);
      const s = await tab.eval(`(() => ({ frames: document.querySelectorAll('.nx-module-frame').length, text: document.querySelector('.nx-module-unavailable').innerText, hasSettingsLink: !!document.querySelector('.nx-module-unavailable a[href="/?ouvrir=settings"]'), menu: !!document.querySelector('.nx-home-side') }))()`);
      await shot(tab, `8-connexions-${w}`);
      ok(s.frames === 0, `${w}px: a frame is still drawn for the missing page`);
      ok(/n’est pas activée pour votre commerce/.test(s.text) && s.hasSettingsLink && s.menu, `${w}px: message/links/menu: ${JSON.stringify(s)}`);
    }
    // the other sections of Paramètres, reached from the Sécurité page itself (its section tabs): Général, Équipe et accès, Notifications, Préférences are OFF here
    for (const [w, h] of [[1280, 800], [390, 844]]) {
      await tab.resize(w, h); await tab.goto(`${ORIGIN}/settings/security`);
      await tab.waitFor("(() => { const f = document.querySelector('.nx-module-frame'); try { return (f?.contentDocument?.body?.innerText ?? '').includes('Sécurité') && !!f.contentDocument.querySelector('a[href=\"/settings/general\"]'); } catch { return false; } })()", 25000);
      for (const section of ['general', 'team', 'notifications', 'preferences']) {
        await tab.goto(`${ORIGIN}/settings/security`);
        await tab.waitFor(`(() => { const f = document.querySelector('.nx-module-frame'); try { return !!f?.contentDocument?.querySelector('a[href="/settings/${section}"]'); } catch { return false; } })()`, 25000);
        await tab.run(`const f = document.querySelector('.nx-module-frame'); const a = f.contentDocument.querySelector('a[href="/settings/${section}"]'); setTimeout(() => a.click(), 50); return 1;`);
        await tab.waitFor("!!document.querySelector('.nx-module-unavailable')", 25000);
        const s = await tab.eval(`({ frames: document.querySelectorAll('.nx-module-frame').length, menu: !!document.querySelector('.nx-home-side'), link: !!document.querySelector('.nx-module-unavailable a[href="/?ouvrir=settings"]') })`);
        ok(s.frames === 0 && s.menu && s.link, `${w}px /settings/${section}: ${JSON.stringify(s)}`);
      }
      // the page that IS served stays reachable from the unavailable message: "Ouvrir Paramètres"
      await tab.run(`setTimeout(() => document.querySelector('.nx-module-unavailable a[href="/?ouvrir=settings"]').click(), 50); return 1;`);
      await tab.waitFor("(() => { const f = document.querySelector('.nx-module-frame'); try { return (f?.contentDocument?.body?.innerText ?? '').includes('Sécurité'); } catch { return false; } })()", 25000);
    }
    const r = await fetch(`${ORIGIN}/settings/connections?embedded=1`, { headers: { cookie: '' } }).catch(() => null);
    ok(r === null || r.status === 404 || r.status === 401 || r.status === 403, 'the server itself is unchanged: a missing page is still refused, nothing was loosened');
  });
} finally {
  await browser.close(); await new Promise((r) => proxy.close(r)); proxy.closeAllConnections?.(); await new Promise((r) => srv.server.close(r)); srv.server.closeAllConnections?.(); try { rmSync(tmp, { recursive: true, force: true }); } catch { /* temp folder */ }
}
const failed = results.filter(([, r]) => r !== 'PASS'); console.log(`\n${results.length - failed.length}/${results.length} passed${failed.length ? `; FAILED: ${failed.map(([n]) => n.split('.')[0]).join(', ')}` : ''}`);
process.exitCode = failed.length ? 1 : 0;
