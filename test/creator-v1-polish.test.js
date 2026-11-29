// Owner corrections of 2026-11-06 (after the first real image): local repositioning of the product zone, a physical support under a product whose cable hangs below its body, the merchant's own headline
// and displayed lines, and the replay of a paid run through the official pipeline. Offline, free.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { repositionZone, assessEnvironment } from '../src/creative-runtime/environment-suitability.js';
import { ownerHeadlineProblem, headlineProblem } from '../src/creative-autonomy/stage-contract.js';
import { normaliseUploadFacts } from '../src/creative-autonomy/uploaded-media.js';
import { resolveBrandProfile, loadMerchantCreativeBrand } from '../src/creative-autonomy/brand-profile.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const PY = process.env.NORDLA_PYTHON || (process.platform === 'win32' ? 'python' : 'python3');
const ready = (() => { try { execFileSync(PY, ['-c', 'import numpy, PIL, scipy'], { stdio: 'ignore' }); return true; } catch { return false; } })();
const W = 1080; const H = 1350; const BOX = { x: 84, y: 472, width: 457, height: 662 };
function room(draw) { const pixels = new Uint8Array(W * H * 4); for (let y = 0; y < H; y += 1) for (let x = 0; x < W; x += 1) { const i = (y * W + x) * 4; const v = draw(x, y); pixels[i] = v[0]; pixels[i + 1] = v[1]; pixels[i + 2] = v[2]; pixels[i + 3] = 255; } return { width: W, height: H, pixels }; }
const calm = (x, y) => (y < 1075 ? [58 + y / 60, 57 + y / 60, 56 + y / 60] : [66 + (y - 1075) / 40, 64 + (y - 1075) / 40, 62 + (y - 1075) / 40]);

test('zone gate, local repositioning: a calm room with a window frame at the EDGE of the zone passes after the smallest sideways step', () => {
  const frame = (x, y) => (x >= 20 && x < 120 ? [200, 185, 160] : calm(x, y)); // a lit architectural band at the left edge
  const env = room(frame);
  assert.equal(assessEnvironment({ environment: env, productBox: BOX, ignoreHorizon: true }).suitable, false, 'refused where the product was planned');
  const moved = repositionZone({ environment: env, box: BOX, width: W });
  assert.ok(moved && moved.dx > 0 && moved.dx <= 280, JSON.stringify(moved && moved.dx)); assert.equal(moved.verdict.suitable, true);
  assert.equal(moved.dx % 40, 0, 'a bounded, discrete step');
});
test('zone gate: an OBJECT in the room (a block standing where the product could be) is refused at every position; a calm room needs no move', () => {
  const object = (x, y) => (x >= 150 && x < 700 && y >= 520 && y < 1100 ? [10, 10, 10] : calm(x, y)); // a big dark object across every candidate zone
  assert.equal(repositionZone({ environment: room(object), box: BOX, width: W }), null, 'no zone is empty: the variant stays refused');
  const clean = room(calm); assert.equal(assessEnvironment({ environment: clean, productBox: BOX, ignoreHorizon: true }).suitable, true);
});
test('zone gate: the search never leaves the frame margins', () => {
  const busy = (x, y) => ((Math.floor(x / 20) + Math.floor(y / 20)) % 2 ? [20, 20, 20] : [200, 200, 200]); // structure everywhere
  assert.equal(repositionZone({ environment: room(busy), box: BOX, width: W }), null);
  const edge = repositionZone({ environment: room(calm), box: { ...BOX, x: 10 }, width: W }); assert.ok(edge && 10 + edge.dx >= 40 && 10 + edge.dx + BOX.width <= W - 40, 'the moved zone keeps the 40 px margins');
});

test('the merchant headline: the figure rule that guards against a MODEL inventing facts does not apply to the merchant, every brand rule still does', () => {
  const profile = resolveBrandProfile(loadMerchantCreativeBrand('habb')); const ctx = { personalisation_offered: false, profile };
  assert.equal(ownerHeadlineProblem('4 appareils. Une seule batterie.', ctx), null);
  assert.equal(headlineProblem('4 appareils. Une seule batterie.', ctx), 'HEADLINE_HAS_A_FIGURE', 'a MODEL headline with a figure is still refused');
  for (const [h, why] of [['Prête même sous la pluie', 'HEADLINE_IMPLIES_RESISTANCE'], ['', 'EMPTY'], ['Titre de test', 'HEADLINE_IS_A_PLACEHOLDER'], ['x'.repeat(61), 'HEADLINE_TOO_LONG_CHARS'], ['Un deux trois quatre cinq six sept huit neuf', 'HEADLINE_TOO_LONG'], ['Gravez votre prénom', 'PERSONALISATION_NOT_OFFERED']]) assert.equal(ownerHeadlineProblem(h, ctx), why, h);
});
test('upload facts carry the merchant headline and the displayed lines (bounded) separately from the facts that feed the prompts', () => {
  const f = normaliseUploadFacts({ title: 'T', price: '49,00', features: ['a'], headline: ' 4 appareils. Une seule batterie. ', display_features: ['20 000 mAh', 'Jusqu’à 45 W', '2 câbles intégrés + 2 ports', 'quatrième'] });
  assert.equal(f.headline, '4 appareils. Une seule batterie.'); assert.deepEqual(f.display_features, ['20 000 mAh', 'Jusqu’à 45 W', '2 câbles intégrés + 2 ports']); assert.deepEqual(f.features, ['a']);
});

test('post-hoc support block (OFF by default since the 2026-11-06 rejection, kept only behind an explicit flag): a body with a long hanging cable rests on a block drawn BEHIND it; the authentic pixels are untouched; a product without a hanging part gets none', { skip: !ready && 'needs numpy, Pillow, scipy', timeout: 120_000 }, () => {
  const dir = mkdtempSync(join(tmpdir(), 'support-'));
  const mk = (name, withCable) => {
    execFileSync(PY, ['-c', `
import sys, json, numpy as np
from PIL import Image
a = np.zeros((600, 400, 4), np.uint8)
a[40:420, 60:340] = (120, 170, 235, 255)                       # the body (opaque)
${withCable ? "a[420:560, 120:134] = (110, 150, 220, 255)       # a cable hanging 140 px below the body" : ''}
Image.fromarray(a, 'RGBA').save(sys.argv[1] + '/' + sys.argv[2] + '.png')
json.dump({'bbox': {'x': 0, 'y': 0, 'w': 400, 'h': ${withCable ? 560 : 420}}}, open(sys.argv[1] + '/' + sys.argv[2] + '.json', 'w'))`, dir, name]);
  };
  mk('hang', true); mk('flat', false);
  execFileSync(PY, ['-c', `
import sys, json, numpy as np
from PIL import Image
im = np.zeros((1350, 1080, 3), np.uint8); im[:1075] = (60, 60, 58); im[1075:] = (80, 78, 74)
Image.fromarray(im).save(sys.argv[1] + '/room.png')
json.dump({'bottom_front': [400, 1134], 'top_front': [400, 600], 'foreground_mask': None, 'slit_y': None, 'render_backend': 'SCENE_AROUND_PRODUCT', 'contact_shadow': True, 'product_level': 1.0, 'resolution': [1080, 1350], 'support_block': True}, open(sys.argv[1] + '/room.png.json', 'w'))
json.dump({'backdrop': 'WALL_AND_FLOOR', 'backdrop_tone': 'CHARCOAL', 'floor_finish': 'MATTE', 'key_light': {'kind': 'STRIP', 'side': 'LEFT', 'intensity': 'MEDIUM', 'temperature': 'COOL', 'purpose': 'x'}, 'accent_lights': [], 'camera': {'height': 'PRODUCT_CENTER', 'framing': 'MEDIUM', 'product_position': 'LEFT_THIRD'}, 'props': [], 'headline': 'Un titre', 'text_placement': 'RIGHT_COLUMN', 'show_price': 'YES', 'rationale': 'r'}, open(sys.argv[1] + '/stage.json', 'w'))
json.dump({'product_title': 'Produit test', 'variant': 'Bleu', 'price': '49,00 €', 'merchant': 'HABB, Namur', 'features': ['20 000 mAh'], 'personalisation_offered': False}, open(sys.argv[1] + '/faits.json', 'w'))`, dir]);
  const run = (name) => JSON.parse(execFileSync(PY, [join(ROOT, 'scripts/creative-autonomy/compose_stage.py'), join(dir, 'stage.json'), join(dir, 'room.png'), join(dir, `${name}.png`), join(dir, `${name}.json`), join(dir, 'faits.json'), join(dir, `${name}_out.png`)]).toString().trim().split('\n').pop());
  const hang = run('hang'); const flat = run('flat');
  assert.ok(hang.support?.drawn, JSON.stringify(hang.support)); assert.ok(hang.support.drop_px >= 100, 'as high as the hanging cable is long');
  assert.equal(flat.support, null, 'no support for a product that stands on its own base');
  assert.equal(hang.fidelity.max_level_difference_after_removing_layers, 0, 'the authentic product pixels are untouched'); assert.equal(flat.fidelity.max_level_difference_after_removing_layers, 0);
  assert.ok(!hang.technical.defects.includes('PRODUCT_FIDELITY_NOT_MEASURABLE'));
});
