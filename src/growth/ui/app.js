'use strict';
// Nordla Développement des ventes - shell (navigation, top bar, router) + Vue d'ensemble; the Opportunités page lives in
// opportunities.js. Plain DOM, no framework, same conventions as Analytics Premium: every visual is an existing Nordla
// component (Analytics' ex-* cards/tabs/KPI tiles/tables, the shared rail, NordlaCharts, NordlaIcon); growth.css only adds the
// Growth grid and the few list rows Analytics has no equivalent for. All copy goes through NORDLA_I18N.t() (lang-fr/nl/en.js).
// Real data or honest states only (owner decision 2026-09-28): Vue d'ensemble shows the real store sales and the Opportunités
// priorities only - an indicator without a real source is not shown (no "Source non connectée" card). No demonstration data, no
// Campagnes page, and no action button that performs no action.

const t = NORDLA_I18N.t;
const GROWTH_API = location.pathname === '/growth' || location.pathname.startsWith('/growth/') ? '/growth/api/growth' : '/api/growth';

function h(tag, attrs, ...children) {
  const el = document.createElement(tag);
  if (attrs) for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') { if (v != null) el.className = v; }
    else if (k === 'style') el.style.cssText = v; // CSSOM, allowed by the strict CSP (no inline style attributes)
    else if (k === 'on' && v) for (const [ev, fn] of Object.entries(v)) el.addEventListener(ev, fn);
    else if (v != null) el.setAttribute(k, v);
  }
  for (const c of children.flat(Infinity)) if (c != null) el.append(c.nodeType ? c : document.createTextNode(String(c)));
  return el;
}
// Same stroke arrows as Analytics' exDelta() (icon('up'/'down')).
function arrow(dir, size = 13) {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('width', size); s.setAttribute('height', size);
  s.setAttribute('fill', 'none'); s.setAttribute('stroke', 'currentColor'); s.setAttribute('stroke-width', '1.8');
  s.setAttribute('stroke-linecap', 'round'); s.setAttribute('stroke-linejoin', 'round');
  for (const d of dir === 'up' ? ['M7 17L17 7', 'M9 7h8v8'] : ['M7 7L17 17', 'M9 17h8v-8']) { const p = document.createElementNS(s.namespaceURI, 'path'); p.setAttribute('d', d); s.appendChild(p); }
  return s;
}

// ---------- icons ----------
// Two official sources only (no other icon library):
//  1. The Nordla Growth Icon Pack (final), Growth's own icons: src/growth/ui/assets/icons/, served at /growth-assets/icons/.
//     Files are transparent 256px exports of the supplied 1254px originals (downscaled only: never redrawn, recoloured or
//     cropped).
//  2. The shared official Nordla icons (NordlaIcon.semantic) for generic business concepts (revenue, stock, ...).
const GROWTH_PACK = {
  overview: 'growth-overview', opportunities: 'opportunities', content: 'content', storeGrowth: 'store-growth', audience: 'audience',
  settings: 'settings', aiInsights: 'ai-insights', needsAttention: 'needs-attention', pipelineStatus: 'pipeline-status',
  // Used by Produits Potentiels, Audience and Croissance magasin ('pack:<key>' in those pages).
  priorityHigh: 'priority-high', local: 'local', gifts: 'gifts', returningCustomers: 'returning-customers',
  bundle: 'bundle', loyalty: 'loyalty', retargeting: 'retargeting',
};
const ICON_PX = { sm: 16, md: 20, lg: 28 };
function packIcon(file, size) {
  const img = document.createElement('img');
  img.src = `growth-assets/icons/${file}.png`; // relative: resolves under /growth/ behind the Core gateway and at the root standalone
  img.width = img.height = ICON_PX[size] || ICON_PX.md;
  img.className = `nordla-icon nordla-icon-${ICON_PX[size] ? size : 'md'} gr-pack-icon`;
  img.alt = ''; img.setAttribute('aria-hidden', 'true');
  return img;
}
// Growth concept -> 'pack:<key>' (Growth pack) or an official Nordla icon name.
const GROWTH_ICONS = {
  // navigation
  overview: 'pack:overview', opportunities: 'pack:opportunities', content: 'pack:content',
  storeGrowth: 'pack:storeGrowth', audience: 'pack:audience', settings: 'pack:settings',
  // Vue d'ensemble
  topOpportunities: 'pack:opportunities', needsAttention: 'pack:needsAttention',
  // shared by the pages
  pipelineStatus: 'pack:pipelineStatus', srcCost: 'prix',
};
function gi(name, size = 'md') {
  const v = GROWTH_ICONS[name] || name;
  return v.startsWith('pack:') ? packIcon(GROWTH_PACK[v.slice(5)], size) : NordlaIcon.semantic(v, size);
}

 
// Growth navigation uses the same line-icon language and module colour accents as the Nordla Core menu.
// Growth's own icon pack remains in use inside the module's cards and specialist screens.
// Menu icons = the shared Phosphor duotone sprite of Nordla (src/shared/assets/nordla/icons/sprite.svg, owner choice 30/11/2026), in the module colour.
// Each entry keeps its own colour (owner 30/11/2026: coloured menu icons on desktop).
const GROWTH_NAV_PH = { overview: ['grille', '#D1A44F'], opportunities: ['insight', '#7842B8'], potential: ['potentiel', '#E87924'], content: ['contenu', '#C84FA4'], storeGrowth: ['boutique', '#D1A44F'], audience: ['audience', '#168A70'], settings: ['parametres', '#6B7280'], dropoff: ['entonnoir', '#B92335'], pipeline: ['pipeline', '#46778D'], inbox: ['reception', '#2F6FD6'], social: ['reseaux', '#C84FA4'], ads: ['publicite', '#F17821'] };
function coreNavIcon(key) {
  const [id, colour] = GROWTH_NAV_PH[key] || [];
  if (!id) return gi('growth', 'md');
  const span = h('span', { class: 'ico gr-core-nav-icon', 'aria-hidden': 'true' }); span.style.color = colour;
  const svgEl = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svgEl.setAttribute('viewBox', '0 0 256 256'); svgEl.setAttribute('width', '20'); svgEl.setAttribute('height', '20');
  const use = document.createElementNS(svgEl.namespaceURI, 'use'); use.setAttribute('href', `/nordla-assets/icons/sprite.svg#${id}`); svgEl.appendChild(use);
  span.appendChild(svgEl);
  return span;
}

// ---------- formatting (same rules as Analytics' Explorer: Intl per language, whole euros, "+28 %") ----------
const LANG_TAG = { fr: 'fr-BE', nl: 'nl-BE', en: 'en-GB' };
const tag = () => LANG_TAG[NORDLA_I18N.getLang()] || 'fr-BE';
// Currency comes from the current page's payload, never assumed by the UI.
const cur = () => ((PAGES[currentPage()].get() || {}).currency) || 'EUR';
const money = (v) => new Intl.NumberFormat(tag(), { style: 'currency', currency: cur(), maximumFractionDigits: 0 }).format(v);
const compactMoney = (v) => new Intl.NumberFormat(tag(), { style: 'currency', currency: cur(), notation: 'compact', maximumFractionDigits: 1 }).format(v);
const num = (v) => new Intl.NumberFormat(tag(), { maximumFractionDigits: 0 }).format(v);
const signedPct = (v) => `${v >= 0 ? '+' : '−'}${Math.abs(Math.round(v * 100))} %`;
const dayFmt = (isoDate, withYear) => new Date(`${isoDate}T00:00:00Z`).toLocaleDateString(tag(), { day: 'numeric', month: 'short', ...(withYear ? { year: 'numeric' } : {}), timeZone: 'UTC' });

/** Delta line: same markup/classes as Analytics' exDelta() (a real comparison coloured, the rest neutral). */
function delta(pct) {
  const up = pct >= 0;
  return h('div', { class: `ex-delta ${up ? 'up' : 'down'}` }, arrow(up ? 'up' : 'down'), h('strong', null, signedPct(pct)), h('span', null, t('gr.vsPrevious')));
}
const chip = (text, tone) => h('span', { class: `ex-chip${tone ? ` ${tone}` : ''}` }, text);
const cardHead = (iconName, title, right) => h('div', { class: 'ex-card-head' }, h('h3', { class: 'gr-card-title' }, iconName ? gi(iconName) : null, title), right || null);
const icoBubble = (iconName) => h('span', { class: 'gr-ico' }, gi(iconName));
// Standard D45 : listes longues affichées progressivement (les filtres, la recherche et le tri portent toujours sur toutes les lignes).
const LIST_STEP = 15;
const listMoreBtn = (remaining, onMore) => h('div', { class: 'gr-list-more' }, h('button', { type: 'button', class: 'btn-outline', on: { click: onMore } }, t('gr.list.more', num(Math.min(remaining, LIST_STEP)), num(remaining))));

// ---------- Growth navigation (this module's own menu) ----------
// Growth is a standalone Nordla module: like Finance and Analytics it has its own navigation and needs no other module
// to work. It shares the Nordla design system with them: same rail component and tokens (.sidebar/.nav-item,
// --nordla-menu-*; <html data-module="growth"> selects Growth's menu colour). Built pages have an href (hash routes of
// this module only); the others are visibly disabled ("coming soon"), never a dead link.
// Mobile (owner decision 2026-09-28): the bottom bar has 6 slots max - the 5 central pages (`mobile: true`) + "Plus", which
// opens a panel with every other entry (`more: true`: built pages as links, the others disabled). No built page is ever
// unreachable on mobile. Campagnes is not part of this version (no advertising connector): Contenu takes its slot.
const GROWTH_NAV = [
  { key: 'overview', icon: 'overview', href: '#/', mobile: true },
  { key: 'opportunities', icon: 'opportunities', href: '#/opportunities', mobile: true },
  // Produits Potentiels: official "produits" icon until a dedicated Growth pack icon exists.
  { key: 'potential', icon: 'produits', href: '#/potential', mobile: true },
  { key: 'content', icon: 'content', href: '#/content', mobile: true },
  { key: 'storeGrowth', icon: 'storeGrowth', href: '#/storeGrowth', more: true },
  { key: 'audience', icon: 'audience', href: '#/audience', mobile: true },
  { key: 'dropoff', icon: 'needsAttention', href: '#/dropoff', more: true },
  { key: 'pipeline', href: '#/pipeline', more: true },
  { key: 'inbox', href: '#/inbox', more: true },
  { key: 'social', href: '#/social', more: true },
  { key: 'ads', href: '#/ads', more: true },
];
// Secondary zone (bottom of the rail). Nordla AI keeps the official "Parle à Nordla" asset, as in Analytics.
const GROWTH_NAV_FOOT = [
  // Nordla AI and Paramètres (not built yet, disabled): desktop rail + the mobile "Plus" panel.
  { key: 'agents', parle: true, href: '#/agents', more: true },
  { key: 'experiments', href: '#/experiments', more: true },
  { key: 'admin', icon: 'settings', href: '#/admin', more: true },
];
function navItem(n, active) {
  const ico = n.parle ? h('span', { class: 'ico' }, NordlaIcon.parle('onTerracotta', 'md')) : coreNavIcon(n.key);
  const on = n.key === active;
  const cls = `nav-item${on ? ' active' : ''}${n.href ? '' : ' inert'}${n.mobile ? '' : ' gr-desktop-only'}${n.parle ? ' gr-ai' : ''}`;
  return n.href
    ? h('a', { class: cls, href: n.href, ...(on ? { 'aria-current': 'page' } : {}) }, ico, t(`gr.nav.${n.key}`))
    : h('span', { class: cls, title: t('gr.nav.soon'), 'aria-disabled': 'true' }, ico, t(`gr.nav.${n.key}`));
}
// ---- mobile "Plus" menu (only shown below 901px) ----
let navMoreOpen = false;
const MORE_ITEMS = () => [...GROWTH_NAV, ...GROWTH_NAV_FOOT].filter((n) => n.more);
function moreDots() {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('width', '20'); s.setAttribute('height', '20'); s.setAttribute('aria-hidden', 'true');
  for (const cx of [5, 12, 19]) { const c = document.createElementNS(s.namespaceURI, 'circle'); c.setAttribute('cx', cx); c.setAttribute('cy', '12'); c.setAttribute('r', '2.2'); c.setAttribute('fill', 'currentColor'); s.appendChild(c); }
  return s;
}
function setMoreOpen(open, focusBack) {
  navMoreOpen = open; render();
  if (open) { const first = document.querySelector('.gr-more-panel a, .gr-more-panel .gr-more-close'); if (first && first.focus) first.focus(); }
  else if (focusBack) { const b = document.querySelector('.gr-more-btn'); if (b && b.focus) b.focus(); }
}
function moreButton(active) {
  const inMore = MORE_ITEMS().some((n) => n.key === active);
  return h('button', { type: 'button', class: `nav-item gr-more-btn${inMore ? ' active' : ''}${navMoreOpen ? ' open' : ''}`, 'aria-haspopup': 'dialog', 'aria-expanded': navMoreOpen ? 'true' : 'false', 'aria-controls': 'gr-more-panel', ...(inMore ? { 'aria-current': 'page' } : {}), on: { click: () => setMoreOpen(!navMoreOpen) } },
    h('span', { class: 'ico gr-more-ico' }, moreDots()), t('gr.nav.more'));
}
function morePanel(active) {
  if (!navMoreOpen) return null;
  const item = (n) => {
    const on = n.key === active;
    const ico = h('span', { class: 'gr-more-item-ico' }, n.parle ? NordlaIcon.parle('onTerracotta', 'md') : coreNavIcon(n.key));
    return n.href
      ? h('a', { class: `gr-more-item${on ? ' active' : ''}`, href: n.href, ...(on ? { 'aria-current': 'page' } : {}), on: { click: () => { navMoreOpen = false; } } }, ico, h('span', { class: 'gr-more-item-label' }, t(`gr.nav.${n.key}`)))
      : h('span', { class: 'gr-more-item inert', 'aria-disabled': 'true' }, ico, h('span', { class: 'gr-more-item-label' }, t(`gr.nav.${n.key}`), h('span', { class: 'gr-more-soon' }, t('gr.nav.soon'))));
  };
  return h('div', { class: 'gr-more-wrap' },
    h('div', { class: 'gr-more-backdrop', on: { click: () => setMoreOpen(false, true) } }),
    h('div', { class: 'gr-more-panel', id: 'gr-more-panel', role: 'dialog', 'aria-modal': 'true', 'aria-label': t('gr.nav.moreTitle') },
      h('div', { class: 'gr-more-head' }, h('strong', null, t('gr.nav.moreTitle')), h('button', { type: 'button', class: 'gr-more-close', 'aria-label': t('gr.pp.close'), on: { click: () => setMoreOpen(false, true) } }, '×')),
      h('div', { class: 'gr-more-list' }, MORE_ITEMS().map(item))));
}
if (typeof document !== 'undefined' && document.addEventListener) {
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && navMoreOpen) setMoreOpen(false, true); });
}
// True when the page is served under Nordla's own address (/growth/...), i.e. inside the Core frame (index.html removes the frame otherwise).
const FRAMED = /^\/growth(\/|$)/.test(location.pathname);
// Displayed inside the Core frame (same-origin iframe on /growth/): the Core already shows the menu, the module title and the way back. A direct visit of /growth/ keeps its own header.
const EMBEDDED = FRAMED && (() => { try { return window.parent !== window && !!window.parent.document; } catch (e) { return false; } })();
/** The same rubriques as the sidebar, as one horizontal bar (inside Nordla). */
function tabsBar(active) {
  return h('nav', { class: 'gr-tabs', 'aria-label': t('gr.nav.aria') }, GROWTH_NAV.map((n) => navItem(n, active)), moreButton(active));
}
function sidebar(active) {
  return h('nav', { class: 'sidebar', 'aria-label': t('gr.nav.aria') },
    h('div', { class: 'brand' }, h('div', { class: 'brand-mark' }), h('div', { class: 'brand-name' }, t('gr.brand'))),
    h('div', { class: 'nav' }, GROWTH_NAV.map((n) => navItem(n, active)), moreButton(active)),
    h('div', { class: 'nav gr-nav-foot' }, GROWTH_NAV_FOOT.map((n) => navItem(n, active))));
}

function langSwitch() {
  const NAMES = { fr: 'Français', nl: 'Nederlands', en: 'English' };
  return h('div', { class: 'langswitch', role: 'group', 'aria-label': 'Interface language' },
    NORDLA_I18N.SUPPORTED.map((l) => h('button', { type: 'button', class: NORDLA_I18N.getLang() === l ? 'on' : '', title: NAMES[l], on: { click: () => { NORDLA_I18N.setLang(l); render(); } } }, l.toUpperCase())));
}

/** Top bar. The period comes from the PAGE definition (PAGES), so the pill is identical in every state; it is the window the page's engines use. */
function topbar(page) {
  return h('div', { class: 'topbar' },
    EMBEDDED ? null : h('div', { class: 'topbar-title' }, h('span', { class: 'nd-lockup' }, h('span', { class: 'nd-lockup-txt' }, h('b', null, 'Nordla'), h('small', null, t('gr.title'))))), // logo texte « Nordla + module » (propriétaire, 30/11)
    h('div', { class: 'topbar-right' }, periodPill(page), langSwitch()));
}
/** Standard D45 mobile, commun à tous les modules : en-tête ☰ du menu Nordla + nom du module (affiché seulement sous 900 px). */
function mobileHead() { return h('div', { class: 'gr-mhead' }, coreMenuButton(), h('div', { class: 'gr-mtitle' }, h('span', { class: 'nd-lockup' }, h('span', { class: 'nd-lockup-mark', 'aria-hidden': 'true' }), h('span', { class: 'nd-lockup-txt' }, h('b', null, 'Nordla'), h('small', null, t('gr.title')))))); }
/** Même bouton que NordlaCoreRail.toggle() (même classe, même effet), créé ici car la page est dessinée avant que le menu du Core soit chargé. */
function coreMenuButton() {
  if (window.NordlaCoreRail) return window.NordlaCoreRail.toggle();
  return h('button', { type: 'button', class: 'menu-toggle', 'aria-label': 'Menu Nordla', 'aria-controls': 'corerail', on: { click: (e) => { const shell = e.currentTarget.closest('.shell.nordla-frame'); if (shell) shell.classList.toggle('menu-open'); } } }, '☰');
}
/** Ligne de contexte mobile (période et langue), sous les rubriques : mêmes éléments que la barre du haut sur ordinateur. */
function mobileContext(page) { return h('div', { class: 'gr-mcontext' }, periodPill(page), langSwitch()); }
function periodPill(page) {
  const p = page.period;
  const pill = p.perAgent ? h('span', { class: 'period-pill locked', 'aria-disabled': 'true' }, NordlaIcon.semantic('calendrier', 'sm'), t('gr.ag.periodPerAgent'))
    : p.none ? h('span', { class: 'period-pill locked', 'aria-disabled': 'true' }, t('gr.adm.periodNone'))
    : p.custom
    ? h('span', { class: 'period-pill locked', title: t('gr.do.periodNote'), 'aria-disabled': 'true' }, NordlaIcon.semantic('calendrier', 'sm'), doData && doData.window ? doWindow(doData) : t('gr.do.periodPending'))
    : p.weeks
    ? h('span', { class: 'period-pill locked', title: t('gr.period.weeksNote', p.weeks), 'aria-disabled': 'true' }, NordlaIcon.semantic('calendrier', 'sm'), t('gr.period.lastWeeks', p.weeks), h('span', { class: 'period-fixed' }, t('gr.period.fixed')))
    : p.days === 30
      ? h('span', { class: 'period-pill locked', title: t('gr.period.fixedNote'), 'aria-disabled': 'true' }, NordlaIcon.semantic('calendrier', 'sm'), t('gr.period.last30'), h('span', { class: 'period-fixed' }, t('gr.period.fixed')))
      : h('span', { class: 'period-pill locked', title: t('gr.period.daysNote', p.days), 'aria-disabled': 'true' }, NordlaIcon.semantic('calendrier', 'sm'), t('gr.period.lastDays', p.days), h('span', { class: 'period-fixed' }, t('gr.period.fixed')));
  return pill;
}

// ---------- KPI row (Analytics' ex-kpi tile) ----------
function kpi(iconName, label, value, line) {
  return h('div', { class: 'ex-kpi' },
    iconName ? h('span', { class: 'ex-kpi-ico' }, gi(iconName, 'lg')) : null,
    h('div', { class: 'ex-kpi-body' }, h('div', { class: 'ex-kpi-label' }, label), h('div', { class: 'ex-kpi-value' }, value), line));
}
function kpiRow(d) {
  const k = d.kpis;
  // 3 tiles, the same row as Opportunités (gr-pr-kpis). Source of each: the Opportunités aggregator (the four real engines).
  const note = (...lines) => h('div', { class: 'ex-kpi-note' }, lines.filter(Boolean).map((l, i) => (i ? h('div', { class: 'gr-kpi-hint' }, l) : l)));
  const pr = (key, icon, label, ...lines) => (k[key] ? kpi(icon, label, num(k[key].value), note(...lines)) : kpi(icon, label, t('gr.dash'), note(t('gr.src.unavailable'))));
  return h('div', { class: 'ex-kpi-row gr-kpi-row gr-pr-kpis' },
    pr('fix', 'needsAttention', t('gr.kpi.fix'), k.fix ? t('gr.kpi.fixNote', num(k.fix.corrections)) : '', t('gr.kpi.fixHint')),
    pr('commercial', 'topOpportunities', t('gr.kpi.commercial'), t('gr.kpi.commercialNote')),
    pr('watch', 'pipelineStatus', t('gr.kpi.watch'), t('gr.kpi.watchNote')));
}

// The empty "À corriger" message says what was really established: a checked zero, nothing to analyse, or an incomplete check (a source is down).
const fixEmptyKey = (state) => (state === 'NO_DATA' ? 'gr.op.fix.emptyNoData' : state === 'PARTIAL' ? 'gr.op.fix.emptyPartial' : 'gr.op.fix.empty');
// ---------- Needs your attention = the first "À corriger maintenant" groups of Opportunités (real, grouped by problem) ----------
const ovLink = () => h('a', { class: 'gr-op-link', href: '#/opportunities' }, t('gr.ov.toOpportunities'));
function attentionCard(d) {
  if (!d.attention) return h('div', { class: 'ex-card gr-att' }, cardHead('needsAttention', t('gr.att.title')), h('div', { class: 'gr-pp-empty' }, t('gr.ov.prioritiesUnavailable')));
  return h('div', { class: 'ex-card gr-att' },
    cardHead('needsAttention', t('gr.att.title'), chip(num(d.kpis.fix ? d.kpis.fix.value : d.attention.length), d.attention.length ? '' : 'mute')),
    d.attention.length
      ? h('div', { class: 'ex-movers' }, d.attention.map((g) => h('div', { class: 'ex-mover gr-row', 'data-priority-id': g.id },
        icoBubble(g.kind === 'purchaseCost' ? 'srcCost' : 'content'),
        h('div', { class: 'ex-mover-main' },
          h('div', { class: 'ex-mover-name' }, opFixTitle(g)),
          h('div', { class: 'ex-mover-sub gr-wrap' }, t(g.kind === 'purchaseCost' ? 'gr.op.fix.purchaseCost.why' : `gr.op.fix.content.${g.problem}.why`))))))
      : h('div', { class: 'gr-pp-empty', 'data-fix-state': d.fixState || 'CHECKED' }, t(fixEmptyKey(d.fixState))),
    h('div', { class: 'ex-foot' }, ovLink()));
}

// ---------- Store growth (NordlaCharts.sparkline = Analytics' KPI sparkline) ----------
function storeMetric(label, value, deltaEl, series, note) {
  return h('div', { class: 'gr-store-metric' },
    h('div', { class: 'ex-kpi-label' }, label),
    h('div', { class: 'gr-store-value' }, value),
    deltaEl,
    note ? h('div', { class: 'ex-kpi-note' }, note) : null,
    series ? h('div', { class: 'kpi-spark' }, NordlaCharts.sparkline(series)) : null);
}
// Store sales only: REAL (Croissance magasin's engine, its own 8-week window) or explicitly unavailable - never a demo value.
// Footfall and conversion have no source and are not shown on Vue d'ensemble (owner rule 2026-09-28).
function storeCard(d) {
  const r = (d.real && d.real.store) || { mode: 'unavailable' };
  const revenue = r.mode === 'store'
    ? storeMetric(t('gr.store.realRevenue', r.weeks), new Intl.NumberFormat(tag(), { style: 'currency', currency: r.currency || 'EUR', maximumFractionDigits: 0 }).format(r.net), r.change == null ? null : delta(r.change), r.weekly)
    : storeMetric(t('gr.store.revenue'), t('gr.dash'), null, null, t(r.mode === 'noStore' ? 'gr.store.noStore' : 'gr.store.unavailable'));
  return h('div', { class: 'ex-card gr-store' },
    cardHead('storeGrowth', t('gr.store.title'), r.mode === 'store' ? chip(t('gr.store.realChip'), 'gr-good') : null),
    h('div', { class: 'gr-store-grid' }, revenue));
}

// ---------- Commercial opportunities = Opportunités' validated section (may be empty: stated honestly) ----------
function opportunitiesCard(d) {
  if (!d.opportunities) return h('div', { class: 'ex-card gr-opps' }, cardHead('topOpportunities', t('gr.opp.title')), h('div', { class: 'gr-pp-empty' }, t('gr.ov.prioritiesUnavailable')));
  return h('div', { class: 'ex-card gr-opps' },
    cardHead('topOpportunities', t('gr.opp.title'), chip(num(d.kpis.commercial ? d.kpis.commercial.value : d.opportunities.length), d.opportunities.length ? 'gr-good' : 'mute')),
    d.opportunities.length
      ? h('div', { class: 'ex-movers' }, d.opportunities.map((i) => h('div', { class: 'ex-mover gr-row', 'data-priority-id': i.id },
        icoBubble(OP_ITEM_ICON[i.kind]),
        h('div', { class: 'ex-mover-main' }, h('div', { class: 'ex-mover-name' }, opCommercialTitle(i)), h('div', { class: 'ex-mover-sub gr-wrap' }, opCommercialWhy(i))))))
      : h('div', { class: 'gr-pp-empty gr-pr-empty' }, h('strong', { class: 'gr-ink' }, t('gr.op.com.emptyTitle')), h('span', null, t('gr.opp.emptyText'))),
    h('div', { class: 'ex-foot' }, ovLink()));
}

// ---------- pages + router ----------
// Hash routes inside Growth only: '#/' = Overview, '#/opportunities' = Opportunités, '#/potential' = Produits Potentiels,
// '#/audience' = Audience, '#/content' = Contenu, '#/storeGrowth' = Croissance magasin. Any other hash (e.g. a former '#/campaigns'
// link) shows Vue d'ensemble. Each page's payload is fetched once and cached; a language or filter change re-renders from the cache.
let data = null; let oppData = null; let potData = null; let audData = null; let ctData = null; let stData = null; let doData = null;
// Load state per page: undefined (not requested), 'loading', or { code } after a failed request (safe, known codes only).
const loadState = {};
const ERROR_CODES = ['TENANT_NOT_CONFIGURED', 'DATA_UNAVAILABLE', 'NETWORK', 'UNKNOWN'];
// `period` = the window the page's engines really use (the top bar shows it in every state).
const PAGES = {
  overview: { title: 'gr.title', subtitle: 'gr.subtitle', url: `${GROWTH_API}/overview`, period: { weeks: 8 }, get: () => data, set: (v) => { data = v; }, render: renderOverview },
  opportunities: { title: 'gr.op.title', subtitle: 'gr.op.subtitle', url: `${GROWTH_API}/opportunities`, period: { weeks: 8 }, get: () => oppData, set: (v) => { oppData = v; }, render: renderOpportunities },
  potential: { title: 'gr.pp.title', subtitle: 'gr.pp.subtitle', url: `${GROWTH_API}/products`, period: { weeks: 8 }, get: () => potData, set: (v) => { potData = v; }, render: renderPotential },
  audience: { title: 'gr.au.title', subtitle: 'gr.au.subtitle', url: `${GROWTH_API}/audience`, period: { days: 90 }, get: () => audData, set: (v) => { audData = v; }, render: renderAudience },
  content: { title: 'gr.ct.title', subtitle: 'gr.ct.subtitle', url: `${GROWTH_API}/content`, period: { weeks: 8 }, get: () => ctData, set: (v) => { ctData = v; }, render: renderContent },
  agents: { title: 'gr.ag.title', subtitle: 'gr.ag.subtitle', url: `${GROWTH_API}/agents`, period: { perAgent: true }, get: () => agData, set: (v) => { agData = v; }, render: renderAgents },
  pipeline: { title: 'gr.src.pipeline.title', subtitle: 'gr.src.pipeline.subtitle', url: `${GROWTH_API}/sources/pipeline`, period: { none: true }, get: () => srcData.pipeline, set: (v) => { srcData.pipeline = v; }, render: (m, s) => renderSource('pipeline', m, s) },
  inbox: { title: 'gr.src.inbox.title', subtitle: 'gr.src.inbox.subtitle', url: `${GROWTH_API}/sources/inbox`, period: { none: true }, get: () => srcData.inbox, set: (v) => { srcData.inbox = v; }, render: (m, s) => renderSource('inbox', m, s) },
  social: { title: 'gr.src.social.title', subtitle: 'gr.src.social.subtitle', url: `${GROWTH_API}/sources/social`, period: { none: true }, get: () => srcData.social, set: (v) => { srcData.social = v; }, render: (m, s) => renderSource('social', m, s) },
  ads: { title: 'gr.src.ads.title', subtitle: 'gr.src.ads.subtitle', url: `${GROWTH_API}/sources/ads`, period: { none: true }, get: () => srcData.ads, set: (v) => { srcData.ads = v; }, render: (m, s) => renderSource('ads', m, s) },
  experiments: { title: 'gr.xp.title', subtitle: 'gr.xp.subtitle', url: `${GROWTH_API}/experiments`, period: { none: true }, get: () => xpData, set: (v) => { xpData = v; }, render: renderExperiments },
  admin: { title: 'gr.adm.title', subtitle: 'gr.adm.subtitle', url: `${GROWTH_API}/admin`, period: { none: true }, get: () => admData, set: (v) => { admData = v; }, render: renderAdmin },
  dropoff: { title: 'gr.do.title', subtitle: 'gr.do.subtitle', url: `${GROWTH_API}/dropoff`, period: { custom: true }, get: () => doData, set: (v) => { doData = v; }, render: renderDropoff },
  storeGrowth: { title: 'gr.st.title', subtitle: 'gr.st.subtitle', url: `${GROWTH_API}/store`, period: { weeks: 8 }, get: () => stData, set: (v) => { stData = v; }, render: renderStore },
};
function currentPage() { const p = location.hash.replace(/^#\/?/, '').split('?')[0]; return PAGES[p] && p !== 'overview' ? p : 'overview'; }
// Deep link to a target of an opportunity: #/potential?open=<product id>&variant=<variant id>, #/audience?open=<segment key>. Identifiers are Growth's own stable ids.
function hashParam(name) {
  const q = location.hash.split('?')[1]; if (!q) return null;
  for (const part of q.split('&')) { const [k, v = ''] = part.split('='); if (k === name) { try { return decodeURIComponent(v); } catch { return null; } } }
  return null;
}
/** A2: #/opportunities?open=<id> scrolls to the row of that conversation (its detail is opened by inbox.js). Nothing happens when the row is absent. */
function focusDeepLink() {
  const id = hashParam('open'); if (!id || typeof document.querySelectorAll !== 'function') return;
  const el = [...document.querySelectorAll('[data-priority-id]')].find((n) => n.getAttribute('data-priority-id') === id);
  if (el && typeof el.scrollIntoView === 'function') el.scrollIntoView({ block: 'start' });
}
function clearHashParams(page) { if (typeof history !== 'undefined' && history.replaceState && location.hash.includes('?')) history.replaceState(null, '', `#/${page}`); }

// Partial data: the figures below are real but some engines could not be read; they are named, never hidden (same wording as Opportunités).
function partialNote(d) {
  const names = { products: 'potential', audience: 'audience', store: 'storeGrowth', content: 'content' };
  return d.unavailableSources && d.unavailableSources.length ? h('div', { class: 'ex-card gr-pr-card' }, h('div', { class: 'gr-pp-empty' }, t('gr.op.srcUnavailable', d.unavailableSources.map((k) => t(`gr.nav.${names[k]}`)).join(', ')))) : null;
}
function renderOverview(main, safe) {
  const note = safe(partialNote); if (note) main.appendChild(note);
  main.appendChild(safe(kpiRow));
  main.appendChild(h('div', { class: 'gr-grid gr-grid-main' }, safe(attentionCard), safe(opportunitiesCard), safe(storeCard)));
}

function render() {
  const key = currentPage(); const page = PAGES[key]; const d = page.get();
  document.documentElement.lang = NORDLA_I18N.getLang();
  const app = document.getElementById('app');
  const main = h('main', { class: 'main gr-main' });
  // Inside Nordla (/growth/...): the Core rail stays on the left and Croissance's rubriques are a horizontal bar on top.
  app.replaceChildren(FRAMED ? h('div', { class: EMBEDDED ? 'gr-framed gr-embedded' : 'gr-framed' }, EMBEDDED ? null : mobileHead(), tabsBar(key), main, morePanel(key)) : h('div', { class: 'shell' }, sidebar(key), main, morePanel(key)));
  main.appendChild(topbar(page));
  main.appendChild(mobileContext(page));
  main.appendChild(h('div', { class: 'ex-head' }, h('div', null, h('h1', { class: 'ex-title' }, t(page.title)), h('p', { class: 'ex-sub' }, t(page.subtitle)))));
  if (!d) { main.appendChild(loadStateCard(key)); applyDialogFocus(); return; }
  // Each section is built on its own: a failing section is replaced by an empty state, the rest of the page still renders.
  const safe = (fn) => { try { return fn(d); } catch (e) { console.error('growth section failed', e); return h('div', { class: 'ex-card' }, NordlaCharts.insufficient(t('gr.noData'), '')); } };
  page.render(main, safe);
  if (key === 'opportunities') focusDeepLink();
  applyDialogFocus();
}

// ---------- shared states: loading (never "unavailable") and error (safe category + retry). Empty / partial stay per page. ----------
function loadStateCard(key) {
  const s = loadState[key];
  if (s && s !== 'loading') {
    return h('div', { class: 'ex-card gr-state gr-state-error', role: 'alert' },
      h('strong', { class: 'gr-state-title' }, t('gr.state.errorTitle')),
      h('p', { class: 'gr-state-text' }, t(`gr.state.error.${s.code}`)),
      h('button', { type: 'button', class: 'btn-outline gr-state-retry', on: { click: () => loadPage(key) } }, t('gr.state.retry')));
  }
  return h('div', { class: 'ex-card gr-state gr-state-loading', role: 'status', 'aria-live': 'polite' },
    h('span', { class: 'gr-spinner', 'aria-hidden': 'true' }), h('span', { class: 'gr-state-text' }, t('gr.state.loading')));
}
// The current page's request, started during the sign-in check (session.js boot) so it runs in parallel with the follow-up load. Used once, by loadPage.
let preloaded = null;
function prefetchCurrentPage() { const key = currentPage(); const page = PAGES[key]; if (!page || page.get()) return; preloaded = { key, res: fetch(page.url) }; }
async function loadPage(key) {
  const page = PAGES[key];
  loadState[key] = 'loading';
  if (currentPage() === key) render();
  try {
    const early = preloaded && preloaded.key === key ? preloaded.res : null; preloaded = null;
    const r = early ? await early : await fetch(page.url);
    if (r.status === 401 && typeof growthHosted !== 'undefined') { delete loadState[key]; growthHosted.expired(); return; } // the hosted session ended: back to the sign-in
    if (r.ok) { page.set(await r.json()); delete loadState[key]; }
    else {
      let code = 'UNKNOWN';
      try { const j = await r.json(); if (j && j.error && ERROR_CODES.includes(j.error.code)) code = j.error.code; } catch (e) { /* not JSON: stays UNKNOWN */ }
      loadState[key] = { code };
    }
  } catch (e) { loadState[key] = { code: 'NETWORK' }; }
  if (currentPage() === key) render();
}

// ---------- dialogs (detail panels + mobile "Plus"): focus moved in on open, Tab trapped inside, restored on close ----------
// Pages call dialogOpened(trigger) / dialogClosed() and give their triggers a stable data-focus-id: a re-render replaces the DOM,
// so the trigger is found again by that id to restore the focus.
const dialogFocus = { restoreId: null, pending: null };
function dialogOpened(trigger) { dialogFocus.restoreId = trigger && trigger.getAttribute ? trigger.getAttribute('data-focus-id') : null; dialogFocus.pending = 'in'; }
function dialogClosed() { dialogFocus.pending = 'restore'; }
function applyDialogFocus() {
  if (typeof document.querySelector !== 'function') return;
  if (dialogFocus.pending === 'in') {
    const target = document.querySelector('.gr-pp-drawer .gr-pp-close');
    if (target && target.focus) target.focus();
  } else if (dialogFocus.pending === 'restore') {
    const id = dialogFocus.restoreId;
    const el = id && typeof document.querySelectorAll === 'function' ? [...document.querySelectorAll('[data-focus-id]')].find((x) => x.getAttribute('data-focus-id') === id) : null;
    if (el && el.focus) el.focus();
    dialogFocus.restoreId = null;
  }
  dialogFocus.pending = null;
}
const FOCUSABLE = 'a[href], button:not([disabled]), select:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex="-1"])';
if (typeof document !== 'undefined' && document.addEventListener) {
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Tab' || typeof document.querySelector !== 'function') return;
    const dlg = document.querySelector('.gr-pp-drawer') || (navMoreOpen ? document.querySelector('.gr-more-panel') : null);
    if (!dlg) return;
    const items = [...dlg.querySelectorAll(FOCUSABLE)].filter((x) => x.offsetParent !== null || x === document.activeElement);
    if (!items.length) return;
    const first = items[0]; const last = items[items.length - 1];
    if (!dlg.contains(document.activeElement)) { e.preventDefault(); first.focus(); }
    else if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  });
}

async function route() {
  navMoreOpen = false; // a navigation always closes the mobile "Plus" menu
  const key = currentPage(); const page = PAGES[key];
  if (!page.get() && loadState[key] !== 'loading') await loadPage(key);
  else render();
  window.scrollTo(0, 0);
}
// Inside Nordla only (/growth/...): the Core rail (its own file, served by Core) goes on the left, the page keeps its own container on the right.
// Standalone pages are not touched: no extra markup, no rail.
if (FRAMED) {
  const app = document.getElementById('app');
  const frame = document.createElement('div'); frame.className = 'shell';
  const rail = document.createElement('div'); rail.setAttribute('data-nordla-core-rail', 'growth');
  app.parentNode.insertBefore(frame, app); frame.appendChild(rail); frame.appendChild(app); app.className = 'mainarea';
  const css = document.createElement('link'); css.rel = 'stylesheet'; css.href = '/nordla-core-rail.css'; document.head.appendChild(css);
  const js = document.createElement('script'); js.src = '/nordla-core-rail.js'; document.body.appendChild(js);
}
window.addEventListener('hashchange', route);
// HOSTED (session.js is in the page only then): sign in and load the merchant's follow-up first. The local preview goes straight to the screen.
if (typeof growthHosted !== 'undefined') growthHosted.boot(route, prefetchCurrentPage); else route();
