// C3 offline replay (no provider, no network): the ARCHIVED decors against the OLD rule (rectangle + slide up to 26 %) and the NEW one (footprint, swept-zone guard, 5 % move bound).
// usage: node scripts/creative-autonomy/replay-footprint-zone.mjs <plate_dir>:<scene.png> [...]   (plate_dir holds scene_plate.png.json and scene_plate.png.mask.png)
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { decodePng } from '../../src/creative-intelligence/png-pixels.js';
import { assessEnvironment, repositionZone } from '../../src/creative-runtime/environment-suitability.js';
import { chooseFootprint, loadMask } from '../../src/creative-autonomy/footprint-zone.js';

for (const arg of process.argv.slice(2)) {
  const [dir, scene] = arg.split('::'); const meta = JSON.parse(readFileSync(join(dir, 'scene_plate.png.json'), 'utf8'));
  const decor = readFileSync(join(dir, scene)); const [W] = meta.canvas; const box = meta.box;
  const old = assessEnvironment({ environment: decodePng(decor), productBox: { x: box.x0, y: box.y0, width: box.w, height: box.h }, ignoreHorizon: true });
  const slid = old.suitable ? null : repositionZone({ environment: decodePng(decor), box: { x: box.x0, y: box.y0, width: box.w, height: box.h }, width: W });
  const plate = meta.body_anchor ? meta : { ...meta, contact_front: meta.bottom_front, body_anchor: { x: meta.bottom_front[0], y: meta.bottom_front[1], base_w_px: Math.round(box.w * 0.9), drop_px: 0 } };
  const stage = { support_surface: 'FLOOR', text_placement: 'RIGHT_COLUMN' };
  const fp = chooseFootprint({ decorPng: decor, mask: loadMask(readFileSync(meta.mask && existsSync(meta.mask) ? meta.mask : join(dir, 'scene_plate.png.mask.png'))), plate, stage });
  console.log(JSON.stringify({ scene: arg, OLD: { rectangle_suitable: old.suitable, structure_share: old.measured.structure_share, slid_dx: slid?.dx ?? null, verdict: old.suitable ? 'ACCEPTED' : slid ? `ACCEPTED_AFTER_SLIDE_${slid.dx}` : 'REFUSED' },
    NEW: { admissible: fp.admissible, dx: fp.dx, rejection: fp.rejection, reasons: fp.reasons, swept_objects: fp.checks.swept_objects?.map((o) => o.rect_px) ?? [], core: (fp.checks.chosen ?? fp.checks.tried[0])?.core } }, null, 1));
}
