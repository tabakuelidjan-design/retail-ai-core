// REAL-BROWSER proof, on ONE version, of the four journeys of the E-commerce candidate: open E-commerce, search, change language, open the account menu.
// Runs the local E-commerce bench (docs/ecommerce/local-bench.mjs: the real Core + Growth hosted routes, FICTITIOUS shop data, stub sign-in, simulated AI).
// Nothing reaches the network, Railway, Supabase or an AI provider.   node test/e2e/ecommerce-candidate.e2e.js
import { spawn } from 'node:child_process';
import { Browser, findBrowser, freePort } from './cdp.js';

const exe = findBrowser(); if (!exe) { console.log('NO BROWSER FOUND: the E-commerce candidate e2e was NOT run.'); process.exit(2); }
const results = []; const check = async (name, fn) => { try { await fn(); results.push([name, 'PASS']); console.log(`PASS  ${name}`); } catch (e) { results.push([name, `FAIL: ${e.message}`]); console.log(`FAIL  ${name}\n      ${e.message}`); } };
const ok = (c, m) => { if (!c) throw new Error(m ?? 'assertion failed'); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const startBench = async (extra = {}) => {
  const port = await freePort();
  const bench = spawn(process.execPath, ['docs/ecommerce/local-bench.mjs'], { env: { ...process.env, BENCH_PORT: String(port), BENCH_ROLE: 'OWNER', ...extra }, stdio: ['ignore', 'pipe', 'inherit'] });
  await new Promise((res, rej) => { bench.stdout.on('data', (d) => { if (String(d).includes('E-commerce bench')) res(); }); bench.once('exit', () => rej(new Error('bench exited'))); setTimeout(() => rej(new Error('bench did not start')), 30000); });
  return { bench, ORIGIN: `http://127.0.0.1:${port}` };
};
let { bench, ORIGIN } = await startBench();
const browser = await new Browser(exe).launch(); let tab;
const SHOTS = process.env.NORDLA_E2E_SHOTS || null;
const shot = async (t, name) => { if (!SHOTS) return; const { mkdirSync, writeFileSync } = await import('node:fs'); mkdirSync(SHOTS, { recursive: true }); await sleep(300); const r = await t.b.send('Page.captureScreenshot', { format: 'png' }, t.sessionId); writeFileSync(`${SHOTS}/${name}.png`, Buffer.from(r.data, 'base64')); };
const KEYS = { ArrowDown: 40, Enter: 13, Escape: 27 };
const press = async (t, key) => { const vk = KEYS[key]; const base = { key, code: key, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk }; await t.b.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', ...base, ...(key === 'Enter' ? { text: '\r' } : {}) }, t.sessionId); await t.b.send('Input.dispatchKeyEvent', { type: 'keyUp', ...base }, t.sessionId); await sleep(150); };
const typeText = async (t, text) => { await t.b.send('Input.insertText', { text }, t.sessionId); await sleep(200); };
const clickEl = async (t, sel) => {
  const r = await t.eval(`(() => { const e = [...document.querySelectorAll(${JSON.stringify(sel)})].find((x) => { const b = x.getBoundingClientRect(); return b.width > 0 && b.height > 0; }); if (!e) return null; e.scrollIntoView({ block: 'center' }); const b = e.getBoundingClientRect(); return { x: b.x + b.width / 2, y: b.y + b.height / 2 }; })()`);
  ok(r, `not found: ${sel}`);
  for (const type of ['mouseMoved', 'mousePressed', 'mouseReleased']) await t.b.send('Input.dispatchMouseEvent', { type, x: r.x, y: r.y, button: 'left', clickCount: 1, buttons: type === 'mousePressed' ? 1 : 0 }, t.sessionId);
  await sleep(250);
};
const homeReady = async (t) => { await homeReadyRaw(t); await sleep(1500); }; // the home redraws when its late sources answer: wait until it is quiet
const homeReadyRaw = (t) => t.waitFor("document.readyState === 'complete' && !!document.querySelector('#nx-hq') && !!document.querySelector('.nx-home-side [data-act=\"nx-open-ecommerce\"], .nx-home-side a[href*=\"ecommerce\"]')", 30000).catch(async (e) => { throw new Error(e.message.slice(0, 60) + " :: " + await t.eval("JSON.stringify({ url: location.href, note: document.querySelector('.nx-h-note')?.textContent, hq: !!document.querySelector('#nx-hq'), eco: !!document.querySelector('.nx-home-side [data-act=nx-open-ecommerce]'), nav: [...document.querySelectorAll('.nx-home-side .nx-h-nav')].map((n) => n.textContent.trim()), body: document.body.innerText.slice(0, 160) })")); });
const frameText = (t) => t.eval("(() => { const f = document.querySelector('.nx-module-frame'); try { return f.contentDocument.body.innerText; } catch (e) { return 'ERR ' + e.message; } })()");
const noScriptError = (t) => t.eval('window.__errs ?? []');
const ERR = `window.__errs = []; window.addEventListener('error', (e) => window.__errs.push(String(e.message))); window.addEventListener('unhandledrejection', (e) => window.__errs.push(String(e.reason)));`;
try {
  for (const [label, w, h] of [['computer', 1280, 800], ['phone', 390, 844]]) {
    tab = await browser.tab('about:blank', { width: w, height: h }); await tab.b.send('Page.addScriptToEvaluateOnNewDocument', { source: ERR }, tab.sessionId);
    if (w > 600) await tab.b.send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: false }, tab.sessionId);
    const entry = '.nx-home-side [data-act="nx-open-ecommerce"], .nx-home-side a[href*="ecommerce"]';
    await check(`${label} 1. open E-commerce from the Core menu: the page opens in the Core frame and shows the shop's products`, async () => {
      await tab.goto(`${ORIGIN}/`); await homeReady(tab);
      if (w < 900) { await clickEl(tab, '.nx-h-burger'); await sleep(300); }
      await clickEl(tab, entry);
      await tab.waitFor("!!document.querySelector('.nx-module-frame')", 20000);
      await tab.waitFor("(() => { const f = document.querySelector('.nx-module-frame'); try { return f.contentDocument.body.innerText.length > 400 && !/Chargement/.test(f.contentDocument.body.innerText.slice(0, 200)); } catch (e) { return false; } })()", 30000);
      const t = await frameText(tab); await shot(tab, `${label}-1-ecommerce`);
      ok(/Coque|coque|Gourde|Boîte|Produit/i.test(t), 'no product shown: ' + t.slice(0, 300));
      ok(!/indisponible|non activé/i.test(t.slice(0, 300)), 'the page says it is unavailable: ' + t.slice(0, 200));
    });
    await check(`${label} 2. search: the field finds E-commerce and opens it (keyboard)`, async () => {
      await tab.goto(`${ORIGIN}/`); await homeReady(tab);
      if (w < 900) { await clickEl(tab, '[data-hb="search-toggle"]'); }
      await tab.eval("document.querySelector('#nx-hq').focus()"); await typeText(tab, 'e-comm');
      const opts = await tab.eval("[...document.querySelectorAll('#nx-hq-list [role=option]')].map((o) => o.textContent)"); ok(opts.some((o) => /E-commerce/.test(o)), JSON.stringify(opts));
      await shot(tab, `${label}-2-search`);
      await press(tab, 'ArrowDown'); await press(tab, 'Enter'); await tab.waitFor("!!document.querySelector('.nx-module-frame')", 20000);
    });
    await check(`${label} 3. language: FR -> NL -> EN -> FR translates the Core and keeps the E-commerce entry`, async () => {
      await tab.goto(`${ORIGIN}/`); await homeReady(tab);
      const sw = (l) => (w < 900 ? `.nx-h-top [data-nx-lang="${l}"], [data-nx-lang="${l}"]` : `[data-nx-lang="${l}"]`);
      const visible = (sel) => tab.eval(`[...document.querySelectorAll(${JSON.stringify(sel)})].some((e) => e.getBoundingClientRect().width > 0)`);
      const has = async (sel) => (await tab.eval(`document.querySelectorAll(${JSON.stringify(sel)}).length`)) > 0;
      ok(await has('[data-nx-lang="nl"]'), 'the FR/NL/EN selector is there');
      await clickEl(tab, '[data-nx-lang="nl"]'); await tab.waitFor("/Dashboard/.test(document.body.innerText)", 8000).catch(() => {});
      let txt = await tab.eval('document.body.innerText'); ok(/Dashboard/.test(txt) && !/Tableau de bord/.test(txt), 'NL: ' + txt.slice(0, 200));
      ok(await tab.eval("!!document.querySelector('.nx-home-side [data-act=\"nx-open-ecommerce\"], .nx-home-side a[href*=\"ecommerce\"]')"), 'E-commerce entry kept in NL');
      await shot(tab, `${label}-3-nl`);
      await clickEl(tab, '[data-nx-lang="en"]'); await tab.waitFor("/Search/i.test(document.querySelector('#nx-hq').placeholder)", 8000).catch(() => {});
      txt = await tab.eval('document.body.innerText'); ok(/Dashboard/.test(txt) && /Search/i.test(await tab.eval("document.querySelector('#nx-hq').placeholder")), 'EN placeholder');
      await clickEl(tab, '[data-nx-lang="fr"]'); await tab.waitFor("/Tableau de bord/.test(document.body.innerText)", 8000).catch(() => {});
      txt = await tab.eval('document.body.innerText'); ok(/Tableau de bord/.test(txt), 'back to FR');
      await tab.eval("localStorage.removeItem('nordla_lang')");
    });
    await check(`${label} 4. account menu: opens, shows the role, Paramètres is reachable, Escape closes`, async () => {
      await tab.goto(`${ORIGIN}/`); await homeReady(tab);
      await clickEl(tab, w < 900 ? '.nx-h-top [data-hb="account"]' : '.nx-h-bar [data-hb="account"]');
      await tab.waitFor("!!document.querySelector('[data-hb-pop=account]')", 8000);
      const t = await tab.eval("document.querySelector('[data-hb-pop=account]').innerText"); ok(/Propriétaire/.test(t) && /Paramètres/.test(t) && /Se déconnecter/.test(t), t);
      await shot(tab, `${label}-4-account`);
      await press(tab, 'Escape'); ok(await tab.eval("!document.querySelector('[data-hb-pop]')"), 'closed');
    });
    await check(`${label} 5. no script error on the page`, async () => { const e = await noScriptError(tab); ok(e.length === 0, JSON.stringify(e)); });
    await tab.close();
  }
  // ---- the two independence cases, in the browser, on the same version
  bench.kill();
  for (const [label, extra, expectAgent] of [['Croissance right OFF', { BENCH_ENTITLEMENTS: 'sourcing,ecommerce' }, /non raccordé|indisponible/i], ['Growth service STOPPED', { BENCH_GROWTH: 'down' }, /indisponible|ne répond pas/i]]) {
    ({ bench, ORIGIN } = await startBench(extra));
    tab = await browser.tab('about:blank', { width: 1280, height: 800 }); await tab.b.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false }, tab.sessionId);
    await check(`${label}: E-commerce opens from the menu and shows the catalogue and the sales; the Growth functions say they are unavailable`, async () => {
      await tab.goto(`${ORIGIN}/`); await homeReady(tab);
      await clickEl(tab, '.nx-home-side [data-act="nx-open-ecommerce"], .nx-home-side a[href*="ecommerce"]');
      await tab.waitFor("(() => { const f = document.querySelector('.nx-module-frame'); try { return f.contentDocument.body.innerText.length > 400; } catch (e) { return false; } })()", 30000);
      const t = await frameText(tab); ok(/Ventes en ligne|Commandes en ligne/.test(t), 'sales not shown: ' + t.slice(0, 200)); ok(/Coque|coque|Gourde|Boîte|Produit/i.test(t) || /Catalogue/.test(t), 'catalogue tab missing');
      await tab.eval("(() => { const f = document.querySelector('.nx-module-frame'); [...f.contentDocument.querySelectorAll('button')].find((b) => /Agent/.test(b.textContent))?.click(); })()");
      await tab.waitFor("(() => { const f = document.querySelector('.nx-module-frame'); try { return /Agent indisponible|ne répond pas|non raccordé/i.test(f.contentDocument.body.innerText); } catch (e) { return false; } })()", 20000);
      await shot(tab, `independence-${label.replace(/ /g, '-')}`);
      ok(!/Données E-commerce indisponibles/.test(await frameText(tab)), 'the page itself is unavailable');
    });
    await tab.close(); bench.kill();
  }
} finally { await browser.close(); bench.kill(); }
const failed = results.filter(([, r]) => r !== 'PASS'); console.log(`\n${results.length - failed.length}/${results.length} passed${failed.length ? `; FAILED: ${failed.map(([n]) => n.slice(0, 40)).join(' | ')}` : ''}`);
process.exitCode = failed.length ? 1 : 0;
