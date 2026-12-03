// Core interface translation (FR -> NL / EN) for the Nordla Core: dashboard, main menu, Parle à Nordla chrome.
// French stays the source text of every screen (the screens and their tests are unchanged); when the person's language is NL or EN this
// layer translates the rendered text by EXACT match of the French sentence, never by guessing. A text with no entry stays French (said in the
// report, never invented). The language is the one chosen in the Core (core-language.js: `nordla_lang`, Préférences): no second preference.
// Words that exist in the Paramètres hub (hub-i18n.js: Paramètres, Connexions, Finance, Analyses...) use the same wording as there.
import { LANGS, LANG_KEY, LANG_EVENT, currentLanguage } from './core-language.js';
import { BAR_ROWS } from './home-bar-text.js'; // the Core home top bar keeps its three-language table; the central dictionary learns it from there

// [fr, nl, en]
const ROWS = [
  // menu
  ['Menu principal', 'Hoofdmenu', 'Main menu'], ['Tableau de bord', 'Dashboard', 'Dashboard'], ['Parle à Nordla', 'Praat met Nordla', 'Talk to Nordla'],
  ['Finance', 'Financiën', 'Finance'], ['Analyses', 'Analyses', 'Analytics'], ['Stock & Achats', 'Voorraad & inkoop', 'Stock & Purchasing'], ['Sourcing', 'Sourcing', 'Sourcing'],
  ['Croissance', 'Groei', 'Growth'], ['Développement des ventes', 'Verkoopontwikkeling', 'Sales development'], ['Branding', 'Branding', 'Branding'], ['Marketing', 'Marketing', 'Marketing'],
  ['Création', 'Creatie', 'Creation'], ['Réglages', 'Configuratie', 'Configuration'], ['Connexions', 'Koppelingen', 'Connections'], ['Paramètres', 'Instellingen', 'Settings'],
  ['Écran pas encore accessible', 'Scherm nog niet beschikbaar', 'Screen not available yet'],
  ['Menu des modules', 'Modulemenu', 'Module menu'], ['Nordla, vos données en action', 'Nordla, uw gegevens in actie', 'Nordla, your data in action'],
  ['Langue de Nordla', 'Taal van Nordla', 'Nordla language'], ['Profil', 'Profiel', 'Profile'], ['Fonctions Core', 'Core-functies', 'Core functions'],
  ['Notifications (non disponible)', 'Meldingen (niet beschikbaar)', 'Notifications (not available)'],
  // dashboard
  ['Rechercher dans Nordla…', 'Zoeken in Nordla…', 'Search Nordla…'], ['Votre entreprise, augmentée par l’IA', 'Uw bedrijf, versterkt door AI', 'Your business, powered by AI'],
  ['Connecté au serveur', 'Verbonden met de server', 'Connected to the server'], ['Hors connexion', 'Offline', 'Offline'],
  ['Hors connexion : seul Sourcing fonctionne. Les autres fonctions reprendront avec la connexion au serveur.', 'Offline: alleen Sourcing werkt. De overige functies hervatten zodra de serververbinding terug is.', 'Offline: only Sourcing works. The other functions resume once the server connection is back.'],
  ['Des idées', 'Ideeën', 'Ideas'], ['des résultats.', 'resultaten.', 'results.'],
  ['Ventes', 'Verkoop', 'Sales'], ['Commandes', 'Bestellingen', 'Orders'], ['Panier moyen', 'Gemiddelde bestelwaarde', 'Average basket'], ['Indisponible', 'Niet beschikbaar', 'Unavailable'], ['Chargement…', 'Laden…', 'Loading…'],
  ['Agents IA', 'AI-agenten', 'AI agents'], ['Orchestration', 'Orkestratie', 'Orchestration'], ['Données', 'Gegevens', 'Data'], ['Sécurisées', 'Beveiligd', 'Secured'],
  ['Outils', 'Tools', 'Tools'], ['Connectés', 'Gekoppeld', 'Connected'], ['Règles', 'Regels', 'Rules'], ['et validations', 'en validaties', 'and approvals'],
  ['Nordla et ses quatre piliers', 'Nordla en zijn vier pijlers', 'Nordla and its four pillars'],
  ['Évolution des ventes', 'Verkoopevolutie', 'Sales trend'], ['Ventes nettes HT par semaine, rapport Analyses', 'Netto-omzet excl. btw per week, Analyses-rapport', 'Net sales excl. VAT per week, Analytics report'],
  ['Répartition des ventes', 'Verdeling van de verkoop', 'Sales breakdown'], ['Répartition des ventes par canal', 'Verdeling van de verkoop per kanaal', 'Sales breakdown by channel'],
  ['Les canaux ne sont pas encore transmis par Analyses.', 'De kanalen zijn nog niet doorgegeven door Analyses.', 'Channels have not been passed on by Analytics yet.'],
  ['Voir Analyses', 'Analyses bekijken', 'View Analytics'], ['Canaux tels qu’enregistrés dans votre boutique', 'Kanalen zoals geregistreerd in uw winkel', 'Channels as recorded in your store'],
  ['Boutique en ligne', 'Webshop', 'Online store'], ['Magasin', 'Winkel', 'Store'], ['Autres', 'Overige', 'Other'], ['Total', 'Totaal', 'Total'],
  ['À traiter pour vous', 'Voor u te behandelen', 'To handle for you'], ['Lecture seule', 'Alleen lezen', 'Read-only'], ['LECTURE SEULE', 'ALLEEN LEZEN', 'READ-ONLY'],
  ['Nordla répond sur vos données, sans exécuter aucune action.', 'Nordla antwoordt op basis van uw gegevens, zonder enige actie uit te voeren.', 'Nordla answers from your data, without performing any action.'],
  ['Posez une question sur vos données…', 'Stel een vraag over uw gegevens…', 'Ask a question about your data…'], ['Votre question', 'Uw vraag', 'Your question'], ['Demander', 'Vragen', 'Ask'],
  ['Aucune validation en attente', 'Geen validatie in afwachting', 'No approval pending'], ['Les décisions à valider apparaîtront ici.', 'Te valideren beslissingen verschijnen hier.', 'Decisions to approve will appear here.'],
  ['Activité récente', 'Recente activiteit', 'Recent activity'], ['Le journal des décisions est indisponible.', 'Het beslissingenlogboek is niet beschikbaar.', 'The decisions log is unavailable.'],
  ['Les dernières actions enregistrées apparaîtront ici.', 'De laatst geregistreerde acties verschijnen hier.', 'The latest recorded actions will appear here.'], ['Statut réel', 'Werkelijke status', 'Actual status'],
  ['Système opérationnel', 'Systeem operationeel', 'System operational'], ['Affichage de démonstration : valeurs d’exemple, non réelles.', 'Demonstratieweergave: voorbeeldwaarden, niet echt.', 'Demo display: sample values, not real.'],
  ['Données indisponibles', 'Gegevens niet beschikbaar', 'Data unavailable'], ['Réessayer', 'Opnieuw proberen', 'Try again'],
  ['le journal des décisions', 'het beslissingenlogboek', 'the decisions log'], ['l’état des connexions', 'de status van de koppelingen', 'the connections status'],
  ['Application terrain (China Sourcing)', 'Veldapp (China Sourcing)', 'Field app (China Sourcing)'], ['Se déconnecter', 'Afmelden', 'Sign out'],
  ['DISPONIBLE', 'BESCHIKBAAR', 'AVAILABLE'], ['NON DISPONIBLE', 'NIET BESCHIKBAAR', 'NOT AVAILABLE'],
  ['Disponible', 'Beschikbaar', 'Available'], ['Connecté', 'Verbonden', 'Connected'],
  // Parle à Nordla (screen chrome; the answers themselves are computed by the server)
  ['Nordla répond à partir des données accessibles à votre entreprise, en lecture seule.', 'Nordla antwoordt op basis van de gegevens die uw bedrijf kan raadplegen, alleen-lezen.', 'Nordla answers from the data your business can access, read-only.'],
  ['Posez votre question', 'Stel uw vraag', 'Ask your question'], ['Nouvelle conversation', 'Nieuw gesprek', 'New conversation'],
  ['Questions suggérées', 'Voorgestelde vragen', 'Suggested questions'], ['Questions fréquentes', 'Veelgestelde vragen', 'Frequent questions'],
  ['Reconnectez-vous pour poser une nouvelle question.', 'Meld u opnieuw aan om een nieuwe vraag te stellen.', 'Sign in again to ask a new question.'],
  ['Hors ligne : vos réponses précédentes restent lisibles ; une nouvelle question demande le serveur.', 'Offline: uw eerdere antwoorden blijven leesbaar; een nieuwe vraag vereist de server.', 'Offline: your previous answers stay readable; a new question needs the server.'],
  ['La question n’a pas pu partir', 'De vraag kon niet worden verstuurd', 'The question could not be sent'],
  // a Paramètres page that this server does not serve (Connexions, Général...): message shown instead of the frame, and the inert menu entry
  ['Non activé sur ce serveur', 'Niet geactiveerd op deze server', 'Not enabled on this server'],
  ['Cette page n’est pas activée pour votre commerce sur ce serveur.', 'Deze pagina is niet geactiveerd voor uw bedrijf op deze server.', 'This page is not enabled for your business on this server.'],
  ['Rien n’est cassé : la fonction n’est simplement pas ouverte ici. Vos autres pages Paramètres restent disponibles.', 'Er is niets kapot: de functie is hier gewoon niet geopend. Uw andere pagina’s onder Instellingen blijven beschikbaar.', 'Nothing is broken: the feature is simply not open here. Your other Settings pages remain available.'],
  ['Ouvrir Paramètres', 'Instellingen openen', 'Open Settings'], ['Retour au tableau de bord', 'Terug naar het dashboard', 'Back to the dashboard'],
];
const DICT = new Map(ROWS.map(([fr, nl, en]) => [fr, { nl, en }]));
for (const [fr, nl, en] of BAR_ROWS) if (!DICT.has(fr)) DICT.set(fr, { nl, en });
const norm = (t) => String(t).replace(/\s+/g, ' ').trim();
/** Adds the dictionary of another screen group (Sourcing, Stock & Achats). A French sentence already known keeps its first translation. */
export function registerRows(rows = [], patterns = []) {
  CACHE.clear();
  for (const [fr, nl, en] of rows) { const k = norm(fr); if (k && !DICT.has(k)) DICT.set(k, { nl, en }); }
  for (const p of patterns) PATTERNS.push(p);
}
// Dynamic sentences: [pattern, nl, en] ($1.. = captured parts, kept as they are)
const PATTERNS = [
  [/^Rôle : (.+)$/, 'Rol: $1', 'Role: $1'],
  [/^Données indisponibles : (.+?) ne répond pas pour le moment\. Les autres fonctions restent disponibles\.$/, 'Gegevens niet beschikbaar: $1 antwoordt momenteel niet. De overige functies blijven beschikbaar.', 'Data unavailable: $1 is not responding right now. The other functions remain available.'],
  [/^Données indisponibles : (.+) ne répond pas\.$/, 'Gegevens niet beschikbaar: $1 antwoordt niet.', 'Data unavailable: $1 is not responding.'],
  [/^(\d+) questions? dans cette conversation$/, '$1 vraag/vragen in dit gesprek', '$1 question(s) in this conversation'],
];

/** The text in `lang`; the French text itself when there is no entry (or for `fr`). Whitespace around the sentence is kept. */
const CACHE = new Map(); // (lang + text) -> translation: dictionaries are large (patterns), a screen repeats the same texts
export function translateCore(text, lang) {
  if (lang === 'fr' || !LANGS.includes(lang) || typeof text !== 'string') return text;
  const ck = `${lang}|${text}`; const hit0 = CACHE.get(ck); if (hit0 !== undefined) return hit0;
  const out = translateUncached(text, lang); if (CACHE.size > 4000) CACHE.clear(); CACHE.set(ck, out); return out;
}

// Dates and times the screens format with the French locale (toLocaleString('fr-FR'): "2 déc., 23:46", "lundi 5 décembre"): the French month and day names are
// replaced word for word. Only a month/day NAME is replaced, numbers and times are left as they are; a text with no French month name is returned unchanged.
const MONTHS = [['janv.', 'janvier', 'jan.', 'januari', 'Jan', 'January'], ['févr.', 'février', 'feb.', 'februari', 'Feb', 'February'], ['mars', 'mars', 'mrt.', 'maart', 'Mar', 'March'], ['avr.', 'avril', 'apr.', 'april', 'Apr', 'April'], ['mai', 'mai', 'mei', 'mei', 'May', 'May'], ['juin', 'juin', 'jun.', 'juni', 'Jun', 'June'], ['juil.', 'juillet', 'jul.', 'juli', 'Jul', 'July'], ['août', 'août', 'aug.', 'augustus', 'Aug', 'August'], ['sept.', 'septembre', 'sep.', 'september', 'Sep', 'September'], ['oct.', 'octobre', 'okt.', 'oktober', 'Oct', 'October'], ['nov.', 'novembre', 'nov.', 'november', 'Nov', 'November'], ['déc.', 'décembre', 'dec.', 'december', 'Dec', 'December']];
const DAYS = [['lundi', 'maandag', 'Monday'], ['mardi', 'dinsdag', 'Tuesday'], ['mercredi', 'woensdag', 'Wednesday'], ['jeudi', 'donderdag', 'Thursday'], ['vendredi', 'vrijdag', 'Friday'], ['samedi', 'zaterdag', 'Saturday'], ['dimanche', 'zondag', 'Sunday']];
const MONTH_RE = new RegExp('(?<=\\b\\d{1,2}(?:er)? )(' + MONTHS.flatMap((m) => [m[1], m[0]]).map((x) => x.replace('.', '\\.')).join('|') + ')(?![\\p{L}])', 'giu');
const DAY_RE = new RegExp('(?<![\\p{L}])(' + DAYS.map((d) => d[0]).join('|') + ')(?= \\d{1,2}(?:er)? )', 'giu');
function localizeDates(text, lang) {
  const i = lang === 'nl' ? 1 : 2;
  return text
    .replace(MONTH_RE, (w) => { const row = MONTHS.find((m) => m[0].toLowerCase() === w.toLowerCase() || m[1].toLowerCase() === w.toLowerCase()); return row ? (w.endsWith('.') ? row[lang === 'nl' ? 2 : 4] : row[lang === 'nl' ? 3 : 5]) : w; })
    .replace(DAY_RE, (w) => { const row = DAYS.find((d) => d[0] === w.toLowerCase()); return row ? row[i] : w; });
}
function translateUncached(text, lang) {
  const m = /^(\s*)([\s\S]*?)(\s*)$/.exec(text); const core = m[2].replace(/\s+/g, ' ');
  if (!core) return text;
  const hit = DICT.get(core)?.[lang];
  if (hit) return `${m[1]}${hit}${m[3]}`;
  for (const [re, nl, en] of PATTERNS) {
    const p = re.exec(core);
    if (p) return `${m[1]}${localizeDates((lang === 'nl' ? nl : en).replace(/\$(\d)/g, (_, i) => translateCore(p[Number(i)], lang)), lang)}${m[3]}`;
  }
  return localizeDates(text, lang);
}

const ATTRS = ['aria-label', 'title', 'placeholder', 'alt'];
const SKIP = new Set(['SCRIPT', 'STYLE', 'TEXTAREA', 'NOSCRIPT']);

/** Translates the page in place and keeps it translated (re-renders included) and in step with the Core's language. Idempotent. French restores the original text. */
export function installCoreTranslation() {
  const doc = globalThis.document; if (!doc || globalThis.__nordlaCoreI18n) return; globalThis.__nordlaCoreI18n = true;
  const textFr = new WeakMap(); const attrFr = new WeakMap(); // node -> { fr, shown }
  let lang = currentLanguage(); let busy = false;
    // the whole page, except supplier-language text (lang="zh-Hans" / "en", .zh), what was typed or recorded (.orig, .fm-orig, textarea, contenteditable) and data-no-translate
  const inScope = (el) => !!el;
  const excluded = (el) => !!el?.closest?.('[data-no-translate], [lang="zh-Hans"], [lang="en"]:not(html), .zh, .orig, .fm-orig, textarea, [contenteditable="true"]');
  function text(node) {
    const rec = textFr.get(node); const fr = rec && node.data === rec.shown ? rec.fr : node.data;
    const shown = translateCore(fr, lang);
    if (shown === node.data && !rec) return;
    textFr.set(node, { fr, shown }); if (node.data !== shown) node.data = shown;
  }
  function attrs(el) {
    for (const a of ATTRS) {
      const v = el.getAttribute?.(a); if (v == null) continue;
      const map = attrFr.get(el) ?? {}; const rec = map[a]; const fr = rec && v === rec.shown ? rec.fr : v; const shown = translateCore(fr, lang);
      if (shown === v && !rec) continue;
      map[a] = { fr, shown }; attrFr.set(el, map); if (v !== shown) el.setAttribute(a, shown);
    }
  }
  function walk(root) {
    if (!root) return;
    if (root.nodeType === 3) { const p = root.parentElement; if (p && !SKIP.has(p.tagName) && inScope(p) && !excluded(p)) text(root); return; }
    if (root.nodeType !== 1 || SKIP.has(root.tagName) || excluded(root)) return;
    if (inScope(root)) attrs(root);
    for (const c of root.childNodes) walk(c);
  }
  function run(root) { if (busy) return; busy = true; try { walk(root); } finally { busy = false; } }
  function setLang(next) { if (!LANGS.includes(next)) return; lang = next; doc.documentElement?.setAttribute?.('lang', next); run(doc.body); }
  const MO = globalThis.MutationObserver;
  if (MO) new MO((list) => { if (lang === 'fr' && !list.some((r) => r.target)) return; for (const r of list) { if (r.type === 'childList') r.addedNodes.forEach((n) => run(n)); else if (r.type === 'characterData') run(r.target); else if (r.type === 'attributes') run(r.target); } })
    .observe(doc.body, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ATTRS });
  globalThis.addEventListener?.(LANG_EVENT, (e) => setLang(e?.detail?.lang));
  globalThis.addEventListener?.('storage', (e) => { if (e.key === LANG_KEY) setLang(e.newValue); });
  setLang(lang);
}
