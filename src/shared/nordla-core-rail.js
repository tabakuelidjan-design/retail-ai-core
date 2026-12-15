// Nordla Core navigation frame, shared by every Nordla module that is rebuilt on the Core design.
// Classic script served as /nordla-core-rail.js (src/shared/nordla-static.js). It draws the Core menu (vertical):
// a fixed left column on a computer, a drawer opened by ☰ on a phone. Pure DOM API: no innerHTML, no global state
// beyond window.NordlaCoreRail. If this script does not load, a module renders without the Core menu and keeps working.
(function () {
  'use strict';

  // Menu icons: the shared Phosphor duotone sprite of Nordla (src/shared/assets/nordla/icons/sprite.svg, MIT; owner choice 30/11/2026).
  var ICON_IDS = { grid: 'grille', chat: 'message', card: 'paiement', box: 'produit', chart: 'graphique', trend: 'tendance-hausse', globe: 'web', megaphone: 'megaphone', paint: 'pinceau', tag: 'etiquette', gear: 'parametres', cart: 'panier' };

  // One entry per Nordla module. `path` is relative to the Nordla home address (or to this origin when no base is given).
  // Entries without `path` are shown as not available yet: no link is written for them.
  // `?ouvrir=` entries open the module inside Core, with the Core session and menu kept in place.
  var MENU = Object.freeze([
    { key: 'dashboard', label: 'Tableau de bord', path: '/', icon: 'grid', colour: '#0F1B2D' },
    { key: 'parle', label: 'Parle à Nordla', path: '/?ouvrir=parle', icon: 'chat', colour: '#0F1B2D' },
    { key: 'finance', label: 'Finance', path: '/?ouvrir=finance', icon: 'card', colour: '#46778D' },
    { key: 'analytics', label: 'Analyses', path: '/?ouvrir=analytics', icon: 'chart', colour: '#7842B8' },
    { key: 'procurement', label: 'Stock & Achats', path: '/?ouvrir=procurement', icon: 'box', colour: '#E87924' },
    { key: 'sourcing', label: 'Sourcing', path: '/?ouvrir=sourcing', icon: 'globe', colour: '#B92335' },
    { key: 'growth', label: 'Développement des ventes', path: '/?ouvrir=growth', icon: 'trend', colour: '#D1A44F' },
    { key: 'ecommerce', label: 'E-commerce', path: '/?ouvrir=ecommerce', icon: 'cart', colour: '#0E7C86' },
    { key: 'marketing', label: 'Marketing', path: '/videos', icon: 'megaphone', colour: '#F17821' },
    { key: 'creation', label: 'Création', path: '/creator', icon: 'paint', colour: '#C84FA4' },
    { key: 'branding', label: 'Branding', icon: 'tag', colour: '#9E2F86', note: 'Écran pas encore accessible' },
    { key: 'settings', label: 'Paramètres', path: '/?ouvrir=settings', icon: 'gear', colour: '#6B7280' }
  ]);

  // The language is the one chosen in the Core (browser key `nordla_lang`, the same one Analyses, Croissance and Finance follow). French is the source text;
  // NL / EN come from this table and fall back to the French label. The menu is rebuilt when the Core changes the language.
  var TR = {
    'Tableau de bord': ['Dashboard', 'Dashboard'], 'Parle à Nordla': ['Praat met Nordla', 'Talk to Nordla'], 'Finance': ['Financiën', 'Finance'], 'Analyses': ['Analyses', 'Analytics'],
    'Stock & Achats': ['Voorraad & inkoop', 'Stock & Purchasing'], 'Sourcing': ['Sourcing', 'Sourcing'], 'Développement des ventes': ['Verkoopontwikkeling', 'Sales development'],
    'Marketing': ['Marketing', 'Marketing'], 'Création': ['Creatie', 'Creation'], 'Branding': ['Branding', 'Branding'], 'Paramètres': ['Instellingen', 'Settings'],
    'Écran pas encore accessible': ['Scherm nog niet beschikbaar', 'Screen not available yet'], 'Menu principal': ['Hoofdmenu', 'Main menu'], 'Menu Nordla': ['Nordla-menu', 'Nordla menu']
  };
  function lang() { try { var v = window.localStorage.getItem('nordla_lang'); return v === 'nl' || v === 'en' ? v : 'fr'; } catch (e) { return 'fr'; } }
  function L(label) { var l = lang(); var r = TR[label]; return l === 'fr' || !r ? label : r[l === 'nl' ? 0 : 1]; }
  var lastCurrent = '';

  function el(tag, attrs, children) {
    var node = document.createElement(tag);
    if (attrs) Object.keys(attrs).forEach(function (k) { node.setAttribute(k, attrs[k]); });
    (children || []).forEach(function (c) { if (c) node.appendChild(typeof c === 'string' ? document.createTextNode(c) : c); });
    return node;
  }

  function icon(name, colour) {
    var span = el('span', { 'class': 'cr-ico', 'aria-hidden': 'true' });
    span.style.setProperty('--m', colour);
    var doc = new DOMParser().parseFromString('<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 256 256"><use href="/nordla-assets/icons/sprite.svg#' + (ICON_IDS[name] || ICON_IDS.grid) + '"/></svg>', 'image/svg+xml');
    span.appendChild(document.importNode(doc.documentElement, true));
    return span;
  }

  /** Address of a menu entry: on the Nordla home address when a base is given, else on this origin. */
  function hrefFor(path, base) {
    try { return base ? new URL(path, base).href : path; } catch (e) { return null; }
  }

  /** The Core menu. `current` is the key of the module showing it; `base` is the Nordla home address (optional). */
  function create(options) {
    var current = (options && options.current) || '';
    lastCurrent = current;
    var base = (options && options.base) || '';
    var items = MENU.map(function (m) {
      var body = [icon(m.icon, m.colour), el('span', null, [L(m.label), m.note ? el('em', { 'class': 'cr-note' }, [L(m.note)]) : null])];
      if (m.key === current) return el('li', null, [el('span', { 'class': 'cr-cur', 'aria-current': 'page' }, body)]);
      var href = m.path ? hrefFor(m.path, base) : null;
      if (!href) return el('li', null, [el('span', { 'class': 'cr-off', 'aria-disabled': 'true' }, body)]);
      return el('li', null, [el('a', { href: href }, body)]);
    });
    var brand = el('div', { 'class': 'cr-brand' }, []);
    brand.appendChild(el('span', { 'class': 'cr-mark' }, ['N']));
    brand.appendChild(el('span', null, ['Nordla']));
    var list = el('ul', { 'class': 'cr-menu' }, items);
    var nav = el('nav', { 'class': 'corerail', id: 'corerail', 'aria-label': L('Menu Nordla') }, [brand, el('p', { 'class': 'cr-title' }, [L('Menu principal')]), list]);
    return nav;
  }

  /** Update the active item when an SPA changes screens without changing its URL. */
  function setCurrent(key) {
    var old = document.getElementById('corerail');
    if (!old || !old.parentNode) return;
    old.parentNode.replaceChild(create({ current: key, base: location.origin }), old);
  }

  /** The ☰ button of a phone: it opens and closes the drawer of the enclosing .shell.nordla-frame. */
  function toggle() {
    var button = el('button', { 'class': 'menu-toggle', type: 'button', 'aria-label': L('Menu Nordla'), 'aria-controls': 'corerail' }, ['☰']);
    button.addEventListener('click', function () {
      var shell = button.closest('.shell.nordla-frame');
      if (shell) shell.classList.toggle('menu-open');
    });
    return button;
  }

  /** Fills the placeholders of a static page: [data-nordla-core-rail="<current key>"] and [data-nordla-core-toggle]. */
  function autoMount() {
    var path = location.pathname;
    var current = path === '/sourcing' || path === '/sourcing/' ? 'sourcing' : path === '/analyses' || path.startsWith('/analyses/') ? 'analytics' : path === '/' ? 'dashboard' : '';
    var host = document.querySelector('[data-nordla-core-rail]');
    if (!host && current) {
      host = document.querySelector('[data-nordla-core-rail-slot]');
      if (host) host.setAttribute('data-nordla-core-rail', current);
    }
    if (current) document.body.classList.add('nordla-hosted');
    // The frame layout applies only when the module route actually has a Core menu to mount.
    if (host) { if (host.parentElement) host.parentElement.classList.add('nordla-frame'); host.replaceWith(create({ current: host.getAttribute('data-nordla-core-rail') || current, base: location.origin })); }
    var slot = document.querySelector('[data-nordla-core-toggle]');
    if (!slot && current) {
      slot = document.querySelector('[data-nordla-core-toggle-slot]');
      if (slot) slot.setAttribute('data-nordla-core-toggle', '');
    }
    if (slot && host) slot.appendChild(toggle());
  }

  function followLanguage() { var old = document.getElementById('corerail'); if (old && old.parentNode) old.parentNode.replaceChild(create({ current: lastCurrent, base: location.origin }), old); }
  if (window.addEventListener) {
    window.addEventListener('storage', function (e) { if (e.key === 'nordla_lang') followLanguage(); });
    window.addEventListener('nordla:language', followLanguage);
  }
  /**
   * True when this page is displayed inside the Nordla Core frame (same-origin iframe, or ?embedded=1). The Core then already shows the menu,
   * the module title and the way back to the dashboard: a module draws none of its own header branding there. Standalone: false, nothing changes.
   */
  function isEmbedded() {
    try { if (new URLSearchParams(location.search).get('embedded') === '1') return true; } catch (e) { /* no query: fall through */ }
    try { return window.parent !== window && !!window.parent.document; } catch (e) { return false; } // a cross-origin parent throws: that is not the Core frame
  }
  try { if (isEmbedded()) document.documentElement.classList.add('nordla-embedded'); } catch (e) { /* the class is only a styling hook */ }

  window.NordlaCoreRail = { MENU: MENU, create: create, toggle: toggle, setCurrent: setCurrent, autoMount: autoMount, isEmbedded: isEmbedded };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', autoMount);
  else autoMount();
})();
