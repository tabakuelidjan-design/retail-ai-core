'use strict';
// Nordla AI i18n runtime. Language priority: FR (default/primary) -> NL -> EN.
// Plain global script (same convention as the rest of this UI) so language dictionaries can be
// added/edited without touching any component. Components must never hardcode display copy -
// they call NORDLA_I18N.t(key, ...args) and every string lives in lang-fr.js/lang-nl.js/lang-en.js.
window.NORDLA_I18N = (function () {
  const STORAGE_KEY = 'nordla_lang';
  const SUPPORTED = ['fr', 'nl', 'en'];
  const DEFAULT_LANG = 'fr';
  let current = DEFAULT_LANG;
  try { const saved = localStorage.getItem(STORAGE_KEY); if (SUPPORTED.includes(saved)) current = saved; } catch (e) { /* private mode / blocked storage: fall back to default */ }

  function dict(lang) { return (window.NORDLA_DICTS && window.NORDLA_DICTS[lang]) || null; }

  /** t(key, ...args): looks up `key` in the active language, falling back to FR then EN, then the
   * key itself (visibly, so a missing translation is obvious during development, never a blank). */
  function t(key, ...args) {
    const raw = dict(current)?.[key] ?? dict('fr')?.[key] ?? dict('en')?.[key] ?? key;
    return args.length ? raw.replace(/\{(\d+)\}/g, (_, i) => (args[i] != null ? args[i] : '')) : raw;
  }
  function getLang() { return current; }
  function setLang(lang) {
    if (!SUPPORTED.includes(lang)) return;
    current = lang;
    try { localStorage.setItem(STORAGE_KEY, lang); } catch (e) { /* non-fatal */ }
  }
  // The language is chosen ONCE, in the Nordla Core (its FR/NL/EN selector); modules have no selector of their own. They follow it:
  // at load (the key above), when the Core changes it while this page is open - `storage` event (Core and module are different
  // documents of the same origin) or `nordla:language` (same document) - and when the page comes back from the back/forward cache.
  const listeners = [];
  function onChange(fn) { if (typeof fn === 'function') listeners.push(fn); }
  function follow(lang) {
    if (!SUPPORTED.includes(lang) || lang === current) return;
    current = lang;
    listeners.forEach(function (fn) { try { fn(lang); } catch (e) { /* one listener failing must not stop the others */ } });
  }
  if (typeof window !== 'undefined' && window.addEventListener) {
    window.addEventListener('storage', function (e) { if (e.key === STORAGE_KEY) follow(e.newValue); });
    window.addEventListener('nordla:language', function (e) { follow(e && e.detail && e.detail.lang); });
    window.addEventListener('pageshow', function () { try { follow(localStorage.getItem(STORAGE_KEY)); } catch (e) { /* storage blocked */ } });
  }
  return { t, getLang, setLang, onChange, SUPPORTED, DEFAULT_LANG };
})();
