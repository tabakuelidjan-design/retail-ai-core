// Regression: trial-17dc8f264f54f107 (2026-11-02) stopped at ART_DIRECT_REPAIR with BRAIN_FORBIDDEN_CONTENT on narrative_elements[1].element
// ("... toward an out-of-frame device"). The guard was RIGHT (an out-of-frame "device" invites the generator to draw a phone), but the repair
// instruction never named the refused word, so the model wrote it again. The guard is unchanged: only the repair hint now names the refused words.
// TEST_DOUBLE providers only: this proves the repair mechanics, not image quality.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runAutonomous, RUN_STATUS, repairHint } from '../src/creative-autonomy/run.js';
import { collectArtViolations } from '../src/creative-autonomy/art-violations.js';
import { normalizeConceptSet } from '../src/creative-brain/concept.js';
import { BRAIN_ERROR, BrainError } from '../src/creative-brain/validation.js';
import { substituteWordsIn } from '../src/creative-brain/substitutes.js';
import { loadMerchantCreativeBrand } from '../src/creative-autonomy/brand-profile.js';
import { frameAnswer, CONCEPTS, artDirectionAnswer, evaluationsAnswer } from './creative-brain-world.js';

const snap = JSON.parse(readFileSync(new URL('./fixtures/creative-autonomy/shopify-gourde-tyeso.json', import.meta.url), 'utf8'));
const HABB_BRAND = loadMerchantCreativeBrand('habb');
const REFUSED = 'A faint arc of thin cable extending mid-air toward an out-of-frame device'; // the real refused element (recorded 2026-11-02)
const CLEAN = 'A faint arc of thin cable extending mid-air toward the edge of the frame';

// the valid STAGE answer of the existing reliability suite (no violation)
const baseStage = (c, over = {}) => ({ backdrop: 'SEAMLESS_SWEEP', backdrop_tone: 'CHARCOAL', floor_finish: 'SATIN', key_light: { kind: 'STRIP', side: 'LEFT', intensity: 'MEDIUM', temperature: 'NEUTRAL', purpose: 'double' }, accent_lights: [], camera: { height: 'PRODUCT_CENTER', framing: 'MEDIUM', product_position: 'LEFT_THIRD' }, props: [{ shape: 'BLOCK', material: 'CONCRETE', placement: 'BESIDE_RIGHT', scale: 'LOW', reason: c.visual_metaphor }], headline: 'Le noir, sans détour', text_placement: 'RIGHT_COLUMN', show_price: 'YES', rationale: 'double', ...over });

/** TEST_DOUBLE art director: writes the refused element, and only drops the word when the repair instruction NAMES it (as a real model would need). */
function port({ stubborn = false } = {}) {
  const calls = [];
  const complete = async ({ system, user }) => {
    const kind = system.includes('problem framer') ? 'FRAME' : system.includes('concept director') ? 'IDEATE' : system.includes('concept selector') ? 'SELECT' : system.includes('art director') ? 'ART_DIRECT' : 'STAGE';
    calls.push({ kind, system });
    let body;
    if (kind === 'FRAME') body = frameAnswer();
    else if (kind === 'IDEATE') body = { concepts: CONCEPTS };
    else if (kind === 'SELECT') body = evaluationsAnswer(normalizeConceptSet(CONCEPTS), []);
    else if (kind === 'ART_DIRECT') {
      const c = JSON.parse(user).concept;
      const isRepair = /REFUSED by Nordla's contract/.test(system);
      const namesTheWord = /"device"/.test(system.split("REFUSED by Nordla's contract")[1] ?? '');
      const firstArtCall = calls.filter((x) => x.kind === 'ART_DIRECT').length === 1; // only the FIRST art direction makes the mistake
      const element = stubborn ? REFUSED : (firstArtCall || (isRepair && !namesTheWord) ? REFUSED : CLEAN);
      body = artDirectionAnswer({ narrative_elements: [{ element: 'one element of the set', reason: c.visual_metaphor, zone: 'BACKGROUND' }, { element, reason: c.story, zone: 'FOREGROUND' }] });
    } else { const c = JSON.parse(user).concept; body = baseStage(c); }
    return { text: JSON.stringify(body), model: 'TEST_DOUBLE', request_id: `td-${calls.length}`, cost_eur: 0 };
  };
  return { complete, calls };
}
const run = (p, maxRepairCalls) => runAutonomous({ mode: 'IDEATION_ONLY', maxRepairCalls, input: { product: snap.product, variantTitle: 'Noir', readAt: snap.read_at, objective: 'Faire découvrir la batterie noire', brand: HABB_BRAND, format: 'INSTAGRAM_FEED_4_5', photoPath: null }, ports: { text: p.complete, visionFor: null, state: { text: 'TEST_DOUBLE', vision: 'NOT_CONNECTED' } }, engines: {}, workdir: mkdtempSync(join(tmpdir(), 'fw-')) });

test('the guard is unchanged: "device" in a narrative element is still refused; the clean element passes', () => {
  assert.deepEqual(substituteWordsIn(REFUSED), ['device']);
  assert.deepEqual(substituteWordsIn(CLEAN), []);
  for (const w of ['phone', 'smartphone', 'screen', 'product', 'case', 'hero']) assert.ok(substituteWordsIn(`a ${w} on the table`).length > 0, w);
});

test('repairHint names the refused words of a FORBIDDEN_CONTENT refusal, and stays unchanged for other refusals', () => {
  const forbidden = new BrainError(BRAIN_ERROR.FORBIDDEN_CONTENT, 'x speaks of the product', 'art_direction.narrative_elements[1].element', { problem: 'SCENE_ELEMENT_SUBSTITUTES_THE_PRODUCT', words: ['device'] });
  const hint = repairHint(forbidden, true);
  assert.match(hint, /"device"/);
  assert.match(hint, /art_direction\.narrative_elements\[1\]\.element/);
  const other = new BrainError(BRAIN_ERROR.TEXT_INVALID, 'too long', 'stage.rationale');
  assert.doesNotMatch(repairHint(other, true), /refused word/i);
});

test('no repair authorised: the run still stops at ART_DIRECT with BRAIN_FORBIDDEN_CONTENT (guard not weakened)', async () => {
  const p = port();
  const r = await run(p, 0);
  assert.equal(r.status, RUN_STATUS.STOPPED_ERROR);
  assert.equal(r.error.code, BRAIN_ERROR.FORBIDDEN_CONTENT);
  assert.equal(p.calls.filter((c) => c.kind === 'ART_DIRECT').length, 1);
});

test('one repair authorised: the repair instruction names "device", the model drops it, the run passes the art direction', async () => {
  const p = port();
  const r = await run(p, 1);
  assert.equal(r.status, RUN_STATUS.IDEATION_ONLY_NOT_A_VISUAL, JSON.stringify(r.error ?? null));
  assert.deepEqual(r.repairs, { used: 1, allowed: 1 });
  assert.equal(p.calls.filter((c) => c.kind === 'ART_DIRECT').length, 4, '3 concepts directed + exactly one repair');
});

test('strict retry limit: a model that repeats the refused word after the repair still stops the run (never a second repair)', async () => {
  const p = port({ stubborn: true });
  const r = await run(p, 1);
  assert.equal(r.status, RUN_STATUS.STOPPED_ERROR);
  assert.equal(r.error.code, BRAIN_ERROR.FORBIDDEN_CONTENT);
  assert.equal(p.calls.filter((c) => c.kind === 'ART_DIRECT').length, 2);
  assert.equal(p.calls.filter((c) => c.kind === 'STAGE').length, 0, 'nothing reaches the stage (and so never the paid image) with a refused direction');
});

test('vocabulary: a garment sleeve is harmless, the product and its parts are not (product protection unchanged)', () => {
  assert.deepEqual(substituteWordsIn('Soft edge of a coat sleeve implying active wear'), []);
  assert.deepEqual(substituteWordsIn('the sleeve of a jacket'), ['sleeve'], 'only "<garment> sleeve" is let through, not "sleeve of a jacket"');
  for (const t of ['a phone sleeve', 'a protective sleeve', 'a sleeve on the bench', 'fingers on the battery casing', 'cable unfurling from its housing']) assert.ok(substituteWordsIn(t).length > 0, t);
});

test('collectArtViolations finds EVERY product-vocabulary violation of an ART_DIRECT answer, in document order, with its field and words', () => {
  const answer = artDirectionAnswer({
    narrative_elements: [
      { element: 'fingers on the battery casing', reason: 'x'.repeat(30), zone: 'FOREGROUND' },
      { element: 'a lit numeric glow', reason: 'x'.repeat(30), zone: 'MIDGROUND' },
      { element: 'cable from its housing', reason: 'x'.repeat(30), zone: 'BACKGROUND' },
    ],
    permitted_secondary_elements: ['a coat sleeve', 'a protective sleeve'],
  });
  const found = collectArtViolations(JSON.stringify(answer), {});
  assert.deepEqual(found.map((v) => [v.field, v.issues[0].rule, v.issues[0].words]), [
    ['art_direction.narrative_elements[0].element', 'PRODUCT_VOCABULARY', ['casing']],
    ['art_direction.narrative_elements[2].element', 'PRODUCT_VOCABULARY', ['housing']],
    ['art_direction.permitted_secondary_elements[1]', 'PRODUCT_VOCABULARY', ['sleeve']],
  ]);
  assert.deepEqual(collectArtViolations('not json', {}), []);
});

// ---- REASON_IN_THE_CONCEPT with a concept written in another language than the model's reasons (trial-e978153cba57d9ce)
const FR = { central_idea: 'Une main attrape la batterie suspendue au cou d’une personne assise sur un banc public.', visual_metaphor: 'La batterie est une source autonome, posée contre le corps comme un petit soleil portable.', story: 'Après une pause brève, la personne tend la main vers la batterie.', emotional_intent: 'Un soulagement discret, presque intime.' };
const artWithReasons = (...reasons) => JSON.stringify(artDirectionAnswer({ narrative_elements: reasons.map((reason, i) => ({ element: `an element of the set ${'abc'[i]}`, reason, zone: 'FOREGROUND' })) }));

test('REASON_IN_THE_CONCEPT stays strict: an English reason for a French concept is refused, a reason that reuses a word of the concept passes, an unrelated one is refused', () => {
  const found = collectArtViolations(artWithReasons('Grounds the scene in a real urban moment without travel clichés', 'Souligne le soulagement discret du moment', 'A completely unrelated explanation of the lighting'), { concept: FR });
  assert.deepEqual(found.map((v) => [v.field, v.issues[0].rule]), [['art_direction.narrative_elements[0].reason', 'REASON_IN_THE_CONCEPT'], ['art_direction.narrative_elements[2].reason', 'REASON_IN_THE_CONCEPT']]);
});

test('the repair request names the rule of each field and offers the concept’s own words for a reason (the rule is met, never relaxed)', () => {
  const found = collectArtViolations(artWithReasons('Grounds the scene in a real urban moment'), { concept: FR });
  const text = repairHint({ code: 'BRAIN_RULE_VIOLATION', field: 'art_direction.narrative_elements[0]', message: 'has no reason in the concept' }, true, found, FR);
  assert.match(text, /art_direction\.narrative_elements\[0\]\.reason: rule REASON_IN_THE_CONCEPT/);
  assert.match(text, /SAME language as the concept/);
  assert.match(text, /words of the concept: [^\n]*batterie/);
  assert.match(text, /there is no second repair/);
});
