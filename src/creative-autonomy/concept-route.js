// CREATIVE ROUTE IN THREE CALLS (2026-11-08): UNDERSTAND the product and the public, then DEVELOP proposals from rapprochements Nordla itself found, then COMPARE them (blind, with other proposals) and retain one.
// The retained proposal goes to the composition WORD FOR WORD (ad-composition.js, option `concept`). The code writes no scene, no theme, no example and adds no lexical guard: only the structure of the answers is checked.
// The ranking of the model and the field concept_conserve are INDICATIONS for the owner, never proof of quality or of fidelity to the idea.
import { createHash } from 'node:crypto';
import { obj, text, word, list, renderContract } from '../creative-brain/contract.js';
import { STARTING_POINTS } from './ad-composition.js';
import { PRODUCT_UNCHANGEABLE, VERIFIED_FACTS_ONLY } from './concept-creation.js';
import { ask } from './reference-direction.js';
import { compositionConstraints, sceneLimitViolations, unverifiedDurationIn } from './scene-permissions.js';
import { headlineProblem } from './stage-contract.js';

export const ROUTE_MAX_OUTPUT_TOKENS = Object.freeze({ understand: 2400, develop: 4800, develop_patch: 2400, compare: 3000 }); // develop_patch: a repair answers a few patches, not four proposals // develop and compare carry three and two more fields per proposal (use situation, brief fit)
const free = (max) => text({ max, fit: true });
export const BASIS = Object.freeze({ VERIFIED_FACT: 'VERIFIED_FACT', VISIBLE_ON_PHOTO: 'VISIBLE_ON_PHOTO', INTERPRETATION: 'INTERPRETATION' });
export const LEVEL = Object.freeze({ VERY_LOW: 'VERY_LOW', LOW: 'LOW', MEDIUM: 'MEDIUM', HIGH: 'HIGH', VERY_HIGH: 'VERY_HIGH' });
export const CRITERIA = Object.freeze(['harmony', 'relevance', 'desirability', 'originality', 'feasibility']);
// BRIEF FIT (2026-11-14): does the scene, as a customer would SEE it, answer what the brief asks (a real need, why the product is carried, what its own cable brings)? Judged on the visible description only, never on the title or the argument.
export const NONE_CHOICE = 'NONE'; // a valid answer of the comparison: no proposal answers the brief; the route stops before the composition
export const CUES = Object.freeze({ ALL: 'ALL', SOME: 'SOME', NONE: 'NONE' });
export const BRIEF_FIT_MIN = 'HIGH'; // a proposal is retained only at HIGH or VERY_HIGH
const LEVEL_ORDER = ['VERY_LOW', 'LOW', 'MEDIUM', 'HIGH', 'VERY_HIGH'];
const atLeast = (level, min) => LEVEL_ORDER.indexOf(level) >= LEVEL_ORDER.indexOf(min);

export const understandSpec = () => obj({
  characteristics: list(obj({ characteristic: free(200), basis: word(BASIS), why_it_can_interest: free(200) }), { min: 3, max: 6 }),
  public_needs: list(free(200), { min: 3, max: 5 }),
  standing: free(300),
  rapprochements: list(obj({ domain: free(60), link: free(220) }), { min: 6, max: 8 }),
});

export const developSpec = (factIds = []) => obj({
  proposals: list(obj({
    name: free(60), from_rapprochement: free(80), starting_point: word(STARTING_POINTS), need: free(200), idea: free(520), visible_cues: free(300), cable_role: free(240), link_to_product: free(260), speaks_to_the_public: free(260), headline: free(100),
    supported_by: list(word(Object.fromEntries(factIds.map((i) => [i, i]))), { min: 0, max: 4 }),
  }), { min: 4, max: 4 }),
  how_they_differ: free(260),
});

export const compareSpec = (ids) => {
  const level = word(LEVEL); const idWord = word(Object.fromEntries(ids.map((i) => [i, i]))); const choiceWord = word(Object.fromEntries([...ids, NONE_CHOICE].map((i) => [i, i])));
  return obj({
    scores: list(obj({ id: idWord, ...Object.fromEntries(CRITERIA.map((c) => [c, level])), cues_in_scene: word(CUES), brief_fit: level, note: free(240) }), { min: ids.length, max: ids.length }),
    choice: choiceWord, why_this_one: free(400),
  });
};

/** The sentence about the photograph: true when an image is sent with the call (trials), false in the delivered text-only path (the product is then described by its facts and by what is visible on the photograph). */
export const SEEN = (photo) => (photo ? 'You are shown the PHOTOGRAPH of one product (image labelled PRODUCT)' : 'You are NOT shown a photograph: the product is described by product_facts (its measured appearance and what is visible on the photograph) and by verified_facts');
const OUTPUT_LINE = 'Return ONLY one JSON object, described exactly by these lines (Nordla refuses an answer that does not follow them):';

/** The limits the composition will enforce, told to the DEVELOP and COMPARE steps (scene-permissions.js builds them, campaign permissions included). */
export const COMPOSITION_CONSTRAINTS = compositionConstraints();

export function understandInstruction({ brief, productFacts, verifiedFacts, photo = true, hints = [] }) {
  const system = [
    'You are the Nordla creative director. ' + SEEN(photo) + ' and a campaign defined in the brief. This is the first step: you UNDERSTAND, you do not imagine any scene yet. Write everything in French (fr-BE).',
    'characteristics: three to six characteristics of THIS product that an advertisement can use (its function, its technology, its form, its colours, its materials and finish, its details, its use). For each, basis says where it comes from: VERIFIED_FACT (it is in verified_facts), VISIBLE_ON_PHOTO (you see it on the photograph) or INTERPRETATION (you infer it). why_it_can_interest says what it can mean for the public of the campaign.',
    'public_needs: what the public of the brief needs, wants or feels in relation to this kind of product, as needs, desires and feelings. Do not describe where or when they live: places are not needs. Do not deduce tastes from an age alone; when brief.audience is null, the public is not defined: say so and do not invent one.',
    'standing: what, if anything, sets this product apart in its category. Do NOT claim that it is unique, the best or exceptional: an advertisement can make a product desirable without claiming that. You may answer that nothing sets it apart and that its appeal lies elsewhere. Never compare it to a named competitor.',
    'rapprochements: six to eight rapprochements between this product (or what it gives its owner) and something else, each from a DIFFERENT field of human experience or of the world (domain), with the link in one sentence. Two rapprochements from the same field are not different. Do not describe a scene: a rapprochement is a way of looking at the product.',
    VERIFIED_FACTS_ONLY,
    OUTPUT_LINE, ...renderContract(understandSpec(), 'answer'),
    'Be concise: respect the lengths, an answer that is cut off is refused.',
    ...(hints.length ? ['A previous answer was refused for these reasons: fix exactly these, keep the rest:', ...hints.map((h) => `- ${h}`)] : []),
  ].join('\n');
  return { system, user: JSON.stringify({ brief, product_facts: productFacts, verified_facts: verifiedFacts }), max_output_tokens: ROUTE_MAX_OUTPUT_TOKENS.understand };
}

export function developInstruction({ brief, productFacts, verifiedFacts, sceneProhibitions = [], understanding, photo = true, hints = [], permissions = [], previous = null, patchFields = null }) {
  const spec = developSpec(verifiedFacts.map((f) => f.id));
  const system = [
    'You are the Nordla creative director. ' + SEEN(photo) + ' and what you understood of it and of the public (user.understanding). Write everything in French (fr-BE), in the voice of the brand (brief.merchant_voice).',
    'Each proposal STARTS from a situation of use. Pick, in user.understanding.public_needs, the need that the proposal shows, and imagine a situation in which the public has that need and this product answers it (several proposals may show different needs, or different situations of the same need). The rapprochements of the understanding may help to stage a situation, as a way of looking at it; they are never the starting point, and a proposal with no situation of use does not answer the brief. Develop each into a complete commercial proposal: the situation and decor, the place and the presentation of the product, the light and the mood, and the headline you imagine. The four proposals must be different in kind from each other (a different need or a different situation), not in colour or in material, and none is required to be unusual: a familiar universe is allowed if the idea is strong.',
    'Fill for EACH proposal: need (the need of the public, taken from public_needs, that this proposal shows, in your words); visible_cues (what a customer would SEE in the scene, without reading any text or headline, that lets them understand this need: EVERY cue must also be written in idea, because the comparison checks the cues against the scene description and a cue that is only listed here does not count); cable_role (what the product\'s own integrated cable shows, or lets the customer understand, in this situation: it may stay unplugged if the scene makes clear what it is for here). Write AUCUN in visible_cues or in cable_role when nothing visible shows it: an honest AUCUN is better than a cue that is not in the scene.',
    'Each proposal also says from which rapprochement it comes (or that it comes from none), why it comes from THIS product, and why it speaks to the public of the campaign.',
    'headline: the headline you imagine is reused as written by the composition: in French (fr-BE), at most 8 words and 60 characters, no figure, exact on the facts. A longer headline is refused here.',
    compositionConstraints({ permissions }), PRODUCT_UNCHANGEABLE, VERIFIED_FACTS_ONLY,
    patchFields ? 'The fields of the answer are described by these lines; a patch value must respect the line of its field:' : OUTPUT_LINE, ...renderContract(spec, 'answer'),
    'how_they_differ says how the four differ in kind. Be concise: respect the lengths, an answer that is cut off is refused.',
    ...(hints.length ? ['A previous answer was refused for these reasons: fix exactly these, keep the rest:', ...hints.map((h) => `- ${h}`)] : []),
    ...(hints.length && previous && patchFields ? ['THIS IS A CORRECTION OF A REFUSED ANSWER (user.previous_answer). Answer with patches ONLY, for the fields named in the refusals above and in the answer format at the end: you do not return the other fields, you do not change them and you do not touch the other fields of the same proposal, Nordla keeps them exactly as they are. A refused headline is rewritten in French, at most 8 words and 60 characters, no figure, no number, and no promise that the verified facts do not give (a duration, an autonomy, a number of charges); a refused text keeps its meaning.'] : []),
  ].join('\n');
  return { system, user: JSON.stringify({ brief, product_facts: productFacts, verified_facts: verifiedFacts, scene_prohibitions: sceneProhibitions, understanding, ...(hints.length && previous && patchFields ? { previous_answer: previous } : {}) }), max_output_tokens: patchFields ? ROUTE_MAX_OUTPUT_TOKENS.develop_patch : ROUTE_MAX_OUTPUT_TOKENS.develop };
}

export function compareInstruction({ brief, productFacts, sceneProhibitions = [], proposals, photo = true, hints = [], permissions = [] }) {
  const ids = proposals.map((p) => p.id); const spec = compareSpec(ids);
  const system = [
    'You are the Nordla creative director. ' + SEEN(photo) + ' and several advertising proposals for one campaign (user.proposals). You do not know where they come from. Write everything in French (fr-BE).',
    'Compare them for real. For EACH proposal give a level (VERY_LOW, LOW, MEDIUM, HIGH, VERY_HIGH) on five criteria: harmony (does the universe belong with THIS product: its form, colours, materials, function), relevance (does it speak to the public and the objective of the brief), desirability (would it make the product desirable and give a reason to look at it or to buy it), originality (is it a fresh idea rather than the first scene that comes to mind) and feasibility (can it be made with the real product placed as photographed and never transformed, in a light compatible with the photograph, within scene_prohibitions). Use the whole scale: do not give every proposal the same levels, and do not be generous; all of them may be weak.',
    'Do not prefer a proposal, and do not penalise one, because of the kind of universe it uses (a familiar place can be strong if the idea is strong; an unusual one can be empty). Judge the idea and how much it shows of the product.',
    'Two more judgments for EACH proposal, made ONLY on what a customer would SEE: the scene description (idea), the need it shows (need), the cues announced (visible_cues) and the role of the cable (cable_role). The name, the headline and the arguments of a proposal are not shown to you: nothing written about a scene can make up for what the scene does not show, and a generic decor stays generic whatever it is called. cues_in_scene: ALL when every cue announced in visible_cues is really written in idea, SOME when only part of them is, NONE when none is or when visible_cues is AUCUN. brief_fit: how well the scene, as a customer would see it, answers what the brief asks (brief.objective and brief.audience): a real need of the public is staged, the place and the objects help to understand why one carries this product, and the benefit of its integrated cable can be understood. A decor that could present any other object just as well does not answer the brief, and brief_fit cannot be above LOW when cues_in_scene is NONE.',
    'Then retain the ONE proposal you consider the strongest for this campaign (choice) and say why (why_this_one), comparing it with the closest alternative, but ONLY if its brief_fit is HIGH or VERY_HIGH. If no proposal answers the brief, choice is NONE and why_this_one says why, in terms of what a customer would see: NONE is a valid and expected answer, never choose a proposal to avoid it. note gives, for each proposal, its main strength or weakness in one sentence.',
    compositionConstraints({ permissions }), PRODUCT_UNCHANGEABLE,
    OUTPUT_LINE, ...renderContract(spec, 'answer'),
    'Be concise: respect the lengths, an answer that is cut off is refused.',
    ...(hints.length ? ['A previous answer was refused for these reasons: fix exactly these, keep the rest:', ...hints.map((h) => `- ${h}`)] : []),
  ].join('\n');
  return { system, user: JSON.stringify({ brief, product_facts: productFacts, scene_prohibitions: sceneProhibitions, proposals }), max_output_tokens: ROUTE_MAX_OUTPUT_TOKENS.compare };
}

/** What the DEVELOP call receives of an earlier understanding when that understanding contained claims that no verified fact supports: only what is an INTERPRETATION by Nordla (the needs of the public and the rapprochements), word for word and labelled.
 *  Facts stay in verified_facts, observations in the photograph and product_facts.visible_on_the_photograph. The characteristics, their "why it interests" and the "standing" are NOT passed on (they carried claims such as several charges, a day of autonomy, laptop compatibility). Nothing is rewritten. */
export const interpretationsOnly = (understanding) => ({
  status: 'INTERPRETATIONS_OF_AN_EARLIER_STEP_NOT_FACTS',
  rule: 'These are interpretations by Nordla, not facts and not promises. The facts are verified_facts. The observations are the photograph and product_facts.visible_on_the_photograph (not confirmed by the owner).',
  public_needs: understanding.public_needs,
  rapprochements: understanding.rapprochements,
});

/** The fields every proposal shows in the comparison: the same shape for the new proposals and for the archived concepts (taken word for word). */
// the comparison sees the scene and what it shows, NOT the name, the headline or the arguments (they cannot make up for a generic decor)
export const SHOWN = Object.freeze(['starting_point', 'idea', 'need', 'visible_cues', 'cable_role', 'supported_by']);
export const shownProposal = (id, p) => ({ id, ...Object.fromEntries(SHOWN.map((k) => [k, p[k]])) });

/** A deterministic order that hides the origin: the same inputs always give the same order, and it does not follow new / archived. */
export function blindList(entries, seed) {
  const key = (e) => createHash('sha256').update(`${seed}|${e.origin}|${e.index}`).digest('hex');
  return [...entries].sort((a, b) => (key(a) < key(b) ? -1 : 1)).map((e, i) => ({ ...e, id: `P${i + 1}` }));
}

export const runUnderstand = ({ complete, brief, productFacts, verifiedFacts, photo = true, maxRepairs = 1 }) => ask({
  complete, stage: 'IDEAS_UNDERSTAND', spec: understandSpec(), maxRepairs,
  build: (hints) => understandInstruction({ brief, productFacts, verifiedFacts, photo, hints }), violationsOf: () => [],
});

/** What the proposals must already respect at the step where they are written (so a defect is repaired where it is born, not after the choice): the headline rules and the device limit, in the proposal's OWN texts. */
export const AD_DEVELOP_REPAIRS = 2; // the first repair, and a second and LAST one, each limited to the fields still refused
const figureIn = (t) => (String(t ?? '').match(/\d[\d\s.,]*\d|\d/) ?? [''])[0];
export const developViolations = (v, { permissions = [], verifiedFacts = [] } = {}) => {
  const out = [];
  (v?.proposals ?? []).forEach((p, i) => {
    const hp = headlineProblem(p?.headline, { personalisation_offered: false });
    if (hp) out.push({ field: `proposals[${i}].headline`, rule: hp, passage: hp === 'HEADLINE_HAS_A_FIGURE' ? `${p.headline} (figure: "${figureIn(p.headline)}")` : p.headline, message: `the headline is refused (${hp}): at most 8 words and 60 characters, no figure, no invented claim` });
    const dur = unverifiedDurationIn(p?.headline, verifiedFacts);
    if (dur) out.push({ field: `proposals[${i}].headline`, rule: 'HEADLINE_PROMISES_A_DURATION', passage: p.headline, message: `the headline promises "${dur}": no verified fact gives a duration or an autonomy` });
    // the scene texts only: a need may speak of devices ("three devices to charge")
    for (const f of ['idea', 'visible_cues', 'cable_role']) for (const v of sceneLimitViolations(p?.[f], { permissions })) out.push({ field: `proposals[${i}].${f}`, rule: v.rule, passage: v.passage, message: `${f}: ${v.message}` });
  });
  return out;
};

// enforce (default false): the headline limit and the scene limits are held at this step only when the caller asks (the AD route does); the trial scripts keep what they always had
export const runDevelop = ({ complete, brief, productFacts, verifiedFacts, sceneProhibitions, understanding, photo = true, maxRepairs = 1, permissions = [], enforce = false }) => ask({
  // patchRepair (only when enforced, i.e. the AD route): a repair answers patches for the refused fields ONLY, and only those fields (no sibling text of the same proposal)
  complete, stage: 'IDEAS_DEVELOP', spec: developSpec(verifiedFacts.map((f) => f.id)), maxRepairs, patchRepair: enforce, patchSiblings: false,
  build: (hints, previous, patchFields) => developInstruction({ brief, productFacts, verifiedFacts, sceneProhibitions, understanding, photo, hints, permissions, previous, patchFields }), violationsOf: (v) => (enforce ? developViolations(v, { permissions, verifiedFacts }) : []),
});

/** Structure only: each id is scored exactly once. */
export const runCompare = ({ complete, brief, productFacts, sceneProhibitions, proposals, photo = true, maxRepairs = 1, permissions = [] }) => ask({
  complete, stage: 'IDEAS_COMPARE', spec: compareSpec(proposals.map((p) => p.id)), maxRepairs,
  build: (hints) => compareInstruction({ brief, productFacts, sceneProhibitions, proposals, photo, hints, permissions }),
  violationsOf: (v) => {
    const seen = new Map(); for (const s of v?.scores ?? []) seen.set(s.id, (seen.get(s.id) ?? 0) + 1);
    const out = proposals.filter((p) => seen.get(p.id) !== 1).map((p) => ({ field: 'scores', rule: 'EVERY_PROPOSAL_SCORED_ONCE', message: `scores must contain ${p.id} exactly once` }));
    if (out.length) return out;
    // structural consistency of the model's OWN judgments (nothing lexical, no artistic rule): the cues must be in the scene for a fit above LOW, and only a fitting proposal may be retained
    for (const s of v.scores) if (s.cues_in_scene === CUES.NONE && atLeast(s.brief_fit, 'MEDIUM')) out.push({ field: 'scores', rule: 'BRIEF_FIT_WITHOUT_CUES', message: `${s.id}: brief_fit cannot be above LOW when cues_in_scene is NONE` });
    const fitting = v.scores.filter((s) => atLeast(s.brief_fit, BRIEF_FIT_MIN));
    if (v.choice === NONE_CHOICE) { if (fitting.length) out.push({ field: 'choice', rule: 'NONE_WITH_A_FITTING_PROPOSAL', message: `choice is NONE but ${fitting.map((s) => s.id).join(', ')} has brief_fit ${BRIEF_FIT_MIN} or more: retain one, or lower the brief_fit you gave` }); }
    else { const fit = v.scores.find((s) => s.id === v.choice)?.brief_fit; if (!atLeast(fit, BRIEF_FIT_MIN)) out.push({ field: 'choice', rule: 'CHOICE_BELOW_BRIEF_FIT', message: `${v.choice} has brief_fit ${fit}: a proposal is retained only when its brief_fit is ${BRIEF_FIT_MIN} or VERY_HIGH, otherwise the choice is NONE` }); }
    return out;
  },
});
