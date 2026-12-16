// Nordla E-commerce (hosted, under the Core): where to sell the merchant's EXISTING products. The figures come from the Core itself (/api/core/ecommerce:
// the Shopify rows already synced into Nordla, deterministic), under the Core session. Growth is used ONLY for two functions, on demand: preparing a mission and the
// Market Opportunity agent. If Growth does not answer, only those two say so; the catalogue, the sales and the declared inputs are never affected. DOM only: every text is set as text, never as HTML.
// Nothing here publishes, buys or connects anything. The only paid call is the Market Opportunity agent, after an explicit confirmation.
'use strict';
(function () {
  var $ = function (id) { return document.getElementById(id); };
  var WRITERS = ['OWNER', 'ADMIN', 'COLLABORATOR'];
  var cookie = function (name) { var parts = String(document.cookie).split(';'); for (var i = 0; i < parts.length; i += 1) { var j = parts[i].indexOf('='); if (j > 0 && parts[i].slice(0, j).trim() === name) return parts[i].slice(j + 1).trim(); } return ''; };
  var coreCsrf = function () { return cookie('__Host-nordla_sourcing_csrf'); };
  async function call(path, body, method) {
    var headers = { accept: 'application/json' }; var verb = method || (body === undefined ? 'GET' : 'POST');
    if (body !== undefined) {
      headers['content-type'] = 'application/json'; headers['x-nordla-csrf'] = coreCsrf();
      if (path.indexOf('/growth/') === 0) headers['x-growth-csrf'] = cookie('__Host-nordla_growth_csrf');
    }
    var r = await fetch(path, { method: verb, credentials: 'same-origin', headers: headers, body: body === undefined ? undefined : JSON.stringify(body) });
    var json = null; try { json = await r.json(); } catch (e) { json = null; }
    return { ok: r.ok, status: r.status, body: json };
  }
  var codeOf = function (r) { var e = r.body && r.body.error; return (e && (e.code || e)) || String(r.status); };
  var MESSAGES = {
    AI_NOT_CONFIGURED: 'Agent non configuré sur ce serveur (fournisseur, clé ou modèle). Aucun appel n’a été envoyé.',
    AI_BUDGET_NOT_CONFIGURED: 'Plafond mensuel non configuré. Aucun appel n’a été envoyé.',
    AI_BUDGET_PRICE_UNKNOWN: 'Prix du modèle ou des recherches non déclaré. Aucun appel n’a été envoyé.',
    AI_BUDGET_EXCEEDED: 'Plafond mensuel atteint. Aucun appel n’a été envoyé.',
    AI_QUOTA_EXCEEDED: 'Limite quotidienne atteinte.',
    AGENT_NO_DATA: 'Le catalogue du commerce est indisponible : rien n’a été envoyé.',
    QUESTION_PERSONAL_DATA: 'La question semble contenir une donnée personnelle : retirez-la.',
    AI_TIMEOUT: 'Le fournisseur n’a pas répondu à temps. L’appel peut avoir été facturé.',
    AI_BAD_OUTPUT: 'Réponse inutilisable (coupée ou mal formée). Elle n’est pas affichée ; l’appel peut avoir été facturé.',
    AI_PROVIDER_ERROR: 'Le fournisseur a refusé ou n’a pas pu traiter la demande.',
    AI_OUTPUT_BLOCKED: 'Réponse écartée : elle contenait un format de donnée personnelle.',
    FORBIDDEN_ROLE: 'Votre rôle permet de consulter, pas de modifier.',
    COSTS_FORBIDDEN: 'Les coûts sont réservés au propriétaire, à l’administrateur et au comptable.',
    VERSION_CONFLICT: 'Les données ont changé entre-temps : elles viennent d’être rechargées, recommencez.',
    SOURCE_INCOMPLETE: 'Source incomplète : adresse https, titre, éditeur, date (AAAA-MM-JJ), pays et type sont obligatoires.',
    PRICE_REQUIRED: 'Indiquez le prix relevé chez le concurrent.',
    VALUE_OUT_OF_RANGE: 'Une valeur est hors limites ou n’est pas un nombre.',
    OPPORTUNITY_ADVISED_AGAINST: 'Ce débouché est déconseillé : aucune mission n’est préparée.',
    MISSION_LIMIT: 'Nombre maximal de missions atteint dans Développement des ventes.'
  };
  var message = function (r) { var c = codeOf(r); return MESSAGES[c] || 'L’action n’a pas abouti (code ' + c + ').'; };

  // ---------- DOM ----------
  function h(tag, attrs) {
    var n = document.createElement(tag);
    if (attrs) Object.keys(attrs).forEach(function (k) {
      var v = attrs[k]; if (v === null || v === undefined || v === false) return;
      if (k === 'on') Object.keys(v).forEach(function (ev) { n.addEventListener(ev, v[ev]); });
      else if (k === 'class') n.className = v; else n.setAttribute(k, v === true ? '' : v);
    });
    var add = function (c) { if (c === null || c === undefined || c === false) return; if (Array.isArray(c)) return c.forEach(add); n.appendChild(typeof c === 'object' ? c : document.createTextNode(String(c))); };
    for (var i = 2; i < arguments.length; i += 1) add(arguments[i]);
    return n;
  }
  var nf = new Intl.NumberFormat('fr-BE');
  var eur = function (v) { return v === null || v === undefined ? '—' : new Intl.NumberFormat('fr-BE', { style: 'currency', currency: (S.data && S.data.currency) || 'EUR' }).format(v); };
  var day = function (s) { return s ? String(s).slice(0, 10).split('-').reverse().join('/') : '—'; };
  var VERDICT_TONE = { RECOMMENDED: 'is-ok', TEST: 'is-info', DATA: 'is-warn', ADVISED_AGAINST: '' };
  var VERDICT_PLURAL = { all: 'Tous', RECOMMENDED: 'Recommandés', TEST: 'À tester', DATA: 'Données manquantes', ADVISED_AGAINST: 'Déconseillés' };
  var RISK_TONE = { faible: 'is-ok', moyen: 'is-warn', 'élevé': 'is-bad' };
  var KIND = { own_store: 'Boutique', search: 'Recherche', marketplace: 'Marketplace', social: 'Social' };
  var RENT = { DOCUMENTED: 'Rentabilité documentée', PROVISIONAL: 'Provisoire', INFORMATION_INSUFFICIENT: 'Prix manquant', MARGIN_NOT_COMPUTABLE: 'Marge non calculable', WITHHELD: 'Réservé' };
  var PRICE_SOURCE = { DECLARED: 'saisi', OBSERVED_ON_SALES: 'observé sur les ventes', MISSING: 'manquant' };
  var COST_SOURCE = { DECLARED: 'saisi', VERIFIED: 'vérifié', UNVERIFIED: 'non vérifié', MISSING: 'manquant', WITHHELD: 'réservé' };
  var LINE = { commission: 'Commission', commission_fixed: 'Frais fixe de la plateforme', payment: 'Paiement (%)', payment_fixed: 'Paiement (fixe)', shipping: 'Envoi', packaging: 'Emballage', personalisation: 'Personnalisation', production_time: 'Temps de production' };

  var pill = function (text, tone) { return h('span', { class: 'nd-pill ' + (tone || '') }, text); };
  var button = function (text, onClick, ghost, attrs) { var a = Object.assign({ type: 'button', class: 'nd-action' + (ghost ? ' nd-action-ghost' : ''), on: { click: function (e) { e.stopPropagation(); onClick(e); } } }, attrs || {}); return h('button', a, text); };
  var panel = function (cls, title, sub, right) { var body = Array.prototype.slice.call(arguments, 4); return h('section', { class: 'nd-panel ' + cls }, title ? h('div', { class: 'nd-panel-h' }, h('div', null, h('h2', null, title), sub ? h('p', null, sub) : null), right || null) : null, body); };
  var empty = function (title, text, cta) { return h('div', { class: 'nd-state' }, h('div', { class: 'nd-state-t' }, h('strong', null, title), h('span', null, text)), cta || null); };
  var kpi = function (label, value, foot) { return h('div', { class: 'nd-kpi ec-kpi' }, h('span', { class: 'nd-kpi-l' }, label), h('span', { class: 'nd-kpi-v' + (value === null ? ' na' : '') }, value === null ? 'Non disponible' : value), h('div', { class: 'nd-kpi-f' }, h('span', null, foot))); };
  var photo = function (p) { return p.imageUrl ? h('img', { class: 'ec-photo', src: p.imageUrl, alt: '', crossorigin: 'anonymous', loading: 'lazy', referrerpolicy: 'no-referrer' }) : h('span', { class: 'ec-photo ec-nophoto', 'aria-hidden': 'true' }, String(p.title || '?').slice(0, 1).toUpperCase()); };
  var logo = function (c) { return h('span', { class: 'nd-logo mono ec-k-' + c.kind, 'aria-hidden': 'true' }, c.label.slice(0, 1).toUpperCase()); };
  var field = function (label, input, hint) { return h('label', { class: 'ec-field' }, h('span', null, label), input, hint ? h('small', null, hint) : null); };
  var numberInput = function (name, value, placeholder) { return h('input', { name: name, inputmode: 'decimal', autocomplete: 'off', value: value === undefined || value === null ? '' : String(value), placeholder: placeholder || 'inconnu' }); };

  var S = { data: null, role: null, tab: 'overview', filter: 'all', family: 'all', search: '', shown: 24, perfFamily: null };
  var channelOf = function (id) { return S.data.channels.filter(function (c) { return c.id === id; })[0]; };
  var missionOf = function (ref) { return (S.data.missions || []).filter(function (m) { return m.ref === ref && m.status !== 'CLOSED'; })[0] || null; };
  var say = function (text) { var n = $('ec-state'); n.textContent = text || ''; n.hidden = !text; };

  // ---------- detail drawer ----------
  var closeDrawer = function () { document.querySelectorAll('.nd-scrim, .nd-drawer').forEach(function (n) { n.remove(); }); };
  function drawer(title) {
    closeDrawer();
    var body = h('div', { class: 'nd-drawer-b' });
    var close = h('button', { type: 'button', class: 'ec-close', 'aria-label': 'Fermer', on: { click: closeDrawer } }, '×');
    document.body.append(h('div', { class: 'nd-scrim', on: { click: closeDrawer } }), h('aside', { class: 'nd-drawer', role: 'dialog', 'aria-modal': 'true', 'aria-label': title }, h('div', { class: 'nd-drawer-h' }, h('strong', null, title), close), body));
    for (var i = 1; i < arguments.length; i += 1) body.append.apply(body, [].concat(arguments[i]).filter(Boolean));
    close.focus();
    return body;
  }
  var kv = function (pairs) { return h('dl', { class: 'ec-kv' }, pairs.filter(Boolean).map(function (p) { return [h('dt', null, p[0]), h('dd', null, p[1])]; })); };
  var list = function (title, items) { return items.length ? h('div', null, h('h3', { class: 'ec-h3' }, title), h('ul', { class: 'ec-list' }, items.map(function (x) { return h('li', null, x); }))) : null; };

  async function save(change, note) {
    var r = await call('/api/core/ecommerce/inputs', { change: change, version: S.data.version }, 'PUT');
    if (!r.ok) { if (codeOf(r) === 'VERSION_CONFLICT') await reload(); if (note) note.textContent = message(r); else say(message(r)); return false; }
    await reload(); return true;
  }
  async function createMission(o, note) {
    if (!S.data.growthLinked) { note.textContent = 'Préparer une mission demande Développement des ventes, non raccordé ici. Le reste d’E-commerce n’est pas affecté.'; return; }
    try { await growthSession(); } catch (e) { note.textContent = 'Développement des ventes ne répond pas : la mission ne peut pas être préparée pour le moment. Le reste d’E-commerce n’est pas affecté.'; return; }
    var r = await call('/growth/api/growth/ecommerce/missions', { opportunityId: o.id });
    if (!r.ok) { note.textContent = message(r); return; }
    await reload(); openOpportunity(o.id, r.body.existing ? 'Une mission est déjà ouverte pour ce débouché.' : 'Mission préparée dans Développement des ventes. Elle reste à compléter puis à valider.');
  }

  function evidenceForm(o) {
    var note = h('p', { class: 'ec-note', role: 'status' });
    var select = function (name, entries) { return h('select', { name: name }, entries.map(function (e) { return h('option', { value: e[0] }, e[1]); })); };
    var form = h('form', { class: 'ec-form', on: { submit: async function (ev) {
      ev.preventDefault(); var v = Object.fromEntries(new FormData(form).entries());
      v.channel = o.channel; v.family = o.family;
      if (await save({ addEvidence: v }, note)) openOpportunity(o.id, 'Source ajoutée.');
    } } },
    field('Type', select('proof_type', Object.entries(S.data.proofTypes))),
    field('Adresse (https)', h('input', { name: 'url', type: 'url', required: true })),
    field('Titre', h('input', { name: 'title', required: true, maxlength: '200' })),
    field('Éditeur', h('input', { name: 'publisher', required: true, maxlength: '120' })),
    h('div', { class: 'ec-2' }, field('Date', h('input', { name: 'date', type: 'date', required: true })), field('Pays', select('country', ['BE', 'FR', 'NL', 'DE', 'EU'].map(function (c) { return [c === 'EU' ? 'EU' : c, c]; })))),
    field('Prix relevé (€), pour un concurrent', numberInput('priceEur', '', '—')),
    h('button', { type: 'submit', class: 'nd-action nd-action-ghost' }, 'Ajouter la source'), note);
    return h('details', { class: 'ec-details' }, h('summary', null, 'Ajouter une preuve (demande, concurrent, conditions)'), form);
  }

  function openOpportunity(id, flash) {
    var o = S.data.opportunities.filter(function (x) { return x.id === id; })[0]; if (!o) return closeDrawer();
    var e = o.economics; var note = h('p', { class: 'ec-note', role: 'status' }, flash || '');
    var mission = missionOf(o.id);
    var money = e.status === 'WITHHELD' ? empty('Coûts et marges réservés', 'Visibles par le propriétaire, l’administrateur ou le comptable.')
      : e.contributionEur === null ? (e.missing.indexOf('price') >= 0 ? empty('Prix de vente manquant', 'Aucun prix Shopify observé pour ce produit : saisissez-le dans le Catalogue.') : empty('Marge exacte non calculable', 'Le coût d’achat séparé n’est pas renseigné. Le classement repose sur le prix de vente Shopify, la demande, la concurrence, le stock et la faisabilité.'))
        : [kv([['Contribution par vente', (o.rentability === 'PROVISIONAL' ? '≤ ' : '') + eur(e.contributionEur) + ' (' + nf.format(e.contributionPct) + ' % du HT)'], ['Prix plancher', eur(e.breakEvenEur)], ['Coût d’acquisition max.', e.maxAcquisitionEur === null ? '—' : eur(e.maxAcquisitionEur) + ' par vente'], e.salesToCoverMonthlyFee ? ['Abonnement', eur(e.monthlyFeeEur) + ' HT / mois = ' + e.salesToCoverMonthlyFee + ' vente(s) par mois'] : null, ['TVA', nf.format(e.vatRatePct) + ' %' + (e.vatDeclared ? '' : ' (taux belge standard, à confirmer)')]]),
          h('table', { class: 'nd-dtable' }, h('tbody', null, e.lines.map(function (l) { return h('tr', null, h('td', null, LINE[l.key] || l.key), h('td', null, l.known ? eur(l.amountEur) : 'inconnu')); }))),
          o.rentability === 'PROVISIONAL' ? h('p', { class: 'ec-note' }, 'Provisoire' + (e.missing.indexOf('production_time') >= 0 ? ' — temps de production manquant' : '') + '. Borne haute : les lignes inconnues ne sont pas déduites.') : null];
    var sources = h('ul', { class: 'ec-list' }, o.sources.map(function (s) {
      return h('li', null, /^https:\/\//.test(s.url) ? h('a', { href: s.url, target: '_blank', rel: 'noopener noreferrer' }, s.title) : s.title, h('span', { class: 'ec-muted' }, ' · ' + (s.publisher ? s.publisher + ' · ' + day(s.date) : (s.consultedAt ? 'consulté le ' + day(s.consultedAt) : 'page non relue par Nordla')) + (s.priceEur ? ' · ' + eur(s.priceEur) : '')), s.id && S.data.canEdit ? h('button', { type: 'button', class: 'nd-link ec-remove', on: { click: async function () { if (await save({ removeEvidence: s.id }, note)) openOpportunity(o.id); } } }, 'Retirer') : null);
    }));
    var action = !S.data.canEdit ? h('p', { class: 'ec-note' }, MESSAGES.FORBIDDEN_ROLE)
      : mission ? h('div', { class: 'ec-mission' }, pill('Mission · ' + mission.statusLabel, 'is-info'), h('p', { class: 'ec-note' }, 'Suivi et validation dans Développement des ventes.'))
        : o.verdict === 'ADVISED_AGAINST' ? null : button('Créer la mission', function () { createMission(o, note); });
    drawer(o.familyLabel + ' · ' + o.channelLabel,
      h('div', { class: 'ec-line' }, pill(o.verdictLabel, VERDICT_TONE[o.verdict]), pill(RENT[o.rentability], o.rentability === 'DOCUMENTED' ? 'is-ok' : o.rentability === 'MARGIN_NOT_COMPUTABLE' ? '' : 'is-warn')),
      kv([['Marchés étudiés', o.countries.join(', ')], ['Produit comparé', o.product.title], ['Prix de vente', eur(o.product.priceEur) + ' (' + PRICE_SOURCE[o.product.priceSource] + ')'], o.product.costSource === 'WITHHELD' ? null : ['Coût d’achat', eur(o.product.unitCostEur) + ' (' + COST_SOURCE[o.product.costSource] + ')'],
        ['Demande', o.demand.ownOnlineUnits + ' pièce(s) en ligne, ' + o.demand.ownStoreUnits + ' en boutique (12 mois) ; ' + o.demand.sourcedEvidence + ' preuve(s) externe(s)'],
        ['Concurrence', o.competition ? o.competition.count + ' prix relevé(s), médiane ' + eur(o.competition.medianEur) + ' : vous êtes ' + o.competition.position : 'aucun prix relevé'],
        ['Faisabilité', o.axes.feasibility + ' · stock ' + (o.stock === null ? 'non lu' : nf.format(o.stock)) + (o.capacity === null ? ' · capacité inconnue' : ' · ' + nf.format(o.capacity) + ' / semaine')], ['Risque', o.axes.risk], ['Preuves', o.axes.evidence]]),
      list('Pourquoi c’est déconseillé', o.blockers), h('h3', { class: 'ec-h3' }, 'Rentabilité'), money,
      list('À compléter ou à vérifier', o.todo), h('div', null, h('h3', { class: 'ec-h3' }, 'Sources'), sources), S.data.canEdit ? evidenceForm(o) : null, note, action);
  }

  // ---------- pages ----------
  function opportunityRow(o) {
    var money = o.economics.status === 'WITHHELD' ? 'réservé' : o.economics.contributionEur === null || o.axes.economics === 'inconnu' ? 'non calculable' : (o.rentability === 'PROVISIONAL' ? '≤ ' : '') + eur(o.economics.contributionEur);
    var open = function () { openOpportunity(o.id); };
    return h('div', { class: 'ec-opp', role: 'button', tabindex: '0', 'data-opp': o.id, on: { click: open, keydown: function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(); } } } },
      photo(o.product),
      h('div', { class: 'ec-ot' }, h('div', { class: 'ec-opp-t' }, o.channelLabel), h('div', { class: 'ec-opp-s' }, o.familyLabel + ' · ' + o.products + ' produit(s)')),
      h('div', { class: 'ec-hide-m' }, h('span', { class: 'ec-col-l' }, 'Contribution'), h('span', { class: 'ec-money' + (/\d/.test(money) ? '' : ' na') }, money)),
      h('div', { class: 'ec-hide-m' }, h('span', { class: 'ec-col-l' }, 'Preuves'), h('span', null, o.axes.evidence)),
      h('div', { class: 'ec-hide-m' }, h('span', { class: 'ec-col-l' }, 'Risque'), pill(o.axes.risk, RISK_TONE[o.axes.risk])),
      h('div', { class: 'ec-ov' }, pill(o.verdictLabel, VERDICT_TONE[o.verdict])));
  }
  var priority = function () { return S.data.opportunities.filter(function (o) { return o.demand.ownOnlineUnits + o.demand.ownStoreUnits > 0 && o.verdict !== 'ADVISED_AGAINST'; }); };

  var PAGES = {
    overview: function () {
      var d = S.data; var on = d.totals.online; var st = d.totals.store; var total = d.totals.online.net + d.totals.store.net + d.totals.other.net;
      var share = total > 0 ? Math.round((on.net / total) * 1000) / 10 : null;
      var counts = d.opportunities.reduce(function (a, o) { a[o.verdict] = (a[o.verdict] || 0) + 1; return a; }, {});
      var kpis = h('div', { class: 'nd-kpis nd-c12' }, kpi('Ventes en ligne', eur(on.net), '12 mois, hors TVA' + (share === null ? '' : ' · ' + nf.format(share) + ' % du total')), kpi('Commandes en ligne', nf.format(on.orders), 'boutique physique : ' + nf.format(st.orders)), kpi('Panier moyen en ligne', on.orders ? eur(on.net / on.orders) : null, st.orders ? 'boutique : ' + eur(st.net / st.orders) : 'sans comparaison'), kpi('Débouchés recommandés', String(counts.RECOMMENDED || 0), (counts.TEST || 0) + ' à tester · ' + (counts.DATA || 0) + ' à compléter'));
      var chart = d.months.length >= 2 ? NordlaCharts.trendLines([{ name: 'En ligne', cls: 'c2', values: d.months.map(function (m) { return Math.max(0, m.online); }) }, { name: 'Boutique', cls: 'c1', values: d.months.map(function (m) { return Math.max(0, m.store); }) }], d.months.map(function (m) { return m.month.slice(5) + '/' + m.month.slice(2, 4) + (m.partial ? '*' : ''); }), { format: function (v) { return nf.format(v) + ' €'; }, height: 220 })
        : empty('Pas encore assez d’historique', 'Deux mois de ventes sont nécessaires pour tracer une évolution.');
      var parts = total > 0 ? [['En ligne', on.net, 'c2'], ['Boutique', st.net, 'c1'], ['Autres canaux', d.totals.other.net, 'c3']].filter(function (x) { return x[1] > 0; }) : [];
      var donut = parts.length ? NordlaCharts.donut(parts.map(function (x) { return { name: x[0], cls: x[2], pct: Math.round((x[1] / total) * 1000) / 10 }; }), { totalValue: eur(total), totalLabel: 'net' }) : empty('Aucune vente sur la période', 'Les ventes synchronisées apparaîtront ici.');
      var top = priority().slice(0, 5);
      return [kpis, panel('nd-c8', 'Évolution des ventes', 'Net hors TVA, par mois (* mois en cours)', null, chart), panel('nd-c4', 'Ventes par canal', day(d.period.start) + ' – ' + day(d.period.end), null, donut),
        panel('nd-c12', 'Débouchés à examiner en premier', 'Gammes que vous vendez déjà', h('button', { type: 'button', class: 'nd-link', on: { click: function () { go('opportunities'); } } }, 'Tous les débouchés'), top.length ? h('div', { class: 'ec-opps' }, top.map(opportunityRow)) : empty('Aucun débouché évaluable', 'Aucune gamme vendue sur la période.'))];
    },
    opportunities: function () {
      var all = S.data.opportunities.filter(function (o) { return S.family === 'all' || o.family === S.family; });
      var count = function (k) { return k === 'all' ? all.length : all.filter(function (o) { return o.verdict === k; }).length; };
      var rows = all.filter(function (o) { return S.filter === 'all' || o.verdict === S.filter; });
      var chips = h('div', { class: 'nd-filters', role: 'group', 'aria-label': 'Verdict' }, Object.keys(VERDICT_PLURAL).map(function (k) { return h('button', { type: 'button', class: 'nd-filter', 'aria-pressed': String(S.filter === k), 'data-filter': k, on: { click: function () { S.filter = k; S.shown = 24; render(); } } }, VERDICT_PLURAL[k] + ' ' + count(k)); }));
      return [panel('nd-c12', 'Où vendre vos produits existants', 'Quatre axes affichés séparément ; aucune recommandation sur le seul trafic d’une plateforme', familySelect(), chips,
        rows.length ? h('div', { class: 'ec-opps' }, rows.slice(0, S.shown).map(opportunityRow)) : empty('Aucun débouché avec ce filtre', 'Changez de filtre ou de gamme.'),
        rows.length > S.shown ? button('Afficher plus', function () { S.shown += 24; render(); }, true) : null)];
    },
    channels: function () {
      var d = S.data;
      var tiles = h('div', { class: 'ec-tiles' }, d.channels.map(function (c) {
        var mine = d.opportunities.filter(function (o) { return o.channel === c.id; });
        var good = mine.filter(function (o) { return o.verdict === 'RECOMMENDED' || o.verdict === 'TEST'; }).length;
        var open = function () { openChannel(c.id); };
        return h('div', { class: 'ec-tile', role: 'button', tabindex: '0', 'data-channel': c.id, on: { click: open, keydown: function (e) { if (e.key === 'Enter') open(); } } },
          h('div', { class: 'ec-line' }, logo(c), h('strong', null, c.label)), h('div', { class: 'ec-line' }, pill(KIND[c.kind]), pill(c.countries.join(' '))),
          h('p', { class: 'ec-tile-k' }, c.facts[0]),
          h('div', { class: 'ec-line' }, pill(good + ' piste(s)', good ? 'is-ok' : ''), c.monthlyFeeEur ? pill(eur(c.monthlyFeeEur) + ' HT / mois', 'is-warn') : null));
      }));
      var costs = d.canSeeCosts ? panel('nd-c12', 'Coûts par gamme', 'Personnalisation et capacité de production ; un champ vide reste inconnu, jamais zéro', null, familyForms()) : panel('nd-c12', 'Coûts', null, null, empty('Réservé', 'La saisie des coûts est réservée au propriétaire, à l’administrateur et au comptable.'));
      return [panel('nd-c12', 'Canaux étudiés', 'Étudier un canal ne le connecte pas. Faits officiels relevés le ' + day(d.channels[0].source.consultedAt) + '.', null, tiles), costs];
    },
    catalogue: function () {
      var d = S.data; var q = S.search.trim().toLowerCase();
      var rows = d.products.filter(function (p) { return (S.family === 'all' || p.family === S.family) && (!q || p.title.toLowerCase().indexOf(q) >= 0); })
        .sort(function (a, b) { return (b.online.units + b.store.units) - (a.online.units + a.store.units) || a.title.localeCompare(b.title); });
      var search = h('input', { type: 'search', class: 'ec-search', placeholder: 'Chercher un produit', 'aria-label': 'Chercher un produit', value: S.search, on: { change: function (e) { S.search = e.target.value; S.shown = 24; render(); } } });
      var cards = h('div', { class: 'ec-prods' }, rows.slice(0, S.shown).map(function (p) {
        return h('article', { class: 'ec-prod' }, photo(p), h('div', { class: 'ec-prod-b' }, h('strong', null, p.title),
          h('div', { class: 'ec-line' }, pill(d.families[p.family] + (p.familyConfirmed ? '' : ' · à confirmer'), p.familyConfirmed ? '' : 'is-warn')),
          h('span', { class: 'ec-muted' }, 'Prix : ' + eur(p.priceEur) + ' (' + PRICE_SOURCE[p.priceSource] + ')' + (d.canSeeCosts ? ' · coût : ' + eur(p.unitCostEur) + ' (' + COST_SOURCE[p.costSource] + ')' : '')),
          h('span', { class: 'ec-muted' }, '12 mois : ' + p.online.units + ' en ligne, ' + p.store.units + ' en boutique · stock ' + (p.stock === null ? 'non lu' : p.stock + (p.stockComplete ? '' : ' (partiel)'))),
          d.canEdit ? button('Compléter', function () { openProduct(p.id); }, true) : null));
      }));
      return [panel('nd-c12', 'Catalogue existant', nf.format(rows.length) + ' produit(s) actif(s) · aucun nouveau produit n’est proposé', h('div', { class: 'ec-line' }, search, familySelect()), rows.length ? cards : empty('Aucun produit', 'Aucun produit ne correspond.'), rows.length > S.shown ? button('Afficher plus', function () { S.shown += 24; render(); }, true) : null)];
    },
    acquisition: function () {
      var d = S.data; var proofs = d.inputs.evidence;
      var table = proofs.length ? h('div', { class: 'nd-scroll' }, h('table', { class: 'nd-dtable' }, h('thead', null, h('tr', null, ['Source', 'Type', 'Canal', 'Gamme', 'Date', 'Prix'].map(function (t) { return h('th', null, t); }))), h('tbody', null, proofs.map(function (e) { return h('tr', null, h('td', null, h('a', { href: e.url, target: '_blank', rel: 'noopener noreferrer' }, e.title)), h('td', null, d.proofTypes[e.proof_type]), h('td', null, channelOf(e.channel).label), h('td', null, d.families[e.family]), h('td', null, day(e.date)), h('td', null, e.priceEur ? eur(e.priceEur) : '—')); }))))
        : empty('Aucune preuve externe enregistrée', 'Ouvrez un débouché et ajoutez une source : demande, prix d’un concurrent ou conditions.', button('Voir les débouchés', function () { go('opportunities'); }, true));
      var free = d.opportunities.filter(function (o) { return (o.channel === 'google_shopping' || o.channel === 'meta') && o.demand.ownOnlineUnits + o.demand.ownStoreUnits > 0 && o.verdict !== 'ADVISED_AGAINST'; });
      return [panel('nd-c12', 'Attirer vers votre boutique', 'Google et réseaux sociaux : la vente se conclut sur votre site', null, free.length ? h('div', { class: 'ec-opps' }, free.slice(0, 6).map(opportunityRow)) : empty('Aucune piste évaluable', 'Aucune gamme vendue sur la période.')),
        panel('nd-c12', 'Demande et concurrence relevées', proofs.length + ' source(s)', null, table),
        panel('nd-c12', 'Visites et parcours d’achat', 'Mesurés dans Développement des ventes : ils ne sont pas recopiés ici', null, empty('Parcours d’achat', 'Voir où les visiteurs abandonnent votre boutique en ligne.', h('a', { class: 'nd-action nd-action-ghost', href: '/?ouvrir=growth', target: '_top' }, 'Ouvrir')))];
    },
    performance: function () {
      var d = S.data; var fams = Object.keys(d.families).filter(function (f) { return d.opportunities.some(function (o) { return o.family === f; }); });
      var units = function (f) { return d.products.filter(function (p) { return p.family === f; }).reduce(function (a, p) { return a + p.online.units + p.store.units; }, 0); };
      if (!S.perfFamily) S.perfFamily = fams.slice().sort(function (a, b) { return units(b) - units(a); })[0];
      var seg = h('select', { 'aria-label': 'Gamme comparée', on: { change: function (e) { S.perfFamily = e.target.value; render(); } } }, fams.map(function (f) { return h('option', { value: f, selected: f === S.perfFamily }, d.families[f]); }));
      var mine = d.opportunities.filter(function (o) { return o.family === S.perfFamily; });
      var compare = !d.canSeeCosts ? empty('Réservé', 'Les contributions sont visibles par le propriétaire, l’administrateur ou le comptable.')
        : mine.length ? NordlaCharts.hbars(mine.map(function (o) { var known = o.economics.contributionEur !== null && o.axes.economics !== 'inconnu'; return { label: o.channelLabel, value: known ? Math.max(0, o.economics.contributionEur) : null, missing: 'non calculable', note: known ? (o.rentability === 'PROVISIONAL' ? 'borne haute, coûts manquants' : 'documentée') : null, cls: o.rentability === 'PROVISIONAL' ? 'ec-bar-open' : '', rank: known ? (o.rentability === 'PROVISIONAL' ? 1 : 2) : 0 }; }).sort(function (a, b) { return b.rank - a.rank || (b.value || 0) - (a.value || 0); }), { format: eur }) : empty('Aucune gamme', 'Catalogue vide.');
      var missions = d.missions === null ? empty('Missions indisponibles', 'La liste n’a pas pu être lue.') : d.missions.length ? h('div', { class: 'nd-rows' }, d.missions.map(function (m) { return h('div', { class: 'nd-row' }, h('div', { class: 'nd-row-m' }, h('div', { class: 'nd-row-t' }, m.objective || m.id), h('div', { class: 'nd-row-s' }, m.results + ' résultat(s) enregistré(s)' + (m.missing.length ? ' · à compléter avant validation' : ''))), pill(m.statusLabel, 'is-info')); })) : empty('Aucune mission E-commerce', 'Créez une mission depuis un débouché.', button('Voir les débouchés', function () { go('opportunities'); }, true));
      return [panel('nd-c12', 'Contribution par vente, canal par canal', 'Même produit. Les montants documentés d’abord ; une borne haute n’est pas comparable tant que des coûts manquent', seg, compare), panel('nd-c12', 'Missions E-commerce', 'Le système de missions de Développement des ventes : validation, exécution et résultats s’y suivent', h('a', { class: 'nd-link', href: '/?ouvrir=growth', target: '_top' }, 'Ouvrir'), missions)];
    },
    agent: function () { return [agentPanel]; }
  };

  function familySelect() {
    return h('select', { 'aria-label': 'Gamme', on: { change: function (e) { S.family = e.target.value; S.shown = 24; render(); } } }, h('option', { value: 'all', selected: S.family === 'all' }, 'Toutes les gammes'), Object.entries(S.data.families).filter(function (f) { return S.data.products.some(function (p) { return p.family === f[0]; }); }).map(function (f) { return h('option', { value: f[0], selected: S.family === f[0] }, f[1]); }));
  }
  function familyForms() {
    var d = S.data; var note = h('p', { class: 'ec-note', role: 'status' });
    var vat = numberInput('vat', d.inputs.vatRatePct, '21 (à confirmer)');
    var hourly = numberInput('hourlyCostEur', d.inputs.hourlyCostEur);
    var forms = Object.keys(d.families).filter(function (f) { return d.products.some(function (p) { return p.family === f; }); }).map(function (f) {
      var v = d.inputs.families[f] || {};
      var form = h('form', { class: 'ec-famform', 'data-family': f, on: { submit: function (ev) { ev.preventDefault(); var x = Object.fromEntries(new FormData(form).entries()); save({ family: Object.assign({ id: f }, x) }, note); } } },
        h('strong', null, d.families[f]),
        ['phone_case', 'personalised', 'drinkware'].indexOf(f) >= 0 ? field('Personnalisation par pièce (€)', numberInput('personalisationEur', v.personalisationEur)) : null,
        ['phone_case', 'personalised', 'drinkware'].indexOf(f) >= 0 ? field('Temps de production par pièce (minutes)', numberInput('productionMinutes', v.productionMinutes)) : null,
        field('Capacité par semaine', numberInput('weeklyCapacity', v.weeklyCapacity)),
        d.canEdit ? h('button', { type: 'submit', class: 'nd-action nd-action-ghost' }, 'Enregistrer') : null);
      return form;
    });
    return [h('form', { class: 'ec-famform', on: { submit: function (ev) { ev.preventDefault(); save({ vatRatePct: vat.value }, note); } } }, h('strong', null, 'TVA appliquée aux ventes'), field('Taux (%)', vat), d.canEdit ? h('button', { type: 'submit', class: 'nd-action nd-action-ghost' }, 'Enregistrer') : null), h('form', { class: 'ec-famform', on: { submit: function (ev) { ev.preventDefault(); save({ hourlyCostEur: hourly.value }, note); } } }, h('strong', null, 'Coût d’une heure de production'), field('Coût horaire (€)', hourly), d.canEdit ? h('button', { type: 'submit', class: 'nd-action nd-action-ghost' }, 'Enregistrer') : null), h('div', { class: 'ec-famgrid' }, forms), note];
  }
  function openChannel(id) {
    var c = channelOf(id); var d = S.data; var v = d.inputs.channels[id] || {}; var note = h('p', { class: 'ec-note', role: 'status' });
    var form = null;
    if (d.canSeeCosts && d.canEdit) {
      var conf = h('input', { type: 'checkbox', name: 'compliance', checked: v.compliance === true });
      form = h('form', { class: 'ec-form', on: { submit: async function (ev) { ev.preventDefault(); var x = Object.fromEntries(new FormData(form).entries()); x.compliance = conf.checked; x.id = id; if (await save({ channel: x }, note)) { openChannel(id); } } } },
        h('h3', { class: 'ec-h3' }, 'Vos coûts sur ce canal'),
        c.sellsOnOwnStore ? h('p', { class: 'ec-note' }, 'Un champ vide reprend la valeur de votre boutique en ligne.') : null,
        h('div', { class: 'ec-2' }, field('Envoi payé par vous (€)', numberInput('shippingCostEur', v.shippingCostEur)), field('Livraison facturée (€)', numberInput('shippingChargedEur', v.shippingChargedEur, 'non saisie')), field('Emballage (€)', numberInput('packagingEur', v.packagingEur)), field('Commission (%)', numberInput('commissionPct', v.commissionPct, 'valeur officielle ou inconnue')), field('Paiement (%)', numberInput('paymentPct', v.paymentPct)), field('Paiement fixe (€)', numberInput('paymentFixedEur', v.paymentFixedEur)), field('Abonnement HT par mois (€)', numberInput('monthlyFeeEur', v.monthlyFeeEur, String(c.monthlyFeeEur)))),
        c.electronicsRule ? h('label', { class: 'ec-check' }, conf, h('span', null, 'Je confirme que les obligations des produits électriques sont remplies pour ce canal')) : null,
        h('button', { type: 'submit', class: 'nd-action' }, 'Enregistrer'), note);
    }
    drawer(c.label, list('Faits relevés', c.facts), list('Prérequis', c.needs), h('p', null, h('a', { href: c.source.url, target: '_blank', rel: 'noopener noreferrer' }, 'Page officielle'), h('span', { class: 'ec-muted' }, (c.source.consultedAt ? ' · consultée le ' + day(c.source.consultedAt) : ' · ' + (c.source.note || 'page non relue par Nordla')))), form);
  }
  function openProduct(id) {
    var d = S.data; var p = d.products.filter(function (x) { return x.id === id; })[0]; var v = d.inputs.products[id] || {}; var note = h('p', { class: 'ec-note', role: 'status' });
    var family = h('select', { name: 'family' }, Object.entries(d.families).map(function (f) { return h('option', { value: f[0], selected: p.family === f[0] }, f[1]); }));
    var form = h('form', { class: 'ec-form', on: { submit: async function (ev) { ev.preventDefault(); var x = Object.fromEntries(new FormData(form).entries()); x.id = id; if (await save({ product: x }, note)) closeDrawer(); } } },
      field('Gamme', family),
      d.canSeeCosts ? field('Prix de vente TTC (€)', numberInput('priceEur', v.priceEur, p.priceSource === 'OBSERVED_ON_SALES' ? String(p.priceEur) + ' (observé)' : 'inconnu'), 'Vide = prix observé sur les ventes') : null,
      d.canSeeCosts ? field('Coût d’achat (€)', numberInput('unitCostEur', v.unitCostEur, p.costSource === 'VERIFIED' || p.costSource === 'UNVERIFIED' ? String(p.unitCostEur) + ' (synchronisé)' : 'inconnu'), 'Vide = coût synchronisé') : null,
      field('Capacité par semaine', numberInput('weeklyCapacity', v.weeklyCapacity, 'inconnue'), 'Vide = capacité de la gamme ; sans les deux, elle reste inconnue'),
      h('button', { type: 'submit', class: 'nd-action' }, 'Enregistrer'), note);
    drawer(p.title, form);
  }

  // ---------- Market Opportunity agent (paid: explicit confirmation) ----------
  var agentPanel = (function () {
    var state = h('p', { id: 'ec-agent-state', role: 'status' }, 'Vérification de l’agent…');
    var result = h('div', { id: 'ec-result', 'aria-live': 'polite' });
    var question = h('textarea', { id: 'ec-question', maxlength: '500', rows: '3', placeholder: 'Où vendre mes coques personnalisées ?' });
    var run = h('button', { type: 'submit', class: 'nd-action', id: 'ec-run' }, 'Lancer l’analyse');
    var form = h('form', { class: 'ec-form', id: 'ec-form', hidden: true, on: { submit: async function (ev) {
      ev.preventDefault();
      if (!window.confirm('Lancer une analyse payante (modèle et recherches web) ?')) return;
      run.disabled = true; result.replaceChildren(); state.textContent = 'Analyse en cours (jusqu’à deux à trois minutes)…';
      try {
        await growthSession(); await relayContext();
        var r = await call('/growth/api/growth/agents/run', { agentId: 'market', question: question.value });
        if (!r.ok) state.textContent = MESSAGES[codeOf(r)] || 'L’analyse n’a pas abouti (code ' + codeOf(r) + ').';
        else { state.textContent = 'Analyse terminée.'; showDraft(result, r.body); }
      } catch (e) { state.textContent = e.message || 'L’analyse n’a pas abouti.'; }
      run.disabled = false;
    } } }, field('Votre question (facultatif, sans donnée personnelle)', question), h('p', { class: 'ec-note' }, 'Une analyse est un appel payant (modèle et recherches web), compté dans le plafond mensuel des agents. Rien n’est publié, envoyé ni acheté.'), run);
    var node = h('section', { class: 'nd-panel nd-c12' }, h('div', { class: 'nd-panel-h' }, h('div', null, h('h2', null, 'Agent Market Opportunity'), h('p', null, 'Recherche sourcée sur les débouchés ; les calculs de Nordla n’en dépendent pas'))), state, form, result);
    node.ready = async function () {
      if (!S.data || !S.data.growthLinked) return void (state.textContent = 'Agent indisponible : Développement des ventes n’est pas raccordé à ce serveur. Le reste d’E-commerce n’est pas affecté.');
      try { await growthSession(); await relayContext(); } catch (e) { return void (state.textContent = 'Agent indisponible : Développement des ventes ne répond pas pour le moment.'); }
      var a = await call('/growth/api/growth/agents');
      if (!a.ok || !a.body) return void (state.textContent = 'Agent indisponible (code ' + codeOf(a) + ').');
      if (!(a.body.ecommerceAgents || []).some(function (x) { return x.id === 'market'; })) return void (state.textContent = 'Cette version de Développement des ventes ne contient pas encore Market Opportunity.');
      if (WRITERS.indexOf(S.role) < 0) return void (state.textContent = 'Votre rôle permet de consulter, pas de lancer une analyse.');
      var market = a.body.ecommerceAgents.filter(function (x) { return x.id === 'market'; })[0];
      var ready = market.readiness;
      if (!ready) return void (state.textContent = 'Le serveur n’indique pas si cet agent est configuré : il n’est pas proposé.');
      if (!ready.ready) { state.textContent = 'Agent non opérationnel : aucune analyse ne peut être lancée.'; return void state.after(list('Configuration manquante', readinessLines(ready, (a.body.configuration && a.body.configuration.missing) || []))); }
      state.textContent = 'Prêt à lancer avec ' + ready.model + '. Reste ce mois : ' + money3(ready.remainingEur) + ' ; une analyse réserve au plus ' + money3(ready.worstCaseEur) + '.';
      form.hidden = false;
    };
    return node;
  })();
  function money3(v) { return v === null || v === undefined ? '—' : new Intl.NumberFormat('fr-BE', { style: 'currency', currency: 'EUR', maximumFractionDigits: 3 }).format(v); }
  function readinessLines(ready, providerMissing) {
    var names = function (m) { return (m.settings || []).join(', '); };
    return ready.missing.map(function (m) {
      if (m.code === 'PROVIDER') return 'Fournisseur IA non configuré sur le serveur' + (providerMissing.length ? ' : ' + providerMissing.join(', ') : '') + '.';
      if (m.code === 'PROVIDER_SEARCH') return 'Le modèle choisi ne permet pas la recherche web (modèle Anthropic avec sa clé requis) : ' + names(m) + '.';
      if (m.code === 'MODEL_PRICE') return 'Aucun prix déclaré pour le modèle « ' + (m.model || '?') + ' » : définir le modèle de l’agent et son prix (' + names(m) + ').';
      if (m.code === 'SEARCH_PRICE') return 'Prix des recherches web non déclaré (' + names(m) + ').';
      if (m.code === 'BUDGET_NOT_CONFIGURED') return 'Budget mensuel non configuré (' + names(m) + ').';
      if (m.code === 'BUDGET_INSUFFICIENT') return 'Budget insuffisant : reste ' + money3(ready.remainingEur) + (ready.worstCaseEur === null ? '' : ', une analyse réserve ' + (ready.worstCaseIsMinimum ? 'au moins ' : 'jusqu’à ') + money3(ready.worstCaseEur)) + ' (' + names(m) + ').';
      return m.code;
    });
  }
  // A reference marker written by Nordla (⟦n⟧) becomes a link to the n-th source of the list, only when that source is an https address; anything else stays text.
  function withRefs(parent, text, sources) {
    String(text).split(/(\u27E6\d{1,2}\u27E7)/).forEach(function (part) {
      var m = /^\u27E6(\d{1,2})\u27E7$/.exec(part);
      if (!m) return parent.appendChild(document.createTextNode(part.replace(/[\u27E6\u27E7]/g, '')));
      var s = sources[Number(m[1]) - 1];
      if (s && /^https:\/\//.test(s.url)) { var a = document.createElement('a'); a.textContent = '[' + m[1] + ']'; a.href = s.url; a.target = '_blank'; a.rel = 'noopener noreferrer nofollow'; a.title = s.title || s.publisher || ''; a.className = 'ec-ref'; parent.appendChild(a); }
      else parent.appendChild(document.createTextNode('[source non résolue]'));
    });
    return parent;
  }
  var plain = function (t) { return String(t).replace(/[\u27E6\u27E7]/g, ''); };
  function showDraft(box, r) {
    var srcs = (r.webSources || []).filter(function (s) { return /^https:\/\//.test(s.url); });
    box.replaceChildren(h('h3', { class: 'ec-h3' }, 'Brouillon à valider'), withRefs(h('p', { class: 'ec-draft' }), r.draft, r.webSources || []), h('h3', { class: 'ec-h3' }, 'Pourquoi'), h('p', { class: 'ec-draft' }, plain(r.reason)), list('Limites', (r.limits || []).map(plain)) || '',
      h('h3', { class: 'ec-h3' }, 'Sources web retrouvées par la recherche'),
      srcs.length ? h('ol', { class: 'ec-list' }, (r.webSources || []).map(function (s, i) { if (!/^https:\/\//.test(s.url)) return null; var li = h('li', { value: String(i + 1) }); var a = h('a', { href: s.url, target: '_blank', rel: 'noopener noreferrer nofollow' }, s.title || s.publisher); li.append(a, h('span', { class: 'ec-muted' }, ' · ' + s.publisher + (s.pageAge ? ' · ' + s.pageAge : '') + ' · consulté le ' + String(s.consultedAt).slice(0, 10))); return li; })) : h('p', { class: 'ec-muted' }, 'Aucune.'),
      h('p', { class: 'ec-muted' }, 'Modèle : ' + r.model), h('p', { class: 'ec-cost' }, r.costNote || (typeof r.costEur === 'number' ? 'Coût relevé de cette analyse : ' + money3(r.costEur) + '.' : 'Le coût de cette analyse n’est pas disponible.')));
  }

  // ---------- frame ----------
  var TABS = [['overview', 'Vue générale', 'graphique'], ['opportunities', 'Débouchés', 'opportunite'], ['channels', 'Canaux', 'web'], ['catalogue', 'Catalogue', 'produit'], ['acquisition', 'Acquisition', 'recherche'], ['performance', 'Performances', 'tendance-hausse'], ['agent', 'Agent', 'assistant']];
  function icon(id) { var doc = new DOMParser().parseFromString('<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 256 256" aria-hidden="true"><use href="/nordla-assets/icons/sprite.svg#' + id + '"/></svg>', 'image/svg+xml'); return document.importNode(doc.documentElement, true); }
  function go(tab) { S.tab = tab; S.shown = 24; if (location.hash !== '#/' + tab) history.replaceState(null, '', '#/' + tab); closeDrawer(); render(); window.scrollTo(0, 0); }
  function render() {
    $('ec-tabs').replaceChildren.apply($('ec-tabs'), TABS.map(function (t) { return h('button', { type: 'button', class: 'ec-tab', 'data-tab': t[0], 'aria-current': S.tab === t[0] ? 'page' : null, on: { click: function () { go(t[0]); } } }, icon(t[2]), h('span', null, t[1])); }));
    var on = $('ec-tabs').querySelector('[aria-current]'); if (on) $('ec-tabs').scrollLeft = Math.max(0, on.offsetLeft - 24);
    if (!S.data) return;
    $('ec-page').replaceChildren(h('div', { class: 'nd-dash' }, PAGES[S.tab]()));
  }
  async function reload() {
    var r = await call('/api/core/ecommerce');
    if (r.status === 401) throw new Error('Connectez-vous à Nordla depuis l’accueil, puis revenez ici.');
    if (r.status === 403) throw new Error('E-commerce n’est pas ouvert pour votre compte.');
    if (!r.ok || !r.body) throw new Error('Données E-commerce indisponibles (code ' + codeOf(r) + ').');
    if (r.body.state !== 'OK') throw new Error('Aucun commerce n’est raccordé à ce serveur.');
    S.data = r.body; S.role = r.body.role || S.role; say(''); render();
  }

  /** The person's Growth session, opened from the Core session when it is not open yet. */
  async function growthSession() {
    var s = await call('/growth/api/auth/session');
    if (s.ok && s.body && s.body.authenticated) return s.body;
    var open = await call('/api/core/growth/open', { to: 'dropoff' });
    if (open.status === 401) throw new Error('Connectez-vous à Nordla depuis l’accueil, puis revenez ici.');
    if (!open.ok || !open.body || typeof open.body.url !== 'string') throw new Error((open.body && open.body.message) || 'Accès non ouvert pour votre compte (module Développement des ventes requis). Code ' + codeOf(open) + '.');
    var ticket = new URL(open.body.url, location.href).searchParams.get('t');
    await fetch('/growth/sso', { method: 'POST', credentials: 'same-origin', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded', 'x-nordla-csrf': coreCsrf() }, body: new URLSearchParams({ t: ticket, to: 'dropoff' }).toString() });
    s = await call('/growth/api/auth/session');
    if (!s.ok || !s.body || !s.body.authenticated) throw new Error('La connexion automatique n’a pas abouti. Rechargez la page.');
    return s.body;
  }
  /** The Core's signed commercial context for this person (optional: without it, costs stay reserved to the roles that own them). */
  async function relayContext() {
    try { var c = await call('/api/core/context/growth'); if (c.ok && c.body && typeof c.body.envelope === 'string') await call('/growth/api/growth/nordla-context', { envelope: c.body.envelope }); } catch (e) { /* optional */ }
    // the merchant's declared E-commerce inputs (never a cost) for Market Opportunity: without them the agent only sees the Shopify data, and its view says so
    try { var i = await call('/api/core/ecommerce/agent-inputs'); if (i.ok && i.body && typeof i.body.envelope === 'string') await call('/growth/api/growth/ecommerce-inputs', { envelope: i.body.envelope }); } catch (e) { /* optional */ }
  }

  document.addEventListener('keydown', function (e) { if (e.key === 'Escape') closeDrawer(); });
  (async function start() {
    var want = location.hash.slice(2); if (TABS.some(function (t) { return t[0] === want; })) S.tab = want;
    render();
    try {
      await reload();
      agentPanel.ready().catch(function () { /* the agent state stays as shown; the module does not depend on it */ });
    } catch (e) { say(e.message || 'Indisponible.'); }
  })();
})();
