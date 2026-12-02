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
 * The Paramètres entry has no page of its own on every deployment: /settings (the overview) is served only where the Connections module is
 * built, while /settings/security is served wherever Security is. Returns the first of these pages the server really has, embedded.
 */
export async function firstSettingsPage(fetchImpl = (u, o) => fetch(u, o)) {
  for (const p of ['/settings', '/settings/security', '/settings/connections', '/settings/general']) {
    try { const r = await fetchImpl(p, { credentials: 'same-origin', cache: 'no-store' }); if (r.ok) return `${p}?embedded=1`; } catch { /* try the next page */ }
  }
  return '/settings?embedded=1'; // nothing answered: keep the historical address, the frame then shows the server's own answer
}

export function openFromLink() {
  const params = new URLSearchParams(location.search);
  const want = params.get('ouvrir');
  if (!want) return;
  if (['analytics', 'sourcing', 'procurement', 'settings', 'settings-connections'].includes(want)) {
    history.replaceState(null, '', '/');
    whenCoreFrameDrawn(() => document.dispatchEvent(new CustomEvent('nordla:module', { detail: { module: want, path: params.get('path') } })));
    return;
  }
  if (want === 'parle') { history.replaceState(null, '', '/'); document.dispatchEvent(new CustomEvent('nordla:parle')); return; }
  const act = { finance: 'nx-open-finance' }[want];
  if (!act) return;
  history.replaceState(null, '', '/');
  const clickIfDrawn = () => { const b = document.querySelector(`[data-act="${act}"]`); if (b) { b.click(); return true; } return false; };
  if (clickIfDrawn()) return;
  const watch = new MutationObserver(() => { if (clickIfDrawn()) watch.disconnect(); });
  watch.observe(document.body, { childList: true, subtree: true });
  setTimeout(() => watch.disconnect(), 20000); // the button is shown only to the people allowed to open this module
}
