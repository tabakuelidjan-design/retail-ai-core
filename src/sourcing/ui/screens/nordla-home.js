// Nordla Core home, laid out as the Core reference: left menu (navigation only), title and status, « Mes modules » grid of the
// modules that are built (state and detail are the server's own words), and « Ce que Core offre » with the functions that exist in code.
// Nothing here invents a function, a figure or a right. Offline, only Sourcing is actionable and the screen says so.
import { esc } from '../dom.js';

// One colour per module: the menu dot, the card accent and its icon change from module to module.
export const MODULE_COLOURS = Object.freeze({
  sourcing: '#c0392b', finance: '#2f5f8a', analytics: '#7c4dcc', procurement: '#e8762b',
  branding: '#c24fa0', marketing: '#d9742b', creative: '#a0522d', growth: '#c9a15a',
});

const SAFE_HTTPS = /^https:\/\/[^\s"'<>]+$/;
const SHORT = { sourcing: 'Sourcing', procurement: 'Stock / Achats' };

/** The module entries, in the server's order, each with its single action when the server confirms one. Pure: no DOM, no network. */
export function homeCards(modules, { online = true } = {}) {
  const list = Array.isArray(modules) ? modules : [];
  const cards = [{ key: 'sourcing', label: 'Sourcing', state: 'DISPONIBLE', detail: 'Fournisseurs, photos, analyses d’achat ; fonctionne hors ligne.', colour: MODULE_COLOURS.sourcing, action: { type: 'local', to: 'sourcing', label: 'Ouvrir Sourcing' } }];
  for (const m of list) {
    if (!m || typeof m.key !== 'string' || m.key === 'core' || m.key === 'sourcing') continue; // Core is this home; Sourcing is added above
    const colour = MODULE_COLOURS[m.key] ?? '#44506a';
    const card = { key: m.key, label: SHORT[m.key] ?? String(m.label ?? m.key), state: String(m.state ?? 'NON RACCORDÉ'), detail: String(m.detail ?? ''), colour, action: null };
    if (online) card.action = actionOf(m);
    cards.push(card);
  }
  return cards;
}

function actionOf(m) {
  if (m.key === 'finance' && m.dashboard === true) return { type: 'nx', act: 'nx-open-finance', label: 'Ouvrir' };
  if (m.key === 'analytics' && m.dashboard === true) return { type: 'nx', act: 'nx-open-analytics', label: 'Ouvrir' };
  if (m.key === 'growth' && m.growth_sso === true && typeof m.growth_url === 'string' && SAFE_HTTPS.test(m.growth_url)) return { type: 'nx', act: 'nx-open-growth', to: 'dropoff', href: `${m.growth_url}/#/dropoff`, label: 'Ouvrir' };
  if (m.key === 'creative' && m.creator_screen === true) return { type: 'link', href: '/creator', label: 'Ouvrir le Créateur' };
  if (m.key === 'marketing' && m.video_screen === true) return { type: 'link', href: '/videos', label: 'Ajouter une vidéo' };
  return null; // Achats, Brand, and any module without a confirmed screen: its state only
}

function navHtml(c) {
  const a = c.action;
  const dot = `<span class="nx-home-dot" style="background:${esc(c.colour)}" aria-hidden="true"></span>`;
  if (a?.type === 'local') return `<button type="button" class="nx-home-nav" data-act="sl-nav" data-key="home">${dot}${esc(c.label)}</button>`;
  if (a?.type === 'nx' && a.href) return `<a class="nx-home-nav" href="${esc(a.href)}" data-act="${esc(a.act)}" data-to="${esc(a.to)}" target="_blank" rel="noopener">${dot}${esc(c.label)}</a>`;
  if (a?.type === 'nx') return `<button type="button" class="nx-home-nav" data-act="${esc(a.act)}">${dot}${esc(c.label)}</button>`;
  if (a?.type === 'link') return `<a class="nx-home-nav" href="${esc(a.href)}">${dot}${esc(c.label)}</a>`;
  return `<a class="nx-home-nav" href="#nx-m-${esc(c.key)}">${dot}${esc(c.label)}</a>`;
}

// Badge tone per server state (the state text itself is always the server's).
const STATE_TONE = { DISPONIBLE: 'ok', 'LECTURE SEULE': 'info', LIMITÉ: 'warn', 'À APPROUVER': 'warn', 'À VÉRIFIER': 'warn', BLOQUÉ: 'bad', 'NON RACCORDÉ': 'off', 'NON CONFIGURÉ': 'off', 'NON ACTIVÉ': 'off', 'ACCÈS RÉSERVÉ': 'off' };
const tone = (state) => 'st-' + (STATE_TONE[state] ?? 'off');

/** What Core offers, each with the module-state it depends on when there is one. Text is taken from the functions in code. */
function offers(byKey) {
  const st = (k) => byKey.get(k)?.state ?? null;
  return [
    { title: 'Parle à Nordla', text: 'Posez une question sur vos données. Les réponses citent leurs sources. Lecture seule.', state: st('finance') ?? st('analytics'), label: 'Poser une question' },
    { title: 'Décisions d’achat', text: 'Sujets d’achat : recommandation, options examinées, votre décision, suivi du résultat.', state: null, label: 'Voir les décisions' },
    { title: 'Marque', text: 'Vérifier un texte contre vos règles de marque. Une règle compte officiellement seulement après votre approbation.', state: st('branding'), label: 'Vérifier un texte' },
    { title: 'Campagnes', text: 'Préparer une proposition de campagne, avec votre décision. Rien n’est diffusé depuis Nordla.', state: st('marketing'), label: 'Préparer une proposition' },
    { title: 'Création', text: 'Composer un visuel local à partir de votre photo, avec votre décision. Aucune génération n’est simulée.', state: st('creative'), label: 'Composer un visuel' },
  ];
}

function offerHtml(o, online) {
  const badge = o.state ? `<span class="nx-home-badge ${tone(o.state)}">${esc(o.state)}</span>` : '';
  return `<li class="nx-home-offer-row"><div><b>${esc(o.title)}</b> ${badge}<p>${esc(o.text)}</p></div><button type="button" class="nx-home-btn" data-act="nx-open-panel"${online ? '' : ' disabled'}>${esc(o.label)}</button></li>`;
}

function cardHtml(c) {
  const a = c.action;
  const act = !a ? '' : a.type === 'local' ? `<button type="button" class="nx-home-btn" data-act="sl-nav" data-key="home">${esc(a.label)}</button>`
    : a.type === 'nx' && a.href ? `<a class="nx-home-btn" href="${esc(a.href)}" data-act="${esc(a.act)}" data-to="${esc(a.to)}" target="_blank" rel="noopener">${esc(a.label)}</a>`
    : a.type === 'nx' ? `<button type="button" class="nx-home-btn" data-act="${esc(a.act)}">${esc(a.label)}</button>`
    : `<a class="nx-home-btn" href="${esc(a.href)}">${esc(a.label)}</a>`;
  return `<article class="nx-home-card" id="nx-m-${esc(c.key)}" data-module="${esc(c.key)}" style="--mc:${esc(c.colour)}">
    <div class="nx-home-card-head"><span class="nx-home-icon" aria-hidden="true">${esc(c.label.charAt(0))}</span><div><h3>${esc(c.label)}</h3><span class="nx-home-badge ${tone(c.state)}">${esc(c.state)}</span></div></div>
    ${c.detail ? `<p class="nx-home-detail">${esc(c.detail)}</p>` : ''}
    ${act ? `<div class="nx-home-card-foot">${act}</div>` : ''}
  </article>`;
}

/** The Core home. `modules` is null while loading. */
export function nordlaHomeHtml({ modules, online = true, error = '', connections = false } = {}) {
  const loading = online && modules === null && !error; // a failed load shows its error, never an endless "Chargement"
  const list = Array.isArray(modules) ? modules : [];
  const byKey = new Map(list.filter((m) => m && typeof m.key === 'string').map((m) => [m.key, m]));
  const cards = homeCards(list, { online });
  const note = !online
    ? '<p class="nx-home-note warn">Hors connexion : seul Sourcing fonctionne. Les autres fonctions reprendront avec la connexion au serveur.</p>'
    : loading ? '<p class="nx-home-note muted">Chargement des modules…</p>' : '';
  const err = error ? `<p class="nx-home-note warn">${esc(error)}</p>` : '';
  const status = `<span class="nx-home-status ${online ? 'ok' : 'off'}">${online ? 'Connecté au serveur' : 'Hors connexion'}</span>`;
  const rows = offers(byKey).map((o) => offerHtml(o, online));
  if (connections) rows.push('<li class="nx-home-offer-row"><div><b>Connexions</b><p>Services externes (boutique, réseaux, banque). Lecture seule : Nordla ne publie, ne modifie et ne paie rien depuis ces connexions.</p></div><a class="nx-home-btn" href="/settings/connections">Ouvrir</a></li>');
  return `<section class="nx-home" aria-label="Nordla Core">
    <header class="nx-home-top"><button type="button" class="nx-home-burger" data-act="nx-menu" aria-label="Menu des modules">☰</button><b>Nordla Core</b>${status}</header>
    <aside class="nx-home-side" aria-label="Menu Nordla"><div class="nx-home-brand"><b>Nordla</b></div><ul><li class="nx-home-current">Tableau de bord</li>${cards.map((c) => `<li>${navHtml(c)}</li>`).join('')}</ul></aside>
    <div class="nx-home-main">
      <header class="nx-home-head"><div><h1>Nordla Core</h1><p>Votre entreprise, un accueil commun pour chaque module.</p></div>${status}</header>
      ${note}${err}
      <div class="nx-home-cols">
        <section class="nx-home-modules"><h2 class="nx-home-title">Mes modules</h2><div class="nx-home-grid">${cards.map(cardHtml).join('')}</div></section>
        <section class="nx-home-offer-col"><h2 class="nx-home-title">Ce que Core offre</h2><ul class="nx-home-offers">${rows.join('')}</ul></section>
      </div>
    </div>
  </section>`;
}

/** The return link shown on every module screen: one way back to the Core home. */
export function nordlaBackBar() {
  return '<div class="nx-back"><button type="button" class="btn sec" data-act="sl-nordla">← Accueil Nordla</button></div>';
}
