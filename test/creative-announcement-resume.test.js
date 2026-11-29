// Announcements and review path (2026-11-07): an uncertain promise never reaches an announcement, and every run keeps its work and says the step to resume. OFFLINE.
import test from 'node:test';
import assert from 'node:assert/strict';
import { heldWordingIn, assertHeadlineGuard } from '../src/creative-autonomy/brand-guard.js';
import { buildResumeManifest } from '../src/creative-autonomy/run-resume.js';
import { createResumeTextPort, REPLAY_DIVERGED } from '../src/creative-autonomy/decor-preparation.js';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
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

test('a run that stopped is resumed where it stopped: the completed chains are served again, the failed one and what follows go live', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'resume-')); const calls = join(dir, 'brain-calls'); mkdirSync(calls);
  const put = (tag, system, user, text) => { writeFileSync(join(calls, `${tag}.request.json`), JSON.stringify({ system, user })); writeFileSync(join(calls, `${tag}.response.txt`), text); };
  put('01-FRAME', 'S-frame', 'U1', '{"frame":1}'); put('02-FRAME_REPAIR', 'S-frame-repair', 'U1', '{"patches":[]}'); put('03-IDEATE', 'S-ideate', 'U2', '{"concepts":1}');
  put('04-IDEATE_REPAIR', 'S-ideate-repair', 'U2', '{"patches":[1]}'); put('05-SELECT', 'S-select', 'U3', '{"e":1}');
  put('06-ART_DIRECT-cnc_aa', 'S-art', 'U4', '{"art":1}'); put('07-ART_DIRECT_REPAIR-cnc_aa', 'S-art-repair', 'U4', '{"patches":[2]}');
  const trace = [{ step: 'FRAME', outcome: 'ERROR' }, { step: 'FRAME_REPAIR', outcome: 'FRAMED' }, { step: 'IDEATE', outcome: 'ERROR' }, { step: 'IDEATE_REPAIR', outcome: 'THREE_DISTINCT_CONCEPTS' }, { step: 'SELECT', outcome: 'SELECT' },
    { step: 'ART_DIRECT', concept_id: 'cnc_aa', outcome: 'ERROR' }, { step: 'ART_DIRECT_REPAIR', concept_id: 'cnc_aa', outcome: 'ERROR' }];
  writeFileSync(join(dir, 'trace.json'), JSON.stringify({ trace }));
  const liveSeen = []; const port = createResumeTextPort(dir, async (i) => { liveSeen.push(i.system); return { text: 'LIVE', model: 'live', request_id: null, cost_eur: 0.01 }; });
  assert.deepEqual(port.archived_tags, ['01-FRAME', '02-FRAME_REPAIR', '03-IDEATE', '04-IDEATE_REPAIR', '05-SELECT'], 'a chain that needed a repair and succeeded is completed; the failed ART_DIRECT chain is not served');
  assert.equal((await port.text({ system: 'S-frame', user: 'U1' })).text, '{"frame":1}');
  assert.equal(await port.text({ system: 'CHANGED', user: 'U1' }).catch((e) => e.code), REPLAY_DIVERGED, 'an instruction that changed is never answered with an old answer');
  assert.equal((await port.text({ system: 'S-frame-repair', user: 'U1' })).cost_eur, 0);
  for (const [s, u] of [['S-ideate', 'U2'], ['S-ideate-repair', 'U2'], ['S-select', 'U3']]) await port.text({ system: s, user: u });
  // the first call of the failed chain is the archived one: it is served again (free); the next call is no longer the archived repair (a fix since made accepts the first answer): the run goes live there
  assert.equal((await port.text({ system: 'S-art', user: 'U4' })).text, '{"art":1}');
  assert.equal((await port.text({ system: 'S-stage', user: 'U5' })).text, 'LIVE', 'where the instruction is no longer the archived one, the run goes live');
  assert.equal((await port.text({ system: 'S-art-repair', user: 'U4' })).text, 'LIVE', 'and stays live: the archived tail no longer applies');
  assert.deepEqual(port.counts(), { served: 6, live: 2 }); assert.equal(liveSeen.length, 2);
  assert.match(port.digest, /^[0-9a-f]{64}$/);
});
