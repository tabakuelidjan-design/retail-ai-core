'use strict';
// Nordla AI - Analytics Premium - Brief page only (Step 1). Plain DOM, no framework, no dependency,
// matching the convention already used by the Finance module's UI.
// All display copy goes through NORDLA_I18N.t(key, ...args) - see i18n.js + lang-fr/nl/en.js. Never
// hardcode UI text here: add the key to all three dictionaries instead.

const t = NORDLA_I18N.t;

/** Displayed inside the Core frame: the Core already shows the menu, the module title and the way back, so the module draws no header branding there. Standalone: false. */
const inCoreFrame = () => !!(window.NordlaCoreRail && window.NordlaCoreRail.isEmbedded && window.NordlaCoreRail.isEmbedded());
function h(tag, attrs, ...children) {
  const el = document.createElement(tag);
  if (attrs) for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') el.className = v;
    else if (k === 'style') el.setAttribute('style', v);
    else if (k === 'html') el.innerHTML = v;
    else if (k === 'on' && v) for (const [ev, fn] of Object.entries(v)) el.addEventListener(ev, fn);
    else if (v != null) el.setAttribute(k, v);
  }
  for (const c of children.flat(Infinity)) if (c != null) el.append(c.nodeType ? c : document.createTextNode(String(c)));
  return el;
}
const svg = (paths, size = 16) => {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('width', size); s.setAttribute('height', size);
  s.setAttribute('fill', 'none'); s.setAttribute('stroke', 'currentColor'); s.setAttribute('stroke-width', '1.8');
  s.setAttribute('stroke-linecap', 'round'); s.setAttribute('stroke-linejoin', 'round');
  paths.forEach((d) => { const p = document.createElementNS('http://www.w3.org/2000/svg', 'path'); p.setAttribute('d', d); s.appendChild(p); });
  return s;
};
const ICONS = {
  brief: ['M4 4h16v16H4z', 'M9 9h6M9 13h6M9 17h3'],
  changed: ['M4 18V6M4 6l4 4M10 6v12M16 6v12M16 6l4 4'],
  explore: ['M12 12m-8 0a8 8 0 1 0 16 0a8 8 0 1 0 -16 0', 'M14.5 9.5l-2 5-5 2 2-5z'],
  customers: ['M17 20a5 5 0 0 0-10 0', 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8z'],
  products: ['M4 8l8-4 8 4-8 4-8-4z', 'M4 8v8l8 4 8-4V8', 'M12 12v8'],
  spark: ['M5 12l4-6 4 3 4-8 2 5'],
  check: ['M20 6L9 17l-5-5'],
  clock: ['M12 12m-9 0a9 9 0 1 0 18 0a9 9 0 1 0 -18 0', 'M12 7v5l3 3'],
  up: ['M7 17L17 7', 'M9 7h8v8'],
  down: ['M7 7L17 17', 'M9 17h8v-8'],
  info: ['M12 12m-9 0a9 9 0 1 0 18 0a9 9 0 1 0 -18 0', 'M12 11v5.5', 'M12 8.2v.1'],
  group: ['M17 21v-2a4 4 0 0 0-4-4H7a4 4 0 0 0-4 4v2', 'M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8', 'M23 21v-2a4 4 0 0 0-3-3.87', 'M16 3.13a4 4 0 0 1 0 7.75'],
  chevronDown: ['M6 9l6 6 6-6'],
};
/** Small filled-dot vertical "more" icon - the shared icon() helper draws stroke-only outline icons,
 * which doesn't work for solid dots, so this builds its own tiny SVG instead. */
function dotsIcon(size = 14) {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  s.setAttribute('viewBox', '0 0 4 16'); s.setAttribute('width', size * 0.25); s.setAttribute('height', size);
  for (const cy of [2, 8, 14]) {
    const c = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
    c.setAttribute('cx', '2'); c.setAttribute('cy', String(cy)); c.setAttribute('r', '1.6'); c.setAttribute('fill', 'currentColor');
    s.appendChild(c);
  }
  return s;
}
const icon = (name, size) => svg(ICONS[name] || ICONS.spark, size);
// Section menu icons = the shared Phosphor duotone sprite of Nordla (src/shared/assets/nordla/icons/sprite.svg, owner choice 30/11/2026).
const AN_NAV_PH = { brief: 'point-du-matin', changed: 'changements', explore: 'exploration', customers: 'clients', products: 'produit' };
function phSvg(id, size) {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  s.setAttribute('viewBox', '0 0 256 256'); s.setAttribute('width', String(size)); s.setAttribute('height', String(size)); s.setAttribute('aria-hidden', 'true');
  const u = document.createElementNS(s.namespaceURI, 'use'); u.setAttribute('href', `/nordla-assets/icons/sprite.svg#${id}`); s.appendChild(u);
  return s;
}

// Amounts use the same formatters as Exploration / Clients / Produits (explorer.js, locale of the chosen language: fr-BE, nl-BE,
// en-GB): totals in whole euros ("1 234 €"), per-order amounts such as the average basket with cents ("52,37 €").
const fmtMoney = (v, cur) => (v == null ? t('common.dash') : exMoney(v, cur));
const fmtMoneyCents = (v, cur) => (v == null ? t('common.dash') : exMoney2(v, cur));
// Percentages, numbers and dates follow the chosen language's Belgian locale (fr-BE "72,2 %", nl-BE "72,2%", en-GB "72.2%").
const fmtPct = (v, digits = 1) => (v == null ? t('common.dash') : new Intl.NumberFormat(chartTag(), { style: 'percent', minimumFractionDigits: digits, maximumFractionDigits: digits }).format(v));
const fmtNum = (v, digits = 0) => new Intl.NumberFormat(chartTag(), { minimumFractionDigits: digits, maximumFractionDigits: digits }).format(v);
const fmtDate = (iso) => (iso ? new Date(`${iso}T00:00:00Z`).toLocaleDateString(chartTag(), { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }) : t('common.dash'));
const fmtAgo = (iso) => {
  if (!iso) return t('common.dash');
  const mins = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000));
  if (mins < 1) return t('time.justNow');
  if (mins < 60) return t('time.minAgo', mins);
  const hrs = Math.round(mins / 60);
  if (hrs < 24) return t('time.hAgo', hrs);
  return t('time.dAgo', Math.round(hrs / 24));
};
const greeting = () => { const h = new Date().getHours(); return h < 12 ? t('greeting.morning') : h < 18 ? t('greeting.afternoon') : t('greeting.evening'); };

/** Real daily sparkline (no fabricated/interpolated points - null days, e.g. no orders so no margin
 * ratio, are simply skipped rather than drawn as zero). Trend color (up/down) is derived from the
 * real first-vs-last known value, never an arbitrary/decorative color. */
// Real daily points only: a null day (e.g. no orders, so no AOV/margin that day) is skipped, never
// drawn as zero or interpolated. There is no real period-over-period comparison in this data yet
// (a real comparison exists in the report, but the sparkline itself is a single-period line), so it is never colored
// green/red - a same-period first-vs-last read is not a measured comparison and would misrepresent
// noise as a verdict. It always renders in the neutral Nordla chart color (muted slate) until a real
// previous-period series exists to compare against.
const MIN_SPARKLINE_POINTS = 2;
// Nordla Chart System (shared/nordla-charts.js). Every chart below only draws real daily values; a null day is skipped.
const LANG_TAG = { fr: 'fr-BE', nl: 'nl-BE', en: 'en-GB' };
const chartTag = () => LANG_TAG[NORDLA_I18N.getLang()] || 'en-GB';
const fmtCompactMoney = (v, cur) => new Intl.NumberFormat(chartTag(), { style: 'currency', currency: cur || 'EUR', notation: 'compact', maximumFractionDigits: 1 }).format(v);
const fmtDay = (iso) => new Date(`${iso}T00:00:00Z`).toLocaleDateString(chartTag(), { day: 'numeric', month: 'short', timeZone: 'UTC' });
/** Real [value, date] points only (nulls skipped, never drawn as zero or interpolated); null when fewer than 2 remain. */
function realPoints(values, dates) {
  const pts = values.map((v, i) => ({ value: v, date: dates ? dates[i] : null })).filter((p) => p.value != null);
  return pts.length >= MIN_SPARKLINE_POINTS ? pts : null;
}
/** 01 KPI Sparkline. */
function sparkline(values) {
  const pts = realPoints(values);
  return pts ? NordlaCharts.sparkline(pts.map((p) => p.value)) : null;
}
/** 02 Trend Line (real dated series). Returns null when there are not enough real points. */
function trendChart(values, dates, opts = {}) {
  const pts = realPoints(values, dates);
  if (!pts || !dates) return null;
  return NordlaCharts.trendLine(pts.map((p) => ({ label: fmtDay(p.date), value: p.value })), { format: opts.format, height: opts.height || 190, label: opts.label });
}

function kpiCard(label, value, note, series, detail, icon) {
  const chart = series ? sparkline(series) : null;
  const insufficientData = series && !chart;
  return h('div', { class: 'kpi-card' },
    icon ? h('span', { class: 'kpi-ico', 'aria-hidden': 'true' }, NordlaIcon.semantic(icon, 'md')) : null, // standard D45 : icône de l'indicateur
    h('div', { class: 'kpi-label' }, label, h('span', { class: 'kpi-info', title: t('kpi.infoTitle') }, 'i')),
    h('div', { class: 'kpi-value' }, value),
    h('div', { class: 'kpi-delta-row' }, h('span', { class: 'kpi-period' }, t('kpi.thisPeriod')), note ? h('span', { class: 'kpi-note' }, note) : null),
    detail ? h('div', { class: 'kpi-cost-detail' }, detail) : null,
    chart ? h('div', { class: 'kpi-spark' }, chart) : null,
    insufficientData ? h('div', { class: 'kpi-spark-empty' }, t('kpi.insufficientHistory')) : null);
}

// Real product thumbnail (Shopify featuredImage) when the product has one; otherwise the same
// neutral swatch as before. Never another product's image or a stock photo as a stand-in.
function rankThumb(p) {
  if (!p.imageUrl) return h('div', { class: 'rank-thumb' });
  // If the real URL fails to load (e.g. gone since the report was generated), fall back to the
  // neutral swatch rather than showing a broken-image icon - never substitute another image.
  const img = h('img', { class: 'rank-thumb-img', src: p.imageUrl, alt: p.title, loading: 'lazy', on: { error: () => img.replaceWith(h('div', { class: 'rank-thumb' })) } });
  return img;
}

function rankRow(p, cur, maxValue, shareOfTop) {
  const pct = maxValue ? Math.max(4, Math.round((p.netSalesExTax / maxValue) * 100)) : 0;
  return h('div', { class: 'rank-row' },
    rankThumb(p),
    h('div', { class: 'rank-main' },
      h('div', { class: 'rank-name-row' }, h('span', { class: 'rank-name' }, p.title), h('span', { class: 'rank-share' }, fmtPct(shareOfTop / 100, 0))),
      h('div', { class: 'rank-bar-track' }, h('div', { class: 'rank-bar-fill', style: `width:${pct}%` }))),
    h('div', { class: 'rank-value' }, h('strong', null, fmtMoney(p.netSalesExTax, cur)), h('div', { class: 'empty-note', style: 'margin-top:3px' }, t('insight.units', p.unitsSold))));
}

// route key -> [icon, nav label key, href]. Only 'brief' and 'changed' are real pages so far;
// the rest stay inert (no href) rather than link to a page that doesn't exist yet.
// [route key, official Nordla icon name, label key, href]
const NAV_ITEMS = [
  ['brief', 'resume', 'nav.brief', '#/'],
  ['changed', 'ceQuiAChange', 'nav.changed', '#/what-changed'],
  ['explore', 'explorer', 'nav.explore', '#/explorer'],
  ['customers', 'clients', 'nav.customers', '#/customers'],
  ['products', 'produits', 'nav.products', '#/products'],
];
/** The Core menu (the one menu on the left, shared by every module) with Analyses selected. */
function coreMenu() {
  if (!window.NordlaCoreRail) return h('div', { class: 'core-rail-missing' });
  return window.NordlaCoreRail.create({ current: 'analytics', base: location.origin });
}
/** The module's sections in a horizontal bar above the central area (coloured tabs with icons, Analytics line), with the
 *  phone's Core menu button, the standalone way back and the Ask Nordla action (Shopify line). N0 consolidation keeps both. */
function moduleTabs(activeRoute) {
  const standalone = location.pathname.split('/')[1] !== 'analyses';
  const colors = {
    brief: '#46778D',
    changed: '#C1573F',
    explore: '#7842B8',
    customers: '#19946B',
    products: '#E87924',
  };
  const embedded = inCoreFrame();
  return h('div', { class: 'module-head' },
    window.NordlaCoreRail && !embedded ? window.NordlaCoreRail.toggle() : null, // the phone's ☰ opens the Core menu (inside the Core frame the Core's own menu is used)
    embedded ? null : h('div', { class: 'an-mtitle' }, h('span', { class: 'nd-lockup' }, h('span', { class: 'nd-lockup-mark', 'aria-hidden': 'true' }), h('span', { class: 'nd-lockup-txt' }, h('b', null, 'Nordla'), h('small', null, t('topbar.title'))))), // standard D45 mobile : logo du module dans l'en-tête (affiché seulement sous 900 px)
    standalone ? h('a', { class: 'back-core', href: '../' }, t('nav.backCore')) : null,
    h('nav', { class: 'analytics-tabs', 'aria-label': t('brand.name') },
      NAV_ITEMS.map(([route, _semanticIcon, key, href]) => h('a', {
        class: `analytics-tab ${activeRoute === route ? 'active' : ''}`,
        href,
        style: `--tab-color: ${colors[route] || '#46778D'}`,
        ...(activeRoute === route ? { 'aria-current': 'page' } : {}),
      }, h('span', { class: 'analytics-tab-icon' }, phSvg(AN_NAV_PH[route] || 'graphique', 20)), h('span', null, t(key))))),
    h('button', { class: 'cta-primary module-ask', type: 'button', on: { click: () => { if (window.nordlaAskOpen) window.nordlaAskOpen(); } } }, NordlaIcon.parle('onTerracotta', 'md'), t('nav.askNordla')));
}
function sidebar(activeRoute) {
  return h('div', { class: 'sidebar' },
    h('div', { class: 'brand' }, h('div', { class: 'brand-mark' }), h('div', { class: 'brand-name' }, t('brand.name'))),
    h('a', { class: 'back-core', href: '../' }, t('nav.backCore')), // back to the Nordla home (under the Core origin the page is /analytics/)
    h('div', { class: 'nav' }, NAV_ITEMS.map(([route, ic, key, href]) => (href
      ? h('a', { class: `nav-item ${activeRoute === route ? 'active' : ''}`, href }, h('span', { class: 'ico' }, NordlaIcon.semantic(ic, 'md')), t(key))
      : h('span', { class: 'nav-item inert' }, h('span', { class: 'ico' }, NordlaIcon.semantic(ic, 'md')), t(key))))),
    h('div', { class: 'sidebar-foot' },
      h('span', { class: 'ico' }, NordlaIcon.parle('onTerracotta', 'md')),
      h('div', null, h('strong', null, t('nav.askNordla')), h('span', null, t('sidebar.askSubtitle')))));
}

// Same pattern as the Finance module's langSwitch(): a small FR/NL/EN segmented control that calls
// I18N.setLang() then re-renders the current view. Nordla has one page today, so "re-render" means
// rebuilding the Brief page from the already-fetched brief data - no re-fetch, no full reload.
function langSwitch(onChange) {
  const NAMES = { fr: 'Français', nl: 'Nederlands', en: 'English' };
  return h('div', { class: 'langswitch', role: 'group', 'aria-label': 'Interface language' },
    NORDLA_I18N.SUPPORTED.map((l) => h('button', { type: 'button', class: NORDLA_I18N.getLang() === l ? 'on' : '', title: NAMES[l], on: { click: () => { NORDLA_I18N.setLang(l); onChange(); } } }, l.toUpperCase())));
}

/** Shopify synchronisation health (NOT the report generation shown next to it): last successful sync, or a factual failed/stale state. */
let cachedSync = null;
async function refreshSyncPill() {
  const el = document.querySelector('[data-sync-pill]');
  if (!el) return;
  try {
    const r = await fetch('api/sync-status');
    if (!r.ok) return;
    const s = (await r.json()).sync;
    cachedSync = s;
    const card = document.querySelector('[data-health-state]'); if (card) { const hs = NordlaHealth.healthState(s); card.textContent = t(hs.valueKey, hs.since ? fmtAgo(hs.since) : t('common.dash')); card.setAttribute('data-health-state', hs.state); const box = card.closest('.health-card'); if (box) box.className = `health-card health-${hs.tone}`; }
    const dot = el.querySelector('.sync-dot'); const label = el.querySelector('.sync-label');
    let text; let tone = 'ok';
    if (s && s.reason === 'NO_SALES_SOURCE') { text = t('topbar.testDataNoSource'); tone = 'warn'; } // no sales connector: the figures on screen are test data, shown as such
    else if (!s || !s.available) { text = t('topbar.syncUnknown'); tone = 'warn'; }
    else if (s.latestFailed) { text = t('topbar.syncFailed', fmtAgo(s.lastSuccess && s.lastSuccess.finishedAt)); tone = 'bad'; }
    else if (s.stale) { text = t('topbar.syncStale', fmtAgo(s.lastSuccess && s.lastSuccess.finishedAt)); tone = 'warn'; }
    else text = t('topbar.shopifySync', fmtAgo(s.lastSuccess.finishedAt));
    label.textContent = text; dot.className = `sync-dot ${tone}`;
  } catch (e) { /* the pill simply keeps its neutral text */ }
}

// "← Accueil Nordla": hidden until /api/app-config gives the Nordla home (https only); no link when none is configured.
async function loadNordlaHomeLink() {
  try { const r = await fetch('/api/app-config'); if (!r.ok) return; const c = await r.json(); const el = document.querySelector('[data-nordla-home]'); if (el && c && c.homeUrl) { el.setAttribute('href', c.homeUrl); el.hidden = false; } } catch { /* no link: the dashboard works without it */ }
}

function topbar(brief, onLangChange, opts = {}) {
  const embedded = inCoreFrame();
  setTimeout(refreshSyncPill, 0); if (!embedded) setTimeout(loadNordlaHomeLink, 0);
  return h('div', { class: 'topbar' },
    embedded ? null : h('div', { class: 'topbar-title' }, h('span', { class: 'nd-lockup' }, h('span', { class: 'nd-lockup-txt' }, h('b', null, 'Nordla'), h('small', null, t('topbar.title'))))), // logo texte « Nordla + module » (propriétaire, 30/11) : mode autonome seulement
    h('div', { class: 'topbar-right' },
      embedded ? null : h('a', { class: 'back-nordla', href: '#', hidden: true, 'data-nordla-home': '', title: 'Retour à l’accueil Nordla' }, '← Accueil Nordla'),
      h('span', { class: 'sync-pill', 'data-sync-pill': '' }, h('span', { class: 'sync-dot warn' }), h('span', { class: 'nd-plat is-sm', 'data-brand': 'shopify', 'aria-hidden': 'true' }), h('span', { class: 'sync-label' }, t('topbar.syncUnknown'))),
      h('span', { class: 'sync-pill' }, h('span', { class: 'sync-dot' }), t('topbar.reportGenerated', brief ? fmtAgo(brief.generatedAt) : t('common.dash'))),
      // Explorer / Produits / Clients get the real period selector; Brief and Ce qui a changé stay on the report's fixed 30 days and say so.
      opts.periodPicker
        ? periodPicker(opts.periodPicker)
        : h('span', { class: 'period-pill locked', title: t('period.fixedNote'), 'aria-disabled': 'true' }, NordlaIcon.semantic('calendrier', 'sm'), brief?.period ? t('period.last30Days') : t('common.dash'), h('span', { class: 'period-fixed' }, t('period.fixed'))),
      langSwitch(onLangChange),
      // Account control (profile icon + chevron): opens a compact menu - see account-menu.js.
      NordlaAccountMenu.accountControl({ h, t, svg, icon })));
}

function hero() {
  return h('div', { class: 'hero' },
    h('h1', null, `${greeting()}.`, h('br'), t('hero.subtitle')),
    askButton());
}

const covPct = (v) => (v == null ? t('common.dash') : `${Math.round(v * 100)} %`);
function kpiRow(brief) {
  const k = brief.kpis;
  if (!k) return h('div', { class: 'kpi-grid' }, h('div', { class: 'kpi-card' }, h('div', { class: 'empty-note' }, t('kpi.noData'))));
  const sr = brief.series;
  return h('div', { class: 'kpi-grid' },
    kpiCard(t('kpi.netRevenue'), fmtMoney(k.netRevenue.value, brief.currency), null, sr?.netRevenue, null, 'chiffreAffaires'),
    kpiCard(t('kpi.orders'), k.orders.value ?? t('common.dash'), null, sr?.orders, null, 'commandes'),
    kpiCard(t('kpi.aov'), fmtMoneyCents(k.aov.value, brief.currency), null, sr?.aov, null, 'panierMoyen'),
    // The margin is only shown as a plain figure when it rests on verified costs; otherwise it is flagged partial with its coverage.
    kpiCard(t('kpi.grossMargin'), fmtPct(k.grossMargin.value), k.grossMargin.costCertain ? null : t('kpi.partialCostCoverage'), sr?.grossMargin,
      k.grossMargin.costCertain ? null : t('kpi.costCoverageDetail', covPct(k.grossMargin.costCoverage), covPct(k.grossMargin.verifiedCostCoverage)), 'margeBrute'));
}

function insightCard(brief) {
  const top = brief.topProducts || [];
  const max = top.length ? Math.max(...top.map((p) => p.netSalesExTax)) : 0;
  const topTotal = top.reduce((a, p) => a + p.netSalesExTax, 0);
  const left = h('div', { class: 'insight-left' },
    h('span', { class: 'insight-badge' }, NordlaIcon.semantic('meilleurProduit', 'sm'), t('insight.badge')),
    h('h2', { class: 'insight-title' }, t('insight.title')),
    h('p', { class: 'insight-sub' }, t('insight.subtitle')),
    h('p', { class: 'insight-body' }, t('insight.body')),
    h('div', { class: 'insight-actions' },
      h('button', { class: 'btn-ghost', type: 'button', disabled: 'disabled', title: t('insight.seeWhyTitle') }, t('insight.seeWhy'), icon('up', 13)),
      h('button', { class: 'btn-primary-sm', type: 'button', disabled: 'disabled', title: t('insight.commandCenterTitle') }, NordlaIcon.semantic('commandCenter', 'sm'), t('insight.addToCommandCenter'))));
  const right = h('div', { class: 'insight-right' },
    h('div', { class: 'rank-title' }, h('span', null, t('insight.rankTitle')), h('span', null, brief.currency)),
    top.length ? top.map((p) => rankRow(p, brief.currency, max, topTotal ? Math.round((p.netSalesExTax / topTotal) * 100) : 0)) : h('div', { class: 'empty-note' }, t('insight.noProducts')),
    top.length ? h('div', { class: 'rank-note' }, t('insight.shareNote', top.length, fmtMoney(topTotal, brief.currency))) : null);
  return h('div', { class: 'insight-card' }, left, right);
}

function watchSection(brief) {
  // AOV card: reuses the same real daily AOV series already computed for the AOV KPI card above -
  // not a second/fabricated chart. Omitted entirely (never a blank box) if unavailable.
  // Dormant-customers card: deliberately has no chart - there is no real dormant-customer time
  // series to plot (see brief.missingCapabilities: DORMANT_CUSTOMER_METRIC). Drawing bars here would
  // fabricate data the product doesn't have.
  const aovSeries = brief?.series?.aov;
  const aovChart = aovSeries ? trendChart(aovSeries, brief.series.dates, { format: (v) => fmtCompactMoney(v, brief.currency), height: 120, label: t('kpi.aov') }) : null;
  return h('div', null,
    h('h3', { class: 'section-heading' }, t('watch.heading')),
    h('div', { class: 'watch-grid' },
      h('div', { class: 'watch-card' },
        h('span', { class: 'watch-ico ok' }, icon('up', 16)),
        h('div', { class: 'watch-body' }, h('div', { class: 'watch-title' }, t('watch.aovTitle')), h('div', { class: 'watch-text' }, brief.aovComparison ? t('watch.aovCompared', fmtMoneyCents(brief.aovComparison.value, brief.currency), fmtMoneyCents(brief.aovComparison.previous, brief.currency), fmtSignedPct(brief.aovComparison.pct)) : t('watch.aovText'))),
        aovChart ? h('div', { class: 'watch-spark' }, aovChart) : null),
      h('div', { class: 'watch-card' },
        h('span', { class: 'watch-ico warn' }, NordlaIcon.semantic('clientDormant', 'lg')),
        h('div', { class: 'watch-body' }, h('div', { class: 'watch-title' }, t('watch.dormantTitle')), h('div', { class: 'watch-text' }, t('watch.dormantText'))))));
}

function healthCard(brief) {
  // The card states only what is proven: the real sync status (/api/sync-status) and the exclusion counters of the report. Never "up to date".
  const hs = NordlaHealth.healthState(cachedSync);
  const notes = NordlaHealth.exclusionNotes(brief && brief.dataNotes ? brief.dataNotes.exclusions : null);
  const valueText = t(hs.valueKey, hs.since ? fmtAgo(hs.since) : t('common.dash'));
  return h('div', { class: `health-card health-${hs.tone}` },
    h('div', { class: 'health-left' },
      h('span', { class: 'health-ico' }, NordlaIcon.semantic('dataHealth', 'lg')),
      h('div', null, h('div', { class: 'health-title' }, t('health.title')), h('div', { class: 'health-value', 'data-health-state': hs.state }, valueText)),
    ),
    h('div', { class: 'health-right' },
      h('div', { class: 'health-sync' }, t('health.lastGenerated'), h('br'), brief && brief.generatedAt ? fmtAgo(brief.generatedAt) : t('common.dash')),
      notes.known && notes.items.length ? h('div', { class: 'health-excluded' }, h('strong', null, t('health.excludedTitle')), ...notes.items.map((i) => h('div', null, t(i.labelKey, i.count)))) : null));
}

// ---------- "Ce qui a changé" (What Changed) page - Step 2 ----------
const joinNatural = (items) => (items.length <= 1 ? (items[0] ?? '') : items.length === 2 ? `${items[0]} ${t('common.and')} ${items[1]}` : `${items.slice(0, -1).join(', ')} ${t('common.and')} ${items[items.length - 1]}`);
const fmtSignedPct = (v) => (v == null ? null : new Intl.NumberFormat(chartTag(), { style: 'percent', maximumFractionDigits: 0, signDisplay: 'always' }).format(v));
const dirSuffix = (d) => (d === 'up' ? 'Up' : d === 'down' ? 'Down' : 'Flat');

function wcHero() {
  return h('div', { class: 'hero wc-hero' },
    h('div', null, h('h1', null, t('wc.title')), h('p', { class: 'hero-subtitle' }, t('wc.subtitle'))),
    askButton());
}

/** The main "what changed" insight: real period-over-period comparison (last 30 days vs the
 * immediately preceding 30 days) - see src/report/build.js's comparison/biggest_decline/
 * biggest_growth fields, both built from previousEquivalentWindow() + computeSalesMetrics(), the
 * same pure functions used everywhere else. Direction (up/down/flat) is read from the real sign of
 * the delta, never assumed - a real increase renders as "good performance", never forced into a
 * decline narrative. */
function wcInsightCard(data) {
  if (!data.comparisonAvailable || !data.insight) {
    const cov = data.comparisonCoverage && !data.comparisonCoverage.sufficient ? data.comparisonCoverage : null;
    return h('div', { class: 'insight-card' }, h('div', { class: 'insight-left', style: 'grid-column:1/-1' }, h('h2', { class: 'insight-title' }, cov ? t('cmp.insufficientHistory') : t('wc.noComparison')), cov ? h('p', { class: 'insight-sub' }, t('cmp.insufficientDetail', cov.previous_days_with_history, cov.previous_days, cov.history_start)) : null));
  }
  const ins = data.insight;
  const dir = dirSuffix(ins.direction);
  const deltaMoney = fmtMoney(ins.deltaAbs, data.currency);
  const contributors = ins.contributors ?? [];
  // Reconciled statement in euros only: top gainers and top losers offset each other, so no share of the net change is claimed.
  const parts = [];
  if (ins.gains?.count) parts.push(t('wc.gainsLine', ins.gains.count, fmtMoney(ins.gains.total, data.currency)));
  if (ins.losses?.count) parts.push(t('wc.lossesLine', ins.losses.count, fmtMoney(ins.losses.total, data.currency)));
  if (parts.length) parts.push(t('wc.netLine', `${ins.direction === 'down' ? '−' : '+'}${deltaMoney}`));
  const shareLine = ins.direction === 'flat' ? null : (parts.length ? parts.join(' ') : t('wc.noContributors'));
  const left = h('div', { class: 'insight-left' },
    h('span', { class: `insight-badge ${ins.direction === 'down' ? 'bad' : ins.direction === 'up' ? 'good' : ''}` }, icon(ins.direction === 'down' ? 'down' : 'up', 13), t(`wc.badge${dir}`)),
    h('h2', { class: 'insight-title' }, t(`wc.headline${dir}`, deltaMoney)),
    shareLine ? h('p', { class: 'insight-sub' }, shareLine) : null,
    h('p', { class: 'insight-body' }, t('wc.bodyText', fmtDate(ins.previousWindow.localStart), fmtDate(ins.previousWindow.localEnd), fmtMoney(ins.previousNetRevenue, data.currency), fmtMoney(ins.netRevenue, data.currency))),
    h('div', { class: 'insight-actions' },
      h('button', { class: 'btn-ghost', type: 'button', disabled: 'disabled', title: t('insight.seeWhyTitle') }, t('insight.seeWhy'), icon('up', 13)),
      h('button', { class: 'btn-primary-sm', type: 'button', disabled: 'disabled', title: t('insight.commandCenterTitle') }, NordlaIcon.semantic('commandCenter', 'sm'), t('insight.addToCommandCenter')),
      h('button', { class: 'btn-text', type: 'button', disabled: 'disabled', title: t('wc.dismissTitle') }, icon('down', 13), t('wc.dismiss'))));
  const deltaPct = ins.deltaPct == null ? null : Math.round(ins.deltaPct * 1000) / 10;
  const chart = trendChart(ins.series, data.insight.seriesDates, { format: (v) => fmtCompactMoney(v, data.currency), label: t('kpi.netRevenue') });
  const right = h('div', { class: 'insight-right' },
    h('div', { class: 'wc-metric-block' },
      NordlaCharts.head({ title: t('kpi.netRevenue'), value: fmtMoney(ins.netRevenue, data.currency), delta: deltaPct, good: ins.direction === 'flat' ? undefined : ins.direction === 'up', vs: t('wc.vsPreviousPeriod') }),
      chart ? h('div', { class: 'wc-area-chart' }, chart) : null),
    h('div', { class: 'rank-title' }, h('span', null, t('wc.contributorsTitle')), h('span', null, data.currency)),
    contributors.length ? NordlaCharts.contributionBars(contributors.map((m) => ({ label: m.title, value: m.delta })), { format: (v) => fmtCompactMoney(v, data.currency) }) : h('div', { class: 'empty-note' }, t('insight.noProducts')),
    h('div', { class: 'insight-confidence' }, NordlaIcon.semantic('dataHealth', 'sm'), t('wc.dataBasis')));
  return h('div', { class: 'insight-card' }, left, right);
}

function watchPill(kind) {
  return h('span', { class: `wc-pill ${kind}` }, t(kind === 'partial' ? 'wc.partialDataLabel' : 'wc.watchlistLabel'));
}

function wcWatchSection(data) {
  const cards = [];
  for (const w of data.watch ?? []) {
    if (w.kind === 'aov') {
      const dir = w.pct >= 0 ? 'up' : 'down';
      const chart = data.aovSeries ? trendChart(data.aovSeries, data.seriesDates, { format: (v) => fmtCompactMoney(v, w.currency), height: 120, label: t('kpi.aov') }) : null;
      cards.push(h('div', { class: 'watch-card wc-watch-card' },
        h('div', { class: 'wc-watch-top' }, h('span', { class: `watch-ico ${dir === 'up' ? 'ok' : 'bad'}` }, icon(dir, 16)), h('div', { class: 'wc-watch-top-right' }, watchPill('watchlist'), h('button', { class: 'wc-watch-menu', type: 'button', disabled: 'disabled', title: t('wc.dismissTitle') }, dotsIcon(14)))),
        h('div', { class: 'watch-body' },
          h('div', { class: 'watch-title' }, t(dir === 'up' ? 'wc.watchAovUp' : 'wc.watchAovDown', Math.abs(Math.round(w.pct * 100)))),
          h('div', { class: 'watch-text' }, t('wc.watchAovDetail', fmtMoneyCents(w.previousValue, w.currency), fmtMoneyCents(w.value, w.currency)))),
        NordlaCharts.head({ title: t('kpi.aov'), value: fmtMoneyCents(w.value, w.currency), delta: Math.round(w.pct * 1000) / 10, good: dir === 'up', vs: t('wc.vsPreviousPeriod'), small: true }),
        chart ? h('div', { class: 'watch-spark' }, chart) : null));
    } else if (w.kind === 'movers') {
      // Mirrors the main insight's real direction (never its own independent read) - the point of
      // this card is "which products drove the change already described above", not a second verdict.
      const dir = data.insight?.direction === 'down' ? 'down' : 'up';
      const count = dir === 'down' ? w.declineCount : w.growthCount;
      if (!count) continue;
      cards.push(h('div', { class: 'watch-card wc-watch-card' },
        h('div', { class: 'wc-watch-top' }, h('span', { class: `watch-ico ${dir === 'up' ? 'ok' : 'bad'}` }, NordlaIcon.semantic(dir === 'up' ? 'produitEnHausse' : 'produitEnBaisse', 'lg')), h('div', { class: 'wc-watch-top-right' }, watchPill('watchlist'), h('button', { class: 'wc-watch-menu', type: 'button', disabled: 'disabled', title: t('wc.dismissTitle') }, dotsIcon(14)))),
        h('div', { class: 'watch-body' }, h('div', { class: 'watch-title' }, t(dir === 'up' ? 'wc.watchMoversUp' : 'wc.watchMoversDown', count)))));
    } else if (w.kind === 'costCoverage') {
      cards.push(h('div', { class: 'watch-card wc-watch-card' },
        h('div', { class: 'wc-watch-top' }, h('span', { class: 'watch-ico warn' }, NordlaIcon.semantic('dataHealth', 'lg')), h('div', { class: 'wc-watch-top-right' }, watchPill('partial'), h('button', { class: 'wc-watch-menu', type: 'button', disabled: 'disabled', title: t('wc.dismissTitle') }, dotsIcon(14)))),
        h('div', { class: 'watch-body' },
          h('div', { class: 'watch-title' }, t('wc.watchCostCoverage', Math.round(w.pct * 100))),
          h('div', { class: 'watch-text' }, t('wc.watchCostCoverageDetail'))),
        NordlaCharts.dataQuality({ pct: w.pct * 100, label: t('wc.dqLabel') }),
        h('button', { class: 'btn-outline wc-watch-btn', type: 'button' }, NordlaIcon.semantic('dataHealth', 'sm'), t('health.viewSources'))));
    }
  }
  if (!cards.length) return null;
  return h('div', null, h('h3', { class: 'section-heading' }, t('wc.watchHeading')), h('div', { class: 'watch-grid wc-watch-grid' }, cards));
}

function otherChangeRow(c, currency) {
  if (c.kind === 'orders') {
    return h('div', { class: 'wc-row' },
      h('span', { class: `wc-row-ico ${c.delta >= 0 ? 'ok' : 'bad'}` }, icon(c.delta >= 0 ? 'up' : 'down', 14)),
      h('div', { class: 'wc-row-body' }, h('div', { class: 'wc-row-title' }, t('wc.rowOrdersTitle')), h('div', { class: 'wc-row-text' }, t('wc.rowOrdersDetail', c.value, c.previousValue))),
      h('div', { class: 'wc-row-value' }, `${c.value} vs ${c.previousValue}`, c.pct != null ? h('span', { class: `wc-row-delta ${c.delta >= 0 ? 'ok' : 'bad'}` }, fmtSignedPct(c.pct)) : null));
  }
  if (c.kind === 'grossMargin') {
    const pp = Math.round(c.deltaPp * 1000) / 10;
    // Verified costs: coloured by the sign of the change. Otherwise neutral Nordla styling and an explicit caveat.
    const tone = c.costCertain ? (c.deltaPp >= 0 ? 'ok' : 'bad') : 'neutral';
    return h('div', { class: 'wc-row' },
      h('span', { class: `wc-row-ico ${tone}` }, icon(c.deltaPp >= 0 ? 'up' : 'down', 14)),
      h('div', { class: 'wc-row-body' }, h('div', { class: 'wc-row-title' }, t('wc.rowGrossMarginTitle')),
        h('div', { class: 'wc-row-text' }, t('wc.rowGrossMarginDetail', fmtNum(c.value * 100, 1), fmtNum(c.previousValue * 100, 1))),
        c.costCertain ? null : h('div', { class: 'wc-row-caveat' }, t('wc.marginCaveat', covPct(c.costCoverage), covPct(c.verifiedCostCoverage)))),
      h('div', { class: 'wc-row-value' }, `${fmtPct(c.value)} vs ${fmtPct(c.previousValue)}`, h('span', { class: `wc-row-delta ${tone}` }, t('common.pp', `${pp >= 0 ? '+' : ''}${fmtNum(pp, 1)}`))));
  }
  if (c.kind === 'activeProducts') {
    return h('div', { class: 'wc-row' },
      h('span', { class: `wc-row-ico ${c.delta >= 0 ? 'ok' : 'bad'}` }, icon(c.delta >= 0 ? 'up' : 'down', 14)),
      h('div', { class: 'wc-row-body' }, h('div', { class: 'wc-row-title' }, t('wc.rowActiveProductsTitle')), h('div', { class: 'wc-row-text' }, t('wc.rowActiveProductsDetail', c.value, c.previousValue))),
      h('div', { class: 'wc-row-value' }, `${c.value} vs ${c.previousValue}`, h('span', { class: `wc-row-delta ${c.delta >= 0 ? 'ok' : 'bad'}` }, `${c.delta >= 0 ? '+' : ''}${c.delta}`)));
  }
  return null;
}

function wcOtherChanges(data) {
  const rows = (data.otherChanges ?? []).map((c) => otherChangeRow(c, data.currency)).filter(Boolean);
  if (!rows.length) return null;
  const body = h('div', null, rows);
  const toggle = h('button', { class: 'wc-other-toggle', type: 'button', 'aria-expanded': 'true' }, icon('up', 14));
  toggle.addEventListener('click', () => {
    const collapsed = body.style.display === 'none';
    body.style.display = collapsed ? '' : 'none';
    toggle.setAttribute('aria-expanded', String(collapsed));
    toggle.style.transform = collapsed ? '' : 'rotate(180deg)';
  });
  return h('div', { class: 'card wc-other-changes' },
    h('div', { class: 'wc-other-heading' }, h('span', null, t('wc.otherChangesHeading', rows.length)), toggle),
    body);
}

let cachedWhatChanged = null;
async function loadWhatChangedIfNeeded() {
  if (cachedWhatChanged) return;
  try {
    const res = await fetch('api/what-changed');
    if (res.ok) cachedWhatChanged = await res.json();
  } catch (e) { /* network error surfaces as the empty state below */ }
}

function renderWhatChangedPage(main) {
  main.appendChild(topbar(cachedWhatChanged, () => route()));
  main.appendChild(wcHero());
  if (!cachedWhatChanged) {
    main.appendChild(h('div', { class: 'kpi-card' }, h('div', { class: 'empty-note' }, t('app.noReport'))));
    return;
  }
  main.appendChild(wcInsightCard(cachedWhatChanged));
  const watch = wcWatchSection(cachedWhatChanged);
  if (watch) main.appendChild(watch);
  const other = wcOtherChanges(cachedWhatChanged);
  if (other) main.appendChild(other);
}

let cachedBrief = null;

/** Rebuilds the Brief page from already-fetched data - no re-fetch, no full reload. Unchanged from
 * before the router existed: same shell, same content, same behavior. */
function renderBriefPage(main) {
  main.appendChild(topbar(cachedBrief, () => route()));
  main.appendChild(hero());
  if (!cachedBrief) {
    main.appendChild(h('div', { class: 'kpi-card' }, h('div', { class: 'empty-note' }, t('app.noReport'))));
    return;
  }
  main.appendChild(kpiRow(cachedBrief));
  main.appendChild(insightCard(cachedBrief));
  main.appendChild(watchSection(cachedBrief));
  main.appendChild(healthCard(cachedBrief));
}

async function loadBriefIfNeeded() {
  if (cachedBrief) return;
  try {
    const res = await fetch('api/brief');
    if (res.ok) cachedBrief = await res.json();
  } catch (e) { /* network error surfaces as the empty state in renderBriefPage() */ }
}

/** Minimal hash router: '#/' -> Brief, '#/what-changed' -> What Changed. Anything else falls back to
 * Brief rather than a blank page. Each page's own data is fetched once and cached; a language change
 * re-renders the current route from that cache, never re-fetching. */
const ROUTES = {
  '': { key: 'brief', load: loadBriefIfNeeded, render: renderBriefPage },
  'what-changed': { key: 'changed', load: loadWhatChangedIfNeeded, render: renderWhatChangedPage },
  explorer: { key: 'explore', load: loadExplorerIfNeeded, render: renderExplorerPage },
  'explorer/sales': { key: 'explore', load: loadExplorerIfNeeded, render: renderExplorerPage },
  'explorer/products': { key: 'explore', load: loadExplorerIfNeeded, render: renderExplorerPage },
  'explorer/customers': { key: 'explore', load: loadExplorerIfNeeded, render: renderExplorerPage },
  'explorer/channels': { key: 'explore', load: loadExplorerIfNeeded, render: renderExplorerPage },
  'explorer/zones': { key: 'explore', load: loadExplorerIfNeeded, render: renderExplorerPage },
  'explorer/period': { key: 'explore', load: loadExplorerIfNeeded, render: renderExplorerPage },
  'explorer/comparison': { key: 'explore', load: loadExplorerIfNeeded, render: renderExplorerPage },
  customers: { key: 'customers', load: loadCustomersIfNeeded, render: renderCustomersPage },
  products: { key: 'products', load: loadProductsIfNeeded, render: renderProductsPage },
};
let uiRestored = false;
async function route() {
  if (!uiRestored) { uiRestored = true; uiStateRestore(); }
  const hash = location.hash.replace(/^#\/?/, '');
  const r = ROUTES[hash] ?? ROUTES[''];
  const app = document.getElementById('app');
  document.documentElement.lang = NORDLA_I18N.getLang();
  app.innerHTML = '';
  const main = h('div', { class: 'main mainarea' });
  app.appendChild(h('div', { class: 'shell nordla-frame' }, coreMenu(), main));
  await r.load();
  main.innerHTML = '';
  main.appendChild(moduleTabs(r.key));
  r.render(main);
}

window.addEventListener('hashchange', route);
route();
