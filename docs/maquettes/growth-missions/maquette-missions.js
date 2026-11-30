'use strict';
// MAQUETTE « Missions » (Croissance) - validation visuelle du fondateur, pas l'implémentation.
// Chargé APRÈS app.js, uniquement par docs/maquettes/growth-missions/index.html. N'utilise que les composants Croissance existants
// (ex-card, ex-card-head, ex-kpi, ex-chip et ses tons, ex-movers, ex-bar, gr-pp-stats, gr-status-val, btn-outline, gr-grid*)
// et ajoute une entrée « Missions » à la barre horizontale existante. Aucune classe CSS nouvelle, aucun appel réseau.
// TOUTES LES DONNÉES SONT FICTIVES (reprises de la démonstration hors ligne du 30/11) : aucune n'est une donnée HABB réelle.
(function () {
  const eur = (v, d = 2) => new Intl.NumberFormat('fr-BE', { style: 'currency', currency: 'EUR', minimumFractionDigits: d, maximumFractionDigits: d }).format(v);
  const fict = () => h('div', { class: 'ex-foot' }, 'Données fictives (maquette)');
  const btn = (label) => h('button', { type: 'button', class: 'btn-outline gr-action', title: 'Maquette : aucune action', 'aria-disabled': 'true' }, label);
  const stat = (label, value, note, pct) => h('div', { class: 'gr-pp-stat' }, h('span', { class: 'gr-pp-stat-label' }, label), h('strong', { class: 'gr-pp-stat-value' }, value),
    pct == null ? null : h('div', { class: 'ex-bar gr-budget' }, h('i', { class: 'first', style: `width:${Math.max(3, Math.min(100, pct))}%` })), note ? h('span', { class: 'gr-pp-stat-note' }, note) : null);
  const row = (icon, name, sub, right) => h('div', { class: 'ex-mover gr-row' }, icon ? h('span', { class: 'gr-ico' }, gi(icon)) : null,
    h('div', { class: 'ex-mover-main' }, h('div', { class: 'ex-mover-name' }, name), sub ? h('div', { class: 'ex-mover-sub gr-wrap' }, sub) : null), right || null);

  // Les 8 statuts du code (src/growth/missions/mission.js) et leurs libellés.
  const STATUSES = [['PREPARED', 'Préparée'], ['TO_VALIDATE', 'À valider'], ['VALIDATED', 'Validée'], ['EXTERNAL_EXECUTION', 'Exécution externe'], ['DONE', 'Réalisée'], ['MEASURING', 'En mesure'], ['CLOSED', 'Clôturée'], ['TO_IMPROVE', 'À améliorer']];
  const LABEL = Object.fromEntries(STATUSES);
  const TONE = { PREPARED: 'mute', TO_VALIDATE: 'gr-warn', VALIDATED: 'gr-good', EXTERNAL_EXECUTION: 'gr-info', DONE: 'gr-good', MEASURING: 'gr-info', CLOSED: 'mute', TO_IMPROVE: 'gr-warn' };
  const statusChip = (s) => chip(LABEL[s], TONE[s]);

  const DATA = {
    currency: 'EUR',
    missions: [
      { id: 'm1', title: 'Coques personnalisées avant Noël', product: 'Coque personnalisée – Apple iPhone 17', channels: 'Instagram · Meta Ads · Google Business', status: 'MEASURING', note: 'Résultats des 7 premiers jours saisis' },
      { id: 'm2', title: 'Gourdes Tyeso – sport et école', product: 'Gourde Tyeso TS-8755C', channels: 'Instagram · Google Business', status: 'TO_VALIDATE', note: 'Version du 30/11 à valider par le propriétaire' },
      { id: 'm3', title: 'Boîtes cadeaux – vitrine de fin d’année', product: 'Boîtes cadeaux personnalisées', channels: 'Boutique · Google Business', status: 'PREPARED', note: '2 champs manquants : budget, période' },
      { id: 'm4', title: 'Impression UV – cadeaux d’entreprise', product: 'Plaques et objets imprimés UV', channels: 'Recherche externe · e-mail', status: 'TO_IMPROVE', note: 'Clôturée : 0 vente attribuée, refaire avec une autre cible' },
    ],
  };

  function kpis() {
    return h('div', { class: 'ex-kpi-row gr-kpi-row gr-pp-kpis' },
      kpi('pipelineStatus', 'Missions en cours', '3', h('div', { class: 'ex-kpi-note' }, '1 à valider · 1 en mesure · 1 préparée')),
      kpi('needsAttention', 'Actions à faire', '4', h('div', { class: 'ex-kpi-note' }, 'Dont 1 validation du propriétaire')),
      kpi('srcCost', 'Budget IA disponible', eur(112.4), h('div', { class: 'ex-kpi-note' }, h('div', { class: 'ex-bar gr-budget' }, h('i', { class: 'first', style: 'width:25%' })), 'Sur un plafond de 150 € ce mois')),
      kpi('topOpportunities', 'Ventes attribuées aux missions', eur(49.8), h('div', { class: 'ex-kpi-note' }, 'Avec trace UTM · supplémentaires : non établi')));
  }

  function missionsCard() {
    return h('div', { class: 'ex-card' }, cardHead('pipelineStatus', 'Missions prioritaires', chip('4', '')),
      h('div', { class: 'ex-movers' }, DATA.missions.map((m) => row(null,
        [m.title, ' ', statusChip(m.status)],
        [m.product, h('br'), h('span', { class: 'gr-muted' }, `${m.channels} — ${m.note}`)],
        btn('Ouvrir')))),
      fict());
  }

  function actionsCard() {
    const a = [
      ['Valider la mission « Gourdes Tyeso »', 'Propriétaire ou administrateur · version 2f9a41c0 affichée', 'Valider'],
      ['Compléter l’adresse de la fiche habb.be', 'Coques : nécessaire aux liens UTM du brief publicité', 'Compléter'],
      ['Importer le visuel 2 réalisé dans ChatGPT', 'Coques : fichier, outil et accord du propriétaire', 'Importer'],
      ['Saisir les ventes boutique du 1er au 7 décembre', 'Boîtes cadeaux : ventes en caisse, pour la mesure', 'Saisir'],
    ];
    return h('div', { class: 'ex-card' }, cardHead('needsAttention', 'Actions à effectuer', chip('4', 'gr-warn')),
      h('div', { class: 'ex-movers' }, a.map(([n, s, b]) => row(null, n, s, btn(b)))), fict());
  }

  function goalsCard() {
    return h('div', { class: 'ex-card' }, cardHead('topOpportunities', 'Objectifs commerciaux'),
      h('p', { class: 'gr-muted' }, 'Définis dans Paramètres › Général, lus par le Core.'),
      h('div', { class: 'gr-pp-stats' },
        stat('Ventes de décembre (boutique + en ligne)', '31 %', `${eur(1850, 0)} sur ${eur(6000, 0)}`, 31),
        stat('Commandes en ligne de décembre', '22 %', '11 sur 50', 22),
        stat('Clients boutique par semaine', 'Inconnu', 'caisse non raccordée'),
        stat('Reste', '21 jours', 'jusqu’au 31 décembre')),
      fict());
  }

  function detailCard() {
    const cur = 'MEASURING'; const idx = STATUSES.findIndex(([k]) => k === cur);
    const steps = STATUSES.filter(([k]) => k !== 'TO_IMPROVE').map(([k, l], i) => chip(l, i < idx ? 'gr-good' : i === idx ? 'gr-warn' : 'mute'));
    return h('div', { class: 'ex-card' },
      cardHead('opportunities', 'Mission : coques personnalisées avant Noël', statusChip(cur)),
      h('div', { class: 'gr-ag-meta' }, h('strong', null, 'Statut '), ...steps.flatMap((c) => [c, ' '])),
      h('p', { class: 'gr-muted' }, 'Validée par le propriétaire le 30/11 à 09:10 · version ae63635e · exécutée sur cette même version. Toute modification demande une nouvelle validation.'),
      h('div', { class: 'ex-movers' },
        row(null, 'Vendre plus de coques personnalisées avant Noël', 'Objectif'),
        row(null, 'Coque personnalisée – Apple iPhone 17', 'Produit (fiche réelle) · 25,00 € à revérifier dans Shopify'),
        row(null, 'Parents et adolescents de Namur et environs', 'Public'),
        row(null, 'Instagram · Meta Ads · Google Business', 'Canaux')),
      h('div', { class: 'gr-pp-stats' }, stat('Budget publicité', eur(40, 0), 'validé'), stat('Période', '1er → 20 déc.', '2026')),
      fict());
  }

  function agentsCard() {
    const ag = [
      ['strategist', 'Plan en 3 étapes', 'Brouillon accepté', 'gr-good', 0.31],
      ['products', 'Arguments depuis la fiche produit', 'Brouillon accepté', 'gr-good', 0.18],
      ['content', 'Textes Instagram + idées de Reel', 'Brouillon à relire', 'gr-warn', 0.22],
      ['ads', 'Ciblage et règles d’arrêt', 'Non lancé', 'mute', null],
    ];
    return h('div', { class: 'ex-card' }, cardHead('pack:aiInsights', 'Agents IA mobilisés'),
      h('div', { class: 'ex-movers' }, ag.map(([id, what, st, tone, cost]) => row(null, [t(`gr.ag.${id}.name`), ' ', chip(st, tone)], what,
        h('div', { class: 'gr-status-val' }, h('strong', null, cost == null ? '—' : eur(cost)), h('span', { class: 'gr-muted' }, 'coût IA'))))),
      h('p', { class: 'gr-muted' }, 'Chaque agent ne lit que ses sources et ne produit qu’un brouillon ; rien ne part sans confirmation.'),
      fict());
  }

  function briefsCard() {
    const b = [
      ['Visuel publicitaire', 'ChatGPT · 4 formats (1:1, 4:5, 9:16, 1,91:1)', null],
      ['Vidéo courte', 'CapCut / Kling · 9:16, 15 à 25 s', null],
      ['Publicité', 'Meta · Google · TikTok · textes, liens UTM, règles d’arrêt', '1 champ à compléter'],
      ['Google Business', 'Post, offre locale, réponses aux avis', '2 champs à compléter'],
      ['Recherche commerciale', 'ChatGPT · 6 champs sourcés exigés', null],
    ];
    return h('div', { class: 'ex-card' }, cardHead('content', 'Briefs et prompts exportables'),
      h('div', { class: 'ex-movers' }, b.map(([n, s, miss]) => row(null, [n, ' ', miss ? chip(miss, 'gr-warn') : chip('Prêt', 'gr-good')], s, btn('Copier')))),
      h('div', { class: 'gr-ag-actions' }, btn('Exporter tout (.md)')),
      fict());
  }

  function creationsCard() {
    const c = [
      ['coque-iphone17-ig-4x5.png', 'ChatGPT · image 4:5', 'Accord du propriétaire', 'gr-good'],
      ['coque-iphone17-reel.mp4', 'CapCut · vidéo 9:16, 18 s', 'Accord du propriétaire', 'gr-good'],
      ['coque-iphone17-visuel2.png', 'ChatGPT · image 1:1', 'À relire', 'gr-warn'],
    ];
    return h('div', { class: 'ex-card' }, cardHead('content', 'Créations réalisées avec des outils externes', chip('3', '')),
      h('div', { class: 'ex-movers' }, c.map(([f, tool, st, tone]) => row(null, [f, ' ', chip(st, tone)], `${tool} · empreinte enregistrée`))),
      h('div', { class: 'gr-ag-actions' }, btn('Importer une création')),
      fict());
  }

  function costsCard() {
    const r = [['Agents IA Nordla', 'Mesuré par Nordla', eur(0.71)], ['Publicité Meta (1er → 7 déc.)', 'Saisi par le propriétaire', eur(20)], ['Outils externes (ChatGPT, CapCut)', 'Abonnements existants, non répartis', '—']];
    const val = (v, note) => h('div', { class: 'gr-status-val' }, h('strong', null, v), note ? h('span', { class: 'gr-muted' }, note) : null);
    return h('div', { class: 'ex-card' }, cardHead('srcCost', 'Coûts de la mission'),
      h('div', { class: 'ex-movers' }, r.map(([a, b, c]) => row(null, a, b, val(c))), row(null, h('strong', null, 'Total imputé'), 'Hors abonnements', val(eur(20.71)))),
      fict());
  }

  function resultsCard() {
    return h('div', { class: 'ex-card' }, cardHead('topOpportunities', 'Résultats commerciaux', chip('En mesure', 'gr-info')),
      h('div', { class: 'gr-pp-stats' },
        stat('Observé (période)', eur(74.7), '3 commandes · ventes de la période, toutes origines'),
        stat('Attribué (trace UTM)', eur(49.8), '2 commandes portant le lien de la mission'),
        stat('Marge sur l’attribué', eur(11.8), 'coût d’achat : facture fournisseur'),
        stat('Supplémentaire', 'Non établi', 'aucune méthode de comparaison')),
      h('p', { class: 'gr-muted' }, 'Le chiffre « attribué » n’est jamais présenté comme un gain : sans comparaison, Nordla ne dit pas ce que la mission a ajouté.'),
      h('div', { class: 'gr-ag-actions' }, btn('Saisir un résultat'), btn('Clôturer la mission')),
      fict());
  }

  function budgetCard() {
    return h('div', { class: 'ex-card' }, cardHead('srcCost', 'Budget IA mensuel', chip('Plafond déclaré', 'gr-good')),
      h('div', { class: 'ex-bar' }, h('i', { class: 'first', style: 'width:25%' })),
      h('div', { class: 'gr-pp-stats' },
        stat('Disponible', eur(112.4), 'sur 150 € fixés par le propriétaire'),
        stat('Consommé', eur(31.2), '46 appels · 0,68 € en moyenne'),
        stat('Réservé', eur(6.4), 'appels en cours'),
        stat('Plafond de décembre', eur(150, 0), 'modifiable par le propriétaire')),
      h('p', { class: 'gr-muted' }, 'Sans plafond ni prix déclarés, aucun appel ne part. Chaque appel réserve son coût maximal avant de partir.'),
      fict());
  }

  function renderMissions(main, safe) {
    main.appendChild(h('div', { class: 'ex-card gr-ag-intro' }, h('p', { class: 'gr-ag-banner' }, 'MAQUETTE pour validation visuelle — toutes les données sont fictives. Aucun bouton n’agit.')));
    main.appendChild(safe(kpis));
    main.appendChild(h('div', { class: 'gr-grid gr-grid-main' }, safe(missionsCard), safe(actionsCard), safe(goalsCard)));
    main.appendChild(safe(detailCard));
    main.appendChild(h('div', { class: 'gr-grid gr-grid-main' }, safe(agentsCard), safe(briefsCard), safe(creationsCard)));
    main.appendChild(h('div', { class: 'gr-grid gr-grid-main' }, safe(resultsCard), safe(costsCard), safe(budgetCard)));
  }

  // Entrée de la barre horizontale existante, juste après Opportunités ; sur téléphone dans « Plus » (la barre du bas a 6 places).
  // Icône « list-checks » (choix du fondateur, 30/11), au trait des icônes du menu Croissance (24 px, trait 1,7, extrémités rondes)
  // et à la couleur du module Croissance (#D1A44F, celle de Vue d'ensemble et Croissance magasin). Tracés de l'icône libre Lucide list-checks (ISC).
  CORE_GROWTH_NAV_ICONS.missions = { colour: '#D1A44F', paths: ['m3 17 2 2 4-4', 'm3 7 2 2 4-4', 'M13 6h8', 'M13 12h8', 'M13 18h8'] };
  GROWTH_NAV.splice(GROWTH_NAV.findIndex((n) => n.key === 'opportunities') + 1, 0, { key: 'missions', href: '#/missions', more: true });
  Object.assign(window.NORDLA_DICTS.fr, { 'gr.nav.missions': 'Missions', 'gr.mi.title': 'Missions', 'gr.mi.subtitle': 'Ce que Nordla prépare, ce que tu valides, ce qui est réalisé avec des outils externes et ce que cela rapporte.' });
  PAGES.missions = { title: 'gr.mi.title', subtitle: 'gr.mi.subtitle', url: null, period: { none: true }, get: () => DATA, set: () => {}, render: renderMissions };
  if (!location.hash || location.hash === '#/') location.hash = '#/missions';
  render();
}());
