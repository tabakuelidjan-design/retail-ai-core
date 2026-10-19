// Supplier-conversation audio, PURE part (shared by the server module and the lab CLI): transcript tokens -> timestamped segments -> Nordla's EXISTING fact extractor -> facts by section, each one
// "A_CONFIRMER" with its source segment. Nothing here confirms, translates, invents, or writes to a case: the output is a PROPOSAL the owner decides on.
import { extractFacts, detectLang } from './extract/index.js';
import { normalizeSpoken } from './extract/spoken.js';

/** Sub-word tokens {text,startSec,endSec,confidence} -> segments, cut at a silence > gapSec or at a sentence end. */
export function tokensToSegments(tokens, { gapSec = 1.0 } = {}) {
  const segs = []; let cur = null;
  const close = () => { if (cur) { cur.text = cur.parts.join('').replace(/\s+/g, ' ').trim(); delete cur.parts; if (cur.text) segs.push(cur); cur = null; } };
  for (const t of tokens) {
    if (cur && t.startSec - cur.endSec > gapSec) close();
    if (!cur) cur = { startSec: t.startSec, endSec: t.endSec, parts: [], words: [] };
    cur.parts.push(t.text); cur.words.push(t); cur.endSec = Math.max(cur.endSec, t.endSec);
    if (/[.!?。！？]\s*$/.test(t.text)) close();
  }
  close(); return segs;
}

const SECTIONS = [
  ['Prix', /^quote\.(unitPrice|tiers|samplePrice)$/], ['Devise', /^quote\.currency$/], ['MOQ', /^(quote\.moq|moq\.)/], ['Quantité', /^quote\.offeredQty$/],
  ['Modèle / référence', /^identifier\./], ['Délai', /^quote\.leadTime$/], ['Incoterm / port', /^quote\.(incoterm|port)$/], ['Paiement', /^payment\./],
  ['Certification', /^docClaim\./], ['Emballage', /^carton\./], ['Variantes', /^variant\./],
];
export const sectionOf = (key) => SECTIONS.find(([, rx]) => rx.test(key))?.[0] ?? 'Autre';
export const SECTION_ORDER = [...SECTIONS.map(([n]) => n), 'Autre'];
const NUMERIC_HINT = /\d|[零一二两三四五六七八九十百千万]/;
const LOW_CONF = 0.7;

/** Groups consecutive segments into turns (gap <= turnGapSec) so a price and its quantity said in two sentences are read together. */
function turnsOf(segs, turnGapSec) {
  const turns = []; let cur = null;
  for (const [i, s] of segs.entries()) {
    if (!cur || s.startSec - cur.at(-1).seg.endSec > turnGapSec) { cur = []; turns.push(cur); }
    cur.push({ seg: s, i });
  }
  return turns;
}

/** @param segs [{text,startSec,endSec,words?:[{confidence}]}] @returns the structured proof result */
export function analyse(segs, { turnGapSec = 3, source = {} } = {}) {
  const facts = []; const covered = new Set(); const unparsed = []; const corruptedSegs = new Set();
  for (const turn of turnsOf(segs, turnGapSec)) {
    // RAW reading first (what the engine wrote, untouched). Then the same spoken-number normalisation as core/conversation.js, used ONLY to add facts the raw text did not give.
    // Defensive guard: the normaliser (spoken.js) used to rewrite "3.2 dollars" into "3.$2" (a price of 3.5 read as 5) and drop the hyphen of identifiers (fixed on this branch; the guard stays in case it regresses).
    // Raw readings always win, and a normalised segment showing that corruption is never used (it is reported as an uncertainty instead).
    const rawParts = turn.map(({ seg }) => seg.text.trim());
    const normParts = turn.map(({ seg, i }, k) => {
      const n = detectLang(seg.text) === 'en' ? normalizeSpoken(seg.text) : seg.text.trim();
      if (/\d\.\$\d/.test(n) && n !== rawParts[k]) { corruptedSegs.add(i); return rawParts[k]; }
      return n;
    });
    const take = (parts, only) => {
      const text = parts.join(' '); const offs = []; let pos = 0;
      for (const p of parts) { offs.push([pos, pos + p.length]); pos += p.length + 1; }
      const r = extractFacts({ text, lang: 'auto' }); const got = [];
      for (const c of r.candidates) {
        if (only && !only(c)) continue;
        const hit = turn.filter((_, k) => offs[k][0] < c.span[1] && offs[k][1] > c.span[0]);
        if (hit.length) got.push({ c, hit });
      }
      return { got, unparsed: r.unparsed };
    };
    const raw = take(rawParts); const rawKeys = new Set(raw.got.map(({ c }) => `${c.key}|${c.context}`));
    const norm = take(normParts, (c) => !rawKeys.has(`${c.key}|${c.context}`));
    for (const { c, hit } of [...raw.got, ...norm.got]) {
      hit.forEach((h) => covered.add(h.i));
      const segsHit = hit.map((h) => h.seg);
      const conf = segsHit.flatMap((s) => (s.words ?? []).map((w) => w.confidence)).filter((x) => Number.isFinite(x));
      const flags = [...(c.flags ?? []), 'MACHINE_DERIVED']; const minConf = conf.length ? Math.min(...conf) : null;
      if (minConf !== null && minConf < LOW_CONF) flags.push('ASR_LOW_CONFIDENCE');
      if (c.key === 'identifier.model') flags.push('IDENTIFIER_VERIFY_ON_LABEL');
      facts.push({
        section: sectionOf(c.key), key: c.key, context: c.context, value: c.value, said: c.rawText, status: 'A_CONFIRMER',
        extractorConfidence: c.confidence === 'HIGH' ? 'MEDIUM' : c.confidence, needsCorrection: !!c.needsCorrection, flags, asrMinConfidence: minConf,
        source: { startSec: segsHit[0].startSec, endSec: segsHit.at(-1).endSec, segments: segsHit.map((s) => ({ text: s.text, startSec: s.startSec, endSec: s.endSec })) },
      });
    }
    for (const u of raw.unparsed) unparsed.push(u);
  }
  const uncertainties = [];
  segs.forEach((s) => {
    const idx = segs.indexOf(s);
    if (corruptedSegs.has(idx) || (!covered.has(idx) && NUMERIC_HINT.test(s.text))) {
      uncertainties.push({ type: corruptedSegs.has(idx) ? 'SPOKEN_DECIMAL_UNREADABLE' : 'NUMBER_NOT_FILED', startSec: s.startSec, endSec: s.endSec, text: s.text, note: "Ce segment contient un nombre qu'aucune rubrique n'a retenu (chiffre en lettres chinoises, formulation non prévue, ou hors sujet). À réécouter." });
    }
  });
  const byKey = new Map();
  for (const f of facts) { const k = `${f.key}|${f.context}`; if (!byKey.has(k)) byKey.set(k, []); byKey.get(k).push(f); }
  for (const [k, list] of byKey) {
    const vals = new Set(list.map((f) => JSON.stringify(f.value)));
    if (vals.size > 1) uncertainties.push({ type: 'DIVERGING_VALUES', key: k, values: [...vals].map((v) => JSON.parse(v)), startSec: list[0].source.startSec, note: "Le fournisseur a dit des valeurs différentes : aucune n'est retenue automatiquement." });
  }
  for (const f of facts) {
    if (f.flags.includes('ASR_LOW_CONFIDENCE')) uncertainties.push({ type: 'ASR_LOW_CONFIDENCE', key: f.key, startSec: f.source.startSec, note: `Confiance ASR minimale ${f.asrMinConfidence} sur « ${f.said} ».` });
  }
  const langs = [...new Set(segs.map((s) => detectLang(s.text)))];
  return {
    source, segmentCount: segs.length, languagesDetected: langs, facts, uncertainties, unparsed,
    notices: [
      'Aucune traduction : le texte chinois est conservé tel que transcrit.',
      "Aucun fait n'est confirmé : tout est « à confirmer » par le propriétaire.",
      ...(langs.includes('zh') ? ["Extraction du chinois : motifs limités (chiffres arabes, 起订量, 定金, 交期...). Les nombres écrits en lettres chinoises ne sont PAS lus."] : []),
    ],
  };
}


/** What the phone can apply to its own case: SPEECH_SEGMENT events for the existing reducer (the language is decided PER SEGMENT, so a mixed conversation is not forced into one language). */
export function segmentsToEvents(segs, { convId, provider = 'asr', version = null, sessionId = 'batch-1', receivedAtMs = Date.now() } = {}) {
  return segs.map((s) => ({
    type: 'SPEECH_SEGMENT', convId, text: s.text, lang: detectLang(s.text), provider, ...(version ? { version } : {}),
    segment: { startTime: s.startSec, duration: Math.max(0, s.endSec - s.startSec), streamId: `${sessionId}-st1`, receivedAt: new Date(receivedAtMs + s.endSec * 1000).toISOString() },
    capture: { sessionId },
  }));
}

const kc = (key, ctx) => (ctx && ctx !== 'product' ? `${key}@${ctx}` : key);
/** Marks each proposed fact against what the case ALREADY holds, without changing either: SAME / DIFFERS_FROM_CONFIRMED (the existing confirmed value is shown, never overwritten) / NEW. */
export function compareWithCase(facts, caseState) {
  const confirmed = new Map();
  for (const c of caseState?.candidates ?? []) if (c.state === 'CONFIRMED' || c.state === 'CORRECTED') confirmed.set(kc(c.key, c.context), c.value);
  return facts.map((f) => {
    const k = kc(f.key, f.context); if (!confirmed.has(k)) return { ...f, versusCase: { status: 'NEW' } };
    const same = JSON.stringify(confirmed.get(k)) === JSON.stringify(f.value);
    return { ...f, versusCase: same ? { status: 'SAME' } : { status: 'DIFFERS_FROM_CONFIRMED', confirmedValue: confirmed.get(k) } };
  });
}
