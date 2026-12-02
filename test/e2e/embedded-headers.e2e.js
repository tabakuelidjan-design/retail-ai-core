// REAL-BROWSER proof that a module drops its own header branding (logo "Nordla + module name", "← Accueil Nordla") ONLY when it is displayed inside the Core frame,
// and keeps it standalone. The real UI files of Stock & Achats, Analyses, Développement des ventes and Sourcing are served as static pages (the same files the
// Core serves) with no API behind them: only the header is under test. Each page is opened standalone, then inside a same-origin iframe, at phone and computer width.
// Nothing here reaches the network, Railway or Supabase.   node test/e2e/embedded-headers.e2e.js
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Browser, findBrowser } from './cdp.js';

const exe = findBrowser(); if (!exe) { console.log('NO BROWSER FOUND: the embedded-headers e2e was NOT run.'); process.exit(2); }
const SRC = fileURLToPath(new URL('../../src/', import.meta.url));
const results = [];
const check = async (name, fn) => { try { await fn(); results.push([name, 'PASS']); console.log(`PASS  ${name}`); } catch (e) { results.push([name, `FAIL: ${e.message}`]); console.log(`FAIL  ${name}\n      ${e.message}`); } };
const ok = (c, m) => { if (!c) throw new Error(m ?? 'assertion failed'); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// URL prefix -> UI folder. A file missing there falls back to the shared Nordla files (flat names, /nordla-assets/...), as the real servers do.
const ROOTS = { '/procurement/': 'procurement/ui', '/analyses/': 'analytics-premium/ui', '/growth/': 'growth/ui' };
const SOURCING_UI = 'sourcing/ui';
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json', '.woff2': 'font/woff2', '.json': 'application/json' };
const read = async (...parts) => { try { return await readFile(normalize(join(SRC, ...parts))); } catch { return null; } };
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x'); const p = decodeURIComponent(url.pathname);
  const send = (body, type) => { res.writeHead(body ? 200 : 404, { 'content-type': type ?? 'text/plain' }); res.end(body ?? 'not found'); };
  if (p.includes('..')) return send(null);
  if (p === '/frame-host') { const target = (url.searchParams.get('u') ?? '').replace(/"/g, ''); return send(Buffer.from(`<!doctype html><body style="margin:0"><iframe id="f" src="${target}" style="width:100%;height:100vh;border:0"></iframe></body>`), TYPES['.html']); }
  if (p.startsWith('/api/')) return send(Buffer.from('{}'), TYPES['.json']);
  let body = null;
  const prefix = Object.keys(ROOTS).find((k) => p.startsWith(k));
  if (prefix) { let rel = p.slice(prefix.length); if (!rel) rel = 'index.html'; body = await read(ROOTS[prefix], rel); }
  else if (p === '/sourcing' || p === '/') body = await read(SOURCING_UI, 'index.html');
  else body = await read(SOURCING_UI, p.slice(1));
  if (!body) body = await read('shared', p.split('/').pop());
  if (!body && p.startsWith('/nordla-assets/')) body = await read('shared/assets/nordla', p.slice('/nordla-assets/'.length));
  if (!body) { for (const dir of [...Object.values(ROOTS), SOURCING_UI]) { body = await read(dir, p.split('/').pop()); if (body) break; } }
  send(body, TYPES[extname(p) || '.html'] ?? 'application/octet-stream');
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const ORIGIN = `http://127.0.0.1:${server.address().port}`;
const browser = await new Browser(exe, null, ['--no-proxy-server']).launch();
console.log(`Browser engine: ${exe}`);

// What each module draws in its header. `branding` = must vanish inside the Core; `keep` = must stay inside the Core (state indicator / own navigation).
const MODULES = [
  { name: 'Stock & Achats', url: '/procurement/', ready: "!!document.querySelector('#title')", branding: ['.proc-mtitle', '#nordla-home'], keep: ['#net', 'nav.tabs'] },
  { name: 'Analyses', url: '/analyses/', ready: "!!document.querySelector('.topbar')", branding: ['.topbar-title', '.nd-lockup', '.back-nordla'], keep: ['.sync-pill', '.langswitch'] },
  { name: 'Développement des ventes', url: '/growth/', ready: "!!document.querySelector('.topbar, .gr-mhead')", branding: ['.topbar-title', '.gr-mhead', '.nd-lockup'], keep: ['.langswitch', '.gr-tabs'] },
  { name: 'Sourcing', url: '/sourcing', ready: "!!document.querySelector('header.top')", branding: ['.src-mlock'], keep: ['#mode', '#tabs'] },
];
const probe = (branding, keep) => `(() => { const vis = (s) => [...document.querySelectorAll(s)].filter((e) => { const r = e.getBoundingClientRect(); const cs = getComputedStyle(e); return cs.display !== 'none' && cs.visibility !== 'hidden' && !e.hidden && r.width > 0 && r.height > 0; }).length; return { branding: ${JSON.stringify(branding)}.map((s) => [s, vis(s), document.querySelectorAll(s).length]), keep: ${JSON.stringify(keep)}.map((s) => [s, document.querySelectorAll(s).length]) }; })()`;
const inFrame = (expr) => `document.getElementById('f').contentWindow.eval(${JSON.stringify(expr)})`;

try {
  for (const m of MODULES.filter((x) => !process.env.E2E_ONLY || x.name.startsWith(process.env.E2E_ONLY))) {
    for (const [label, width, height] of [['phone', 390, 844], ['computer', 1280, 800]]) {
      await check(`${m.name} / ${label}: standalone keeps its header branding`, async () => {
        const t = await browser.tab(`${ORIGIN}${m.url}`, { width, height });
        await t.waitFor(m.ready, 20000).catch(async (e) => { throw new Error(e.message + ' :: ' + await t.eval('location.href + ' + JSON.stringify(' | ') + ' + document.title + (document.body ? document.body.innerText.slice(0,200) : "nobody")')); }); await sleep(600);
        const r = await t.eval(probe(m.branding, m.keep));
        // the lockup is shown at one width only on some modules (desktop CSS vs phone CSS): require it to EXIST in the page, i.e. not to be removed
        ok(r.branding.some(([, , n]) => n > 0), `${m.name} standalone must still draw its branding: ${JSON.stringify(r.branding)}`);
        for (const [s, n] of r.keep) ok(n > 0, `${m.name} standalone lost ${s}`);
      });
      await check(`${m.name} / ${label}: inside the Core frame no logo, no module name, no "Accueil Nordla"; indicators and tabs stay`, async () => {
        const t = await browser.tab(`${ORIGIN}/frame-host?u=${encodeURIComponent(m.url + (m.url.includes('?') ? '&' : '?') + 'embedded=1')}`, { width, height });
        await t.waitFor(inFrame(m.ready), 25000); await sleep(800);
        const r = await t.eval(inFrame(probe(m.branding, m.keep)));
        for (const [s, vis, n] of r.branding) ok(vis === 0, `${m.name} ${label}: ${s} still in the framed page (visible ${vis}, in DOM ${n})`);
        for (const [s, n] of r.keep) ok(n > 0, `${m.name} ${label}: ${s} was removed but must stay`);
        const text = await t.eval(inFrame("(document.querySelector('header, .topbar, .top, .gr-mhead')?.innerText ?? '')"));
        ok(!/Accueil Nordla/.test(text), `${m.name} ${label}: "Accueil Nordla" still in the header: ${JSON.stringify(text)}`);
      });
    }
  }
} finally { await browser.close(); await new Promise((r) => server.close(r)); server.closeAllConnections?.(); }
const failed = results.filter(([, r]) => r !== 'PASS');
console.log(`\n${results.length - failed.length}/${results.length} passed${failed.length ? `; FAILED: ${failed.map(([n]) => n).join(' | ')}` : ''}`);
process.exitCode = failed.length ? 1 : 0;
