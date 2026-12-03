// One language choice, made in the Nordla Core, followed by every module; Analyses has no "Demander à Nordla" button.
// The real runtimes (Analyses/Croissance i18n.js, Finance i18n.js, the Core's core-language.js) run here in a vm with a tiny window.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { nordlaHomeHtml } from '../src/sourcing/ui/screens/nordla-home.js';
import { langSwitchHtml, applyLanguage, initCoreLanguage, adoptSavedLanguage, LANG_KEY, LANGS } from '../src/sourcing/ui/core-language.js';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const code = (p) => read(p).split('\n').filter((l) => !l.trim().startsWith('//')).join('\n');

/** A window that behaves like the browser for what the runtimes use: events, a storage, a document with documentElement.setAttribute. */
function fakeWindow(saved = null) {
  const win = new EventTarget(); const store = new Map(saved ? [[LANG_KEY, saved]] : []);
  win.localStorage = { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) };
  win.document = { documentElement: { attrs: {}, setAttribute(k, v) { this.attrs[k] = v; } } };
  win.CustomEvent = CustomEvent;
  win.dispatchEvent = EventTarget.prototype.dispatchEvent.bind(win);
  win.store = store;
  return win;
}
const storageEvent = (key, newValue) => Object.assign(new Event('storage'), { key, newValue });
const loadI18n = (win, file) => new vm.Script(`(function (window, localStorage, document) { ${read(file)} })`).runInThisContext()(win, win.localStorage, win.document);

// ---------------------------------------------------------------- 1. Analyses: no "Demander à Nordla" button
test('Analyses has no "Demander à Nordla" button, no reserved space, and no ask panel is opened from the page', () => {
  const app = code('src/analytics-premium/ui/app.js'); const css = read('src/analytics-premium/ui/style.css');
  assert.doesNotMatch(app, /askButton\s*\(/, 'no hero button (Brief, Ce qui a changé)');
  assert.doesNotMatch(app, /module-ask|nordlaAskOpen/, 'no button in the module bar (computer and phone)');
  assert.doesNotMatch(css, /module-ask/, 'the space reserved for it is gone');
  assert.doesNotMatch(code('src/analytics-premium/ui/customers.js') + code('src/analytics-premium/ui/products.js') + code('src/analytics-premium/ui/explorer.js'), /askButton\s*\(/);
});

test('questions go through Parle à Nordla: it is still in the Core menu', () => {
  const rail = read('src/shared/nordla-core-rail.js');
  assert.match(rail, /key: 'parle', label: 'Parle à Nordla'/);
  assert.match(nordlaHomeHtml({ modules: [], online: true }), /Parle à Nordla/);
});

// ---------------------------------------------------------------- 2. no selector inside the modules
test('no FR/NL/EN selector remains in any module (Analyses, Croissance, Finance and its embedded bundle)', () => {
  for (const f of ['src/analytics-premium/ui/app.js', 'src/growth/ui/app.js', 'src/finance/ui/app.js', 'src/finance-embed/finance-embed.js']) {
    const src = code(f);
    assert.doesNotMatch(src, /langSwitch\s*\(/, `${f}: no langSwitch()`);
    assert.doesNotMatch(src, /class:\s*'langswitch'/, `${f}: no selector markup`);
  }
  assert.doesNotMatch(read('src/finance-embed/finance-embed.js'), /finance\.lang/, 'Finance has no preference of its own any more');
  assert.doesNotMatch(read('src/finance/ui/i18n.js'), /finance\.lang/);
});

// ---------------------------------------------------------------- 3. the Core has the one selector
test('the Core dashboard carries the single FR / NL / EN selector (computer bar + phone header, same component)', () => {
  const html = nordlaHomeHtml({ modules: [], online: true });
  assert.equal((html.match(/data-nx-langswitch/g) ?? []).length, 2, 'one in the computer bar, one in the phone header (only one is visible at a time)');
  for (const l of LANGS) assert.match(langSwitchHtml(), new RegExp(`data-nx-lang="${l}"`));
  assert.match(langSwitchHtml(), /aria-pressed="true"/);
});

// ---------------------------------------------------------------- 4. a change in the Core is visible in the modules
test('Analyses / Croissance follow the Core: at load, on a Core change (frame and same document), and from the back/forward cache', () => {
  const win = fakeWindow('nl'); loadI18n(win, 'src/analytics-premium/ui/i18n.js');
  const i18n = win.NORDLA_I18N; assert.equal(i18n.getLang(), 'nl', 'reload / navigation: the saved Core choice is read at load');
  const seen = []; i18n.onChange((l) => seen.push(l));
  win.localStorage.setItem(LANG_KEY, 'en'); win.dispatchEvent(storageEvent(LANG_KEY, 'en')); // Core in another document (the module is in a frame)
  assert.equal(i18n.getLang(), 'en');
  win.dispatchEvent(new CustomEvent('nordla:language', { detail: { lang: 'fr' } })); // same document
  assert.equal(i18n.getLang(), 'fr');
  win.dispatchEvent(storageEvent('another_key', 'nl')); win.dispatchEvent(storageEvent(LANG_KEY, 'xx'));
  assert.equal(i18n.getLang(), 'fr', 'an unrelated key or an unknown code changes nothing');
  win.localStorage.setItem(LANG_KEY, 'nl'); win.dispatchEvent(new Event('pageshow'));
  assert.equal(i18n.getLang(), 'nl', 'back/forward cache');
  assert.deepEqual(seen, ['en', 'fr', 'nl']);
});

test('Finance follows the same key and the same events (one preference, not a second one)', () => {
  const win = fakeWindow('en'); loadI18n(win, 'src/finance/ui/i18n.js');
  assert.equal(win.I18N.getLang(), 'en');
  const seen = []; win.I18N.onChange((l) => seen.push(l));
  win.dispatchEvent(new CustomEvent('nordla:language', { detail: { lang: 'nl' } }));
  assert.equal(win.I18N.getLang(), 'nl'); assert.equal(win.document.documentElement.attrs.lang, 'nl');
  win.localStorage.setItem(LANG_KEY, 'fr'); win.dispatchEvent(storageEvent(LANG_KEY, 'fr'));
  assert.deepEqual(seen, ['nl', 'fr']);
  assert.equal(win.store.has('finance.lang'), false, 'nothing is written under a Finance-only key');
});

test('Core -> modules end to end: choosing a language in the Core changes what an open module shows, on the same key', () => {
  const win = fakeWindow(); loadI18n(win, 'src/analytics-premium/ui/i18n.js'); loadI18n(win, 'src/finance/ui/i18n.js');
  const prev = Object.fromEntries(['localStorage', 'dispatchEvent', 'CustomEvent', 'document', 'addEventListener'].map((k) => [k, globalThis[k]]));
  // core-language.js talks to globalThis (browser window): point it at the fake one for this test
  Object.defineProperty(globalThis, 'localStorage', { value: win.localStorage, configurable: true });
  Object.defineProperty(globalThis, 'dispatchEvent', { value: win.dispatchEvent, configurable: true, writable: true });
  try {
    assert.equal(applyLanguage('xx'), false);
    assert.equal(applyLanguage('nl'), true);
    assert.equal(win.store.get(LANG_KEY), 'nl');
    assert.equal(win.NORDLA_I18N.getLang(), 'nl'); assert.equal(win.I18N.getLang(), 'nl');
  } finally { for (const [k, v] of Object.entries(prev)) { if (v === undefined) delete globalThis[k]; else Object.defineProperty(globalThis, k, { value: v, configurable: true, writable: true }); } }
});

// ---------------------------------------------------------------- 5. persistence = the existing Préférences language
test('the choice is saved with the existing Préférences endpoint only where the server has it (hosted session)', async () => {
  const calls = []; const win = fakeWindow(); let clickHandler = null;
  const doc = { addEventListener: (t, f) => { if (t === 'click') clickHandler = f; }, querySelectorAll: () => [] };
  const keep = { document: globalThis.document, localStorage: globalThis.localStorage, __nordlaCoreLanguage: globalThis.__nordlaCoreLanguage };
  Object.defineProperty(globalThis, 'document', { value: doc, configurable: true, writable: true });
  Object.defineProperty(globalThis, 'localStorage', { value: win.localStorage, configurable: true, writable: true });
  delete globalThis.__nordlaCoreLanguage;
  try {
    const request = async (path, opts = {}) => { calls.push([opts.method ?? 'GET', path, opts.body]); return path.endsWith('/effective') ? { language: 'en', languageSaved: true } : {}; };
    let hasPreferences = false;
    initCoreLanguage({ request, hosted: () => true, preferencesOn: () => hasPreferences });
    await new Promise((r) => setTimeout(r, 10));
    assert.equal(calls.length, 0, 'no request to Préférences before the server says it exists (no 404 on a host without it)');
    hasPreferences = true; await adoptSavedLanguage(request);
    assert.deepEqual(calls[0].slice(0, 2), ['GET', '/api/preferences/effective']);
    assert.equal(win.store.get(LANG_KEY), 'en', 'adopted from the saved preference, without writing it back');
    assert.equal(calls.length, 1);
    clickHandler({ target: { closest: () => ({ getAttribute: () => 'nl' }) } });
    await new Promise((r) => setTimeout(r, 10));
    assert.deepEqual(calls[1], ['PUT', '/api/preferences', JSON.stringify({ language: 'nl' })]);
    assert.equal(win.store.get(LANG_KEY), 'nl');
  } finally { for (const [k, v] of Object.entries(keep)) { if (v === undefined) delete globalThis[k]; else Object.defineProperty(globalThis, k, { value: v, configurable: true, writable: true }); } }
});

// ---------------------------------------------------------------- 6. the Core itself is translated (dashboard, menu, Parle à Nordla chrome)
import { translateCore } from '../src/sourcing/ui/core-i18n.js';
import { renderAsk } from '../src/sourcing/ui/nordla-ask.js';

const textsOf = (html) => {
  const out = new Set();
  for (const m of html.matchAll(/>([^<>]+)</g)) out.add(m[1].replace(/&amp;/g, '&').trim());
  for (const m of html.matchAll(/(?:aria-label|title|placeholder|alt)="([^"]+)"/g)) out.add(m[1]);
  return [...out].filter((t) => /[A-Za-zÀ-ÿ]{3}/.test(t));
};
const BAR_OWN = new Set(['Rechercher dans Nordla', 'Ouvrir la recherche', 'Nouveautés', 'Compte']);
const SAME = { nl: new Set(['Analyses', 'Orchestration']), en: new Set(['Orchestration', 'Total']) };
const NAMES = new Set(['Nordla Core', 'Nordla', 'Sourcing', 'Marketing', 'Branding', 'Shopify', 'Instagram', 'TikTok', 'Google Business Profile', 'Analytics', 'Finance']); // brands / same in every language

test('Core dashboard: every French text of the home is translated into NL and EN (nothing left in French by accident)', () => {
  const mods = [{ key: 'finance', label: 'Finance', state: 'LECTURE SEULE', detail: 'x', dashboard: true }, { key: 'analytics', label: 'Analytics', state: 'DISPONIBLE', detail: 'y', analytics_inframe: true }];
  const pages = [nordlaHomeHtml({ modules: mods, online: true, role: 'OWNER' }), nordlaHomeHtml({ modules: null, online: false }), nordlaHomeHtml({ demo: true, modules: mods, online: true }), nordlaHomeHtml({ modules: mods, online: true, linkConnections: true }), nordlaHomeHtml({ modules: mods, online: true, decisions: 'x', connections: 'UNAVAILABLE' }), nordlaHomeHtml({ modules: mods, online: true, decisions: null })];
  const texts = new Set(pages.flatMap(textsOf));
  assert.ok(texts.size > 40, 'the inventory is not empty');
  const left = { nl: [], en: [] };
  for (const t of texts) {
    if (BAR_OWN.has(t)) continue; // the top bar (home-bar.js) writes its own words in the chosen language: see the next test
    if (NAMES.has(t) || /^(FR|NL|EN|JD)$/.test(t) || t === 'Français' || t === 'Nederlands' || t === 'English') continue;
    for (const l of ['nl', 'en']) if (translateCore(t, l) === t && !SAME[l].has(t)) left[l].push(t); // SAME: words that are written the same in that language
  }
  assert.deepEqual(left, { nl: [], en: [] }, 'texts with no NL/EN translation');
});

test('Core translation: exact match only, French untouched, unknown text stays as it is, patterns keep their parts', () => {
  assert.equal(translateCore('Tableau de bord', 'fr'), 'Tableau de bord');
  assert.equal(translateCore('Tableau de bord', 'nl'), 'Dashboard'); assert.equal(translateCore('Parle à Nordla', 'nl'), 'Praat met Nordla'); assert.equal(translateCore('Parle à Nordla', 'en'), 'Talk to Nordla');
  assert.equal(translateCore('  Commandes ', 'en'), '  Orders ', 'whitespace around the sentence is kept');
  assert.equal(translateCore('Prendre une note', 'nl'), 'Prendre une note', 'a text with no entry is never guessed');
  assert.equal(translateCore('Rôle : OWNER', 'en'), 'Role: OWNER');
  assert.equal(translateCore('Rôle : OWNER', 'nl'), 'Rol: OWNER');
  assert.equal(translateCore('Ventes', 'xx'), 'Ventes');
});

test('Parle à Nordla screen: its fixed texts are translated too', () => {
  const html = renderAsk({ turns: [], online: true });
  for (const t of textsOf(html).filter((x) => ['Parle à Nordla', 'Lecture seule', 'Demander', 'Posez votre question'].includes(x))) assert.notEqual(translateCore(t, 'nl'), t, t);
});

test('the Core menu shared by the modules (rail) follows the language, and the Finance login screens are translated', () => {
  const rail = read('src/shared/nordla-core-rail.js');
  for (const label of ['Tableau de bord', 'Parle à Nordla', 'Stock & Achats', 'Développement des ventes', 'Création', 'Paramètres', 'Menu principal']) assert.ok(rail.includes(`'${label}': ['`), label);
  assert.match(rail, /nordla_lang/); assert.match(rail, /'nordla:language'/);
  const login = read('src/finance/ui/app.js');
  for (const s of ["tt('Access token')", "tt('Enter the access token stored in your .env file (FINANCE_DASHBOARD_TOKEN).')", "tt('Log in')", "tt('Open Finance from Nordla Core. This dashboard does not accept a direct access token.')", "tt('Back to Nordla')"]) assert.ok(login.includes(s), s);
  for (const f of ['src/finance/ui/lang-fr.js', 'src/finance/ui/lang-nl.js']) for (const k of ['Access token', 'Log in', 'Back to Nordla']) assert.ok(read(f).includes(`'${k}':`), `${f}: ${k}`);
});

test('the top bar (search, bell, account) writes its own words in NL and EN: no French left when the language is not French', () => {
  for (const lang of ['nl', 'en']) {
    const html = nordlaHomeHtml({ modules: [], online: true, lang });
    for (const fr of BAR_OWN) assert.ok(!textsOf(html).includes(fr), `${lang}: ${fr}`);
  }
});
