// Generality guards found on 2026-11-05 by running the engine UNCHANGED on other HABB products: a pale product on white must keep its body, and a headline may not promise a resistance.
// Offline, free. The photos are synthetic; the point is the behaviour, not a calibration on one picture.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { headlineProblem } from '../src/creative-autonomy/stage-contract.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const PY = process.env.NORDLA_PYTHON || (process.platform === 'win32' ? 'python' : 'python3');
const ready = (() => { try { execFileSync(PY, ['-c', 'import numpy, PIL, scipy'], { stdio: 'ignore' }); return true; } catch { return false; } })();

test('a PALE product (pastel body, no crisp edge) on a white background keeps its whole body', { skip: !ready && 'needs numpy, Pillow, scipy', timeout: 120_000 }, () => {
  const dir = mkdtempSync(join(tmpdir(), 'pale-')); const photo = join(dir, 'p.png');
  execFileSync(PY, ['-c', `
import sys, numpy as np
from PIL import Image
a = np.full((600, 500, 3), 254, np.uint8)
yy, xx = np.mgrid[0:600, 0:500]
body = (xx >= 120) & (xx < 380) & (yy >= 80) & (yy < 520)
a[body] = (214, 226, 246)                      # pale blue, differs from white by ~40 levels, soft edges
dark = (xx >= 200) & (xx < 300) & (yy >= 160) & (yy < 260); a[dark] = (12, 12, 14)   # a small black display inside
Image.fromarray(a).save(sys.argv[1])`, photo]);
  const out = mkdtempSync(join(tmpdir(), 'pale-out-'));
  const r = JSON.parse(execFileSync(PY, [join(ROOT, 'scripts/creative-autonomy/examine_product.py'), photo, out]).toString().trim().split('\n').pop());
  assert.equal(r.status, 'CUT_OUT');
  assert.ok(r.bbox.w >= 255 && r.bbox.h >= 435, `the body is kept (${r.bbox.w}x${r.bbox.h})`);
  assert.ok(r.opaque_pixels > 0.9 * 260 * 440, `almost all of the body is opaque (${r.opaque_pixels})`);
});

test('a headline may not set the product against weather, water or dust (no resistance promise), but ordinary words stay legal', () => {
  const ctx = { personalisation_offered: false, profile: {} };
  for (const h of ['Énergie prête, même sous la pluie', 'Waterproof', 'Il résiste à tout', 'Prêt par tous les temps, tempête comprise']) assert.equal(headlineProblem(h, ctx), 'HEADLINE_IMPLIES_RESISTANCE', h);
  for (const h of ['Votre énergie, partout avec vous', 'Un beau départ', 'Sweet home', 'Toujours chargé, toujours prêt']) assert.equal(headlineProblem(h, ctx), null, h);
});
