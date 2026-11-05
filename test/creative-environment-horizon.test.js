// Real run 2026-11-05 (plan trial-627b17993d2b845f): two calm, empty rooms were refused by the empty-zone measure because the floor/wall line crossing the zone counted as structure, and the supplier photo's
// light floor reflection under the glossy black product was kept as "product". Two small, principled corrections, proven here on pixels. Offline: no network, no credential, no cost.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { assessEnvironment } from '../src/creative-runtime/environment-suitability.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const W = 1080; const H = 1350; const BOX = { x: 263, y: 621, width: 554, height: 513 };
function room(draw) {
  const pixels = new Uint8Array(W * H * 4);
  for (let y = 0; y < H; y += 1) for (let x = 0; x < W; x += 1) { const i = (y * W + x) * 4; const v = draw(x, y); pixels[i] = v[0]; pixels[i + 1] = v[1]; pixels[i + 2] = v[2]; pixels[i + 3] = 255; }
  return { width: W, height: H, pixels };
}
// a calm dark room: wall above a diagonal floor line (a horizon across the zone), a smooth floor, a soft light gradient
const horizonY = (x) => 930 - 0.12 * (x - 540); const wallFloor = (x, y) => (y < horizonY(x) ? [30 + y / 40, 28 + y / 40, 26 + y / 40] : [58 + (y - 900) / 25, 52 + (y - 900) / 25, 46 + (y - 900) / 25]);
const verdict = (env, ignoreHorizon) => assessEnvironment({ environment: env, productBox: BOX, ignoreHorizon });

test('a calm room whose floor/wall line crosses the product zone is refused by the old measure and accepted without the horizon', () => {
  const env = room((x, y) => (Math.abs(y - horizonY(x)) < 3 ? [150, 105, 60] : wallFloor(x, y))); // the line carries a warm glint, as in the real rooms
  assert.equal(verdict(env, false).suitable, false, 'the old measure counts the line');
  const v = verdict(env, true); assert.equal(v.suitable, true, JSON.stringify(v.measured)); assert.ok(v.measured.horizon_blocks_removed >= 12); assert.ok(v.measured.structure_share_raw > v.measured.structure_share);
});

test('everything that is not a horizon still counts: an object, a hand-sized blob, a vertical pole and a plant-like cluster inside the zone are refused', () => {
  const inZone = (x0, y0, w, h) => (x, y) => x >= x0 && x < x0 + w && y >= y0 && y < y0 + h;
  const cases = {
    'a dark object standing in the zone': inZone(420, 700, 220, 380),
    'a hand-sized blob': inZone(300, 650, 160, 200),
    'a vertical pole (long, thin, vertical)': inZone(500, 480, 24, 700),
    'a compact cluster of leaf-sized dark shapes (a plant)': (x, y) => [[300, 800], [350, 840], [310, 890], [370, 930], [330, 980]].some(([cx, cy]) => (x - cx) ** 2 + (y - cy) ** 2 < 28 ** 2),
  };
  for (const [name, inside] of Object.entries(cases)) {
    const env = room((x, y) => (inside(x, y) ? [8, 8, 8] : wallFloor(x, y)));
    assert.equal(verdict(env, true).suitable, false, name);
  }
});

test('a SHORT horizontal bar (shelf-sized, 7 blocks wide) is not a horizon: the horizon rule leaves it counted', () => {
  const env = room((x, y) => (y >= 960 && y < 966 && x >= 440 && x < 560 ? [230, 230, 230] : wallFloor(x, y)));
  const v = verdict(env, true); assert.equal(v.measured.horizon_blocks_removed, 0); assert.equal(v.measured.structure_share, v.measured.structure_share_raw);
});

test('the real cut-out: a LIGHT mirror image under a glossy DARK body is removed, the dark pixels and the product pixels are untouched', () => {
  const dir = mkdtempSync(join(tmpdir(), 'cutout-refl-')); const photo = join(dir, 'p.png');
  execFileSync(process.env.NORDLA_PYTHON || (process.platform === 'win32' ? 'python' : 'python3'), ['-c', `
import sys, numpy as np
from PIL import Image
a = np.full((600, 600, 3), 252, np.uint8)
yy, xx = np.mgrid[0:600, 0:600]
body = (xx >= 160) & (xx < 400) & (yy >= 120) & (yy < 380)
a[body] = (22 + (yy[body] - 120) // 8).clip(0, 60)[:, None].repeat(3, 1)          # dark glossy body
refl = (xx >= 170) & (xx < 390) & (yy >= 384) & (yy < 460)                        # light mirror image under the base
a[refl] = (215 - (yy[refl] - 384) * 1.6).clip(120, 215)[:, None].repeat(3, 1)
Image.fromarray(a).save(sys.argv[1])`, photo]);
  const out = mkdtempSync(join(tmpdir(), 'cutout-out-'));
  const report = JSON.parse(execFileSync(process.env.NORDLA_PYTHON || (process.platform === 'win32' ? 'python' : 'python3'), [join(ROOT, 'scripts/creative-autonomy/examine_product.py'), photo, out]).toString().trim().split('\n').pop());
  assert.equal(report.status, 'CUT_OUT'); assert.ok(report.bbox.h <= 262, `the cut-out ends at the base of the body (${report.bbox.h} rows), the mirror image is gone`);
  assert.ok(report.rules_applied.some((r) => /light floor reflection under the dark body removed/.test(r)), JSON.stringify(report.rules_applied));
  const check = execFileSync(process.env.NORDLA_PYTHON || (process.platform === 'win32' ? 'python' : 'python3'), ['-c', `
import sys, json, numpy as np
from PIL import Image
src = np.asarray(Image.open(sys.argv[1]).convert('RGB')).astype(int); out = np.asarray(Image.open(sys.argv[2]).convert('RGBA')).astype(int)
solid = out[..., 3] == 255
print(json.dumps({'solid': int(solid.sum()), 'max_diff': int(np.abs(out[..., :3] - src)[solid].max()), 'light_solid_below_body': int((solid[390:] ).sum())}))`, photo, join(out, 'produit_rgba.png')]).toString().trim();
  const c = JSON.parse(check); assert.ok(c.solid > 40000); assert.equal(c.max_diff, 0, 'every opaque product pixel is the photo\'s own'); assert.ok(c.light_solid_below_body <= 0.001 * c.solid, `at most an anti-aliasing sliver remains below the body (${c.light_solid_below_body} px)`);
});
