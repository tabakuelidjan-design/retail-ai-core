// Hygiene of the text a SEARCH agent (Market Opportunity) writes: pure functions, no network, no HTML.
//   - cite markup the model writes by itself (<cite index="20-7">...</cite>, or a damaged copy of it) is removed and never rendered. The index is
//     NOT trusted: the provider documents no numbering of search results, so an index cannot be matched to a source. A clickable reference exists
//     only where the provider's own structured citation (url, title, cited_text on the very text it covers) names a source the search returned.
//   - a sentence that says nothing was spent is neutralised: the real cost of the run comes from the provider's usage report, stated apart.
//   - an assertion that Google's free listings disappeared is flagged against the official fact, never rewritten into a conclusion.
export const REF_OPEN = '⟦'; export const REF_CLOSE = '⟧'; // ⟦n⟧ : a reference marker written by Nordla only (any in the model text is dropped)
export const OFFICIAL_GOOGLE_FREE_LISTINGS = 'https://support.google.com/merchants/answer/13692890?hl=fr';

const CITE_TAG = /[<(＜]\s*\/?\s*(?:antml:)?cite\b[^>)\n]{0,160}[>)＞]/gi;
const CITE_OPEN = /[<(＜]\s*(?:antml:)?cite\b[^>)\n/]{0,160}[>)＞]/gi;

/** The text without any cite markup (inner text kept) and how many cite spans were removed. Idempotent. Reference markers are dropped unless `keepRefs`. */
export function stripCiteMarkup(text, { keepRefs = false } = {}) {
  const t = String(text ?? '');
  const spans = (t.match(CITE_OPEN) ?? []).length;
  const bare = t.replace(CITE_TAG, '');
  return { text: keepRefs ? bare : bare.replace(new RegExp(`[${REF_OPEN}${REF_CLOSE}]`, 'g'), ''), spans };
}

const ESC = { n: '\n', t: '\t', r: '\r', b: '\b', f: '\f', '"': '"', '\\': '\\', '/': '/' };
/**
 * Where the draft string of the model's JSON answer sits in the text the provider returned, character by character. The provider cuts its text
 * into blocks and attaches a structured citation to a block; a block may start or end anywhere (inside the draft, across the JSON structure,
 * in the middle of an escape). Matching a block's TEXT against the draft fails there; matching its OFFSETS does not.
 * @returns { start, end, raw: [rawEndOffset of each draft character], draft } or null when the draft literal cannot be located and verified
 */
export function locateDraft(json) {
  const m = /(?<!\\)"draft"\s*:\s*"/.exec(json); if (!m) return null;
  const start = m.index + m[0].length; const raw = []; let out = ''; let i = start;
  while (i < json.length && json[i] !== '"') {
    if (json[i] === '\\') {
      const n = json[i + 1];
      if (n === 'u') { out += String.fromCharCode(parseInt(json.slice(i + 2, i + 6), 16)); i += 6; } else { out += ESC[n] ?? n; i += 2; }
    } else { out += json[i]; i += 1; }
    raw.push(i);
  }
  if (json[i] !== '"') return null;
  let parsed; try { parsed = JSON.parse(json).draft; } catch { return null; }
  return parsed === out ? { start, end: i, raw, draft: out } : null; // the mapping is used only when it reproduces the parsed draft exactly
}

/**
 * Reference markers (⟦n⟧, n = position in `refs` + 1) placed at the END of each provider text block that carries a structured citation to a
 * source the search returned. `blocks`: the provider's final text blocks in order ({ text, citations: [{ url }] }) whose concatenation is `fullText`;
 * `jsonAt`: offset of the JSON object in `fullText`. Counts only (no text) in `diag`, to tell "no structured citation" from "not attached".
 */
export function placeReferences({ fullText, jsonAt, json, blocks, refs }) {
  const diag = { structuredCitations: 0, blocksWithCitations: 0, resolvedToListedSource: 0, placed: 0, outsideDraft: 0, unplaced: 0, mapping: 'ok' };
  const list = Array.isArray(blocks) ? blocks : [];
  const byUrl = new Map(refs.map((r, i) => [r.url, i + 1]));
  for (const b of list) { const c = b.citations ?? []; diag.structuredCitations += c.length; if (c.length) diag.blocksWithCitations += 1; }
  if (!diag.blocksWithCitations) return { draft: null, diag };
  const loc = locateDraft(json);
  if (!loc || list.map((b) => b.text).join('') !== fullText) { diag.mapping = loc ? 'blocks_do_not_rebuild_the_text' : 'draft_not_located'; diag.unplaced = diag.blocksWithCitations; return { draft: null, diag }; }
  const at = new Map(); let cursor = 0;
  for (const b of list) {
    cursor += b.text.length;
    const nums = [...new Set((b.citations ?? []).map((c) => byUrl.get(c.url)).filter(Boolean))];
    if (!(b.citations ?? []).length) continue;
    if (!nums.length) { diag.unplaced += 1; continue; } // cites a page the search did not return
    diag.resolvedToListedSource += 1;
    const endInJson = cursor - jsonAt;
    if (endInJson <= loc.start) { diag.outsideDraft += 1; continue; } // the block ends before the draft starts
    const upTo = Math.min(endInJson, loc.end); // a block running past the draft's end is marked at the draft's end
    let k = 0; while (k < loc.raw.length && loc.raw[k] <= upTo) k += 1;
    at.set(k, [...new Set([...(at.get(k) ?? []), ...nums])]);
  }
  let draft = loc.draft;
  for (const [k, nums] of [...at.entries()].sort((x, y) => y[0] - x[0])) { draft = draft.slice(0, k) + nums.sort((x, y) => x - y).map((n) => `${REF_OPEN}${n}${REF_CLOSE}`).join('') + draft.slice(k); diag.placed += 1; }
  return { draft, diag };
}

// "rien n'est publié, dépensé ou ouvert", "aucune dépense", "sans rien dépenser": the cost of a run is measured, never claimed to be nil by the model.
const SPEND_CLAIM = /[^.!?\n]*\b(?:rien|aucun(?:e|s)?|ni|sans|jamais)\b[^.!?\n]*\bd[ée]pens\w*[^.!?\n]*[.!?]?|[^.!?\n]*\bd[ée]pens\w*[^.!?\n]*\b(?:rien|aucun(?:e|s)?|nul(?:le)?)\b[^.!?\n]*[.!?]?/gi;
export const NO_ACTION_SENTENCE = 'Ce brouillon ne publie rien, n’envoie rien, n’achète rien et n’ouvre aucun compte.';
export function neutralizeSpendClaims(text) {
  let hits = 0;
  const out = String(text ?? '').replace(SPEND_CLAIM, (m) => { hits += 1; return hits === 1 ? `${/^\s*/.exec(m)[0]}${NO_ACTION_SENTENCE}` : ''; }); // the leading space of the sentence is kept
  return { text: hits ? out.replace(/ {2,}/g, ' ').replace(/\n{3,}/g, '\n\n').trim() : out, hits };
}

/** The line that states what the run really cost, apart from the statement that nothing was published or bought. */
export function costNote({ costEur = null, costReported = false, budgetChargeEur = null }) {
  const eur = (v) => new Intl.NumberFormat('fr-BE', { style: 'currency', currency: 'EUR', minimumFractionDigits: 3, maximumFractionDigits: 3 }).format(v);
  const spend = costReported && typeof costEur === 'number'
    ? `Coût relevé de cette analyse (modèle et recherches web, d’après le rapport du fournisseur) : ${eur(costEur)}.`
    : typeof budgetChargeEur === 'number'
      ? `Le coût réel de cette analyse n’a pas été relevé par le fournisseur ; le plafond mensuel a été débité de ${eur(budgetChargeEur)} (réservation maximale, pas un coût mesuré).`
      : 'Le coût de cette analyse n’est pas disponible.';
  return `${spend} Aucune publication, aucun envoi, aucun achat et aucune ouverture de compte n’a été effectué.`;
}

// "les fiches gratuites ont disparu / ne sont plus disponibles ... Google": a claim the official help page does not support.
const FREE_LISTINGS_GONE = /(?:fiches?|annonces?|listings?|résultats?)[^.!?\n]{0,60}gratuit\w*[^.!?\n]{0,120}(?:disparu|supprim\w+|retir\w+|ne sont plus|n’existent plus|plus disponibles?|fin des|arrêt\w*)|(?:disparu|supprim\w+|retir\w+|fin des|arrêt\w*)[^.!?\n]{0,80}(?:fiches?|annonces?|listings?)[^.!?\n]{0,60}gratuit/i;
export function googleFreeListingsGuard(...texts) {
  return FREE_LISTINGS_GONE.test(texts.join('\n'))
    ? 'Affirmation sur la fin des fiches gratuites Google : elle ne s’appuie pas sur une source officielle. L’aide officielle de Google liste la Belgique comme pays pris en charge pour les fiches gratuites ; il reste à vérifier dans Merchant Center si les produits du commerçant sont admissibles et obtiennent des impressions.'
    : null;
}
