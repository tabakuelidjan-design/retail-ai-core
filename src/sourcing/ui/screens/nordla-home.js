// Nordla Core dashboard, laid out as the Core reference. Left: the main menu (navigation to modules). Centre: three indicators, the Nordla
// ring with its four elements, the activity of the human decisions. Right: AI spend, model use and recent activity. Every figure comes from a
// real source (the decisions journal, the module list, the session). When a source does not exist in the code, the panel says
// « Données non disponibles » instead of a chart. Nothing here invents a function, a figure, a period or a right.
import { esc } from '../dom.js';

// One colour per module (menu dot), taken from the module colours of the reference.
export const MODULE_COLOURS = Object.freeze({
  sourcing: '#c0392b', finance: '#2f5f8a', analytics: '#7c4dcc', procurement: '#e8762b',
  branding: '#c24fa0', marketing: '#d9742b', creative: '#a0522d', growth: '#c9a15a',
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
  const dot = `<span class="nx-h-dot" style="background:${esc(c.colour)}" aria-hidden="true"></span>`;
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

/** The Core dashboard. `modules` and `decisions` are null while loading; `decisions` is 'UNAVAILABLE' when Core cannot answer. */
export function nordlaHomeHtml({ modules, decisions = null, online = true, error = '', connections = false, role = null } = {}) {
  const loading = online && modules === null && !error;
  const list = Array.isArray(modules) ? modules : [];
  const byKey = new Map(list.filter((m) => m && typeof m.key === 'string').map((m) => [m.key, m]));
  const cards = homeCards(list, { online });
  const sum = coreSummary(decisions);
  const status = online ? 'Connecté au serveur' : 'Hors connexion';
  const note = !online ? '<p class="nx-h-note warn">Hors connexion : seul Sourcing fonctionne. Les autres fonctions reprendront avec la connexion au serveur.</p>' : loading ? '<p class="nx-h-note">Chargement…</p>' : '';
  const err = error ? `<p class="nx-h-note warn">${esc(error)}</p>` : '';
  const brandState = byKey.get('branding')?.state ?? 'non disponible';
  const roleChip = role ? `<span class="nx-h-chip">Rôle : ${esc(role)}</span>` : '';
  const ring = `<div class="nx-h-ring" aria-label="Nordla">
      <div class="nx-h-el nx-h-el-top"><b>Agents IA</b><span>Orchestration</span><em>Non raccordé</em></div>
      <div class="nx-h-el nx-h-el-left"><b>Données</b><span>Sécurisées</span><em>${sum.available ? 'Journal des décisions disponible' : 'Journal indisponible'}</em></div>
      <div class="nx-h-core"><span>N</span></div>
      <div class="nx-h-el nx-h-el-right"><b>Outils</b><span>Connectés</span>${connections ? '<a href="/settings/connections">Voir les connexions</a>' : '<em>Non raccordés</em>'}</div>
      <div class="nx-h-el nx-h-el-bottom"><b>Règles</b><span>et validations</span><em>Marque : ${esc(brandState)}</em></div>
    </div>`;
  const kpis = [
    kpi('Tâches en cours', sum.available ? sum.awaiting : null, 'Décisions d’achat en attente de votre décision (état actuel)'),
    kpi('Actions validées', sum.available ? sum.approved : null, 'Décisions validées dans le journal (toutes périodes)'),
    kpi('Temps moyen', null, 'Aucune mesure de délai dans Core'),
  ].join('');
  const act = sum.available && sum.recent.length
    ? sum.recent.map((d) => `<li><div><b>${esc(d.subject?.title ?? 'Décision d’achat')}</b><span>${esc(dateFr(d.created_at))}</span></div><em class="nx-h-state">${esc(d.human_decision ? (DECIDED[d.human_decision.decision] ?? d.human_decision.decision) : 'En attente de décision')}</em></li>`).join('')
    : `<li class="nx-h-empty">${sum.available ? 'Aucune décision pour le moment.' : esc(NO_DATA)}</li>`;
  return `<section class="nx-home" aria-label="Nordla Core">
    <header class="nx-h-top">
      <button type="button" class="nx-h-burger" data-act="nx-menu" aria-label="Menu des modules">☰</button>
      <div class="nx-h-brand"><span class="nx-h-logo">N</span><b>Nordla</b></div>
      <span class="nx-h-status ${online ? 'ok' : 'off'}">${esc(status)}</span>
    </header>
    <aside class="nx-home-side" aria-label="Menu principal">
      <div class="nx-h-brand nx-h-brand-side"><span class="nx-h-logo">N</span><b>Nordla</b></div>
      <ul>
        <li><button type="button" class="nx-h-nav" data-act="nx-open-panel"><span class="nx-h-dot nx-h-dot-ask" aria-hidden="true"></span><span>Parle à Nordla</span></button></li>
        ${cards.map((c) => `<li>${navHtml(c)}</li>`).join('')}
      </ul>
    </aside>
    <div class="nx-h-main">
      <header class="nx-h-head"><div><h1>Nordla Core</h1><p>Votre entreprise, un accueil commun pour chaque module.</p></div>
        <div class="nx-h-head-r"><span class="nx-h-status ${online ? 'ok' : 'off'}">${esc(status)}</span>${roleChip}</div></header>
      ${note}${err}
      <div class="nx-h-grid">
        <section class="nx-h-panel nx-h-kpis">${kpis}</section>
        <section class="nx-h-panel nx-h-ring-panel"><h2>Nordla</h2>${ring}</section>
        <section class="nx-h-panel nx-h-spend"><h2>Dépenses IA (ce mois)</h2><p class="nx-h-na">${esc(NO_DATA)}</p><p class="nx-h-kpi-s">Aucun suivi de coût IA dans Core.</p></section>
        <section class="nx-h-panel nx-h-models"><h2>Utilisation des modèles</h2><p class="nx-h-na">${esc(NO_DATA)}</p><p class="nx-h-kpi-s">Aucun suivi d’usage des modèles dans Core.</p></section>
        <section class="nx-h-panel nx-h-activity"><h2>Activité récente</h2><ul class="nx-h-acts">${act}</ul><button type="button" class="nx-h-btn" data-act="nx-open-panel">Ouvrir les décisions et les fonctions Core</button></section>
      </div>
    </div>
  </section>`;
}

/** The return link shown on every module screen: one way back to the Core home. */
export function nordlaBackBar() {
  return '<div class="nx-back"><button type="button" class="btn sec" data-act="sl-nordla">← Accueil Nordla</button></div>';
}
