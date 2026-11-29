// CAMPAIGN PERMISSION (a secondary smartphone), DISPLAY VALUE, HEADLINE AT THE DEVELOP STEP and PATCH REPAIR (2026-11-14). OFFLINE, test doubles and archived answers only.
// The archived answers are the four proposals and the P1 composition of the real Remax run cr-a782068b0dec (word for word, see the fixture README).
// What these tests show: the BEHAVIOUR OF THE CODE on those archived texts. What they do not show: what a real model writes when given the new rules (a paid run, not authorised by this file).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PERMISSION, permissionsOf, compositionConstraints, deviceWordsIn, displayedFiguresOf, foreignFigures } from '../src/creative-autonomy/scene-permissions.js';
import { developSpec, developInstruction, compareInstruction, developViolations } from '../src/creative-autonomy/concept-route.js';
import { adBriefOf, productFactsForAd, withholdProposals, runAdDecisions } from '../src/creative-autonomy/ad-route.js';
import { adViolations, adInstruction, runAdComposition } from '../src/creative-autonomy/ad-composition.js';
import { visibleSceneViolations } from '../src/creative-autonomy/visible-scene-check.js';
import { mergeScoped, patchable, pathOfField } from '../src/creative-autonomy/repair-patch.js';
import { loadAdProducts } from '../src/creative-autonomy/ad-products.js';
import { buildProductSheet } from '../src/creative-autonomy/product-sheet.js';
import { normalizeNearMisses } from '../src/creative-brain/contract.js';
import { adAnswerFor } from './fixtures/creative-autonomy/ad-text-double.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const FIX = join(ROOT, 'test', 'fixtures', 'creative-autonomy', 'ad-develop-archive');
const read = (n) => readFileSync(join(FIX, n), 'utf8');
const KIT = JSON.parse(readFileSync(join(ROOT, 'config', 'creator', 'palette-habb.json'), 'utf8'));
const FACT_IDS = ['capacity', 'power', 'integrated_cables', 'digital_display'];
const FACTS = FACT_IDS.map((id) => ({ id, claim: id }));
const DEV = normalizeNearMisses(developSpec(FACT_IDS), JSON.parse(read('remax-cr-a782068b0dec-develop-answer.json')));
const FIRST_TEXT = read('remax-cr-a782068b0dec-compose-first-answer-p1.json'); const REPAIR_TEXT = read('remax-cr-a782068b0dec-compose-model-repair-p1.json');
const FIRST = JSON.parse(FIRST_TEXT);
const entry = loadAdProducts().find('gid://shopify/Product/15500511084892'); const SHEET = buildProductSheet({ definition: entry.definition, snapshots: entry.snapshots, exam: null });
const PRODUCT_FACTS = productFactsForAd({ sheet: SHEET, variant: 'Bleu' });
const DISPLAYED = displayedFiguresOf(PRODUCT_FACTS);
const SMART = [PERMISSION.SECONDARY_SMARTPHONE];
const at = (name) => DEV.proposals.findIndex((p) => p.name.includes(name));
const CAFE = at('café'); const LUNCH = at('pause déjeuner'); const STATION = at('gare'); const COURSES = at('entre deux cours');
const rulesOf = (v) => v.map((x) => `${x.rule}:${x.field}`);
const minimal = (fields) => { const all = [...new Set(fields)]; return all.filter((f) => !all.some((g) => g !== f && (f.startsWith(`${g}.`) || f.startsWith(`${g}[`)))); };

test('PM-1 the permission lives in the CAMPAIGN: the default constraints keep every device out, a campaign that allows a secondary smartphone replaces only that entry, and the same words are told at DEVELOP, COMPARE and COMPOSE', () => {
  const def = compositionConstraints(); const perm = compositionConstraints({ permissions: SMART });
  assert.ok(def.includes('a phone, a case or any device') && !def.includes('THIS CAMPAIGN ALLOWS'));
  assert.ok(!perm.includes('a phone, a case or any device') && perm.includes('THIS CAMPAIGN ALLOWS, and only this one thing') && perm.includes('a smartphone may appear as a SECONDARY object'));
  for (const kept of ['a competing hero object', 'text, letters, logos or watermarks', 'a substitute for the product', 'never connected to anything', 'no hands or people', 'the display of the product shows exactly what the photograph shows']) assert.ok(perm.includes(kept), `still enforced with the permission: ${kept}`);
  assert.deepEqual(permissionsOf({ scene_permissions: [PERMISSION.SECONDARY_SMARTPHONE, 'UNKNOWN', PERMISSION.SECONDARY_SMARTPHONE] }), SMART, 'only registry ids, once');
  assert.deepEqual(permissionsOf({}), []); assert.deepEqual(permissionsOf(null), []);
  assert.deepEqual(adBriefOf({ public_facts: { merchant: 'HABB', objective: 'o', scene_permissions: SMART } }).scene_permissions, SMART);
  assert.ok(!('scene_permissions' in adBriefOf({ public_facts: { merchant: 'HABB', objective: 'o' } })), 'the next campaign starts again from the default rules');
  const dev = (p) => developInstruction({ brief: {}, productFacts: {}, verifiedFacts: FACTS, sceneProhibitions: [], understanding: {}, permissions: p }).system;
  const cmp = (p) => compareInstruction({ brief: {}, productFacts: {}, sceneProhibitions: [], proposals: [], permissions: p }).system;
  const ad = (p) => adInstruction({ kit: KIT, brief: {}, productFacts: {}, verifiedFacts: FACTS, placementOptions: null, permissions: p }).system;
  for (const f of [dev, cmp, ad]) { assert.ok(!f([]).includes('THIS CAMPAIGN ALLOWS') && f([]).includes('a phone, a case or any device')); assert.ok(f(SMART).includes('THIS CAMPAIGN ALLOWS') && !f(SMART).includes('a phone, a case or any device')); }
  assert.ok(dev([]).includes('at most 8 words and 60 characters'), 'the headline limit is told at the develop step');
});

test('PM-2 the device limit applies to the IDEA, the STRUCTURE and every text sent to the generator, not only to the list of elements; a negation excludes the object; the permission lifts the phone only', () => {
  const def = visibleSceneViolations(FIRST, { strict: true }).filter((v) => v.rule === 'DEVICE_IN_THE_SCENE').map((v) => v.field);
  for (const f of ['idea', 'structure', 'light']) assert.ok(def.includes(f), `${f} is checked`);
  assert.deepEqual(visibleSceneViolations(FIRST, { permissions: SMART, strict: true }).filter((v) => v.rule === 'DEVICE_IN_THE_SCENE'), [], 'the campaign permission lets the smartphone through');
  assert.deepEqual(deviceWordsIn('No phone, without any device, pas de téléphone, sans appareil.'), [], 'an excluded object is not in the scene');
  assert.deepEqual(deviceWordsIn('a tablet resting on the table', SMART), ['tablet'], 'the permission lifts the smartphone and nothing else');
  assert.deepEqual(deviceWordsIn('un smartphone éteint, écran vers le bas', SMART), []); assert.deepEqual(deviceWordsIn('un smartphone éteint'), ['smartphone']);
  // the list of elements keeps its own check, with the permission lifting the phone and its screen
  const withPhone = { ...FIRST, elements: [{ zone: 'FOREGROUND', element: 'A smartphone, screen off' }] };
  assert.ok(visibleSceneViolations(withPhone).some((v) => v.rule === 'ELEMENT_SUBSTITUTES_THE_PRODUCT'));
  assert.ok(!visibleSceneViolations(withPhone, { permissions: SMART }).some((v) => v.rule === 'ELEMENT_SUBSTITUTES_THE_PRODUCT'));
  // the proposals' own texts at the develop step
  const cafe = DEV.proposals[CAFE]; const station = DEV.proposals[STATION];
  assert.ok(cafe.idea.includes('smartphone')); assert.ok(station.idea.includes('Pas de téléphone'));
  assert.ok(developViolations(DEV).some((v) => v.rule === 'DEVICE_IN_THE_SCENE' && v.field === `proposals[${CAFE}].idea`), 'the café proposal puts a smartphone in its scene: refused by default');
  assert.ok(!developViolations(DEV, { permissions: SMART }).some((v) => v.rule === 'DEVICE_IN_THE_SCENE'), 'allowed for this campaign');
  assert.ok(!developViolations(DEV).some((v) => v.field.startsWith(`proposals[${STATION}]`) && v.rule === 'DEVICE_IN_THE_SCENE'), '"Pas de téléphone" excludes the object');
});

test('PM-3 the display keeps the value of the photograph: a proposal that describes 78 % or 42 % is withheld BEFORE the choice, and a composition that describes another value is refused', () => {
  assert.ok(DISPLAYED.has('100%'), `the Remax display shows 100% on the photograph: ${[...DISPLAYED]}`);
  assert.deepEqual(foreignFigures('l’affichage indique « 78% »', DISPLAYED), ['78%']); assert.deepEqual(foreignFigures('« 42 % » clignote', DISPLAYED), ['42%']); assert.deepEqual(foreignFigures('« 100 % » en vert', DISPLAYED), []);
  assert.deepEqual(foreignFigures('« 78% »', new Set()), [], 'a product that shows no figure: the rule is off');
  const { withheld, kept } = withholdProposals(DEV.proposals, DISPLAYED);
  assert.deepEqual(withheld.map((w) => [w.index, w.figures]), [[LUNCH, ['78%']], [STATION, ['42%']]], 'P2 (78 %) and P3 (42 %) are withheld with their figure');
  assert.deepEqual(kept.map((k) => k.index), [CAFE, COURSES], 'the café (100 %) and the covered passage (100 %) stay');
  const c = { ...FIRST, visible_link: 'The display reads 78% in green.' };
  assert.ok(adViolations(c, { placementOptions: null, displayed: DISPLAYED, permissions: SMART }).some((v) => v.rule === 'DISPLAY_VALUE_CHANGED' && v.field === 'visible_link'));
  assert.ok(!adViolations(FIRST, { placementOptions: null, displayed: DISPLAYED, permissions: SMART }).some((v) => v.rule === 'DISPLAY_VALUE_CHANGED'), 'the café composition keeps 100%');
});

test('PM-4 the HEADLINE is held to its limit where it is born (the develop step): the archived headline of P1 (nine words) is refused there, with the field named', () => {
  const v = developViolations(DEV, { permissions: SMART });
  assert.ok(v.some((x) => x.field === `proposals[${CAFE}].headline` && x.rule === 'HEADLINE_TOO_LONG'), rulesOf(v).join(' | '));
  assert.equal(DEV.proposals[CAFE].headline.split(/\s+/).length, 9);
  assert.ok(developViolations({ proposals: [{ ...DEV.proposals[CAFE], headline: 'Prête à 100 %' }] }, { permissions: SMART }).some((x) => x.rule === 'HEADLINE_HAS_A_FIGURE'));
  assert.ok(!developViolations({ proposals: [{ ...DEV.proposals[CAFE], headline: 'Prête quand tu pars.' }] }, { permissions: SMART }).length, 'a headline within the limit raises nothing');
});

// a text double of the route; every stage answers with the shared placeholder unless `override` gives its own answer
function harness(override = {}) {
  const calls = []; const seen = {};
  const complete = async (instr) => {
    const user = JSON.parse(instr.user); const a = adAnswerFor(instr.system, user); assert.ok(a); calls.push(a.stage); seen[a.stage] = { system: instr.system, user };
    return { text: JSON.stringify(override[a.stage] ? override[a.stage](user) : a.body), model: 'test-double', request_id: null, cost_eur: 0 };
  };
  const trace = []; const step = async (rec, fn) => { const e = { ...rec }; trace.push(e); const r = await fn(); Object.assign(e, { outcome: r.outcome, detail: r.detail }); return r.value; };
  const run = (permissions = []) => runAdDecisions({ complete, step, brief: { public_facts: { merchant: 'HABB, Namur', objective: 'o', audience: 'a', ...(permissions.length ? { scene_permissions: permissions } : {}) } }, productFacts: PRODUCT_FACTS, verifiedFacts: FACTS, placementOptions: { canvas_px: [1080, 1350], options: [{ product_position: 'LEFT_THIRD', product_framing: 'MEDIUM', box_share_of_frame: {}, fits_in_frame: true }] }, sceneProhibitions: [], kit: KIT, facts: null, profile: null, sheet: null, maxRepairs: 1 });
  return { calls, seen, trace, run };
}
// the archived proposals of the real run, their headlines replaced by a short placeholder (the headline is not what these flows test; PM-4 covers it)
const shortHeads = () => ({ proposals: DEV.proposals.map((p) => ({ ...p, headline: 'Un titre court' })), how_they_differ: 'Ils diffèrent.' });

test('PM-5 REPLAY of P1, P2, P3 (and P4) through the route: P2 and P3 are withheld before the comparison, only P1 and P4 are compared, P1 can be retained and reaches the composition with the campaign permission', async () => {
  const h = harness({ DEVELOP: shortHeads, COMPARE: (user) => ({ scores: user.proposals.map((p) => ({ id: p.id, harmony: 'HIGH', relevance: 'HIGH', desirability: 'MEDIUM', originality: 'MEDIUM', feasibility: 'HIGH', cues_in_scene: 'ALL', brief_fit: p.idea.includes('smartphone') ? 'HIGH' : 'MEDIUM', note: 'Une note.' })), choice: user.proposals.find((p) => p.idea.includes('smartphone')).id, why_this_one: 'La scène montre le besoin.' }) });
  const dec = await h.run(SMART);
  assert.deepEqual(h.calls, ['UNDERSTAND', 'DEVELOP', 'COMPARE', 'COMPOSE']);
  assert.equal(h.seen.COMPARE.user.proposals.length, 2, 'only the two proposals that keep the figure of the display are compared');
  assert.ok(h.seen.COMPARE.user.proposals.every((p) => !/78|42/.test(p.idea)));
  assert.deepEqual(dec.withheld.map((w) => w.figures), [['78%'], ['42%']]);
  assert.deepEqual(h.trace.find((t) => t.step === 'AD_DEVELOP').detail.withheld.map((w) => w.index), [LUNCH, STATION]);
  assert.ok(dec.chosen_proposal.idea.includes('smartphone'), 'P1 is the retained proposal');
  assert.ok(h.seen.COMPOSE.system.includes('THIS CAMPAIGN ALLOWS') && h.seen.COMPOSE.user.brief.scene_permissions.length === 1, 'the permission reaches the composition');
  // the same archived proposals WITHOUT the permission (another campaign): the smartphone is refused at the develop step, before anything else
  const other = harness({ DEVELOP: shortHeads });
  await assert.rejects(() => other.run([]), (e) => e.code === 'IDEAS_DEVELOP_REFUSED' && /DEVICE_IN_THE_SCENE/.test(e.message));
  assert.deepEqual(other.calls, ['UNDERSTAND', 'DEVELOP', 'DEVELOP', 'DEVELOP'], 'two repairs (the second and last one at this step), then a clean refusal; no comparison, no composition');
  // every proposal describes another figure: stop before the comparison
  const none = harness({ DEVELOP: () => ({ proposals: DEV.proposals.map((p) => ({ ...p, headline: 'Un titre court', idea: p.idea.replace(/100%|« ?\d+ ?% ?»|\d+%/g, '').replace(/smartphone éteint/g, '') + ' L’écran indique « 78% ».' })), how_they_differ: 'x' }) });
  await assert.rejects(() => none.run(SMART), (e) => e.code === 'AD_ALL_PROPOSALS_WITHHELD'); assert.deepEqual(none.calls, ['UNDERSTAND', 'DEVELOP']);
});

test('PM-6 REPLAY of the two composition refusals on the archived P1 composition: language corrected on the flagged fields only, the other fields conserved word for word, and the title limit still enforced', async () => {
  // (a) the archived first answer: by default the smartphone is refused in the idea, the structure and the light; with the campaign permission it is not
  const sheet = SHEET; const ctx = { placementOptions: null, sheet, displayed: DISPLAYED };
  const byDefault = adViolations(FIRST, { ...ctx, permissions: [] }); const permitted = adViolations(FIRST, { ...ctx, permissions: SMART });
  assert.ok(['idea', 'structure', 'light'].every((f) => byDefault.some((v) => v.rule === 'DEVICE_IN_THE_SCENE' && v.field === f)));
  assert.ok(!permitted.some((v) => v.rule === 'DEVICE_IN_THE_SCENE'));
  const rules = new Set(permitted.map((v) => v.rule)); assert.ok(rules.has('NOT_ENGLISH') && rules.has('HEADLINE_TOO_LONG'), `the two observed refusals are detected: ${[...rules]}`);
  const fields = minimal(permitted.map((v) => v.field)); assert.ok(patchable(FIRST, fields), fields.join(', '));
  // (b) the model's archived repair rewrote EVERY field into English (the old check refused it: REPAIR_CHANGED_UNREFUSED_FIELD). Applied as a scoped patch it changes the flagged fields only.
  const m = mergeScoped(FIRST, REPAIR_TEXT, fields); assert.equal(m.applied, true);
  const merged = JSON.parse(m.text); const repair = JSON.parse(REPAIR_TEXT);
  for (const f of ['intention', 'visible_link', 'reason_to_care', 'audience_use', 'product_nature', 'placement_why', 'headline_role', 'product_position', 'product_framing', 'headline', 'headline_lines']) assert.deepEqual(merged[f], FIRST[f], `${f} was not flagged: conserved word for word`);
  assert.deepEqual(merged.palette_roles, FIRST.palette_roles); assert.deepEqual(merged.choices, FIRST.choices);
  for (const f of ['idea', 'atmosphere', 'light', 'setting', 'structure', 'materials']) assert.equal(merged[f], repair[f], `${f} was flagged: the repaired (English) text`);
  const left = adViolations(merged, { ...ctx, permissions: SMART });
  assert.deepEqual([...new Set(left.map((v) => v.rule))], ['HEADLINE_TOO_LONG'], `only the nine-word title is left: ${rulesOf(left).join(' | ')}`);
  // (c) through the delivered path: the same repair is refused ONLY because the title is still too long (never for the fields it did not need to change)
  const seq = (...t) => { let i = 0; return async () => ({ text: t[i++] }); };
  const args = { kit: KIT, brief: {}, productFacts: PRODUCT_FACTS, verifiedFacts: FACTS, placementOptions: null, sceneProhibitions: [], concept: { name: 'x' }, sheet, maxRepairs: 1, permissions: SMART };
  await assert.rejects(() => runAdComposition({ ...args, complete: seq(FIRST_TEXT, REPAIR_TEXT) }), (e) => e.code === 'DIRECTION_AD_REFUSED' && /headline HEADLINE_TOO_LONG/.test(e.message) && !/REPAIR_CHANGED_UNREFUSED_FIELD/.test(e.message) && e.history.length === 2);
  // (d) a repair that answers exactly the flagged fields as PATCHES, and shortens the title, is accepted; everything else stays as the first answer wrote it
  const patches = fields.map((f) => ({ path: f, value: f === 'headline' ? 'Prête quand tu pars.' : pathOfField(f).reduce((o, k) => o?.[k], repair) })); // the title is a TEST value, not an artistic proposal
  const ok = await runAdComposition({ ...args, complete: seq(FIRST_TEXT, JSON.stringify({ patches })) });
  assert.equal(ok.history.length, 2); assert.equal(ok.history[1].violations.length, 0); assert.equal(ok.value.headline, 'Prête quand tu pars.');
  assert.equal(ok.value.reason_to_care, FIRST.reason_to_care, 'an unflagged field is conserved'); assert.deepEqual(ok.value.palette_roles, FIRST.palette_roles);
  // (e) a reply that follows neither the patch form nor an answer is rejected as a whole, with the reason (nothing applied)
  await assert.rejects(() => runAdComposition({ ...args, complete: seq(FIRST_TEXT, '{"nonsense": 1}') }), (e) => e.code === 'DIRECTION_AD_REFUSED' && /REPAIR_MALFORMED_PATCH|REPAIR_MISSING_PATCH|REPAIR_UNEXPECTED_PATH/.test(e.message));
});

const LIMITS = ['DEVICE_IN_THE_SCENE', 'PERMITTED_DEVICE_SCREEN_ON', 'CABLE_CONNECTED'];
const flagged = (idea, permissions = SMART) => visibleSceneViolations({ ...FIRST, idea }, { permissions, strict: true }).map((v) => v.rule).filter((r) => LIMITS.includes(r));

test('PM-7 the limits of the permission are really applied: the archived P1 (screen off, cable not connected) passes; a smartphone with its SCREEN ON and a CONNECTED cable are refused, at the develop step and in the composition', () => {
  assert.deepEqual(visibleSceneViolations(FIRST, { permissions: SMART, strict: true }).map((v) => v.rule).filter((r) => LIMITS.includes(r)), [], 'the archived P1 composition keeps its smartphone (screen off), its unplugged cable and passes the scene limits');
  for (const idea of ['Un smartphone avec l’écran allumé à côté de la batterie.', 'A smartphone, its screen on, next to the battery.', 'A glowing smartphone lies beside the power bank.', 'The phone is lit and shows a notification.', 'Un téléphone allumé près de la batterie.']) assert.ok(flagged(idea).includes('PERMITTED_DEVICE_SCREEN_ON'), `screen on: ${idea}`);
  for (const idea of ['A smartphone, screen off, face down beside the battery.', 'Un smartphone éteint, écran vers le bas.', 'A smartphone resting out of the frame, only its edge visible.', 'The phone is not lit.', 'Un smartphone dont l’écran n’est pas allumé.']) assert.deepEqual(flagged(idea), [], `allowed: ${idea}`);
  for (const idea of ['The integrated cable is plugged into the smartphone.', 'Le câble intégré est branché au smartphone.', 'A cable connected to the phone charges it.', 'The smartphone is charging from the battery.', 'Its cable, attached to the phone.']) assert.ok(flagged(idea).includes('CABLE_CONNECTED'), `cable connected: ${idea}`);
  for (const idea of ['Its integrated cable hangs unplugged beside the smartphone.', 'Le câble reste débranché, dans sa pose d’origine.', 'The cable is not plugged into anything.', 'The cables are never connected to the phone.', 'Les câbles sont présents sans être branchés.', 'Des câbles intégrés et non connectés.']) assert.deepEqual(flagged(idea).filter((r) => r === 'CABLE_CONNECTED'), [], `unplugged: ${idea}`);
  assert.ok(flagged('The integrated cable is plugged into a wall socket.', []).includes('CABLE_CONNECTED'), 'the cable rule holds in every campaign, with or without the permission');
  assert.ok(flagged('A smartphone beside the battery.', []).includes('DEVICE_IN_THE_SCENE') && !flagged('A smartphone beside the battery.', []).includes('PERMITTED_DEVICE_SCREEN_ON'), 'without the permission the phone itself is the refusal');
  // the same limits at the develop step, on the proposal's own texts
  const cafe = DEV.proposals[CAFE];
  assert.ok(developViolations({ proposals: [{ ...cafe, idea: 'Un smartphone avec l’écran allumé près de la batterie.' }] }, { permissions: SMART }).some((v) => v.rule === 'PERMITTED_DEVICE_SCREEN_ON' && v.field === 'proposals[0].idea'));
  assert.ok(developViolations({ proposals: [{ ...cafe, cable_role: 'Le câble intégré est branché au smartphone.' }] }, { permissions: SMART }).some((v) => v.rule === 'CABLE_CONNECTED' && v.field === 'proposals[0].cable_role'));
  assert.deepEqual(developViolations({ proposals: [{ ...cafe, headline: 'Prête quand tu pars.' }] }, { permissions: SMART }), [], 'the archived café proposal itself passes at the develop step once its title respects the limit');
});

test('PM-8 the other routes keep their previous rules: the shared checks are OPT-IN, the develop limits only apply when the AD route asks, and the whole-answer repair is unchanged elsewhere', async () => {
  const bad = { ...FIRST, idea: 'The cable is plugged into the smartphone, its screen on.' };
  const rules = (o) => visibleSceneViolations(bad, o).map((v) => v.rule);
  assert.ok(!rules(undefined).some((r) => LIMITS.includes(r)), 'default call: exactly the checks the other routes always had');
  assert.ok(!rules({ permissions: SMART }).some((r) => LIMITS.includes(r)), 'a permission alone does not switch the strict limits on');
  assert.ok(LIMITS.slice(1).every((r) => rules({ permissions: SMART, strict: true }).includes(r)), 'strict (the AD route) applies them');
  assert.ok(!adViolations(FIRST, { placementOptions: null, permissions: SMART }).some((v) => LIMITS.includes(v.rule)) && adViolations(bad, { placementOptions: null, permissions: SMART }).some((v) => v.rule === 'CABLE_CONNECTED'), 'adViolations is the strict caller');
  // runDevelop: not enforced by default (the trial scripts keep what they had), enforced when the AD route asks
  const { runDevelop } = await import('../src/creative-autonomy/concept-route.js');
  const raw = JSON.parse(read('remax-cr-a782068b0dec-develop-answer.json')); let n = 0; const complete = async () => { n += 1; return { text: JSON.stringify(raw), model: 'test-double', request_id: null, cost_eur: 0 }; };
  const args = { complete, brief: {}, productFacts: {}, verifiedFacts: FACTS, sceneProhibitions: [], understanding: {}, maxRepairs: 1 };
  assert.equal((await runDevelop(args)).value.proposals.length, 4); assert.equal(n, 1, 'no enforcement: the archived answer (nine-word title, smartphone) is accepted as it always was');
  n = 0; await assert.rejects(() => runDevelop({ ...args, enforce: true }), (e) => e.code === 'IDEAS_DEVELOP_REFUSED'); assert.equal(n, 2);
  // the repair instruction: whole answer by default, PATCHES ONLY for the AD composition
  const base = { kit: KIT, brief: {}, productFacts: {}, verifiedFacts: FACTS, placementOptions: null, hints: ['idea: not in English'], previous: { idea: 'une idée' }, permissions: SMART };
  const whole = adInstruction(base).system; const patch = adInstruction({ ...base, patchFields: ['idea'] }).system;
  assert.ok(whole.includes('Return the complete answer again') && whole.includes('Return ONLY one JSON object, described exactly by these lines'), 'unchanged outside the patch repair');
  for (const gone of ['Return the complete answer again', 'Return ONLY one JSON object, described exactly by these lines', 'THIS IS A CORRECTION, NOT A NEW COMPOSITION']) assert.ok(!patch.includes(gone), `removed from the patch repair: ${gone}`);
  assert.ok(patch.includes('Answer with patches ONLY') && patch.includes('The fields of the answer are described by these lines'));
});

// a simulated MODEL for the whole route: it answers each stage from the archived answers, and follows the repair instruction it is given (patches for the listed fields only)
const patchFieldsOf = (system) => { const m = system.match(/for each of these \d+ field\(s\): ((?:"[^"]+"(?:, )?)+)\./); return m ? [...m[1].matchAll(/"([^"]+)"/g)].map((x) => x[1]) : null; };

test('PM-9 REPLAY to a VALIDATED composition: P1 is retained (P2 and P3 withheld before the choice), the composition is refused for its language and its title, a simulated repair answers patches for the flagged fields only, the other fields stay identical', async () => {
  const rawDev = JSON.parse(read('remax-cr-a782068b0dec-develop-answer.json')); const repair = JSON.parse(REPAIR_TEXT);
  const calls = []; const seen = { COMPARE: [], COMPOSE: [], DEVELOP: [] }; const devHeads = (proposals) => proposals.map((p) => ({ ...p, headline: p.headline.split(/\s+/).length > 8 ? p.headline.split(/\s+/).slice(0, 5).join(' ') : p.headline })); // mechanical shortening: a TEST value
  const complete = async (instr) => {
    const user = JSON.parse(instr.user); const a = adAnswerFor(instr.system, user); calls.push(a.stage); (seen[a.stage] ??= []).push({ system: instr.system, user });
    const nth = calls.filter((c) => c === a.stage).length; let body = a.body;
    if (a.stage === 'DEVELOP') body = nth === 1 ? rawDev : { ...rawDev, proposals: devHeads(rawDev.proposals) };
    if (a.stage === 'COMPARE') { const pick = user.proposals.find((p) => p.idea.includes('smartphone')); body = { scores: user.proposals.map((p) => ({ id: p.id, harmony: 'HIGH', relevance: 'HIGH', desirability: 'MEDIUM', originality: 'MEDIUM', feasibility: 'HIGH', cues_in_scene: 'ALL', brief_fit: p === pick ? 'HIGH' : 'MEDIUM', note: 'Une note.' })), choice: pick.id, why_this_one: 'La scène montre le besoin.' }; }
    if (a.stage === 'COMPOSE') {
      if (nth === 1) return { text: FIRST_TEXT, model: 'test-double', request_id: null, cost_eur: 0 };
      const fields = patchFieldsOf(instr.system); assert.ok(fields && fields.length, 'the repair instruction lists the fields to patch');
      body = { patches: fields.map((f) => ({ path: f, value: f === 'headline' ? 'Prête quand tu pars.' : pathOfField(f).reduce((o, k) => o?.[k], repair) })) }; // the language of the flagged fields (the archived English) and a title within the limit (a TEST value, not an artistic proposal)
    }
    return { text: JSON.stringify(body), model: 'test-double', request_id: null, cost_eur: 0 };
  };
  const dec = await runAdDecisions({ complete, brief: { public_facts: { merchant: 'HABB, Namur', objective: 'o', audience: 'a', scene_permissions: SMART } }, productFacts: PRODUCT_FACTS, verifiedFacts: FACTS, placementOptions: { canvas_px: [1080, 1350], options: [{ product_position: 'LEFT_THIRD', product_framing: 'MEDIUM', box_share_of_frame: {}, fits_in_frame: true }] }, sceneProhibitions: [], kit: KIT, facts: null, profile: null, sheet: SHEET, maxRepairs: 1 });
  assert.deepEqual(calls, ['UNDERSTAND', 'DEVELOP', 'DEVELOP', 'COMPARE', 'COMPOSE', 'COMPOSE'], 'one develop repair (the titles), then the comparison, then the composition and its repair');
  assert.deepEqual(dec.withheld.map((w) => [w.name.includes('pause'), w.figures]).sort(), [[false, ['42%']], [true, ['78%']]], 'P2 (78 %) and P3 (42 %) are withheld before the choice');
  assert.equal(seen.COMPARE[0].user.proposals.length, 2); assert.ok(seen.COMPARE[0].user.proposals.every((p) => !/78|42/.test(p.idea)));
  assert.ok(dec.chosen_proposal.idea.includes('smartphone'), 'P1 is the retained proposal');
  // the repair of the composition asked for patches ONLY
  const repairCall = seen.COMPOSE[1].system; assert.ok(repairCall.includes('EXACTLY one patch') && !repairCall.includes('Return the complete answer again') && !repairCall.includes('(it replaces the format above)'));
  // the validated composition: no violation left, the title within the limit, every unflagged field IDENTICAL to the first answer
  const c = dec.composition; const left = adViolations(c, { placementOptions: null, sheet: SHEET, permissions: SMART, displayed: DISPLAYED }); assert.deepEqual(left, [], rulesOf(left).join(' | '));
  assert.equal(c.headline, 'Prête quand tu pars.'); assert.ok(c.headline.split(/\s+/).length <= 8);
  const flagged = patchFieldsOf(repairCall); const top = new Set(flagged.map((f) => f.split(/[.[]/)[0]));
  for (const k of Object.keys(FIRST)) if (!top.has(k)) assert.deepEqual(c[k], FIRST[k], `${k} was not flagged: identical to the first answer`);
  for (const f of ['idea', 'atmosphere', 'light', 'setting', 'structure', 'materials']) { assert.ok(top.has(f), `${f} was flagged`); assert.equal(c[f], repair[f], `${f} is now the repaired (English) text`); }
});
