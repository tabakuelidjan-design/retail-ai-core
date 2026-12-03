// Core language: the ONE place where the person chooses FR / NL / EN for every Nordla module.
// It reuses what already exists, it adds no second preference:
//   - the person's saved language of Paramètres > Préférences (PUT /api/preferences, read with GET /api/preferences/effective);
//   - the browser key `nordla_lang`, already read by Analyses and Développement des ventes (NORDLA_I18N) and now by Finance.
// Modules open on the Core origin (same-origin frames, the /analyses/ /growth/ /finance/ gateway), so they all read the same key;
// a change made here reaches an already-open module through the `storage` event (frames) and the `nordla:language` event (same document).
// Pure builders + one idempotent init: nothing runs at import time, so the screens that import this stay testable in Node.
export const LANG_KEY = 'nordla_lang';
export const LANGS = Object.freeze(['fr', 'nl', 'en']);
export const LANG_NAMES = Object.freeze({ fr: 'Français', nl: 'Nederlands', en: 'English' });
export const LANG_EVENT = 'nordla:language';

export function currentLanguage() {
  try { const v = globalThis.localStorage?.getItem(LANG_KEY); if (LANGS.includes(v)) return v; } catch { /* blocked storage: French stays the default */ }
  return 'fr';
}

/** The single FR / NL / EN selector of the Core (desktop bar + phone header both use it). */
// Inside a module frame of the Core (same page shown framed) the selector is not drawn: the Core page around it already has THE selector.
const framed = () => { try { return globalThis.self !== globalThis.top; } catch { return true; } };
export function langSwitchHtml(cls = '') {
  if (framed()) return '';
  const cur = currentLanguage();
  return `<div class="nx-langswitch${cls ? ` ${cls}` : ''}" role="group" aria-label="Langue de Nordla" data-nx-langswitch>${LANGS.map((l) =>
    `<button type="button" data-nx-lang="${l}" title="${LANG_NAMES[l]}" aria-pressed="${l === cur ? 'true' : 'false'}"${l === cur ? ' class="on"' : ''}>${l.toUpperCase()}</button>`).join('')}</div>`;
}

function paintSwitches(lang) {
  for (const b of globalThis.document?.querySelectorAll?.('[data-nx-lang]') ?? []) {
    const on = b.getAttribute('data-nx-lang') === lang; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on ? 'true' : 'false');
  }
}

/** Applies a language in this browser (key + event for the modules already open + selector state). Returns false for an unknown code. */
export function applyLanguage(lang) {
  if (!LANGS.includes(lang)) return false;
  try { globalThis.localStorage?.setItem(LANG_KEY, lang); } catch { /* the event below still reaches the modules of this page */ }
  paintSwitches(lang);
  try { globalThis.dispatchEvent?.(new CustomEvent(LANG_EVENT, { detail: { lang } })); } catch { /* optional */ }
  return true;
}

/** `request(path, opts)` = the app's api() (hosted: session cookie + CSRF). `hosted` = the server answered mode "session". */
export function initCoreLanguage({ request, hosted, preferencesOn = () => true }) {
  if (globalThis.__nordlaCoreLanguage) return; globalThis.__nordlaCoreLanguage = true;
  globalThis.document?.addEventListener('click', (ev) => {
    const b = ev.target?.closest?.('[data-nx-lang]'); if (!b) return;
    const lang = b.getAttribute('data-nx-lang'); if (!applyLanguage(lang)) return;
    // saved for the person (Préférences). A server without that module, or offline, only keeps the browser choice: nothing else depends on it.
    if (hosted?.() && preferencesOn()) Promise.resolve().then(() => request('/api/preferences', { method: 'PUT', body: JSON.stringify({ language: lang }) })).catch(() => {});
  });
  // another tab / frame changed it: the selector follows
  globalThis.addEventListener?.('storage', (e) => { if (e.key === LANG_KEY && LANGS.includes(e.newValue)) paintSwitches(e.newValue); });
}

/** The person's saved language wins on a new browser: adopt it once, without writing it back. Called only where the server says Préférences exists (no request to a missing route). */
export function adoptSavedLanguage(request) {
  return Promise.resolve().then(() => request('/api/preferences/effective')).then((r) => { if (r?.languageSaved && LANGS.includes(r.language) && r.language !== currentLanguage()) applyLanguage(r.language); }).catch(() => {});
}
