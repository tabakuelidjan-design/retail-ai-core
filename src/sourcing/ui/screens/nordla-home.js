// Nordla Core dashboard, laid out as the Core reference. Left: the main menu (navigation to modules). Centre: three indicators, the Nordla
// ring with its four elements, the activity of the human decisions. Right: AI spend, model use and recent activity. Every figure comes from a
// real source (the decisions journal, the module list, the session). When a source does not exist in the code, the panel says
// « Données non disponibles » instead of a chart. Nothing here invents a function, a figure, a period or a right.
import { esc } from '../dom.js';
import { demoLeft, demoRight, DEMO_BANNER } from './nordla-demo.js';

// One colour per module (menu dot), taken from the module colours of the reference.
export const MODULE_COLOURS = Object.freeze({
  sourcing: '#B92335', finance: '#46778D', analytics: '#7842B8', procurement: '#E87924',
  branding: '#C84FA4', marketing: '#F17821', creative: '#A65F35', growth: '#D1A44F',
});

const SAFE_HTTPS = /^https:\/\/[^\s"'<>]+$/;
const SHORT = { sourcing: 'Sourcing', analytics: 'Analyses', procurement: 'Stock / Achats' };
const APPROVED = ['APPROVED', 'APPROVED_ALTERNATIVE'];
export const NO_DATA = 'Données non disponibles';

/** The menu entries, in the server's order, each with its single action when the server confirms one. Sourcing comes last. Pure. */
export function homeCards(modules, { online = true } = {}) {
  const list = Array.isArray(modules) ? modules : [];
  const cards = [];
  for (const m of list) {
    if (!m || typeof m.key !== 'string' || m.key === 'core' || m.key === 'sourcing') continue;
    const card = { key: m.key, label: SHORT[m.key] ?? String(m.label ?? m.key), state: String(m.state ?? 'NON RACCORDÉ'), detail: String(m.detail ?? ''), colour: MODULE_COLOURS[m.key] ?? '#44506a', action: null };
    if (online) card.action = actionOf(m);
    cards.push(card);
  }
  cards.push({ key: 'sourcing', label: 'Sourcing', state: 'DISPONIBLE', detail: 'Fournisseurs, photos, analyses d’achat ; fonctionne hors ligne.', colour: MODULE_COLOURS.sourcing, action: { type: 'local', to: 'sourcing', label: 'Ouvrir Sourcing' } });
  return cards;
}

function actionOf(m) {
  if (m.key === 'finance' && m.dashboard === true) return { type: 'nx', act: 'nx-open-finance', label: 'Ouvrir Finance' };
  if (m.key === 'analytics' && m.dashboard === true) return { type: 'nx', act: 'nx-open-analytics', label: 'Ouvrir Analyses' };
  if (m.key === 'growth' && m.growth_sso === true && typeof m.growth_url === 'string' && SAFE_HTTPS.test(m.growth_url)) return { type: 'nx', act: 'nx-open-growth', to: 'dropoff', href: `${m.growth_url}/#/dropoff`, label: 'Ouvrir Développement des ventes' };
  if (m.key === 'creative' && m.creator_screen === true) return { type: 'link', href: '/creator', label: 'Ouvrir le Créateur' };
  if (m.key === 'marketing' && m.video_screen === true) return { type: 'link', href: '/videos', label: 'Ajouter une vidéo' };
  return null;
}

function navHtml(c) {
  const a = c.action;
  const dot = `<span class="nx-h-tile" style="background:${esc(c.colour)}" aria-hidden="true">${esc(c.label.charAt(0))}</span>`;
  if (a?.type === 'local') return `<button type="button" class="nx-h-nav" data-act="sl-nav" data-key="home">${dot}<span>${esc(c.label)}</span><small>${esc(c.state)}</small></button>`;
  if (a?.type === 'nx' && a.href) return `<a class="nx-h-nav" href="${esc(a.href)}" data-act="${esc(a.act)}" data-to="${esc(a.to)}" target="_blank" rel="noopener">${dot}<span>${esc(c.label)}</span><small>${esc(c.state)}</small></a>`;
  if (a?.type === 'nx') return `<button type="button" class="nx-h-nav" data-act="${esc(a.act)}">${dot}<span>${esc(c.label)}</span><small>${esc(c.state)}</small></button>`;
  if (a?.type === 'link') return `<a class="nx-h-nav" href="${esc(a.href)}">${dot}<span>${esc(c.label)}</span><small>${esc(c.state)}</small></a>`;
  return `<span class="nx-h-nav nx-h-nav-off">${dot}<span>${esc(c.label)}</span><small>${esc(c.state)}</small></span>`;
}

/** The three real indicators, computed from the decisions journal. Anything that is not a list means Core could not answer. */
export function coreSummary(decisions) {
  if (!Array.isArray(decisions)) return { available: false, awaiting: null, approved: null, recent: [] };
  const awaiting = decisions.filter((d) => !d.human_decision && d.recommendation).length;
  const approved = decisions.filter((d) => d.human_decision && APPROVED.includes(d.human_decision.decision)).length;
  const recent = [...decisions].sort((a, b) => (String(a.created_at) < String(b.created_at) ? 1 : -1)).slice(0, 5);
  return { available: true, awaiting, approved, recent };
}

const DECIDED = { APPROVED: 'Validée', APPROVED_ALTERNATIVE: 'Validée (alternative)', REJECTED: 'Refusée', DEFERRED: 'Reportée' };
const dateFr = (iso) => { const d = new Date(iso); return Number.isNaN(d.getTime()) ? '' : d.toLocaleString('fr-FR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }); };

function kpi(title, value, source) {
  return `<div class="nx-h-kpi"><span class="nx-h-kpi-t">${esc(title)}</span><b class="nx-h-kpi-v${value === null ? ' na' : ''}">${value === null ? esc(NO_DATA) : esc(String(value))}</b><span class="nx-h-kpi-s">${esc(source)}</span></div>`;
}



/** Four pillars of Core: name, sub-line and an icon. They describe the parts of Core, not the live state of any connection. */
const PILLARS = [
  { key: 'top', name: 'Agents IA', sub: 'Orchestration', icon: '<circle cx="9" cy="8" r="3"/><path d="M3 19c0-3 3-5 6-5s6 2 6 5"/><circle cx="17" cy="9" r="2.5"/>' },
  { key: 'left', name: 'Données', sub: 'Sécurisées', icon: '<ellipse cx="12" cy="6" rx="7" ry="3"/><path d="M5 6v12c0 1.7 3.1 3 7 3s7-1.3 7-3V6"/><path d="M5 12c0 1.7 3.1 3 7 3s7-1.3 7-3"/>' },
  { key: 'right', name: 'Outils', sub: 'Connectés', icon: '<path d="M14.7 6.3a4 4 0 0 0-5.4 5.4L3 18l3 3 6.3-6.3a4 4 0 0 0 5.4-5.4l-2.5 2.5-2.5-2.5z"/>' },
  { key: 'bottom', name: 'Règles', sub: 'et validations', icon: '<path d="M12 3l7 3v5c0 5-3.5 8-7 10-3.5-2-7-5-7-10V6z"/><path d="M9 12l2 2 4-4"/>' },
];

const icon = (paths, size = 24) => `<svg class="nx-h-ico" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths}</svg>`;

/** Decorative mountain banner (not data): soft layered hills in the client accents. */
const MOUNTAIN = `<svg class="nx-h-mountain" viewBox="0 0 600 160" preserveAspectRatio="xMaxYMid slice" aria-hidden="true"><path d="M0 140 L120 70 L200 110 L300 40 L420 100 L520 60 L600 110 L600 160 L0 160 Z" fill="#DDE1E7"/><path d="M0 150 L140 100 L260 130 L380 80 L500 120 L600 95 L600 160 L0 160 Z" fill="#F1F3F6"/><path d="M300 40 L330 70 M120 70 L150 100" stroke="#A87932" stroke-width="1" fill="none"/></svg>`;

/** The Core dashboard, as the client mockup. Real data only: indicators come from the decisions journal and draw a bar only when it exists;
 *  missing measures are said once, quietly, instead of several empty frames. `decisions` is null while loading, 'UNAVAILABLE' when Core cannot answer. */
export function nordlaHomeHtml({ modules, decisions = null, online = true, error = '', connections = false, role = null, demo = false } = {}) {
  const loading = online && modules === null && !error;
  const list = Array.isArray(modules) ? modules : [];
  const cards = homeCards(list, { online });
  const sum = coreSummary(decisions);
  const status = online ? 'Connecté au serveur' : 'Hors connexion';
  const note = !online ? '<p class="nx-h-note warn">Hors connexion : seul Sourcing fonctionne. Les autres fonctions reprendront avec la connexion au serveur.</p>' : loading ? '<p class="nx-h-note">Chargement…</p>' : '';
  const err = error ? `<p class="nx-h-note warn">${esc(error)}</p>` : '';
  const roleChip = role ? `<span class="nx-h-chip">Rôle : ${esc(role)}</span>` : '';
  const dots = Array.from({ length: 12 }, (_, i) => { const a = (i * 30 * Math.PI) / 180; return `<circle cx="${(320 + 190 * Math.cos(a)).toFixed(1)}" cy="${(230 + 190 * Math.sin(a)).toFixed(1)}" r="3.2" fill="#A87932"/>`; }).join('');
  const card = (p, cx, cy) => `<g class="nx-h-svg-node">
      <rect x="${cx - 100}" y="${cy - 40}" width="200" height="80" rx="16" fill="#FFFFFF" stroke="#E5E7EB"/>
      <rect x="${cx - 88}" y="${cy - 22}" width="44" height="44" rx="12" fill="#A87932"/>
      <g transform="translate(${cx - 77} ${cy - 11})" fill="none" stroke="#FFFFFF" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${p.icon}</g>
      <text x="${cx - 32}" y="${cy - 4}" font-size="17" font-weight="700" fill="#111827">${esc(p.name)}</text>
      <text x="${cx - 32}" y="${cy + 16}" font-size="13" fill="#566170">${esc(p.sub)}</text>
    </g>`;
  const svgRing = `<svg class="nx-h-svg" viewBox="0 0 640 460" role="img" aria-label="Nordla et ses quatre piliers">
      ${dots}
      <circle cx="320" cy="230" r="150" fill="none" stroke="#A87932" stroke-width="1.2" stroke-dasharray="3 5"/>
      <circle cx="320" cy="230" r="108" fill="#FFFFFF" stroke="#A87932" stroke-width="2.5"/>
      <text x="320" y="256" text-anchor="middle" font-family="Georgia, serif" font-size="96" fill="#A87932">N</text>
      <line x1="320" y1="130" x2="320" y2="90" stroke="#A87932" stroke-width="2"/>
      <line x1="212" y1="230" x2="120" y2="230" stroke="#A87932" stroke-width="2"/>
      <line x1="428" y1="230" x2="520" y2="230" stroke="#A87932" stroke-width="2"/>
      <line x1="320" y1="330" x2="320" y2="370" stroke="#A87932" stroke-width="2"/>
      ${card(PILLARS[0], 320, 50)}
      ${card(PILLARS[1], 120, 230)}
      ${card(PILLARS[2], 520, 230)}
      ${card(PILLARS[3], 320, 410)}
    </svg>`;
  // Mobile ring: the whole ring in a 3x3 grid (Nordla in the centre, the four pillars around it, gold connectors, dotted outer ring).
  const pillarM = (p, cls) => `<div class="nx-h-rm ${cls}"><span class="nx-h-pillar-ico">${icon(p.icon, 20)}</span><b>${esc(p.name)}</b><span>${esc(p.sub)}</span></div>`;
  const ringM = `<div class="nx-h-ring-m" role="img" aria-label="Nordla et ses quatre piliers">
      ${pillarM(PILLARS[0], 'nx-h-rm-top')}
      ${pillarM(PILLARS[1], 'nx-h-rm-left')}
      <div class="nx-h-rm-core"><span>N</span></div>
      ${pillarM(PILLARS[2], 'nx-h-rm-right')}
      ${pillarM(PILLARS[3], 'nx-h-rm-bottom')}
    </div>`;
  const links = connections ? '<p class="nx-h-ring-link"><a href="/settings/connections">Voir les connexions</a></p>' : '';
  // Indicators: real counts from the journal, with a bar proportional to the decisions when the journal exists. Otherwise one quiet line.
  const total = sum.available ? (decisions?.length ?? 0) : 0;
  const bar = (n, colour) => (total > 0 ? `<span class="nx-h-bar-track"><span class="nx-h-bar-fill" style="width:${Math.round((n / total) * 100)}%;background:${colour}"></span></span>` : '');
  const leftCol = sum.available
    ? `<div class="nx-h-panel nx-h-kpi-card"><span class="nx-h-kpi-t">Tâches en cours</span><b class="nx-h-kpi-v">${esc(String(sum.awaiting))}</b>${bar(sum.awaiting, '#D8B36F')}<small>Décisions d’achat en attente de votre décision</small></div>
       <div class="nx-h-panel nx-h-kpi-card"><span class="nx-h-kpi-t">Actions validées</span><b class="nx-h-kpi-v">${esc(String(sum.approved))}</b>${bar(sum.approved, '#6EADA2')}<small>Décisions validées dans le journal</small></div>`
    : `<div class="nx-h-panel nx-h-kpi-card nx-h-quiet"><span class="nx-h-kpi-t">Tâches, actions et temps moyen</span><small>Données non disponibles : le journal des décisions de Core ne répond pas.</small></div>`;
  const act = sum.available && sum.recent.length
    ? sum.recent.map((d) => `<li><div><b>${esc(d.subject?.title ?? 'Décision d’achat')}</b><span>${esc(dateFr(d.created_at))}</span></div><em class="nx-h-state">${esc(d.human_decision ? (DECIDED[d.human_decision.decision] ?? d.human_decision.decision) : 'En attente de décision')}</em></li>`).join('')
    : `<li class="nx-h-empty">${sum.available ? 'Aucune décision pour le moment.' : 'Journal des décisions indisponible.'}</li>`;
  const searchBar = `<div class="nx-h-search" aria-hidden="true"><span class="nx-h-search-ico">${icon('<circle cx="11" cy="11" r="6"/><path d="M20 20l-4-4"/>', 16)}</span><span class="nx-h-search-txt">Rechercher dans Nordla…</span></div>`;
  return `<section class="nx-home${demo ? ' nx-home-demo' : ''}" aria-label="Nordla Core">
    <header class="nx-h-top">
      <button type="button" class="nx-h-burger" data-act="nx-menu" aria-label="Menu des modules">☰</button>
      <div class="nx-h-brand"><span class="nx-h-logo">N</span><b>Nordla</b></div>
      <span class="nx-h-status ${online ? 'ok' : 'off'}">${esc(status)}</span>
    </header>
    <aside class="nx-home-side" aria-label="Menu principal">
      <div class="nx-h-brand nx-h-brand-side"><span class="nx-h-logo">N</span><b>Nordla</b></div>
      <ul>
        <li class="nx-h-cur"><span class="nx-h-tile nx-h-tile-core">${icon('<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>', 16)}</span><span>Tableau de bord</span></li>
        <li><button type="button" class="nx-h-nav" data-act="nx-open-panel"><span class="nx-h-tile nx-h-tile-ask">${icon('<path d="M4 5h16v11H9l-5 4z"/>', 16)}</span><span>Parle à Nordla</span></button></li>
        ${cards.map((c) => `<li>${navHtml(c)}</li>`).join('')}
      </ul>
    </aside>
    <div class="nx-h-main">
      <div class="nx-h-bar">
        ${searchBar}
        <div class="nx-h-bar-r">
          <button type="button" class="nx-h-iconbtn" disabled aria-label="Notifications (non disponible)">${icon('<path d="M6 16V11a6 6 0 0 1 12 0v5l2 2H4z"/><path d="M10 20a2 2 0 0 0 4 0"/>', 18)}</button>
          <span class="nx-h-avatar" aria-label="Profil">${icon('<circle cx="12" cy="8" r="4"/><path d="M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6"/>', 18)}</span>
        </div>
      </div>
      <header class="nx-h-hero">
        ${MOUNTAIN}
        <div class="nx-h-hero-txt">
          <h1>Nordla Core</h1>
          <p>Votre entreprise, augmentée par l’IA</p>
          <span class="nx-h-status ${online ? 'ok' : 'off'}">${esc(status)}</span> ${roleChip}
        </div>
      </header>
      ${note}${err}${demo ? DEMO_BANNER : ''}
      <div class="nx-h-cols">
        <div class="nx-h-col nx-h-col-l">${demo ? demoLeft() : ''}<div class="nx-h-real">${leftCol}</div></div>
        <section class="nx-h-stage" aria-label="Nordla">${svgRing}${ringM}${links}</section>
        <div class="nx-h-col nx-h-col-r">${demo ? demoRight() : ''}<div class="nx-h-real">
          <div class="nx-h-panel nx-h-quiet"><span class="nx-h-kpi-t">Dépenses IA et modèles</span><small>Non suivis dans Core : aucune source de coût ou d’usage.</small></div>
          <section class="nx-h-panel nx-h-activity"><h2>Activité récente</h2><ul class="nx-h-acts">${act}</ul><button type="button" class="nx-h-btn" data-act="nx-open-panel">Ouvrir les décisions et les fonctions Core</button></section>
        </div></div>
      </div>
    </div>
  </section>`;
}

/** The return link shown on every module screen: one way back to the Core home. */
export function nordlaBackBar() {
  return '<div class="nx-back"><button type="button" class="btn sec" data-act="sl-nordla">← Accueil Nordla</button></div>';
}
