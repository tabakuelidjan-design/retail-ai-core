// ADVERTISEMENT COMPOSITION: one decision (idea, setting, light, placement, headline and its reserve) by Nordla's own model. The answers below are TEST DOUBLES, not artistic results. OFFLINE.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { adInstruction, adSpec, adViolations, runAdComposition, STARTING_POINTS } from '../src/creative-autonomy/ad-composition.js';
import { validateSpec } from '../src/creative-brain/contract.js';
import { visibleSceneViolations } from '../src/creative-autonomy/visible-scene-check.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const kit = JSON.parse(readFileSync(join(ROOT, 'config', 'creator', 'palette-habb.json'), 'utf8'));
const FACTS = [{ id: 'capacity', claim: '20 000 mAh' }, { id: 'integrated_cables', claim: 'deux câbles intégrés' }];
const OPTIONS = { canvas_px: [1080, 1350], options: [{ product_position: 'CENTER', product_framing: 'MEDIUM', box_share_of_frame: {}, fits_in_frame: true }, { product_position: 'LEFT_THIRD', product_framing: 'CLOSE', box_share_of_frame: {}, fits_in_frame: false }] };
const AD = {
  ideas_considered: ['Planes echo the matte body.', 'A glow around the display.', 'A quiet surface under a soft light.'], audience_use: 'The public is not defined: written for the customers of the brand in general.', relation: 'VISUAL', visible_link: 'The planes repeat the matte blue and the round display.', reason_to_care: 'It shows the object as a calm, well-made thing.',
  starting_point: 'PRODUCT_NATURE', intention: 'The scene answers the soft matte blue and the round dark display of the object.', supported_by: [], product_nature: 'A compact, rounded, pale blue matte object with one round dark display.',
  idea: 'Soft planes of icy blue and navy echo the matte body while one round form answers the dark display.', product_position: 'CENTER', product_framing: 'MEDIUM',
  structure: 'Two broad planes meet behind a low support.', setting: 'A quiet studio of broad matte planes.', materials: 'Matte plaster, smooth ceramic support.', atmosphere: 'Calm.', light: 'A wide soft light from the left.',
  text_reserve: { zone: 'TOP_LEFT', description: 'A calm matte navy surface in the upper left corner.' }, elements: [{ zone: 'BACKGROUND', element: 'A broad matte navy plane' }, { zone: 'MIDGROUND', element: 'A low smooth ceramic support' }],
  resolution: 'Nothing to resolve.', placement_why: 'Centred and medium so the support and the light read around the form.', headline: 'Un bleu doux, une charge sereine.', headline_role: 'Echoes the calm of the scene.', headline_lines: 'TWO',
  palette_roles: [{ colour: 'STEEL_NAVY', role: 'DOMINANT', surfaces: 'the broad plane' }, { colour: 'WHITE', role: 'LIGHT_TINT', surfaces: 'the support highlight' }],
  choices: ['COMPOSITION', 'PRODUCT_PLACEMENT', 'LIGHT', 'PALETTE', 'TEXT_RESERVE'].map((d) => ({ decision: d, why: `because of ${d}` })),
};
const viol = (c) => adViolations(c, { placementOptions: OPTIONS }).map((v) => v.rule);

test('AD-1 the instruction gives the nature of the product, a free starting point (no benefit required), the headline and its reserve; it writes no scene', () => {
  const i = adInstruction({ kit, brief: { merchant: 'HABB, Namur', objective: 'x', audience: null, occasion: null }, productFacts: { lit_side_of_the_photograph: 'LEFT' }, verifiedFacts: FACTS, placementOptions: OPTIONS });
  for (const w of ['its nature (what it is, what it does, the technology it carries)', 'its appearance (form and proportions, colours, materials and finish, details)', 'No benefit is required', 'An abstract scene is allowed when it expresses something real of the product', 'ONE visual intention', 'for the public defined in the brief', 'Do NOT deduce tastes from an age alone', 'do not invent a target', 'audience_use', 'a wall, a support and a colour', 'its own proposal', 'three intentions that are genuinely different in kind', 'Adding accessories of a theme is not an idea', 'list their ids in supported_by', 'at most 8 words and 60 characters', 'The image generator never draws it', 'just large enough', 'never of any text', 'ONE decision']) assert.ok(i.system.includes(w), w);
  const u = JSON.parse(i.user); assert.equal(u.brief.audience, null, 'a missing public reaches the call as null, never as an invented target'); assert.deepEqual(u.verified_facts.map((f) => f.id), ['capacity', 'integrated_cables']); assert.equal(u.placement_options.options.length, 2);
  assert.doesNotMatch(i.system, /perfume|concrete|aperture|threshold|doorway|travel|journey/i, 'no scene, theme or reference content is written by the code');
  assert.ok(i.system.includes('capacity | integrated_cables'), 'the vocabulary of supported_by is the verified fact ids');
});

test('AD-2 detection: generic checks and the existing headline rules only; a benefit must cite a verified fact; any starting point is allowed', () => {
  assert.deepEqual(viol(AD), []);
  for (const sp of Object.values(STARTING_POINTS)) assert.deepEqual(viol({ ...AD, starting_point: sp, supported_by: sp === 'BENEFIT' ? ['integrated_cables'] : [] }), [], sp);
  assert.ok(viol({ ...AD, starting_point: 'BENEFIT', supported_by: [] }).includes('BENEFIT_WITHOUT_FACT'));
  assert.ok(viol({ ...AD, headline: 'Autonomie de 3 jours' }).includes('HEADLINE_HAS_A_FIGURE'));
  assert.ok(viol({ ...AD, headline: 'Un titre vraiment beaucoup trop long pour une accroche de huit mots maximum' }).some((r) => /HEADLINE_TOO_LONG/.test(r)));
  assert.ok(viol({ ...AD, product_position: 'LEFT_THIRD', product_framing: 'CLOSE' }).includes('PLACEMENT_DOES_NOT_FIT'));
  const spec = adSpec(kit, FACTS.map((f) => f.id)); assert.throws(() => validateSpec(spec, { ...AD, supported_by: ['battery_life'] }, 'ad'), /battery_life|one of/i, 'a fact id that does not exist is refused by the contract');
  assert.deepEqual(Object.keys(spec.fields).slice(0, 9), ['ideas_considered', 'starting_point', 'relation', 'intention', 'visible_link', 'reason_to_care', 'audience_use', 'supported_by', 'product_nature']);
});

test('AD-3 one ask when coherent, at most one repair that names the refusals', async () => {
  const ask = (answers) => { const sent = []; const complete = async (instr) => { sent.push(instr); return { text: JSON.stringify(answers[Math.min(sent.length - 1, answers.length - 1)]), model: 'test-double', request_id: null, cost_eur: 0 }; }; complete.sent = sent; return complete; };
  const args = (complete) => ({ complete, kit, productFacts: {}, verifiedFacts: FACTS, placementOptions: OPTIONS, sceneProhibitions: [], brief: { audience: null } });
  const ok = ask([AD]); const r = await runAdComposition(args(ok)); assert.equal(ok.sent.length, 1); assert.equal(r.value.headline, AD.headline);
  const rep = ask([{ ...AD, headline: 'Autonomie de 3 jours' }, AD]); const r2 = await runAdComposition(args(rep)); assert.equal(rep.sent.length, 2); assert.match(rep.sent[1].system, /A previous answer was refused/); assert.equal(r2.history[0].violations[0].rule, 'HEADLINE_HAS_A_FIGURE');
  const bad = ask([{ ...AD, headline: 'Autonomie de 3 jours' }]); const e = await runAdComposition(args(bad)).then(() => null, (x) => x); assert.equal(e?.code, 'DIRECTION_AD_REFUSED');
});

test('AD-4 the visible-scene check no longer flags the reasoning field (never sent) nor a negated pose ("without coiling or leaving the frame")', () => {
  const base = { idea: 'A calm scene.', setting: 'A studio.', atmosphere: 'Calm.', materials: 'Matte.', light: 'Soft light.', structure: 'A plane.', text_reserve: { zone: 'TOP_LEFT', description: 'A calm surface.' }, elements: [{ zone: 'MIDGROUND', element: 'A low support' }], product_reading: 'A power bank.' };
  const rules = (c) => visibleSceneViolations(c).map((v) => v.rule);
  assert.deepEqual(rules({ ...base, resolution: 'The cable rests naturally on the tile beneath.' }), [], "resolution is the model's reasoning, not sent to the generator");
  assert.deepEqual(rules({ ...base, idea: 'Its integrated cable hangs as photographed, without coiling or leaving the frame.' }), []);
  assert.ok(rules({ ...base, idea: 'Its integrated cable coiled on the floor.' }).includes('CABLE_POSE_CHANGED'), 'a real change of pose stays flagged');
  assert.ok(rules({ ...base, elements: [{ zone: 'FOREGROUND', element: 'The product’s integrated cable lying loosely on the ground' }] }).includes('CABLE_POSE_CHANGED'));
});
