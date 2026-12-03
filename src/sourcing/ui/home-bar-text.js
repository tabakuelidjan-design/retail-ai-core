// Words of the Core home top bar (search, news bell, account menu) in the three languages of Nordla. French is the default and the fallback:
// a language is applied only when the signed-in person saved one (GET /api/preferences/effective), exactly like the Paramètres hub.
export const BAR_LANGS = Object.freeze(['fr', 'nl', 'en']);

const T = Object.freeze({
  generic_title: { fr: 'Tableau de bord', nl: 'Dashboard', en: 'Dashboard' },
  search_label: { fr: 'Rechercher dans Nordla', nl: 'Zoeken in Nordla', en: 'Search Nordla' },
  search_placeholder: { fr: 'Rechercher dans Nordla…', nl: 'Zoeken in Nordla…', en: 'Search Nordla…' },
  search_open: { fr: 'Ouvrir la recherche', nl: 'Zoeken openen', en: 'Open search' },
  search_none: { fr: 'Aucun résultat pour', nl: 'Geen resultaat voor', en: 'No result for' },
  search_hint: { fr: 'Tapez au moins deux lettres.', nl: 'Typ minstens twee letters.', en: 'Type at least two letters.' },
  group_pages: { fr: 'Pages et modules', nl: 'Pagina’s en modules', en: 'Pages and modules' },
  group_decisions: { fr: 'Décisions', nl: 'Beslissingen', en: 'Decisions' },
  group_connections: { fr: 'Connexions', nl: 'Koppelingen', en: 'Connections' },
  group_cases: { fr: 'Dossiers Sourcing', nl: 'Sourcing-dossiers', en: 'Sourcing files' },
  decision_pending: { fr: 'En attente de décision', nl: 'Wacht op beslissing', en: 'Awaiting decision' },
  decision_done: { fr: 'Décision enregistrée', nl: 'Beslissing geregistreerd', en: 'Decision recorded' },
  bell: { fr: 'Nouveautés', nl: 'Nieuws', en: 'What’s new' },
  bell_unread: { fr: 'non lues', nl: 'ongelezen', en: 'unread' },
  bell_loading: { fr: 'Chargement…', nl: 'Laden…', en: 'Loading…' },
  bell_empty: { fr: 'Aucune nouveauté pour le moment.', nl: 'Voorlopig geen nieuws.', en: 'Nothing new for now.' },
  bell_empty_sub: { fr: 'Les alertes de vos modules apparaîtront ici.', nl: 'Meldingen van uw modules verschijnen hier.', en: 'Alerts from your modules will appear here.' },
  bell_unavailable: { fr: 'Les nouveautés ne sont pas disponibles pour cet espace.', nl: 'Nieuws is niet beschikbaar voor deze ruimte.', en: 'News is not available for this workspace.' },
  bell_error: { fr: 'Les nouveautés ne répondent pas pour le moment.', nl: 'Het nieuws reageert momenteel niet.', en: 'News is not responding right now.' },
  bell_retry: { fr: 'Réessayer', nl: 'Opnieuw proberen', en: 'Try again' },
  bell_read_all: { fr: 'Tout marquer comme lu', nl: 'Alles als gelezen markeren', en: 'Mark all as read' },
  bell_open: { fr: 'Ouvrir', nl: 'Openen', en: 'Open' },
  account: { fr: 'Compte', nl: 'Account', en: 'Account' },
  account_menu: { fr: 'Menu du compte', nl: 'Accountmenu', en: 'Account menu' },
  account_local: { fr: 'Mode local', nl: 'Lokale modus', en: 'Local mode' },
  account_settings: { fr: 'Paramètres', nl: 'Instellingen', en: 'Settings' },
  account_security: { fr: 'Sécurité du compte', nl: 'Accountbeveiliging', en: 'Account security' },
  account_logout: { fr: 'Se déconnecter', nl: 'Afmelden', en: 'Sign out' },
  account_logout_failed: { fr: 'La déconnexion a échoué. Réessayez.', nl: 'Afmelden is mislukt. Probeer opnieuw.', en: 'Sign-out failed. Try again.' },
  role_OWNER: { fr: 'Propriétaire', nl: 'Eigenaar', en: 'Owner' },
  role_ADMIN: { fr: 'Administrateur', nl: 'Beheerder', en: 'Administrator' },
  role_ACCOUNTANT: { fr: 'Comptable', nl: 'Boekhouder', en: 'Accountant' },
  role_MEMBER: { fr: 'Membre', nl: 'Lid', en: 'Member' },
  role_VIEWER: { fr: 'Lecture seule', nl: 'Alleen lezen', en: 'Read-only' },
});

/** The bar's words as [fr, nl, en] rows: registered into the Core dictionary (screens/i18n-index.js) so the central translation knows every French text of the bar. */
export const BAR_ROWS = Object.freeze(Object.values(T).map((r) => [r.fr, r.nl, r.en]));

/** The word `key` in `lang` (French when the language or the key is unknown). */
export function barText(key, lang = 'fr') {
  const row = T[key];
  if (!row) return '';
  return row[BAR_LANGS.includes(lang) ? lang : 'fr'] ?? row.fr;
}

/** The role of the signed-in person in words; an unknown role is shown as given, never invented. */
export function roleLabel(role, lang = 'fr') {
  if (!role) return '';
  const k = `role_${String(role).toUpperCase()}`;
  return T[k] ? barText(k, lang) : String(role);
}
