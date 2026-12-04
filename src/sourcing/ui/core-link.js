// Core module routes are handled after the home screen is ready. The parameter is removed first, so a reload does not repeat the action.
// Kept out of app.js (its size is guarded by test/sourcing-v1-ui-modules.test.js).

/** The Core frame (menu + top bar) that a module view is drawn inside. */
const coreFrameDrawn = () => !!(document.querySelector('.nx-home-side') && document.querySelector('.nx-h-top'));

/**
 * Runs `then` once the Core frame is drawn. A deep link (/settings/security -> /?ouvrir=settings&path=...) reaches the module opener while the
 * home is still being drawn; without this wait the opener finds no frame and shows "Le cadre Core n’est pas disponible".
 * After `timeoutMs` it runs anyway, so the person sees the module's own message instead of nothing.
 */
export function whenCoreFrameDrawn(then, timeoutMs = 20000) {
  if (coreFrameDrawn()) return then();
  let done = false; let timer = null;
  const go = () => { if (done) return; done = true; watch.disconnect(); clearTimeout(timer); then(); };
  const watch = new MutationObserver(() => { if (coreFrameDrawn()) go(); });
  watch.observe(document.body, { childList: true, subtree: true });
  timer = setTimeout(go, timeoutMs);
}

/**
 * True once the home has the module list (or knows it cannot get it): modules-panel.js sets `data-nx-modules` on <html> when loadHomeModules ends.
 * Without a page (tests, workers) there is nothing to wait for. Before that, every entry of the home menu is drawn inert: a module opened by a deep link
 * copies the menu into its frame at that moment, so Analyses, Stock & Achats and the others would be dead links inside the frame.
 */
const modulesKnown = () => { const el = typeof document !== 'undefined' ? document.documentElement : null; return !el || !!el.dataset?.nxModules; };

/** Runs `then` once the module list is known; after `timeoutMs` it runs anyway (the frame then shows what it has, as before). */
export function whenModulesKnown(then, timeoutMs = 6000) {
  if (modulesKnown()) return then();
  let done = false; let timer = null;
  const go = () => { if (done) return; done = true; document.removeEventListener('nordla:modules', go); clearTimeout(timer); then(); };
  document.addEventListener('nordla:modules', go);
  timer = setTimeout(go, timeoutMs);
}

/**
 * The Paramètres entry has no page of its own on every deployment: /settings (the overview) is served only where the Connections module is
 * built, while /settings/security is served wherever Security is. Returns the first of these pages the server really has, embedded.
 */
export async function firstSettingsPage(fetchImpl = (u, o) => fetch(u, o)) {
  for (const p of ['/settings', '/settings/security', '/settings/connections', '/settings/general']) {
    try { const r = await fetchImpl(p, { credentials: 'same-origin', cache: 'no-store' }); if (r.ok) return `${p}?embedded=1`; } catch { /* try the next page */ }
  }
  return '/settings?embedded=1'; // nothing answered: keep the historical address, the frame then shows the server's own answer
}

/**
 * A Paramètres sub-page (/settings/connections, /settings/general...) exists only where its module is served. Loading a missing one into the Core frame
 * shows the browser's broken-page icon (the server's 404 is refused in a frame on purpose, and that protection stays). So the page is asked first:
 * `flag` = what the server said about it (true / false) when known, otherwise one GET decides. Returns true when the page can be framed.
 */
export async function settingsPageAvailable(path, flag = undefined, fetchImpl = (u, o) => fetch(u, o)) {
  if (flag === true) return true;
  if (flag === false) return false;
  try { const r = await fetchImpl(path, { credentials: 'same-origin', cache: 'no-store' }); return r.ok; } catch { return false; }
}

/** What the Core shows instead of a frame when a Paramètres page is not served for this business on this server. */
export function unavailablePageHtml(title = 'Cette page') {
  const esc = (x) => String(x ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  return `<div class="nx-module-unavailable" role="status"><h2>${esc(title)}</h2><p>Cette page n’est pas activée pour votre commerce sur ce serveur.</p><p class="nx-h-quiet-line">Rien n’est cassé : la fonction n’est simplement pas ouverte ici. Vos autres pages Paramètres restent disponibles.</p><p><a class="nx-btn" href="/?ouvrir=settings">Ouvrir Paramètres</a> <a class="nx-btn is-secondary" href="/">Retour au tableau de bord</a></p></div>`;
}

export function openFromLink() {
  const params = new URLSearchParams(location.search);
  const want = params.get('ouvrir');
  if (!want) return;
  if (['analytics', 'sourcing', 'procurement', 'growth', 'settings', 'settings-connections'].includes(want)) {
    history.replaceState(null, '', '/');
    whenCoreFrameDrawn(() => whenModulesKnown(() => document.dispatchEvent(new CustomEvent('nordla:module', { detail: { module: want, path: params.get('path') } }))));
    return;
  }
  if (want === 'parle') { history.replaceState(null, '', '/'); document.dispatchEvent(new CustomEvent('nordla:parle')); return; }
  const act = { finance: 'nx-open-finance' }[want];
  // E-commerce is listed only once the server confirms it: wait for its menu entry, so the Core menu shown beside it carries it
  const target = act ?? (want === 'ecommerce' ? 'nx-open-ecommerce' : null);
  if (!target) return;
  history.replaceState(null, '', '/');
  const clickIfDrawn = () => { const b = document.querySelector(`[data-act="${target}"]`); if (b) { b.click(); return true; } return false; };
  if (clickIfDrawn()) return;
  const watch = new MutationObserver(() => { if (clickIfDrawn()) watch.disconnect(); });
  watch.observe(document.body, { childList: true, subtree: true });
  setTimeout(() => watch.disconnect(), 20000); // the button is shown only to the people allowed to open this module
}
