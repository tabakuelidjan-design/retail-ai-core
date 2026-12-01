// What the merchant reads from the Stratège (owner, 30/11: the first real strat-low1 answer showed internal field names and codes).
// Two layers: the prompt asks for plain French (registry), and this file words the server's own lines and replaces the internal names a
// model may still copy. It only renames technical tokens: no figure, unit, currency, period or meaning is added, and nothing missing
// ever becomes zero. Ordinary French words ("stock", "sales") are touched only when they are quoted as a field name.

/** Why the weekly target could not be compared (goal/compare.js reasons). */
export const COMPARE_REASON_TEXT = Object.freeze({
  NO_TARGET: 'aucun objectif n’est défini',
  NO_SALES_DATA: 'les ventes semaine par semaine ne sont pas disponibles',
  PARTIAL_WEEK: 'la dernière semaine est incomplète',
  SALES_MISSING: 'les ventes en boutique ou en ligne de la dernière semaine manquent',
  NO_COMPLETE_WEEK: 'aucune semaine complète n’est disponible',
  TARGET_ZERO: 'l’objectif est à zéro',
});
export const compareReasonText = (reason) => COMPARE_REASON_TEXT[reason] ?? 'la raison n’est pas précisée';
export const compareLimit = (reason) => `Comparaison avec l’objectif impossible : ${compareReasonText(reason)}.`;

const SOURCE_NAMES = Object.freeze({
  priorities: ['les priorités', 'Priorités'], products: ['les produits', 'Données produits'], audience: ['l’audience', 'Données d’audience'],
  store: ['les ventes en boutique', 'Données de la boutique'], nordla: ['le contexte commercial Nordla', 'Contexte commercial Nordla'],
});
/** The server's line for a source the Stratège could not read. */
export function sourceLimit(key, status) {
  if (key === 'nordla') return status === 'not_connected' ? 'Contexte commercial Nordla non connecté.' : 'Contexte commercial Nordla indisponible.';
  const [plain, title] = SOURCE_NAMES[key] ?? ['cette source', 'Autres données'];
  return status === 'not_connected' ? `Source non connectée : ${plain}.` : `${title} : information indisponible.`;
}

// Each field name, as a label before a value ("quantité indiquée : 3"), and with its articles inside a sentence. "indiqué" and
// "déclaré" say only that the source holds the value: no unit, currency or action ("vendu", "commandé") comes with them.
const field = (label, one, the) => Object.freeze({ label, one, the });
const FIELDS = Object.freeze({
  units: field('quantité indiquée', 'une quantité indiquée', 'la quantité indiquée'),
  sales: field('ventes déclarées', 'des ventes déclarées', 'les ventes déclarées'),
  stock: field('stock indiqué', 'un stock indiqué', 'le stock indiqué'),
  price: field('prix indiqué', 'un prix indiqué', 'le prix indiqué'),
  margin: field('marge indiquée', 'une marge indiquée', 'la marge indiquée'),
  netSales: field('ventes nettes déclarées', 'des ventes nettes déclarées', 'les ventes nettes déclarées'),
  unitCost: field('coût unitaire indiqué', 'un coût unitaire indiqué', 'le coût unitaire indiqué'),
});
const OPEN = '[«"“\'‘`]\\s*'; const CLOSE = '\\s*[»"”\'’`]';
const ALL = Object.keys(FIELDS).sort((a, b) => b.length - a.length).join('|');
const QUOTED = `${OPEN}(${ALL})${CLOSE}`;
const CODE_ONLY = '(units|netSales|unitCost)'; // never French words: also reworded without quotes
const NUMBER = '\\d+(?:[   .,]\\d+)*(?:\\s?(?:€|EUR\\b|%))?'; // a symbol the model wrote stays as written
const START = /(^|[.!?:]\s+|\n\s*(?:[-•]\s*|\d+\.\s*)?)$/;
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const atStart = (text, offset, words) => (START.test(text.slice(0, offset)) ? cap(words) : words);
const withPreposition = (preposition, the) => (preposition === 'à'
  ? the.replace(/^le /, 'au ').replace(/^les /, 'aux ').replace(/^la /, 'à la ')
  : the.replace(/^le /, 'du ').replace(/^les /, 'des ').replace(/^la /, 'de la '));

/** « 3 pour units », « 190 de « sales » » : the value with its field, said as one French phrase. */
function valueAndField(...args) {
  const [match, source, lead, number, preposition, quoted, bare] = args; const offset = args.at(-2); const text = args.at(-1);
  const name = quoted ?? bare; const f = FIELDS[name];
  // without quotes, « stock », « sales », « price », « margin » are touched only after « pour » (« 4 de stock » is French)
  if (!quoted && !new RegExp(`^${CODE_ONLY}$`).test(name) && preposition !== 'pour') return match;
  if (source) return atStart(text, offset, `${f.label} : ${number}`); // « la source indique 3 pour units » -> « quantité indiquée : 3 »
  if (lead && /^les$/i.test(lead.trim())) return `${atStart(text, offset, f.the)} (${number})`;
  if (lead) return `${lead.trim()} ${f.one} : ${number}`;
  return atStart(text, offset, `${f.label} : ${number}`);
}

const RULES_OF_WORDING = Object.freeze([
  [new RegExp(`\\b(?:goal\\.data\\.)?comparison\\.status\\s*(?:=|:|vaut|est)?\\s*(?:${OPEN})?unavailable(?:${CLOSE})?`, 'gi'), () => 'comparaison indisponible'],
  [/\b(?:goal\.)?(?:data\.)?comparison(?:\.[A-Za-z_]+)+\b|\bgoal\.data\.comparison\b/g, () => 'comparaison'],
  [new RegExp(`\\b(?:${Object.keys(COMPARE_REASON_TEXT).join('|')})\\b`, 'g'), (m) => COMPARE_REASON_TEXT[m]],
  [new RegExp(`(?:\\b([Ll]a source (?:indique|donne|affiche))\\s+|\\b(affiche|indique|donne|[Ll]es)\\s+)?(?<![\\d.,])(${NUMBER})\\s+(pour|de|d’)\\s*(?:${QUOTED}|\\b(${ALL})\\b)`, 'g'), valueAndField],
  [new RegExp(`(?<![\\p{L}])(de|à)\\s+(?:${QUOTED}|\\b${CODE_ONLY}\\b)`, 'gu'), (m, preposition, quoted, bare) => withPreposition(preposition, FIELDS[quoted ?? bare].the)],
  [new RegExp(`(?:(?<![\\p{L}])(?:[Ll]e champ|[Ll]a|[Ll]es|[Ll]e)\\s+|\\b[Ll]’)?(?:${QUOTED}|\\b${CODE_ONLY}\\b)`, 'gu'), (...args) => atStart(args.at(-1), args.at(-2), FIELDS[args[1] ?? args[2]].the)],
  [new RegExp(`(?:${OPEN})?\\b(?:analysisWindow|weeks8)\\b(?:${CLOSE})?`, 'g'), () => 'fenêtre d’analyse'],
  [/\b(?:unavailable|UNAVAILABLE)\b/g, () => 'indisponible'],
  [/\b(?:not_connected|NOT_CONNECTED)\b/g, () => 'non connecté'],
  [/\bunverified\b/g, () => 'non vérifiée'],
]);

export function merchantWording(text) {
  return RULES_OF_WORDING.reduce((s, [re, to]) => s.replace(re, to), String(text ?? ''));
}
