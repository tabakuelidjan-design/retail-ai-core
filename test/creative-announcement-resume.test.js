// Announcements and review path (2026-11-07): an uncertain promise never reaches an announcement, and every run keeps its work and says the step to resume. OFFLINE.
import test from 'node:test';
import assert from 'node:assert/strict';
import { heldWordingIn, assertHeadlineGuard } from '../src/creative-autonomy/brand-guard.js';
import { buildResumeManifest } from '../src/creative-autonomy/run-resume.js';
import { resolveBrandProfile, loadMerchantCreativeBrand } from '../src/creative-autonomy/brand-profile.js';

const HABB = resolveBrandProfile(loadMerchantCreativeBrand('habb'));
const facts = { product_title: 'Batterie externe 20 000 mAh – 45W', variant: 'Bleu', description: 'Une batterie qui recharge plusieurs appareils.', price: '49,00 €', held_wordings: ['trois sorties'] };

test('an uncertain wording (a contradicting or unverified fact of the product sheet) is refused in a headline, whatever its case or apostrophes', () => {
  assert.equal(heldWordingIn('Recharge avec TROIS SORTIES', facts), 'trois sorties');
  assert.equal(heldWordingIn('Quatre sorties au total', facts), null, 'a wording that is not held is not touched');
  assert.equal(heldWordingIn('Recharge avec trois sorties', { held_wordings: [] }), null);
  assert.throws(() => assertHeadlineGuard('Trois sorties pour tout recharger', facts, HABB), (e) => e.code === 'BRAIN_FORBIDDEN_CONTENT' && e.detail.problem === 'HELD_WORDING_IN_ANNOUNCEMENT' && e.field === 'stage.headline');
  assert.doesNotThrow(() => assertHeadlineGuard('Rester autonome sans câbles séparés', facts, HABB));
  assert.doesNotThrow(() => assertHeadlineGuard('Trois sorties pour tout recharger', { ...facts, held_wordings: [] }, HABB), 'the guard only applies what the sheet holds');
});

test('the resume manifest says what was done, why the run stopped, what is kept and the exact next step', () => {
  const trace = [{ step: 'BRIEF', outcome: 'PROCEED' }, { step: 'FRAME', outcome: 'FRAMED' }, { step: 'IDEATE', outcome: 'ERROR', detail: { code: 'BRAIN_RULE_VIOLATION', field: 'concepts[0].composition', message: 'x'.repeat(300) } }, { step: 'IDEATE_REPAIR', outcome: 'ERROR', detail: { code: 'REPAIR_MISSING_PATCH', message: 'missing' } }];
  const stopped = buildResumeManifest({ status: 'STOPPED_ERROR', trace, frame: { frame_id: 'f' }, error: { code: 'REPAIR_MISSING_PATCH', message: 'missing' } });
  assert.equal(stopped.next_step.step, 'IDEATE'); assert.equal(stopped.next_step.error_code, 'REPAIR_MISSING_PATCH'); assert.match(stopped.next_step.action, /the steps before it are kept \(frame\)/);
  assert.deepEqual(stopped.completed_steps.map((s) => s.step), ['BRIEF', 'FRAME']); assert.equal(stopped.kept.frame, true); assert.equal(stopped.stopped_at.step, 'IDEATE_REPAIR');
  assert.ok(stopped.why.length < 260);
  const verdict = buildResumeManifest({ status: 'STOPPED_NO_CONCEPT_SELECTED', selection_verdict_applied: true, selection: { selection: { outcome: 'REFINE_CONCEPT' } }, concepts: [{ concept_id: 'cnc_a' }], resume_advice: [{ concept_id: 'cnc_a', advice: [{ criterion: 'DISTINCTIVENESS', outcome: 'PARTIAL', refinement: 'x' }] }], trace: [] });
  assert.equal(verdict.next_step.step, 'IDEATE'); assert.equal(verdict.next_step.input.resumeAdvice.length, 1); assert.deepEqual(verdict.kept.concepts, ['cnc_a']); assert.match(verdict.why, /verdict of SELECT was applied/);
  assert.equal(buildResumeManifest({ status: 'PROPOSALS_READY_FOR_OWNER', trace: [] }).next_step.step, 'OWNER_REVIEW');
  assert.equal(buildResumeManifest({ status: 'SOMETHING_NEW', trace: [] }).next_step.step, 'UNKNOWN');
});
