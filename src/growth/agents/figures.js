// Figures a model wrote that the data it received does not contain (C9: no figure is invented by a model). A WARNING, never a block.
// A figure is "known" when it is in the context sent to the model, in a cited extract, or derivable from one by the usual conversions:
//   - a ratio shown as a percentage (-0.2852 in the data, "28,5 %" in the text) and the reverse;
//   - rounding: the text states a value with as many decimals as it wants ("28,5" for 28.52, "648" for 647.96).
// What is NOT a business figure is removed before the comparison: cite markup (its index "20-7" was read as the figures 20 and 7),
// reference markers, dates and bare years. Small whole numbers (plan steps, "3 actions") are not checked.
import { stripCiteMarkup } from './search-text.js';

export const MAX_UNVERIFIED_FIGURES = 10;
export const FIGURE = /\d{1,3}(?:[   .]\d{3})+(?:,\d+)?|\d+(?:[.,]\d+)?/g;
const DATE = /\b\d{4}-\d{2}-\d{2}\b|\b\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4}\b/g;
const BARE_YEAR = /\b(?:19|20)\d{2}\b(?!\s?(?:€|%|eur\b|euros?\b|pi[èe]ces?|produits?|commandes?|visites?|ventes?|unit[ée]s?|clients?))/gi;
const REF_MARK = /⟦\d{1,2}⟧/g;

export const toNumber = (s) => {
  const t = String(s).replace(/[   ]/g, '');
  const grouped = /^\d{1,3}(?:\.\d{3})+(?:,\d+)?$/.test(t); // "1.234,50" (French thousands with dots)
  const n = Number((grouped ? t.replace(/\./g, '') : t).replace(',', '.'));
  return Number.isFinite(n) ? n : null;
};
/** Decimals the text states ("28,5" -> 1, "648" -> 0, "1.234,50" -> 2, "1.234" -> 0: a thousands group). */
const decimalsOf = (s) => {
  const t = String(s).replace(/[   ]/g, '');
  if (/^\d{1,3}(?:\.\d{3})+(?:,\d+)?$/.test(t)) return (/,(\d+)$/.exec(t) ?? [, ''])[1].length;
  return (/[.,](\d+)$/.exec(t) ?? [, ''])[1].length;
};

/** Every number of the context (JSON, "." decimals) and of the extra free texts (French format), with its percentage conversions. */
export function knownNumbers(contextText, extraKnown = []) {
  const out = new Set();
  const learn = (n) => { if (Number.isFinite(n)) { out.add(n); out.add(n / 100); out.add(n * 100); } };
  for (const m of String(contextText ?? '').matchAll(/-?\d+(?:\.\d+)?/g)) learn(Math.abs(Number(m[0])));
  for (const extra of extraKnown) for (const m of String(extra ?? '').matchAll(FIGURE)) { const n = toNumber(m[0]); if (n !== null) learn(n); }
  return [...out];
}
const near = (v, n, d) => (d > 0 ? Math.abs(v - n) <= 0.5 * 10 ** -d + 1e-9 : v === n || (!Number.isInteger(v) && Math.round(v) === n));
export const isKnown = (known, n, decimals) => known.some((v) => near(v, n, decimals));

const blank = (text, re) => text.replace(re, (m) => ' '.repeat(m.length));
const scan = (text) => blank(blank(blank(text, DATE), BARE_YEAR), REF_MARK);

/** The figures of `text` (in order, at most MAX_UNVERIFIED_FIGURES) that are neither in the context, nor in a cited extract, nor derivable from them. */
export function unverifiedFigures(text, contextText, extraKnown = []) {
  const known = knownNumbers(contextText, extraKnown); const out = [];
  for (const m of scan(stripCiteMarkup(text).text).matchAll(FIGURE)) {
    const n = toNumber(m[0]); if (n === null) continue;
    if (Number.isInteger(n) && n < 10) continue; // "3 étapes", "2 semaines": not a business figure
    if (isKnown(known, n, decimalsOf(m[0])) || out.includes(m[0].trim())) continue;
    out.push(m[0].trim()); if (out.length >= MAX_UNVERIFIED_FIGURES) break;
  }
  return out;
}

export const TO_CHECK = ' (à vérifier)';
/**
 * The same check, in place: each figure that cannot be matched is followed by "(à vérifier)". This says "not found in the data sent" - not
 * that the figure is false: it may come from a page the model read. Over `max` figures nothing is marked (a general reserve is said instead).
 * @returns { text, count, marked }
 */
export function markUnverified(text, contextText, extraKnown = [], max = 8) {
  const known = knownNumbers(contextText, extraKnown); const hits = []; const scanned = scan(String(text ?? ''));
  for (const m of scanned.matchAll(FIGURE)) {
    const n = toNumber(m[0]); if (n === null) continue;
    if (Number.isInteger(n) && n < 10) continue;
    if (isKnown(known, n, decimalsOf(m[0]))) continue;
    const end = m.index + m[0].length; // the mark goes after the unit when the figure is a percentage: "13,4 % (à vérifier)"
    hits.push(end + (/^[   ]?%/.exec(scanned.slice(end)) ?? [''])[0].length);
  }
  if (!hits.length) return { text: String(text ?? ''), count: 0, marked: 0 };
  if (hits.length > max) return { text: String(text ?? ''), count: hits.length, marked: 0 };
  let out = String(text); for (const at of [...hits].reverse()) out = out.slice(0, at) + TO_CHECK + out.slice(at);
  return { text: out, count: hits.length, marked: hits.length };
}
