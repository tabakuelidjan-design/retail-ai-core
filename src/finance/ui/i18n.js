'use strict';
// Finance dashboard i18n layer. French is the default (first market: Wallonia / Belgium), Dutch and English are available.
// The UI language is separate from the language of the documents (invoice / quote language is a per-document setting).
//
//   tt('Due in {0} days', n)   parameterised message: the English text is the message id, {0} {1} are positional parameters
//   tr(text)                   translate a whole piece of text (used at the DOM boundary, so components keep plain message ids)
//
// Dictionaries live in lang-fr.js and lang-nl.js (window.FINANCE_LANG.fr / .nl = { messages, patterns }). A missing entry falls back to the
// English text and is recorded in I18N.missing so that a review (and the tests) can list what is still untranslated.

(function () {
  const LANGS = ['fr', 'nl', 'en'];
  const TAGS = { fr: 'fr-BE', nl: 'nl-BE', en: 'en-GB' };
  const dict = () => (window.FINANCE_LANG || {});
  let lang = 'fr';
  try { const s = window.localStorage.getItem('nordla_lang'); if (LANGS.includes(s)) lang = s; } catch (e) { /* storage may be blocked: French stays the default */ }
  const missing = new Set();

  const fmt = (s, args) => s.replace(/\{(\d+)\}/g, (m, i) => (args[i] === undefined || args[i] === null ? '' : String(args[i])));
  const looksTranslatable = (s) => /[A-Za-z]{3,}/.test(s) && /^[A-Z(+\-"]/.test(s) && !/^[A-Z0-9 _-]+$/.test(s);
  const knownTranslations = {};
  const isTranslation = (core) => { const d = dict()[lang]; if (!d) return false; if (!knownTranslations[lang]) knownTranslations[lang] = new Set(Object.values(d.messages)); return knownTranslations[lang].has(core); };

  function lookup(key) {
    if (lang === 'en') return key;
    const d = dict()[lang];
    const v = d && d.messages ? d.messages[key] : undefined;
    if (v !== undefined) return v;
    return undefined;
  }
  /** Parameterised message. */
  function tt(key, ...args) {
    const v = lookup(key);
    if (v === undefined && lang !== 'en') missing.add(key);
    return fmt(v === undefined ? key : v, args);
  }
  /** Translate a text: exact message, then patterns (server messages with numbers), then sentence by sentence. Unknown text is returned unchanged. */
  function tr(text) {
    if (typeof text !== 'string' || lang === 'en') return text;
    const m = /^(\s*)([\s\S]*?)(\s*)$/.exec(text);
    const core = m[2];
    if (!core || !/[A-Za-z]/.test(core)) return text;
    const exact = lookup(core);
    if (exact !== undefined) return m[1] + exact + m[3];
    const d = dict()[lang];
    if (d && d.patterns) for (const [re, out] of d.patterns) { const r = re.exec(core); if (r) return m[1] + fmt(out, r.slice(1)) + m[3]; }
    const sentences = core.split(/(?<=[.!?])\s+/);
    if (sentences.length > 1) {
      let hit = false;
      const parts = sentences.map((s) => { const e = lookup(s); if (e !== undefined) { hit = true; return e; } if (d && d.patterns) for (const [re, out] of d.patterns) { const r = re.exec(s); if (r) { hit = true; return fmt(out, r.slice(1)); } } return s; });
      if (hit) return m[1] + parts.join(' ') + m[3];
    }
    if (looksTranslatable(core) && !isTranslation(core)) missing.add(core);
    return text;
  }
  function setLang(l) { if (!LANGS.includes(l)) return; lang = l; try { window.localStorage.setItem('nordla_lang', l); } catch (e) { /* ignore */ } document.documentElement.setAttribute('lang', l); }
  document.documentElement.setAttribute('lang', lang);
  // The UI language is chosen ONCE, in the Nordla Core (key `nordla_lang`, the same one as Analyses and Développement des ventes); Finance has no selector.
  // It follows the Core: at load (above), through the `storage` event (Core and Finance frame = two documents of one origin), through `nordla:language`
  // (Finance mounted in the Core page = one document) and when the page returns from the back/forward cache.
  const listeners = [];
  function onChange(fn) { if (typeof fn === 'function') listeners.push(fn); }
  function follow(l) {
    if (!LANGS.includes(l) || l === lang) return;
    lang = l; document.documentElement.setAttribute('lang', l);
    listeners.forEach(function (fn) { try { fn(l); } catch (e) { /* one listener failing must not stop the others */ } });
  }
  if (window.addEventListener) {
    window.addEventListener('storage', function (e) { if (e.key === 'nordla_lang') follow(e.newValue); });
    window.addEventListener('nordla:language', function (e) { follow(e && e.detail && e.detail.lang); });
    window.addEventListener('pageshow', function () { try { follow(window.localStorage.getItem('nordla_lang')); } catch (e) { /* storage blocked */ } });
  }
  window.I18N = { LANGS, tt, tr, setLang, onChange, getLang: () => lang, tag: () => TAGS[lang], missing, reset: () => missing.clear() };
  window.tt = tt; window.tr = tr;
})();
