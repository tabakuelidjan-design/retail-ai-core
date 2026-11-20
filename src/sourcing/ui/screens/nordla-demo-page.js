// Demonstration page of the Core home, rebuilt from the client mockup. Used ONLY with ?demo=1. Every value is an example; each panel is tagged DÉMO.
// Nothing here reads Core. The production home (nordla-home.js) is unchanged.
import { esc } from '../dom.js';

const ICON = {
  grid: '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>',
  chat: '<path d="M4 5h16v11H9l-5 4z"/>',
  globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c3 3.5 3 14.5 0 18M12 3c-3 3.5-3 14.5 0 18"/>',
  wallet: '<rect x="3" y="6" width="18" height="13" rx="2"/><path d="M3 10h18M16 15h2"/>',
  box: '<path d="M3 7l9-4 9 4v10l-9 4-9-4z"/><path d="M3 7l9 4 9-4M12 11v10"/>',
  cart: '<circle cx="9" cy="20" r="1.5"/><circle cx="18" cy="20" r="1.5"/><path d="M3 4h2l2.5 11h10L20 7H6"/>',
  tag: '<path d="M3 12V4h8l10 10-8 8z"/><circle cx="7.5" cy="8.5" r="1.3"/>',
  chart: '<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>',
  users: '<circle cx="9" cy="8" r="3"/><circle cx="17" cy="9" r="2.5"/><path d="M3 20c0-3 3-5 6-5s6 2 6 5M15 20c0-2 1.5-3.5 3.5-3.5"/>',
  shield: '<path d="M12 3l7 3v5c0 5-3.5 8-7 10-3.5-2-7-5-7-10V6z"/>',
  gear: '<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M5 5l2 2M17 17l2 2M5 19l2-2M17 7l2-2"/>',
  bell: '<path d="M6 16V11a6 6 0 0 1 12 0v5l2 2H4z"/><path d="M10 20a2 2 0 0 0 4 0"/>',
  search: '<circle cx="11" cy="11" r="6"/><path d="M20 20l-4-4"/>',
  agents: '<circle cx="9" cy="8" r="3"/><path d="M3 19c0-3 3-5 6-5s6 2 6 5"/><circle cx="17" cy="9" r="2.5"/>',
  data: '<ellipse cx="12" cy="6" rx="7" ry="3"/><path d="M5 6v12c0 1.7 3.1 3 7 3s7-1.3 7-3V6M5 12c0 1.7 3.1 3 7 3s7-1.3 7-3"/>',
  tools: '<path d="M14.7 6.3a4 4 0 0 0-5.4 5.4L3 18l3 3 6.3-6.3a4 4 0 0 0 5.4-5.4l-2.5 2.5-2.5-2.5z"/>',
  rules: '<path d="M12 3l7 3v5c0 5-3.5 8-7 10-3.5-2-7-5-7-10V6z"/><path d="M9 12l2 2 4-4"/>',
  truck: '<rect x="2" y="7" width="12" height="9" rx="1"/><path d="M14 10h4l3 3v3h-7"/><circle cx="6" cy="18" r="1.8"/><circle cx="17" cy="18" r="1.8"/>',
  paint: '<path d="M12 3a9 9 0 0 0 0 18c1.5 0 2-1 2-2s-.5-2 1-2h2a4 4 0 0 0 4-4c0-5-4-10-9-10z"/><circle cx="7.5" cy="11" r="1"/><circle cx="12" cy="7.5" r="1"/>',
  megaphone: '<path d="M3 10v4h4l8 4V6L7 10z"/><path d="M18 9a4 4 0 0 1 0 6"/>',
  bank: '<path d="M3 10l9-6 9 6"/><path d="M5 10v8M9.5 10v8M14.5 10v8M19 10v8M3 20h18"/>',
  people: '<circle cx="9" cy="8" r="3"/><circle cx="17" cy="8" r="3"/><path d="M3 20c0-3 2.7-5 6-5s6 2 6 5M14 20c0-3 2.7-5 6-5"/>',
  growth: '<path d="M4 20V13M10 20V9M16 20v-5"/><path d="M3 7l6-3 5 3 7-4"/><path d="M16 3h5v5"/>',
  truck2: '<rect x="2" y="7" width="12" height="9" rx="1"/><path d="M14 10h4l3 3v3h-7"/><circle cx="6" cy="18" r="1.8"/><circle cx="17" cy="18" r="1.8"/>',
  receipt: '<path d="M6 3h12v18l-3-2-3 2-3-2-3 2z"/><path d="M9 8h6M9 12h6"/>',
  flow: '<circle cx="5" cy="6" r="2"/><circle cx="19" cy="6" r="2"/><circle cx="12" cy="18" r="2"/><path d="M7 6h10M6 8l5 8M18 8l-5 8"/>',
};
const svg = (k, size = 18, stroke = 'currentColor') => `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="${stroke}" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICON[k]}</svg>`;
const DEMO = '<span class="nxd-tag">DÉMO</span>';

const MENU = [
  ['grid', 'Tableau de bord', '#111827', true],
  ['chat', 'Parle à Nordla', '#A87932'],
  ['bank', 'Finance', '#46778D'],
  ['box', 'Stock & Achats', '#E87924'],
  ['people', 'Ventes & CRM', '#3B82F6'],
  ['tag', 'Produits', '#5B5BD6'],
  ['chart', 'Analyses', '#7842B8'],
  ['receipt', 'Fournisseurs', '#6B7280'],
  ['shield', 'Conformité', '#6B7280'],
  ['gear', 'Paramètres', '#6B7280'],
  ['globe', 'Sourcing', '#B92335'],
];
const MODULES = [
  ['bank', 'Finance', 'Comptabilité et paiements', '#46778D'],
  ['box', 'Stock & Achats', 'Inventaire et fournisseurs', '#E87924'],
  ['people', 'Ventes & CRM', 'Clients et opportunités', '#3B82F6'],
  ['globe', 'Sourcing', 'Recherche fournisseurs', '#B92335'],
  ['chart', 'Analyses', 'Données et rapports', '#7842B8'],
  ['growth', 'Développement des ventes', 'Croissance et opportunités', '#D1A44F'],
  ['paint', 'Branding & Création', 'Contenus et visuels', '#C84FA4'],
  ['megaphone', 'Publications & Campagnes', 'Réseaux sociaux', '#F17821'],
  ['tag', 'Produits', 'Catalogue et collections', '#5B5BD6'],
  ['truck2', 'Fournisseurs', 'Gestion des partenaires', '#6B7280'],
  ['shield', 'Conformité', 'Réglementations et contrôle', '#6B7280'],
  ['flow', 'Agents & Automatisations', 'Assistants et workflows', '#8B5E34'],
];
const ACTIVITY = [
  ['globe', 'Sourcing', 'Analyse de fournisseurs en cours', 'Il y a 2 h', '#B92335'],
  ['wallet', 'Finance', 'Rapprochement bancaire terminé', 'Il y a 15 min', '#46778D'],
  ['box', 'Stock & Achats', 'Réception de stock enregistrée', 'Il y a 32 min', '#E87924'],
  ['cart', 'Ventes & CRM', 'Nouveau contact qualifié', 'Il y a 1 h', '#3B82F6'],
  ['chart', 'Analyses', 'Rapport hebdomadaire généré', 'Il y a 2 h', '#7842B8'],
];
const MODELS = [['GPT-5', 42, '#18534C'], ['Claude', 28, '#31566A'], ['Gemini', 18, '#AA7A3C'], ['Qwen', 8, '#F27618'], ['Autres', 4, '#989B9D']];

function donut() {
  const C = 2 * Math.PI * 40; let acc = 0;
  const arcs = MODELS.map(([, p, c]) => { const len = (p / 100) * C; const s = `<circle cx="50" cy="50" r="40" fill="none" stroke="${c}" stroke-width="15" stroke-dasharray="${len.toFixed(2)} ${(C - len).toFixed(2)}" stroke-dashoffset="${(-acc).toFixed(2)}" transform="rotate(-90 50 50)"/>`; acc += len; return s; }).join('');
  return `<svg class="nxd-donut" viewBox="0 0 100 100" aria-hidden="true">${arcs}</svg>`;
}
const spark = (h, c) => `<div class="nxd-spark" aria-hidden="true">${h.map((v) => `<i style="height:${v}%;background:${c}"></i>`).join('')}</div>`;
const kpi = (label, value, delta, up, colour, heights) => `<div class="nxd-card nxd-kpi"><div class="nxd-kpi-top"><span>${esc(label)}</span>${DEMO}</div><div class="nxd-kpi-row"><div><b>${esc(value)}</b><em class="nxd-pill ${up ? 'up' : 'down'}">${esc(delta)}</em></div>${spark(heights, colour)}</div></div>`;

/** The demonstration page (desktop and mobile), reproducing the client mockup. */
export function demoPageHtml({ role = 'OWNER' } = {}) {
  const menu = MENU.map(([k, l, c, cur]) => `<li class="${cur ? 'cur' : ''}"><span class="nxd-ico">${svg(k, 20, c)}</span><span>${esc(l)}</span></li>`).join('');
  const mods = MODULES.map(([k, t, s, c]) => `<div class="nxd-card nxd-mod"><span class="nxd-mod-ico" style="background:${c}">${svg(k, 22, '#FFFFFF')}</span><div><b>${esc(t)}</b><span>${esc(s)}</span></div><span class="nxd-chev">›</span></div>`).join('');
  const acts = ACTIVITY.map(([k, m, t, when, c]) => `<li><span class="nxd-mod-ico sm" style="background:${c}">${svg(k, 16, '#FFFFFF')}</span><div><b>${esc(m)}</b><span>${esc(t)}</span></div><em>${esc(when)}</em><i class="nxd-live"></i></li>`).join('');
  const pillar = (k, name, sub, cls) => `<div class="nxd-pillar ${cls}"><span class="nxd-p-ico"${cls === 'p-left' || cls === 'p-bottom' ? ' style="background:#18534C"' : ''}>${svg(k, 26, '#FFFFFF')}</span><div><b>${esc(name)}</b><span>${esc(sub)}</span></div></div>`;
  const ringDots = Array.from({ length: 12 }, (_, i) => { const a = (i * 30 * Math.PI) / 180; return `<i style="left:${(50 + 47 * Math.cos(a)).toFixed(2)}%;top:${(50 + 47 * Math.sin(a)).toFixed(2)}%"></i>`; }).join('');
  return `<section class="nx-home nxd-page" aria-label="Nordla Core (démonstration)">
  <div class="nxd-banner">Affichage de démonstration : valeurs d’exemple, non réelles.</div>
  <aside class="nxd-side"><div class="nxd-brand"><img class="nxd-logo-img" src="/assets/nordla-logo.png" alt="Nordla - Vos données en action"></div><ul>${menu}</ul>
    <button type="button" class="nxd-guard-btn" aria-disabled="true"><span class="nxd-ico">${svg('shield', 20, '#087A4B')}</span><span>Sécurité &amp; Guardian</span><i class="dot"></i></button></aside>
  <div class="nxd-main"><div class="nxd-mtop"><button type="button" class="nxd-burger" data-act="nx-menu" aria-label="Menu des modules">☰</button><img class="nxd-mtop-logo" src="/assets/nordla-logo.png" alt="Nordla"><span class="nxd-mtop-r"><span class="nxd-bell">${svg('bell', 18, '#374151')}<i></i></span><span class="nxd-avatar">JD</span></span></div>
    <div class="nxd-top"><button type="button" class="nxd-burger" data-act="nx-menu" aria-label="Menu des modules">☰</button><div class="nxd-search">${svg('search', 18, '#9CA3AF')}<span>Rechercher dans Nordla…</span></div>
      <div class="nxd-top-r"><span class="nxd-bell">${svg('bell', 20, '#374151')}<i></i></span><span class="nxd-avatar">JD</span></div></div>
    <header class="nxd-hero">
      <div class="nxd-hero-txt"><h1>Nordla Core</h1><p>Votre entreprise, augmentée par l’IA</p><span class="nxd-status"><i class="dot"></i> Système opérationnel</span> ${DEMO}</div>
      <div class="nxd-hero-art" aria-hidden="true"><img class="nxd-hero-img" src="/assets/nordla-hero.png" alt=""><span class="nxd-hero-claim">Des idées<br>des résultats.</span></div>
    </header>
    <div class="nxd-row1">
      <div class="nxd-col-l">${kpi('Tâches en cours', '12', '+3', true, '#D8B36F', [22, 28, 35, 42, 50, 62, 90])}${kpi('Actions validées', '28', '+12 %', true, '#6EADA2', [18, 24, 30, 40, 52, 68, 84])}${kpi('Temps moyen', '2 min', '−40 %', false, '#D9C29F', [28, 35, 40, 50, 60, 70, 80])}</div>
      <div class="nxd-ring">
        <div class="nxd-ring-dots">${ringDots}</div>
        <div class="nxd-ring-core"><span>N</span></div>
        ${pillar('agents', 'Agents IA', 'Orchestration', 'p-top')}
        ${pillar('data', 'Données', 'Sécurisées', 'p-left')}
        ${pillar('tools', 'Outils', 'Connectés', 'p-right')}
        ${pillar('rules', 'Règles', 'et validations', 'p-bottom')}
        <span class="nxd-tag nxd-tag-ring">DÉMO</span>
      </div>
      <div class="nxd-col-r">
        <div class="nxd-card nxd-spend"><div class="nxd-kpi-top"><span class="nxd-gold">Dépenses IA (ce mois)</span>${DEMO}</div><div class="nxd-kpi-row"><div><b>€ 24,50</b><em class="nxd-pill down">−18 %</em></div>${spark([30, 34, 40, 46, 52, 60, 70, 82, 95], '#D8B36F')}</div></div>
        <div class="nxd-card nxd-models"><div class="nxd-kpi-top"><span>Utilisation des modèles</span>${DEMO}</div><div class="nxd-models-body">${donut()}<div class="nxd-donut-c"><b>128K</b><span>tokens</span></div><ul>${MODELS.map(([n, p, c]) => `<li><i style="background:${c}"></i><span>${esc(n)}</span><b>${p} %</b></li>`).join('')}</ul></div></div>
      </div>
    </div>
    <div class="nxd-row2">
      <section class="nxd-modules"><div class="nxd-sec-h"><h2>Mes modules</h2>${DEMO}</div><div class="nxd-mod-grid">${mods}</div></section>
      <section class="nxd-card nxd-agents"><div class="nxd-sec-h"><h2>Activité des agents</h2><span class="nxd-link">Voir tout →</span>${DEMO}</div><ul>${acts}</ul></section>
    </div>
    <p class="nxd-role">Rôle : ${esc(role)}</p>
  </div>
</section>`;
}
