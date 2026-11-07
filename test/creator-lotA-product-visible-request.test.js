// Lot A, subject 2: the product-visible request is BUILT from the decisions (no sentence written for a product), and the PROOF of transmission is verifiable. OFFLINE, free, no Python.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildProductVisibleRequest, verifyTransmission, READABILITY_SENTENCE, TEXT_LIKE_TERMS } from '../src/creative-autonomy/product-visible-request.js';
import { buildProductSheet } from '../src/creative-autonomy/product-sheet.js';
import { loadMerchantCreativeBrand, resolveBrandProfile } from '../src/creative-autonomy/brand-profile.js';
import { D1, D3, D2_REFUSED_STAGE } from './fixtures/creator-c1/remax-directions.js';

const HERE = dirname(fileURLToPath(import.meta.url)); const FX = join(HERE, 'fixtures', 'creative-autonomy');
const J = (f) => JSON.parse(readFileSync(join(FX, f), 'utf8'));
const snaps = { 'shopify-remax-fc02-20261107.json': J('shopify-remax-fc02-20261107.json') };
const EXAM = { tonal_class: 'CLAIR', luminance: { mean: 0.73 }, lit_side: { lr: 0.104, side: 'LEFT' }, ground_contact: { drop: 0.1655 } };
const sheet = (over = {}) => { const d = J('product-sheets/remax-fc02.json'); return buildProductSheet({ definition: { ...d, ...over }, snapshots: snaps, exam: EXAM }); };
const profile = resolveBrandProfile(loadMerchantCreativeBrand('habb'));
const FRAME = { canvas: [1080, 1350], planned_body_lowest_point_y: 837, placement: { h: 513 } };
const build = (d, over = {}) => buildProductVisibleRequest({ concept: d.concept, artDirection: d.art, stage: d.stage, sheet: sheet(), frame: FRAME, brief: { format: 'INSTAGRAM_FEED_4_5' }, profile, ...over });

test('the request is built from the decisions of D1 and D3; every recorded excerpt is found at its span (the proof is re-read, not assumed)', () => {
  for (const [name, d] of [['D1', D1], ['D3', D3]]) {
    const r = build(d); const v = verifyTransmission(r);
    assert.ok(v.ok, `${name}: ${JSON.stringify(v.failures)}`); assert.ok(v.checked >= 12, `${name}: ${v.checked} decisions transmitted`);
    // text decisions are sent AS WRITTEN (never summarised)
    for (const f of ['atmosphere', 'material_language', 'lighting_intent']) assert.ok(r.prompt.includes(d.art[f].replace(/[.\s]+$/, '')), `${name}: ${f} is in the request, verbatim`);
    for (const e of d.art.narrative_elements) assert.ok(r.prompt.includes(e.element.replace(/[.\s]+$/, '')), `${name}: narrative element "${e.element.slice(0, 40)}…"`);
    assert.ok(r.transmission.some((e) => e.field === 'concept.central_idea' && e.kind === 'VERBATIM')); assert.ok(r.prompt.includes(d.concept.central_idea.replace(/[.\s]+$/, '')));
    // the geometry is DERIVED from the frame (837/1350 = 62 %, 513/1350 = 38 %), never written
    assert.match(r.prompt, /about 38% of the frame height/); assert.match(r.prompt, /about 62%/);
    assert.ok(r.prompt.includes(READABILITY_SENTENCE), 'the readability requirement is a sentence on the RESULT, no background value or hue');
    assert.match(r.prompt, /same side as the light already on the product in image 1/);
  }
});

test('nothing of T1 is in it: the content comes only from the decisions (no pedestal, shafts, limestone or circular opening unless a decision says so)', () => {
  for (const d of [D1, D3]) { const r = build(d); for (const t1 of ['limestone', 'pedestal', 'shafts of light', 'circular opening', 'Belgian', 'fossil']) assert.ok(!r.prompt.includes(t1), `${t1} must not appear`); }
  assert.notEqual(build(D1).prompt_sha256, build(D3).prompt_sha256, 'two directions, two requests');
});

test('STAGE props and the accents, read by NO projection today, are transmitted with their excerpt', () => {
  const stage = { ...D3.stage, props: [{ shape: 'PLINTH', material: 'BRAND_NAVY', placement: 'BENEATH', scale: 'LOW', reason: 'x' }, { shape: 'ARCH', material: 'CONCRETE', placement: 'BEHIND', scale: 'MEDIUM', reason: 'y' }] };
  const r = buildProductVisibleRequest({ concept: D3.concept, artDirection: D3.art, stage, sheet: sheet(), frame: FRAME, brief: { format: 'INSTAGRAM_FEED_4_5' }, profile });
  assert.ok(r.transmission.some((e) => e.field === 'stage.props[0]') && r.transmission.some((e) => e.field === 'stage.props[1]'));
  assert.match(r.prompt, /navy plinth beneath the product/); assert.match(r.prompt, /concrete arch behind the product/);
  assert.ok(verifyTransmission(r).ok);
});

test('the proof detects tampering: an excerpt that moved, and a verbatim decision that was altered', () => {
  const r = build(D3);
  const moved = { ...r, prompt: `X${r.prompt}` }; assert.equal(verifyTransmission(moved).ok, false);
  const altered = { ...r, transmission: r.transmission.map((e) => (e.field === 'art_direction.atmosphere' ? { ...e, source_value: `${e.source_value} et autre chose` } : e)) };
  assert.ok(verifyTransmission(altered).failures.some((f) => f.problem === 'VERBATIM_ALTERED'));
});

test('a STAGE lit from the other side than the product photograph is refused (the scene follows the photograph)', () => {
  const stage = { ...D3.stage, key_light: { ...D3.stage.key_light, side: 'RIGHT' } };
  assert.throws(() => buildProductVisibleRequest({ concept: D3.concept, artDirection: D3.art, stage, sheet: sheet(), frame: FRAME, profile }), (e) => e.code === 'LIGHT_CONTRADICTS_PRODUCT_PHOTO');
  assert.throws(() => buildProductVisibleRequest({ concept: D3.concept, artDirection: D3.art, stage: D2_REFUSED_STAGE, sheet: sheet(), frame: FRAME, profile }), (e) => e.code === 'LIGHT_CONTRADICTS_PRODUCT_PHOTO');
  // a product photographed from the RIGHT (the Mini noire) gets a scene lit from the RIGHT, from the same code
  const mini = { ...sheet(), measured: { ...sheet().measured, lit_side: { lr: -0.093, side: 'RIGHT' } } };
  assert.throws(() => buildProductVisibleRequest({ concept: D3.concept, artDirection: D3.art, stage: D3.stage, sheet: mini, frame: FRAME, profile }), (e) => e.code === 'LIGHT_CONTRADICTS_PRODUCT_PHOTO');
});

test('invariants: only what the owner CONFIRMED is named; pending items are listed apart and never asserted; held wordings are carried', () => {
  const r0 = build(D3); assert.ok(!r0.prompt.includes('In particular')); assert.ok(r0.unconfirmed_invariants.length >= 10); assert.ok(r0.held_wordings.includes('trois sorties'));
  const d = J('product-sheets/remax-fc02.json'); d.invariants[0].status = 'OWNER_CONFIRMED';
  const r1 = buildProductVisibleRequest({ concept: D3.concept, artDirection: D3.art, stage: D3.stage, sheet: buildProductSheet({ definition: d, snapshots: snaps, exam: EXAM }), frame: FRAME, profile });
  assert.match(r1.prompt, /In particular: « 45W »/); assert.equal(r1.unconfirmed_invariants.length, r0.unconfirmed_invariants.length - 1); assert.ok(verifyTransmission(r1).ok);
});

test('negative prompt: general terms, what the sheet says exists (cables, ports), the exclusions of the art director and of the tenant; the bare "text / logo / label" of the Brain are replaced by the targeted ban; the cut is reported', () => {
  const r = build(D3); const terms = r.negative_prompt.split(', ');
  for (const t of ['second product', 'added text', 'extra cable', 'extra port', 'changed printed marks', 'extra inscriptions', 'added brand marks']) assert.ok(terms.includes(t), t);
  for (const bad of ['text', 'texte', 'logo', 'logos', 'étiquette', 'label']) assert.ok(!terms.includes(bad), `no bare "${bad}": it would forbid the product's own marks`);
  const kept = D3.art.forbidden_decorative_noise.flatMap((n) => n.split(',')).map((n) => n.trim()).filter((n) => n && !TEXT_LIKE_TERMS.test(n));
  assert.ok(kept.length >= 8); for (const n of kept) assert.ok(terms.includes(n.toLowerCase()) || r.negative_dropped.includes(n.toLowerCase()), n);
  assert.ok(r.negative_prompt.length <= 500); assert.ok(r.not_transmitted.some((n) => n.field === 'art_direction.visual_rhythm')); assert.ok(r.not_transmitted.some((n) => /NEGATIVE prompt only/.test(n.reason)));
});

test('deterministic: the same decisions and measures give the same request (same hash)', () => {
  assert.equal(build(D1).prompt_sha256, build(D1).prompt_sha256);
});

test('warnings: a decision that DEPICTS an uncertain claim (the Mini noire neck cord) or a hand in a scene element is flagged; the Remax D3 decisions carry none', () => {
  assert.deepEqual(build(D3).warnings, [], 'D3 states only backed facts (deux câbles intégrés, écran numérique)');
  const mini = buildProductSheet({ definition: J('product-sheets/mini-noire.json'), snapshots: { 'shopify-batterie-mini-noir-20261105.json': J('shopify-batterie-mini-noir-20261105.json'), 'shopify-batterie-mini-noir.json': J('shopify-batterie-mini-noir.json') }, exam: { tonal_class: 'MOYEN', lit_side: { side: 'RIGHT' } } });
  const art = { ...D3.art, narrative_elements: [{ element: 'A thin cord looped loosely around a neck, taut at one end where a hand grips it', reason: D3.art.narrative_elements[0].reason, zone: 'FOREGROUND' }, ...D3.art.narrative_elements.slice(1)] };
  const stage = { ...D3.stage, key_light: { ...D3.stage.key_light, side: 'RIGHT' } };
  const r = buildProductVisibleRequest({ concept: D3.concept, artDirection: art, stage, sheet: mini, frame: FRAME, profile });
  const codes = r.warnings.map((x) => `${x.code}:${x.field}`);
  assert.ok(r.warnings.some((x) => x.code === 'HELD_WORDING_IN_DECISION' && /neck/.test(x.wording)), JSON.stringify(codes));
  assert.ok(r.warnings.some((x) => x.code === 'PERSON_OR_HAND_IN_ELEMENT' && /hand/i.test(x.word)), JSON.stringify(codes));
  assert.match(r.prompt, /same side as the light already on the product in image 1/, 'RIGHT is the Mini noire\'s own lit side, the clause is true');
  // the clause is only written when it is TRUE
  const top = buildProductVisibleRequest({ concept: D3.concept, artDirection: D3.art, stage: { ...D3.stage, key_light: { ...D3.stage.key_light, side: 'TOP' } }, sheet: sheet(), frame: FRAME, profile });
  assert.ok(!/same side as the light already on the product/.test(top.prompt) && /from above/.test(top.prompt));
});
