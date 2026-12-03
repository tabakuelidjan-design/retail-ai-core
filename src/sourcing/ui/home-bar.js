// The top bar of the Core home: real search, news bell and account menu. Isolated on purpose (nothing else imports from here except the home screen and
// modules-panel.js): a failure here leaves the rest of the home untouched. Nothing is invented:
//   - the search reads ONLY what this person's session already received (the menu entries the server confirmed, the decisions journal, the connections
//     overview, the Sourcing files kept on this device). No new route, no request per keystroke, no other merchant's data can appear.
//   - the bell reads the person's own alerts (GET /api/notifications/inbox, the Notifications source). No such source on this server = an empty state.
//   - the account menu uses the existing session: Paramètres pages and POST /api/auth/logout (the server revokes the session, clears both cookies).
import { barText, roleLabel } from './home-bar-text.js';
import { esc } from './dom.js';
import { currentLanguage, adoptSavedLanguage, LANG_EVENT, LANG_KEY } from './core-language.js';

const MIN_QUERY = 2;
const MAX_RESULTS = 8;

/** Lower case without accents, so « Parametres » finds « Paramètres ». */
export const normalize = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();

/** The title of the dashboard: the company name of THIS merchant (from its own profile), else a generic title. Never a built-in name. */
export function homeTitle(merchantName, lang = 'fr') {
  const n = typeof merchantName === 'string' ? merchantName.replace(/\s+/g, ' ').trim() : '';
  return n ? n.slice(0, 80) : barText('generic_title', lang);
}

/** The company name of the merchant, only as the authorised Core status route gave it (a non-empty string); anything else = unknown. */
export const merchantNameOf = (status) => (typeof status?.merchant?.name === 'string' && status.merchant.name.trim() ? status.merchant.name.trim() : null);

/** What this server offers the bar, from the flags of the `core` row of GET /api/core/modules. null = modules not known yet. */
export function barSources(modules) {
  if (!Array.isArray(modules)) return null;
  const core = modules.find((m) => m?.key === 'core');
  return { notifications: core?.notifications_inbox === true, preferences: core?.preferences_api === true };
}

/** What to give back after the home is redrawn: the caret of the search field and whether the phone search row was open. */
export function captureSearchFocus() {
  const el = document.activeElement;
  return { sel: el?.id === 'nx-hq' ? [el.selectionStart, el.selectionEnd] : null, phoneOpen: !!document.querySelector('.nx-home.nx-hb-search-open') };
}
/** Puts the focus, the caret and the phone search row back on the (new) search field, and draws its result list again. */
export function restoreSearchFocus(saved) {
  if (saved.phoneOpen) document.querySelector('.nx-home:not(#overlay .nx-home)')?.classList.add('nx-hb-search-open');
  const now = document.getElementById('nx-hq');
  if (!now || now === document.activeElement) return;
  now.focus({ preventScroll: true });
  try { if (saved.sel && saved.sel[0] != null) now.setSelectionRange(saved.sel[0], saved.sel[1]); } catch { /* a field without a caret */ }
  if (now.value) now.dispatchEvent(new Event('input', { bubbles: true }));
}
/** Wraps a repaint so it never takes the focus of the search field away. */
export function keepSearchFocus(repaint) {
  return (...args) => {
    if (typeof document === 'undefined') return repaint(...args);
    const had = document.activeElement?.id === 'nx-hq'; const saved = captureSearchFocus();
    const out = repaint(...args);
    if (had) restoreSearchFocus(saved);
    return out;
  };
}

/** An address the bar may navigate to: this site only (one leading slash), never another origin. */
export const safeInternalLink = (l) => (typeof l === 'string' && /^\/(?!\/)[^\s\\]*$/.test(l) ? l : null);

/** Score of an entry for a query: every word must appear; a label that starts with the query wins, then a label that contains it, then the rest. 0 = no match. */
export function scoreEntry(entry, query) {
  const q = normalize(query);
  if (q.length < MIN_QUERY) return 0;
  const label = normalize(entry.label);
  const hay = `${label} ${normalize(entry.hint)} ${normalize(entry.extra)}`;
  const words = q.split(' ');
  if (!words.every((w) => hay.includes(w))) return 0;
  if (label.startsWith(q)) return 4;
  if (label.includes(q)) return 3;
  if (words.every((w) => label.includes(w))) return 2;
  return 1;
}

/** Entries that match, best first, at most MAX_RESULTS, in the order of the groups. Pure. */
export function rankResults(entries, query) {
  return (entries ?? []).map((e, i) => ({ e, s: scoreEntry(e, query), i })).filter((x) => x.s > 0)
    .sort((a, b) => b.s - a.s || a.i - b.i).slice(0, MAX_RESULTS).map((x) => x.e);
}

/** The entries of the search, from what the session already holds. `nav` = the menu entries really drawn (the server removed what this role cannot open).
 *  Pure: `run` is only stored, never called here. */
export function buildEntries({ nav = [], modules = null, decisions = null, connections = null, cases = null, connectionsLinked = false, lang = 'fr', open = {} } = {}) {
  const out = [];
  const detailOf = new Map((Array.isArray(modules) ? modules : []).filter((m) => m && typeof m.key === 'string').map((m) => [m.key, String(m.detail ?? '')]));
  for (const n of nav) out.push({ kind: 'pages', id: `nav:${n.key ?? n.label}`, label: n.label, hint: '', extra: detailOf.get(n.key) ?? '', run: () => open.nav?.(n) });
  if (Array.isArray(decisions)) {
    for (const d of decisions.slice(0, 50)) {
      const title = d?.subject?.title ?? null;
      if (!title) continue;
      out.push({ kind: 'decisions', id: `dec:${d.id ?? title}`, label: String(title), hint: barText(d.human_decision ? 'decision_done' : 'decision_pending', lang), extra: '', run: () => open.decision?.(d) });
    }
  }
  if (Array.isArray(connections) && connectionsLinked) {
    for (const c of connections) out.push({ kind: 'connections', id: `conn:${c.id}`, label: String(c.label), hint: String(c.statusLabel ?? ''), extra: '', run: () => open.connections?.(c) });
  }
  if (cases && typeof cases === 'object') {
    for (const c of Object.values(cases)) {
      const name = String(c?.identity?.workingName ?? '').trim(); const sup = String(c?.supplier?.name ?? '').trim();
      if (!name && !sup) continue;
      out.push({ kind: 'cases', id: `case:${c.id}`, label: name || sup, hint: name && sup ? sup : '', extra: '', run: () => open.case?.(c) });
    }
  }
  return out;
}

const GROUP_ORDER = ['pages', 'decisions', 'connections', 'cases'];
const GROUP_KEY = { pages: 'group_pages', decisions: 'group_decisions', connections: 'group_connections', cases: 'group_cases' };

/** The HTML of the result list (one option per result, grouped). `active` = index of the highlighted option. Pure. */
export function resultsHtml(results, query, lang = 'fr', active = -1) {
  const q = String(query ?? '').trim();
  if (normalize(q).length < MIN_QUERY) return { html: '', count: 0 };
  if (!results.length) return { html: `<li class="nx-hb-none" role="presentation">${esc(barText('search_none', lang))} « ${esc(q)} »</li>`, count: 0 };
  let html = ''; let idx = 0;
  for (const g of GROUP_ORDER) {
    const rows = results.filter((r) => r.kind === g);
    if (!rows.length) continue;
    html += `<li class="nx-hb-group" role="presentation">${esc(barText(GROUP_KEY[g], lang))}</li>`;
    for (const r of rows) {
      const i = idx++;
      html += `<li class="nx-hb-opt${i === active ? ' is-active' : ''}" role="option" id="nx-hq-o${i}" data-i="${i}" aria-selected="${i === active}"><span class="nx-hb-opt-l">${esc(r.label)}</span>${r.hint ? `<span class="nx-hb-opt-h">${esc(r.hint)}</span>` : ''}</li>`;
    }
  }
  return { html, count: idx };
}

/** Results in the order they are listed on screen (grouped), so the keyboard index and the option index agree. */
export const displayOrder = (results) => GROUP_ORDER.flatMap((g) => results.filter((r) => r.kind === g));

/** What the bell shows for the answer of the inbox: the items to draw, an empty state, or an error. Pure. A server without the Notifications source (404) simply has nothing new. */
export function newsState(answer, error = null) {
  if (answer === 'UNAVAILABLE') return { state: 'unavailable', items: [], unread: 0 };
  if (error) return error.status === 404 ? { state: 'empty', items: [], unread: 0 } : { state: 'error', items: [], unread: 0 };
  const items = Array.isArray(answer?.items) ? answer.items.filter((i) => i && typeof i.id === 'string' && typeof i.title === 'string') : [];
  if (!items.length) return { state: 'empty', items: [], unread: 0 };
  return { state: 'list', items: items.slice(0, 10), unread: items.filter((i) => !i.read).length };
}

const when = (iso, lang) => { const d = new Date(iso); return Number.isNaN(d.getTime()) ? '' : d.toLocaleString({ fr: 'fr-BE', nl: 'nl-BE', en: 'en-GB' }[lang] ?? 'fr-BE', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }); };

/** The HTML of the bell panel. Pure. */
export function newsHtml(view, lang = 'fr') {
  const head = `<div class="nx-hb-head"><b>${esc(barText('bell', lang))}</b>${view.state === 'list' && view.unread ? `<button type="button" class="nx-hb-link" data-hb="read-all">${esc(barText('bell_read_all', lang))}</button>` : ''}</div>`;
  if (view.state === 'loading') return `${head}<p class="nx-hb-state" role="status">${esc(barText('bell_loading', lang))}</p>`;
  if (view.state === 'unavailable') return `${head}<div class="nx-hb-state"><b>${esc(barText('bell_unavailable', lang))}</b></div>`;
  if (view.state === 'error') return `${head}<p class="nx-hb-state" role="alert">${esc(barText('bell_error', lang))}</p><button type="button" class="nx-hb-link" data-hb="bell-retry">${esc(barText('bell_retry', lang))}</button>`;
  if (view.state === 'empty') return `${head}<div class="nx-hb-state"><b>${esc(barText('bell_empty', lang))}</b><span>${esc(barText('bell_empty_sub', lang))}</span></div>`;
  return `${head}<ul class="nx-hb-news">${view.items.map((i) => {
    const link = safeInternalLink(i.link);
    return `<li class="${i.read ? '' : 'is-unread'}"><div><b>${esc(i.title)}</b>${i.body ? `<span>${esc(i.body)}</span>` : ''}<small>${esc(i.moduleLabel ? `${i.moduleLabel} · ` : '')}${esc(when(i.createdAt, lang))}</small></div>${link ? `<button type="button" class="nx-hb-link" data-hb="news-open" data-id="${esc(i.id)}" data-link="${esc(link)}">${esc(i.linkLabel || barText('bell_open', lang))}</button>` : ''}</li>`;
  }).join('')}</ul>`;
}

/** The HTML of the account menu. `session` = hosted session (sign-out exists); otherwise the page runs on a local token and has no account to leave. Pure. */
export function accountHtml({ merchantName = null, role = null, session = true, security = false, lang = 'fr' } = {}) {
  const who = `<div class="nx-hb-who"><b>${esc(merchantName ? homeTitle(merchantName, lang) : barText('account', lang))}</b><span>${esc(session ? roleLabel(role, lang) : barText('account_local', lang))}</span></div>`;
  const item = (hb, label, href = '') => (href ? `<a role="menuitem" class="nx-hb-item" href="${esc(href)}" data-hb="${hb}">${esc(label)}</a>` : `<button type="button" role="menuitem" class="nx-hb-item" data-hb="${hb}">${esc(label)}</button>`);
  return `${who}<div class="nx-hb-items" role="none">${item('settings', barText('account_settings', lang), '/?ouvrir=settings')}${security ? item('security', barText('account_security', lang), '/?ouvrir=settings&path=%2Fsettings%2Fsecurity') : ''}${session ? item('logout', barText('account_logout', lang)) : ''}</div><p class="nx-hb-err" role="alert" hidden>${esc(barText('account_logout_failed', lang))}</p>`;
}

// ------------------------------------------------------------------------------------------------------------------------------------ browser wiring
/** Wires the bar once. `S` = the page state, `api` = the page's authenticated fetch helper (session cookie + CSRF header). Returns { load }. */
export function createHomeBar({ S, api, repaintHome = () => {} }) {
  const st = (S.nx ??= {});
  const lang = () => currentLanguage(); // the ONE FR / NL / EN choice of the Core (core-language.js): no language of its own
  if (!globalThis.__nordlaHomeBarLang) { globalThis.__nordlaHomeBarLang = true; globalThis.addEventListener?.(LANG_EVENT, () => repaintHome()); globalThis.addEventListener?.('storage', (e) => { if (e.key === LANG_KEY) repaintHome(); }); }
  const $ = (sel, root = document) => root.querySelector(sel);
  let results = []; let active = -1; let openPop = null; // { kind: 'bell' | 'account', wrap, trigger, el }

  // ---- data that only the bar needs (silent failures: the bar then shows its own empty / error state)
  async function load() {
    st.homeBarTried = true;
    const src = barSources(st.homeModules); // each optional source is called only where the server says it exists (no request that ends in a 404)
    api('/api/core/status').then((s) => { st.homeMerchant = merchantNameOf(s); repaintHome(); }, () => {});
    if (src?.preferences) adoptSavedLanguage(api);
    if (src?.notifications) api('/api/notifications/inbox').then((a) => { st.homeNewsUnread = newsState(a).unread; paintBadge(); }, () => {});
  }
  function paintBadge() {
    if (typeof document === 'undefined') return;
    const n = st.homeNewsUnread ?? 0;
    document.querySelectorAll('.nx-hb-badge').forEach((b) => { b.hidden = !n; b.textContent = n > 9 ? '9+' : String(n); });
    document.querySelectorAll('[data-hb="bell"]').forEach((b) => b.setAttribute('aria-label', `${barText('bell', lang())}${n ? ` (${n} ${barText('bell_unread', lang())})` : ''}`));
  }

  // ---- search
  const navItems = () => [...document.querySelectorAll('.nx-home-side .nx-h-nav:not(.nx-h-nav-off)')].map((el) => ({ el, key: el.dataset.key ?? null, label: el.textContent.replace(/\s+/g, ' ').trim() })).filter((n) => n.label);
  const entries = () => buildEntries({
    nav: navItems(), modules: st.homeModules, decisions: st.homeDecisions, connections: st.homeConnections,
    connectionsLinked: st.homeModules?.find((x) => x.key === 'core')?.connections_screen === true, cases: S.cases, lang: lang(),
    open: {
      nav: (n) => n.el?.click(),
      decision: () => document.getElementById('btn-cases')?.click(),
      connections: () => document.dispatchEvent(new CustomEvent('nordla:module', { detail: { module: 'settings-connections' } })),
      case: (c) => { const b = document.createElement('button'); b.type = 'button'; b.dataset.act = 'sl-open-case'; b.dataset.key = c.id; b.hidden = true; document.body.appendChild(b); b.click(); b.remove(); },
    },
  });
  function paintResults(input) {
    const list = $('#nx-hq-list', input.closest('.nx-h-search'));
    results = displayOrder(rankResults(entries(), input.value));
    if (active >= results.length) active = results.length - 1;
    const { html } = resultsHtml(results, input.value, lang(), active);
    list.innerHTML = html; list.hidden = !html;
    input.setAttribute('aria-expanded', String(!!html));
    if (active >= 0) input.setAttribute('aria-activedescendant', `nx-hq-o${active}`); else input.removeAttribute('aria-activedescendant');
    $('.nx-hb-live', input.closest('.nx-h-search')).textContent = !html ? '' : results.length ? `${results.length}` : barText('search_none', lang());
  }
  function closeSearch(input, clear = false) {
    const list = $('#nx-hq-list', input.closest('.nx-h-search')); list.hidden = true; list.innerHTML = ''; active = -1; results = [];
    input.setAttribute('aria-expanded', 'false'); input.removeAttribute('aria-activedescendant');
    if (clear) { input.value = ''; st.homeQuery = ''; }
  }
  function choose(input, i) {
    const r = results[i]; if (!r) return;
    closeSearch(input, true);
    try { r.run(); } catch { /* a result that cannot open must never break the page */ }
  }

  // ---- popovers (bell, account)
  function closePop(restoreFocus = false) {
    if (!openPop) return;
    const { trigger, el } = openPop; el.remove(); trigger.setAttribute('aria-expanded', 'false'); openPop = null; if (restoreFocus) trigger.focus();
  }
  function showPop(kind, trigger) {
    if (openPop?.kind === kind && openPop.trigger === trigger) return closePop(true);
    closePop();
    const wrap = trigger.closest('.nx-h-pop-wrap'); if (!wrap) return;
    const el = document.createElement('div'); el.className = `nx-hb-pop nx-hb-pop-${kind}`; el.dataset.hbPop = kind;
    if (kind === 'bell') { el.setAttribute('role', 'dialog'); el.setAttribute('aria-label', barText('bell', lang())); } else { el.setAttribute('role', 'menu'); el.setAttribute('aria-label', barText('account_menu', lang())); }
    wrap.appendChild(el); trigger.setAttribute('aria-expanded', 'true'); openPop = { kind, wrap, trigger, el, area: trigger.closest('.nx-h-bar') ? '.nx-h-bar' : '.nx-h-top' };
    return el;
  }
  async function openBell(trigger) {
    const el = showPop('bell', trigger); if (!el) return;
    el.innerHTML = newsHtml({ state: 'loading' }, lang());
    let view;
    const src = barSources(st.homeModules);
    if (!src?.notifications) view = newsState(src ? 'UNAVAILABLE' : null, src ? null : { status: 0 }); // not offered by this server: say so, no request
    else { try { view = newsState(await api('/api/notifications/inbox')); } catch (e) { view = newsState(null, e); } }
    if (openPop?.el !== el) return; // closed while loading
    st.homeNewsUnread = view.unread; paintBadge();
    el.innerHTML = newsHtml(view, lang());
    el.querySelector('button, a')?.focus({ preventScroll: true });
  }
  async function openAccount(trigger) {
    const el = showPop('account', trigger); if (!el) return;
    el.innerHTML = accountHtml({ merchantName: st.homeMerchant, role: S.role, session: S.authMode === 'session', security: false, lang: lang() });
    el.querySelector('[role="menuitem"]')?.focus({ preventScroll: true });
    // the security page exists only where its module is served: ask the server, show the entry only if it answers
    fetch('/settings/security', { credentials: 'same-origin', cache: 'no-store' }).then((r) => {
      if (r.ok && openPop?.el === el) { el.innerHTML = accountHtml({ merchantName: st.homeMerchant, role: S.role, session: S.authMode === 'session', security: true, lang: lang() }); const was = document.activeElement; if (!el.contains(was)) el.querySelector('[role="menuitem"]')?.focus({ preventScroll: true }); }
    }).catch(() => {});
  }
  async function logout(item) {
    const el = item.closest('.nx-hb-pop'); const err = el?.querySelector('.nx-hb-err'); if (err) err.hidden = true; item.disabled = true;
    try { await api('/api/auth/logout', { method: 'POST', body: '{}' }); location.assign('/'); } catch { item.disabled = false; if (err) err.hidden = false; }
  }
  const goModule = (module, path) => { closePop(); document.querySelector('.nx-home')?.classList.remove('nx-menu-open'); document.dispatchEvent(new CustomEvent('nordla:module', { detail: { module, path: path ?? null } })); };

  if (typeof document === 'undefined') return Object.freeze({ load, paintBadge: () => {} }); // no page (tests of the data layer): nothing to wire
  // Any redraw of the home (late sales, connections, going offline and back...) replaces the search field: while the person is typing in it, the focus comes back.
  let saved = null;
  document.addEventListener('focusin', (ev) => { saved = ev.target?.closest?.('#nx-hq') ? captureSearchFocus() : null; });
  document.addEventListener('selectionchange', () => { if (saved && document.activeElement?.id === 'nx-hq') saved = captureSearchFocus(); });
  document.addEventListener('pointerdown', (ev) => { if (!ev.target?.closest?.('.nx-h-search')) saved = null; }, true); // a deliberate click elsewhere ends the typing
  // The same redraw also removes an open bell panel or account menu: it is opened again on the new button, so a late load never closes it under the person's eyes.
  const reopen = () => {
    if (!openPop || openPop.el.isConnected) return;
    const { kind, area } = openPop; openPop = null;
    const t = [...document.querySelectorAll(`${area} [data-hb="${kind}"]`)].find((b) => !b.closest('#overlay'));
    if (t) (kind === 'bell' ? openBell : openAccount)(t);
  };
  if (typeof MutationObserver !== 'undefined') new MutationObserver(() => { if (saved && (!document.activeElement || document.activeElement === document.body)) restoreSearchFocus(saved); reopen(); }).observe(document.body, { childList: true, subtree: true });
  // ---- events (document level: the top bar is also copied into module views)
  document.addEventListener('input', (ev) => {
    const input = ev.target?.closest?.('#nx-hq'); if (!input) return;
    st.homeQuery = input.value; active = -1; paintResults(input);
  });
  document.addEventListener('keydown', (ev) => {
    const input = ev.target?.closest?.('#nx-hq');
    if (input) {
      if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') { if (!results.length) paintResults(input); if (!results.length) return; ev.preventDefault(); active = ev.key === 'ArrowDown' ? (active + 1) % results.length : (active <= 0 ? results.length - 1 : active - 1); paintResults(input); return; }
      if (ev.key === 'Enter') { ev.preventDefault(); if (!results.length) paintResults(input); choose(input, active >= 0 ? active : 0); return; }
      if (ev.key === 'Escape') { if (input.value || results.length) { ev.preventDefault(); closeSearch(input, true); } return; }
    }
    if (openPop) {
      if (ev.key === 'Escape') { ev.preventDefault(); closePop(true); return; }
      if (openPop.kind === 'account' && ['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(ev.key)) {
        const items = [...openPop.el.querySelectorAll('[role="menuitem"]:not(:disabled)')]; if (!items.length) return; ev.preventDefault();
        const i = items.indexOf(document.activeElement);
        const n = ev.key === 'Home' ? 0 : ev.key === 'End' ? items.length - 1 : ev.key === 'ArrowDown' ? (i + 1) % items.length : (i <= 0 ? items.length - 1 : i - 1);
        items[n].focus();
      }
    }
  });
  document.addEventListener('submit', (ev) => { if (ev.target?.closest?.('[data-nx-search]')) ev.preventDefault(); }, true);
  document.addEventListener('focusin', (ev) => { const input = ev.target?.closest?.('#nx-hq'); if (input && input.value) paintResults(input); });
  document.addEventListener('mousedown', (ev) => {
    const opt = ev.target?.closest?.('.nx-hb-opt');
    if (opt) { ev.preventDefault(); const input = $('#nx-hq'); if (input) choose(input, Number(opt.dataset.i)); return; } // mousedown: before the input loses focus
  });
  document.addEventListener('click', async (ev) => {
    const t = ev.target?.closest?.('[data-hb]');
    if (!t) {
      if (openPop && !ev.target.closest?.('.nx-hb-pop')) closePop();
      const input = $('#nx-hq'); if (input && !ev.target.closest?.('.nx-h-search')) closeSearch(input);
      return;
    }
    const a = t.dataset.hb;
    if (a === 'bell') { ev.preventDefault(); return openBell(t); }
    if (a === 'account') { ev.preventDefault(); return openAccount(t); }
    if (a === 'search-toggle') { // phone: the search row is hidden until asked; from a module view, go back to the home first
      ev.preventDefault(); closePop();
      if (t.closest('#overlay')) document.querySelector('#overlay .nx-home-side ul > li')?.click();
      const home = document.querySelector('.nx-home:not(#overlay .nx-home)'); home?.classList.toggle('nx-hb-search-open');
      const input = $('#nx-hq'); if (input && home?.classList.contains('nx-hb-search-open')) input.focus(); t.setAttribute('aria-expanded', String(!!home?.classList.contains('nx-hb-search-open')));
      return;
    }
    if (a === 'bell-retry') { const trig = openPop?.trigger; closePop(); if (trig) openBell(trig); return; }
    if (a === 'read-all') { try { await api('/api/notifications/read-all', { method: 'POST', body: '{}' }); } catch { /* the list below says what is still unread */ } const trig = openPop?.trigger; closePop(); if (trig) openBell(trig); return; }
    if (a === 'news-open') {
      const link = safeInternalLink(t.dataset.link);
      try { await api('/api/notifications/open', { method: 'POST', body: JSON.stringify({ id: t.dataset.id }) }); } catch { /* opening the page matters more than marking it read */ }
      closePop(); if (link) location.assign(link); return;
    }
    if (a === 'settings') { ev.preventDefault(); return goModule('settings'); }
    if (a === 'security') { ev.preventDefault(); return goModule('settings', '/settings/security'); }
    if (a === 'logout') { ev.preventDefault(); return logout(t); }
  });
  document.addEventListener('focusout', (ev) => { // leaving the panel with the keyboard closes it
    if (!openPop) return; const to = ev.relatedTarget; if (to && !openPop.wrap.contains(to)) closePop();
  });
  return Object.freeze({ load, paintBadge });
}
