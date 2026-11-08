// The support check (scripts/creative-autonomy/support_check.py, 2026-11-08): is the planned point of support ON a horizontal support surface that the generator drew?
// Three outcomes: COMPATIBLE, INCOMPATIBLE, UNCERTAIN (never a silent pass). OFFLINE, Python only (numpy, Pillow). Synthetic sets stand for the real ones (the real paid decors are measured in the report of 2026-11-08).
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { supportDrawnFlag } from '../src/creative-autonomy/review-pack.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const PY = process.env.NORDLA_PYTHON || (process.platform === 'win32' ? 'python' : 'python3');
const ready = (() => { try { execFileSync(PY, ['-c', 'import numpy, PIL'], { stdio: 'ignore' }); return true; } catch { return false; } })();
const SKIP = !ready && 'needs numpy and Pillow';
const measure = (kind) => {
  const dir = mkdtempSync(join(tmpdir(), `support-${kind}-`));
  execFileSync(PY, [join(ROOT, 'test/helpers/support_fixtures.py'), kind, dir]);
  return JSON.parse(execFileSync(PY, [join(ROOT, 'scripts/creative-autonomy/support_check.py'), 'measure', join(dir, 'set.png'), join(dir, 'plate.json')], { encoding: 'utf8' }));
};

test('a base placed on the front edge of a drawn support is COMPATIBLE', { skip: SKIP }, () => {
  const m = measure('edge');
  assert.equal(m.outcome, 'COMPATIBLE'); assert.equal(m.reason, 'BASE_ON_THE_EDGE');
});

test('a base standing on the top plane, behind the front edge and under an upper line, is COMPATIBLE (the control accepts a real support surface)', { skip: SKIP }, () => {
  const m = measure('plane');
  assert.equal(m.outcome, 'COMPATIBLE'); assert.equal(m.reason, 'BASE_ON_THE_TOP_PLANE');
});

test('the Remax situation (the front edge drawn far above the planned point, the base on the plain face under it) is INCOMPATIBLE, with the gap measured', { skip: SKIP }, () => {
  const m = measure('face');
  assert.equal(m.outcome, 'INCOMPATIBLE'); assert.equal(m.reason, 'BASE_BELOW_THE_FRONT_EDGE');
  assert.ok(m.gap_px > 150 && m.gap_px < 250, `gap ${m.gap_px}`);
});

test('a diagonal front edge (a perspective) is UNCERTAIN, never a verdict from a height alone', { skip: SKIP }, () => {
  const m = measure('diagonal');
  assert.equal(m.outcome, 'UNCERTAIN'); assert.equal(m.reason, 'DIAGONAL_EDGE');
});

test('a set without any drawn edge is UNCERTAIN: the measure says it cannot see', { skip: SKIP }, () => {
  const m = measure('flat');
  assert.equal(m.outcome, 'UNCERTAIN'); assert.equal(m.reason, 'NO_USABLE_EDGE');
});

test('the owner review shows an incompatible or uncertain support, and says nothing alarming for a compatible one', () => {
  assert.equal(supportDrawnFlag({ outcome: 'COMPATIBLE', reason: 'BASE_ON_THE_EDGE' }).flagged, false);
  const uncertain = supportDrawnFlag({ outcome: 'UNCERTAIN', reason: 'DIAGONAL_EDGE', detail: 'diagonal' });
  assert.equal(uncertain.flagged, true); assert.match(uncertain.status, /propriétaire/); assert.ok(uncertain.action);
  const bad = supportDrawnFlag({ outcome: 'INCOMPATIBLE', reason: 'BASE_BELOW_THE_FRONT_EDGE', gap_px: 202 });
  assert.equal(bad.flagged, true); assert.match(bad.status, /INCOMPATIBLE/); assert.equal(bad.gap_px, 202);
  assert.equal(supportDrawnFlag(null).flagged, true, 'a missing measure is never shown as compatible');
});
