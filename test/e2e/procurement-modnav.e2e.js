// REAL-BROWSER proof of the two links "Finance" and "Croissance" under the header of Stock & Achats: shown, clickable (mouse on a computer, touch on a phone, keyboard),
// leading to the route of the common Core menu when the Core opens the module, and to an explicit message when it is not enabled / not served / not allowed.
// The real UI files of Stock & Achats are served as in production (path /procurement/); the Core answers are STUBS (GET /api/core/modules switches per scenario), and the
// two destinations are marker pages. Each case runs standalone and inside a same-origin iframe (the Core frame), on a phone and a computer.
// Nothing here reaches the network, Railway or Supabase.   node test/e2e/procurement-modnav.e2e.js
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Browser, findBrowser } from './cdp.js';

const exe = findBrowser(); if (!exe) { console.log('NO BROWSER FOUND: the procurement module-links e2e was NOT run.'); process.exit(2); }
const SRC = fileURLToPath(new URL('../../src/', import.meta.url));
const results = [];
const check = async (name, fn) => { try { await fn(); results.push([name, 'PASS']); console.log(`PASS  ${name}`); } catch (e) { results.push([name, `FAIL: ${e.message}`]); console.log(`FAIL  ${name}\n      ${e.message}`); } };
const ok = (c, m) => { if (!c) throw new Error(m ?? 'assertion failed'); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json', '.json': 'application/json' };
const read = async (...parts) => { try { return await readFile(normalize(join(SRC, ...parts))); } catch { return null; } };

// ---- the Core answers (stubs) -------------------------------------------------------------------------------------------------------------
const HABB = [{ key: 'core', state: 'DISPONIBLE' }, { key: 'finance', state: 'NON ACTIVÉ', dashboard: false }, { key: 'analytics', state: 'LECTURE SEULE', dashboard: true }, { key: 'procurement', state: 'DISPONIBLE' }]; // production 2026-12-04
const OPEN = [{ key: 'finance', state: 'LECTURE SEULE', dashboard: true }, { key: 'procurement', state: 'DISPONIBLE' }, { key: 'growth', state: 'DISPONIBLE', growth_inframe: true }];
const FORBIDDEN = [{ key: 'finance', state: 'ACCÈS RÉSERVÉ', dashboard: false }, { key: 'growth', state: 'NON ACTIVÉ' }];
let modulesAnswer = { status: 200, body: { modules: HABB } };
let modulesRequests = 0;

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x'); const p = decodeURIComponent(url.pathname);
  const send = (body, type, status) => { res.writeHead(status ?? (body ? 200 : 404), { 'content-type': type ?? 'text/plain' }); res.end(body ?? 'not found'); };
  if (p.includes('..')) return send(null);
  if (p === '/frame-host') { const target = (url.searchParams.get('u') ?? '').replace(/"/g, ''); return send(Buffer.from(`<!doctype html><body style="margin:0"><iframe id="f" src="${target}" style="width:100%;height:100vh;border:0"></iframe></body>`), TYPES['.html']); }
  if (p === '/api/core/modules') { modulesRequests += 1; return send(Buffer.from(JSON.stringify(modulesAnswer.body)), TYPES['.json'], modulesAnswer.status); }
  if (p.startsWith('/api/')) return send(Buffer.from('{}'), TYPES['.json']);
  // the two destinations: marker pages (what the Core would show is not under test here, only that the click arrives at the right route)
  if (p === '/') return send(Buffer.from(`<!doctype html><title>core</title><body id="core-home">CORE_HOME${url.search}</body>`), TYPES['.html']);
  if (p === '/growth/') return send(Buffer.from('<!doctype html><title>growth</title><body id="growth-page">GROWTH_PAGE</body>'), TYPES['.html']);
  let body = null;
  if (p.startsWith('/procurement/')) { let rel = p.slice('/procurement/'.length); if (!rel) rel = 'index.html'; body = await read('procurement/ui', rel); }
  else body = await read('sourcing/ui', p.slice(1));
  if (!body) body = await read('shared', p.split('/').pop());
  if (!body && p.startsWith('/nordla-assets/')) body = await read('shared/assets/nordla', p.slice('/nordla-assets/'.length));
  if (!body) { for (const dir of ['procurement/ui', 'sourcing/ui']) { body = await read(dir, p.split('/').pop()); if (body) break; } }
  send(body, TYPES[extname(p) || '.html'] ?? 'application/octet-stream');
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const ORIGIN = `http://127.0.0.1:${server.address().port}`;
const browser = await new Browser(exe, null, ['--no-proxy-server']).launch();
console.log(`Browser engine: ${exe}`);

// ---- helpers: act in the page, or inside the Core frame ------------------------------------------------------------------------------------
const inFrame = (expr) => `document.getElementById('f').contentWindow.eval(${JSON.stringify(expr)})`;
const ctx = (framed) => (e) => (framed ? inFrame(e) : e);
const rectOf = (id) => `(() => { const e = document.getElementById(${JSON.stringify(id)}); if (!e) return null; const b = e.getBoundingClientRect(); const cs = getComputedStyle(e); return { x: b.left + b.width / 2, y: b.top + b.height / 2, w: b.width, h: b.height, shown: cs.display !== 'none' && cs.visibility !== 'hidden' && !e.closest('[hidden]') && b.width > 0 && b.height > 0, inView: b.top >= 0 && b.bottom <= innerHeight && b.left >= 0 && b.right <= innerWidth }; })()`;
const open = async (framed, width, height, url = '/procurement/') => {
  const t = await browser.tab(framed ? `${ORIGIN}/frame-host?u=${encodeURIComponent(`${url}?embedded=1`)}` : `${ORIGIN}${url}`, { width, height });
  const c = ctx(framed);
  await t.waitFor(c("!!document.querySelector('#modnav') && !document.getElementById('modnav').hidden"), 25000);
  await t.waitFor(c('window.__ready ?? true'), 3000).catch(() => {}); await sleep(500);
  return { t, c };
};
const pointer = async (t, x, y, phone) => {
  if (phone) { await t.b.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] }, t.sessionId); await t.b.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }, t.sessionId); }
  else for (const type of ['mouseMoved', 'mousePressed', 'mouseReleased']) await t.b.send('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1, buttons: type === 'mousePressed' ? 1 : 0 }, t.sessionId);
  await sleep(500);
};
const key = async (t, k) => {
  const def = { Tab: { code: 'Tab', vk: 9 }, Enter: { code: 'Enter', vk: 13, text: '\r' } }[k];
  await t.b.send('Input.dispatchKeyEvent', { type: 'keyDown', key: k, code: def.code, windowsVirtualKeyCode: def.vk, nativeVirtualKeyCode: def.vk, ...(def.text ? { text: def.text } : {}) }, t.sessionId);
  await t.b.send('Input.dispatchKeyEvent', { type: 'keyUp', key: k, code: def.code, windowsVirtualKeyCode: def.vk, nativeVirtualKeyCode: def.vk }, t.sessionId);
  await sleep(150);
};
const msgOf = (c) => c("(() => { const b = document.getElementById('modnav-msg'); return b && !b.hidden ? b.innerText.replace(/\\s+/g, ' ').trim() : null; })()");
const MSG_FINANCE = 'Finance n’est pas activé pour votre entreprise. Demandez au propriétaire de l’activer. Fermer';
const MSG_GROWTH = 'Développement des ventes (Croissance) n’est pas disponible sur ce serveur. Fermer';
const topHref = (t, framed) => t.eval('location.href');

try {
  for (const framed of [false, true]) {
    for (const [label, width, height, phone] of [['computer', 1280, 800, false], ['phone', 390, 844, true]]) {
      const where = `${framed ? 'inside the Core frame' : 'standalone'} / ${label}`;

      await check(`${where}: Finance and Croissance are visible, in view, big enough to hit, and the tabs are still there`, async () => {
        modulesAnswer = { status: 200, body: { modules: HABB } };
        const { t, c } = await open(framed, width, height);
        for (const id of ['go-finance', 'go-growth']) {
          const r = await t.eval(c(rectOf(id)));
          ok(r && r.shown && r.inView, `${id} not visible in the viewport: ${JSON.stringify(r)}`);
          ok(r.h >= 40 && r.w >= 80, `${id} too small to hit: ${r.w}x${r.h}`);
        }
        const names = await t.eval(c("[...document.querySelectorAll('#modnav a')].map((a) => a.innerText.trim()).join('|')"));
        ok(names === 'Finance|Croissance', `link names: ${names}`);
        ok(await t.eval(c("document.querySelectorAll('nav.tabs button').length === 5 && !!document.getElementById('title')")), 'the Stock & Achats tabs/header changed');
        await t.close();
      });

      await check(`${where}: HABB today - a ${phone ? 'tap' : 'click'} on Finance shows the explicit "not enabled" message and stays on the page`, async () => {
        modulesAnswer = { status: 200, body: { modules: HABB } };
        const { t, c } = await open(framed, width, height); const before = await topHref(t, framed);
        const r = await t.eval(c(rectOf('go-finance'))); await pointer(t, r.x, r.y, phone);
        ok(await t.eval(msgOf(c)) === MSG_FINANCE, `message: ${JSON.stringify(await t.eval(msgOf(c)))}`);
        ok(await topHref(t, framed) === before, `the page navigated away: ${await topHref(t, framed)}`);
        await t.close();
      });

      await check(`${where}: HABB today - Croissance shows the explicit "not available on this server" message, then Fermer hides it`, async () => {
        modulesAnswer = { status: 200, body: { modules: HABB } };
        const { t, c } = await open(framed, width, height); const before = await topHref(t, framed);
        const r = await t.eval(c(rectOf('go-growth'))); await pointer(t, r.x, r.y, phone);
        ok(await t.eval(msgOf(c)) === MSG_GROWTH, `message: ${JSON.stringify(await t.eval(msgOf(c)))}`);
        ok(await topHref(t, framed) === before, 'the page navigated away');
        const x = await t.eval(c(rectOf('modnav-close'))); ok(x.shown, 'Fermer is not visible'); await pointer(t, x.x, x.y, phone);
        ok(await t.eval(msgOf(c)) === null, 'the message did not close');
        await t.close();
      });

      await check(`${where}: rights refused / Core unreachable - still an explicit message, never a silent click`, async () => {
        modulesAnswer = { status: 200, body: { modules: FORBIDDEN } };
        let { t, c } = await open(framed, width, height);
        let r = await t.eval(c(rectOf('go-finance'))); await pointer(t, r.x, r.y, phone);
        ok(await t.eval(msgOf(c)) === 'Votre rôle ne permet pas d’ouvrir Finance. Fermer', `forbidden: ${await t.eval(msgOf(c))}`);
        r = await t.eval(c(rectOf('go-growth'))); await pointer(t, r.x, r.y, phone);
        ok((await t.eval(msgOf(c))).startsWith('Développement des ventes (Croissance) n’est pas activé pour votre entreprise.'), 'growth not enabled message');
        await t.close();
        modulesAnswer = { status: 500, body: { error: 'x' } };
        ({ t, c } = await open(framed, width, height));
        r = await t.eval(c(rectOf('go-finance'))); await pointer(t, r.x, r.y, phone);
        ok((await t.eval(msgOf(c))).includes('n’a pas pu être vérifié'), `unreachable: ${await t.eval(msgOf(c))}`);
        ok(!(await topHref(t, framed)).includes('ouvrir'), 'navigated although the state is unknown');
        await t.close();
      });

      await check(`${where}: when the Core opens the modules, Finance goes to /?ouvrir=finance and Croissance to /?ouvrir=growth (out of the frame)`, async () => {
        modulesAnswer = { status: 200, body: { modules: OPEN } };
        let { t, c } = await open(framed, width, height);
        let r = await t.eval(c(rectOf('go-finance'))); await pointer(t, r.x, r.y, phone);
        await t.waitFor("location.pathname === '/' && location.search === '?ouvrir=finance'", 8000).catch(async () => { throw new Error(`Finance did not reach the Core route: ${await topHref(t)}`); });
        await t.waitFor("!!document.body && document.body.innerText.includes('CORE_HOME')", 8000).catch(() => { throw new Error('not the Core page'); }); await t.close();
        ({ t, c } = await open(framed, width, height));
        r = await t.eval(c(rectOf('go-growth'))); await pointer(t, r.x, r.y, phone);
        await t.waitFor("location.pathname === '/' && location.search === '?ouvrir=growth'", 8000).catch(async () => { throw new Error(`Croissance did not reach /?ouvrir=growth: ${await topHref(t)}`); });
        await t.waitFor("!!document.body && document.body.innerText.includes('CORE_HOME')", 8000).catch(() => { throw new Error('not the Core page'); }); await t.close();
      });

      if (!phone) {
        await check(`${where}: keyboard - Tab reaches Finance then Croissance, Enter activates (message when refused, route when open)`, async () => {
          const focusId = (c) => c('document.activeElement && document.activeElement.id || document.activeElement.tagName');
          for (const [answer, expectMsg] of [[HABB, true], [OPEN, false]]) {
            modulesAnswer = { status: 200, body: { modules: answer } };
            const { t, c } = await open(framed, width, height);
            await t.eval(`(document.activeElement && document.activeElement.blur && document.activeElement.blur(), 0)`);
            let seen = ''; for (let i = 0; i < 25 && seen !== 'go-finance'; i++) { await key(t, 'Tab'); seen = await t.eval(focusId(c)); }
            ok(seen === 'go-finance', `Tab never reached Finance (last focus: ${seen})`);
            await key(t, 'Tab'); ok(await t.eval(focusId(c)) === 'go-growth', `after Finance the next stop is ${await t.eval(focusId(c))}, expected go-growth`);
            const ring = await t.eval(c("getComputedStyle(document.activeElement).outlineStyle + ' ' + getComputedStyle(document.activeElement).outlineWidth"));
            ok(!/^none/.test(ring), `no visible focus ring on the focused link: ${ring}`);
            await t.eval(c("document.getElementById('go-finance').focus()")); await key(t, 'Enter');
            if (expectMsg) { await sleep(300); ok(await t.eval(msgOf(c)) === MSG_FINANCE, `Enter on Finance: ${JSON.stringify(await t.eval(msgOf(c)))}`); }
            else await t.waitFor("location.pathname === '/' && location.search === '?ouvrir=finance'", 8000).catch(async () => { throw new Error(`Enter on Finance did not reach the Core route: ${await topHref(t)}`); });
            await t.close();
          }
        });
      }
    }
  }
} finally { await browser.close(); await new Promise((r) => server.close(r)); server.closeAllConnections?.(); }
const failed = results.filter(([, r]) => r !== 'PASS');
console.log(`\n${results.length - failed.length}/${results.length} passed${failed.length ? `; FAILED: ${failed.map(([n]) => n).join(' | ')}` : ''}`);
process.exitCode = failed.length ? 1 : 0;
