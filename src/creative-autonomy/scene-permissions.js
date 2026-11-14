// CAMPAIGN-SCOPED SCENE PERMISSIONS and the limits that follow the proposal from DEVELOP to COMPOSE (2026-11-14).
// Creator's default rules keep every device out of a scene ("a phone, a case or any device", SCENE_FORBIDDEN). A merchant may lift ONE of them for ONE campaign: the permission lives in the campaign data
// (brief.scene_permissions), never in the product sheet or in the brand file, so the next campaign starts again from the default rules.
// The same words are told to the model (DEVELOP, COMPARE, COMPOSE) and checked by Nordla (the proposal's idea, the composition's idea, structure and setting, not only the list of elements): what the model is told
// and what Nordla refuses cannot drift apart. Nothing here writes a scene.
import { SCENE_FORBIDDEN } from '../creative-brain/substitutes.js';

export const PERMISSION = Object.freeze({ SECONDARY_SMARTPHONE: 'SECONDARY_SMARTPHONE' });
export const PERMISSIONS = Object.freeze({
  SECONDARY_SMARTPHONE: Object.freeze({
    statement: 'a smartphone may appear as a SECONDARY object near the product, its screen off or out of the frame; it is never connected to the product or to its cable, it is never the subject and it never competes with the product',
    // the entry of SCENE_FORBIDDEN this permission lifts, and the words of the substitute lexicon it lets through (the phone and the word for its own screen)
    lifts_entry: 'a phone, a case or any device',
    lifts_words: Object.freeze(['phone', 'smartphone', 'handset', 'telephone', 'téléphone', 'screen', 'écran']),
  }),
});

/** The permission ids a brief carries (unknown ids are ignored: a permission exists only if it is in the registry). */
export const permissionsOf = (brief) => [...new Set((brief?.scene_permissions ?? []).filter((id) => Object.hasOwn(PERMISSIONS, id)))];
export const liftedWords = (permissions = []) => new Set(permissions.flatMap((id) => PERMISSIONS[id]?.lifts_words ?? []));

/** The limits the composition enforces, in the words the model is given at every step. A lifted entry is replaced by the permission's own statement; the rest is unchanged. */
export function compositionConstraints({ permissions = [] } = {}) {
  const lifted = new Set(permissions.map((id) => PERMISSIONS[id]?.lifts_entry).filter(Boolean));
  const never = SCENE_FORBIDDEN.filter((f) => !lifted.has(f));
  const allowed = permissions.map((id) => PERMISSIONS[id]?.statement).filter(Boolean);
  return 'WHAT THE COMPOSITION WILL ENFORCE (design the situation inside these limits from the start; a proposal that needs to break one of them cannot be used): '
    + 'the product is the real photograph, placed as photographed; its own cables stay exactly as photographed (never moved, never connected to anything), and the scene may make clear what a cable is for without connecting it; '
    + 'nothing touches, hangs from or encircles the product\'s cables; '
    + `a scene never holds: ${never.join('; ')}, and no hands or people (scene_prohibitions lists the rest); `
    + (allowed.length ? `THIS CAMPAIGN ALLOWS, and only this one thing: ${allowed.join('; ')}; ` : '')
    + 'no element of the scene may name the product or stand in for it (the decor holds the product, it never describes it); '
    + 'the display of the product shows exactly what the photograph shows: its value never changes, so a scene never describes another figure on it; '
    + 'the headline is added afterwards by Nordla, so the scene holds no text.';
}

// ---- the devices: the words that name an object, checked in every TEXT of a proposal or of a composition (not only in the list of elements)
// A French "tablette" is a shelf unless it is qualified (tactile, numérique...): only the qualified phrase is a device. A "montre connectée" is a device (a smartwatch), not a cable that is connected.
const DEVICE_RE = /(?<![\p{L}])(phones?|smartphones?|handsets?|telephones?|t[ée]l[ée]phones?|devices?|appareils?|gadgets?|tablets?|laptops?|computers?|ordinateurs?|smartwatch(?:es)?|headphones?|earphones?|earbuds?|[ée]couteurs?)(?![\p{L}])/giu;
const DEVICE_PHRASE = /(?<![\p{L}])(montres?\s+connect[ée]es?|montres?\s+intelligentes?|connected\s+watch(?:es)?|tablettes?\s+(?:tactiles?|num[ée]riques?|graphiques?|[ée]lectroniques?)|ordinateurs?\s+portables?)(?![\p{L}])/giu;
const NEGATION = /(?<![\p{L}])(without|never|no|not|nor|neither|sans|pas|aucun|aucune|jamais|non|ni)(?![\p{L}])/iu;
const clauses = (t) => String(t ?? '').replace(/[‘’ʼ]/g, "'").split(/[.;:!?]|\s[—–-]\s|—|–/).map((s) => s.trim()).filter(Boolean);
const singular = (w) => w.toLowerCase().replace(/\s+/g, ' ').replace(/s$/, '');
const withoutDevicePhrases = (cl) => cl.replace(DEVICE_PHRASE, ' ');

/** The device words found in a text, except those a permission lets through and those that a negation excludes ("no phone", "pas de téléphone"). */
export function deviceWordsIn(text, permissions = []) {
  const ok = new Set([...liftedWords(permissions)].map(singular)); const found = new Set();
  const scan = (re, cl, plain) => { for (const m of cl.matchAll(re)) { const w = singular(m[1]); if (ok.has(w)) continue; if (NEGATION.test(cl.slice(Math.max(0, m.index - 40), m.index))) continue; found.add(plain ?? w); } };
  for (const cl of clauses(text)) { scan(DEVICE_PHRASE, cl); scan(DEVICE_RE, withoutDevicePhrases(cl)); }
  return [...found];
}

// ---- what the permission does NOT allow, and what the cable rule forbids: checked in every text of a proposal or of a composition (opt-in: the AD route)
const PHONE_RE = /(?<![\p{L}])(phones?|smartphones?|handsets?|telephones?|t[ée]l[ée]phones?)(?![\p{L}])/iu;
const SCREEN_ON = [
  /(?<![\p{L}])(screen|[ée]cran)\s+(?:is\s+|est\s+)?(on|lit|glowing|illuminated|bright|active|allum[ée]e?s?|[ée]clair[ée]e?s?|actif|displaying|showing)(?![\p{L}])/iu,
  /(?<![\p{L}])(lit|glowing|illuminated|turned[- ]on|switched[- ]on|powered[- ]on|allum[ée]e?s?|[ée]clair[ée]e?s?)\s+(?:up\s+)?(smartphones?|phones?|screens?|[ée]crans?|t[ée]l[ée]phones?)(?![\p{L}])/iu,
  /(?<![\p{L}])(smartphones?|phones?|t[ée]l[ée]phones?)\s+(?:is\s+|est\s+)?(on|lit|glowing|turned on|allum[ée]e?s?|active)(?![\p{L}])/iu,
];
const CABLE_ISH = /(?<![\p{L}])(cables?|c[âa]bles?|cords?|leads?|connectors?|connecteurs?|plugs?|prises?|usb)(?![\p{L}])/iu;
const CONNECTED = /(?<![\p{L}])(plugged|branch[ée]e?s?|attached\s+to|linked\s+(?:to|with)|hooked\s+up|reli[ée]e?s?|raccord[ée]e?s?|connected\s+(?:to|with|via)|connect[ée]e?s?\s+(?:[àa]|au|aux|avec|par))(?![\p{L}])|(?<![\p{L}])(charging|recharg\w+)\s+(the\s+|a\s+|le\s+|un\s+)?(smartphones?|phones?|t[ée]l[ée]phones?)(?![\p{L}])|(?<![\p{L}])(smartphones?|phones?|t[ée]l[ée]phones?)\s+(?:is\s+|est\s+)?(charging|en\s+charge)(?![\p{L}])/iu;
// "ready to be plugged", "prêt à être branché": a possibility, not a connection
const POTENTIAL = /(?:pr[êe]t(?:e|s|es)?\s+[àa](?:\s+[êe]tre)?|ready\s+to(?:\s+be)?|can\s+be|could\s+be|peut(?:\s+[êe]tre)?|pour\s+[êe]tre|designed\s+to\s+be|con[çc]u(?:e|s|es)?\s+pour\s+[êe]tre|waiting\s+to\s+be)\s*$/iu;

/** Every limit of the scene in one place, for ONE text: a device word (unless the campaign allows it), the permitted smartphone's screen ON, a cable that is CONNECTED to something. A negation excludes ("not plugged", "sans être branché"). */
export function sceneLimitViolations(text, { permissions = [], devices = true } = {}) {
  const out = [];
  const dw = devices ? deviceWordsIn(text, permissions) : []; // ONE finding per text, naming every device word
  if (dw.length) out.push({ rule: 'DEVICE_IN_THE_SCENE', message: `the text puts ${dw.join(', ')} in the scene: this campaign does not allow it (see WHAT THE COMPOSITION WILL ENFORCE)` });
  const phoneAllowed = permissions.some((id) => PERMISSIONS[id]?.lifts_words?.includes('smartphone'));
  for (let cl of clauses(text)) {
    cl = withoutDevicePhrases(cl); // "montre connectée" is a device, never a connection
    const before = (re) => { const m = cl.match(re); return m ? cl.slice(Math.max(0, m.index - 40), m.index) : ''; };
    if (phoneAllowed && PHONE_RE.test(cl)) { const hit = SCREEN_ON.map((re) => ({ re, m: cl.match(re) })).find((x) => x.m); if (hit && !NEGATION.test(cl.slice(Math.max(0, hit.m.index - 40), hit.m.index))) out.push({ rule: 'PERMITTED_DEVICE_SCREEN_ON', message: `the text shows the smartphone with its screen on (${cl.slice(0, 80)}): this campaign allows it only with the screen OFF or out of the frame` }); }
    if ((CABLE_ISH.test(cl) || PHONE_RE.test(cl)) && CONNECTED.test(cl) && !NEGATION.test(before(CONNECTED)) && !POTENTIAL.test(before(CONNECTED))) out.push({ rule: 'CABLE_CONNECTED', message: `the text connects something to the product's cable (${cl.slice(0, 80)}): the cable stays unplugged, in its photographed pose` });
  }
  return out;
}

// ---- the figure on the product's display: the photograph shows ONE value (its pixels are protected); a scene that describes another one is not usable
const FIG = /(\d[\d.,]*)\s?%/g;
export const figuresIn = (text) => [...String(text ?? '').matchAll(FIG)].map((m) => `${m[1]}%`);
/** The percentages the product's display shows on the photograph (from the observations given to the text calls). Empty when the product shows none: the rule is then off. */
export function displayedFiguresOf(productFacts) {
  const items = (productFacts?.visible_on_the_photograph ?? []).map((i) => i?.item ?? i);
  return new Set(items.flatMap((t) => figuresIn(t)));
}
/** The percentages of a text that the display does NOT show. */
export const foreignFigures = (text, displayed) => (displayed && displayed.size ? figuresIn(text).filter((f) => !displayed.has(f)) : []);

// ---- a headline never promises a duration or an autonomy that no verified fact gives ("toute la journée", "all day", "24 h", several charges)
const DURATION_PROMISE = /(?<![\p{L}])(toute\s+la\s+(?:journ[ée]e|semaine|nuit)|journ[ée]e\s+enti[èe]re|all\s+(?:day|week|night)|(?:one|a)\s+whole\s+day|\d+\s?(?:h|heures?|hours?|jours?|days?)|plusieurs\s+(?:recharges?|charges?)|(?:several|multiple)\s+charges?)(?![\p{L}])/iu;
const DURATION_FACT = /(autonom|dur[ée]e|heures?|hours?|journ[ée]e|all\s+day|jours?|days?|recharges?)/iu;
/** The duration promise a text makes, unless a VERIFIED fact states a duration or an autonomy (verifiedFacts: [{ id, claim }]). */
export function unverifiedDurationIn(text, verifiedFacts = []) {
  const m = String(text ?? '').match(DURATION_PROMISE);
  if (!m) return null;
  return (verifiedFacts ?? []).some((f) => DURATION_FACT.test(String(f?.claim ?? ''))) ? null : m[0];
}
