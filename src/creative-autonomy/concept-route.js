// CREATIVE ROUTE IN THREE CALLS (2026-11-08): UNDERSTAND the product and the public, then DEVELOP proposals from rapprochements Nordla itself found, then COMPARE them (blind, with other proposals) and retain one.
// The retained proposal goes to the composition WORD FOR WORD (ad-composition.js, option `concept`). The code writes no scene, no theme, no example and adds no lexical guard: only the structure of the answers is checked.
// The ranking of the model and the field concept_conserve are INDICATIONS for the owner, never proof of quality or of fidelity to the idea.
import { createHash } from 'node:crypto';
import { obj, text, word, list, renderContract } from '../creative-brain/contract.js';
import { STARTING_POINTS } from './ad-composition.js';
import { PRODUCT_UNCHANGEABLE, VERIFIED_FACTS_ONLY } from './concept-creation.js';
import { ask } from './reference-direction.js';

export const ROUTE_MAX_OUTPUT_TOKENS = Object.freeze({ understand: 2400, develop: 3800, compare: 2600 });
const free = (max) => text({ max, fit: true });
export const BASIS = Object.freeze({ VERIFIED_FACT: 'VERIFIED_FACT', VISIBLE_ON_PHOTO: 'VISIBLE_ON_PHOTO', INTERPRETATION: 'INTERPRETATION' });
export const LEVEL = Object.freeze({ VERY_LOW: 'VERY_LOW', LOW: 'LOW', MEDIUM: 'MEDIUM', HIGH: 'HIGH', VERY_HIGH: 'VERY_HIGH' });
export const CRITERIA = Object.freeze(['harmony', 'relevance', 'desirability', 'originality', 'feasibility']);

export const understandSpec = () => obj({
  characteristics: list(obj({ characteristic: free(200), basis: word(BASIS), why_it_can_interest: free(200) }), { min: 3, max: 6 }),
  public_needs: list(free(200), { min: 3, max: 5 }),
  standing: free(300),
  rapprochements: list(obj({ domain: free(60), link: free(220) }), { min: 6, max: 8 }),
});

export const developSpec = (factIds = []) => obj({
  proposals: list(obj({
    name: free(60), from_rapprochement: free(80), starting_point: word(STARTING_POINTS), idea: free(520), link_to_product: free(260), speaks_to_the_public: free(260), headline: free(100),
    supported_by: list(word(Object.fromEntries(factIds.map((i) => [i, i]))), { min: 0, max: 4 }),
  }), { min: 4, max: 4 }),
  how_they_differ: free(260),
});

export const compareSpec = (ids) => {
  const level = word(LEVEL); const idWord = word(Object.fromEntries(ids.map((i) => [i, i])));
  return obj({
    scores: list(obj({ id: idWord, ...Object.fromEntries(CRITERIA.map((c) => [c, level])), note: free(240) }), { min: ids.length, max: ids.length }),
    choice: idWord, why_this_one: free(400),
  });
};

/** The sentence about the photograph: true when an image is sent with the call (trials), false in the delivered text-only path (the product is then described by its facts and by what is visible on the photograph). */
export const SEEN = (photo) => (photo ? 'You are shown the PHOTOGRAPH of one product (image labelled PRODUCT)' : 'You are NOT shown a photograph: the product is described by product_facts (its measured appearance and what is visible on the photograph) and by verified_facts');
const OUTPUT_LINE = 'Return ONLY one JSON object, described exactly by these lines (Nordla refuses an answer that does not follow them):';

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

export function developInstruction({ brief, productFacts, verifiedFacts, sceneProhibitions = [], understanding, photo = true, hints = [] }) {
  const spec = developSpec(verifiedFacts.map((f) => f.id));
  const system = [
    'You are the Nordla creative director. ' + SEEN(photo) + ' and what you understood of it and of the public (user.understanding). Write everything in French (fr-BE), in the voice of the brand (brief.merchant_voice).',
    'Choose, among the rapprochements of the understanding, the four that give the most DIFFERENT universes and that suit best this product and the public of the campaign (several rapprochements may be combined; none is imposed). Develop each into a complete commercial proposal: the universe and decor, the place and the presentation of the product, the light and the mood, and the headline you imagine. Each proposal must be different in kind from the others, not in colour or in material, and none is required to be unusual: a familiar universe is allowed if the idea is strong.',
    'Each proposal says from which rapprochement it comes, why it comes from THIS product, and why it speaks to the public of the campaign.',
    PRODUCT_UNCHANGEABLE, VERIFIED_FACTS_ONLY,
    OUTPUT_LINE, ...renderContract(spec, 'answer'),
    'how_they_differ says how the four differ in kind. Be concise: respect the lengths, an answer that is cut off is refused.',
    ...(hints.length ? ['A previous answer was refused for these reasons: fix exactly these, keep the rest:', ...hints.map((h) => `- ${h}`)] : []),
  ].join('\n');
  return { system, user: JSON.stringify({ brief, product_facts: productFacts, verified_facts: verifiedFacts, scene_prohibitions: sceneProhibitions, understanding }), max_output_tokens: ROUTE_MAX_OUTPUT_TOKENS.develop };
}

export function compareInstruction({ brief, productFacts, sceneProhibitions = [], proposals, photo = true, hints = [] }) {
  const ids = proposals.map((p) => p.id); const spec = compareSpec(ids);
  const system = [
    'You are the Nordla creative director. ' + SEEN(photo) + ' and several advertising proposals for one campaign (user.proposals). You do not know where they come from. Write everything in French (fr-BE).',
    'Compare them for real. For EACH proposal give a level (VERY_LOW, LOW, MEDIUM, HIGH, VERY_HIGH) on five criteria: harmony (does the universe belong with THIS product: its form, colours, materials, function), relevance (does it speak to the public and the objective of the brief), desirability (would it make the product desirable and give a reason to look at it or to buy it), originality (is it a fresh idea rather than the first scene that comes to mind) and feasibility (can it be made with the real product placed as photographed and never transformed, in a light compatible with the photograph, within scene_prohibitions). Use the whole scale: do not give every proposal the same levels, and do not be generous; all of them may be weak.',
    'Do not prefer a proposal, and do not penalise one, because of the kind of universe it uses (a familiar place can be strong if the idea is strong; an unusual one can be empty). Judge the idea and how much it shows of the product.',
    'Then retain the ONE proposal you consider the strongest for this campaign (choice) and say why (why_this_one), comparing it with the closest alternative. note gives, for each proposal, its main strength or weakness in one sentence.',
    PRODUCT_UNCHANGEABLE,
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
export const SHOWN = Object.freeze(['name', 'starting_point', 'idea', 'link_to_product', 'speaks_to_the_public', 'headline', 'supported_by']);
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

export const runDevelop = ({ complete, brief, productFacts, verifiedFacts, sceneProhibitions, understanding, photo = true, maxRepairs = 1 }) => ask({
  complete, stage: 'IDEAS_DEVELOP', spec: developSpec(verifiedFacts.map((f) => f.id)), maxRepairs,
  build: (hints) => developInstruction({ brief, productFacts, verifiedFacts, sceneProhibitions, understanding, photo, hints }), violationsOf: () => [],
});

/** Structure only: each id is scored exactly once. */
export const runCompare = ({ complete, brief, productFacts, sceneProhibitions, proposals, photo = true, maxRepairs = 1 }) => ask({
  complete, stage: 'IDEAS_COMPARE', spec: compareSpec(proposals.map((p) => p.id)), maxRepairs,
  build: (hints) => compareInstruction({ brief, productFacts, sceneProhibitions, proposals, photo, hints }),
  violationsOf: (v) => {
    const seen = new Map(); for (const s of v?.scores ?? []) seen.set(s.id, (seen.get(s.id) ?? 0) + 1);
    return proposals.filter((p) => seen.get(p.id) !== 1).map((p) => ({ field: 'scores', rule: 'EVERY_PROPOSAL_SCORED_ONCE', message: `scores must contain ${p.id} exactly once` }));
  },
});
