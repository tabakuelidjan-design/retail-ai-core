// C3 (2026-11-06): the ZONE the decor must keep clear is the USEFUL FOOTPRINT of the product, and a MOVE can never be used to dodge a parasite object.
// Before C3 the zone was the whole rectangle of the product box (+8 %): any architecture that entered it (a window jamb at the edge of the cable loop) counted as an object, the room with the emptiest zone won (score = -structure),
// and `repositionZone` slid the product up to 26 % of the width until it found calm: an object in the room was therefore "refused wherever the product would stand" only in theory, in practice the product moved AWAY from it.
// Now:
//   CORE      the columns of the BODY (the base width, +8 %) from the top of the box to the support strip under the base: the calibrated structure measure (environment-suitability.js) must stay under its limit. Architecture
//             that CROSSES the body is refused like any other structure (no exception: the product would stand in front of a pillar).
//   HANGING   the rest of the silhouette (the cable): only a compact OBJECT may not be there. A band of architecture (touching the frame and spanning at least 45 % of a side: a window frame, a pillar, a wall) is compatible.
//   SWEPT     the zone the product could reach by a move (+- max_shift_share of the width, 5 %): a compact OBJECT anywhere in it refuses the variant, WHATEVER the move. A move may dodge ARCHITECTURE, never an object.
//   MOVE      at most 5 % of the width (the product stays in the slot STAGE chose), by steps of 40 px, and after the move: the body keeps a credible support (not worse than before), the hanging part stays visible
//             (inside the frame with a margin), the title zone STAGE chose stays free (the compositor's own geometry). A move that breaks one of them is refused, not kept.
// Nothing here ranks the variants: all the admissible ones are listed, the first is used, the owner compares (C4).
import { decodePng } from '../creative-intelligence/png-pixels.js';
import { assessEnvironment, SUITABILITY } from '../creative-runtime/environment-suitability.js';
import { CONTACT_STATUS, measureSupportContact } from './support-contact.js';

export const FOOTPRINT = Object.freeze({
  min_object_blocks: 4, strip_px: 40, max_shift_share: 0.05, step_px: 40, architecture_span_share: 0.45, frame_margin_px: 24,
  // the compositor's own title geometry (compose_stage.py): margin 88 px at 1080, silhouette pad 3 % of the width, column at least 22 % of the width, preferred corner width 46 %, 80 px headline on 3 lines
  title_margin_px: 88, title_pad_share: 0.03, title_column_min_share: 0.22, title_corner_share: 0.46, title_block_h_px: 273, title_column_top_share: 0.18, title_bottom_reserve_px: 150,
});

/** The mask the plate writes (8-bit grayscale PNG, 255 = the product): { width, height, alpha }. */
export function loadMask(bytes) {
  const img = decodePng(bytes); const alpha = new Uint8Array(img.width * img.height);
  for (let i = 0; i < alpha.length; i += 1) alpha[i] = img.pixels[i * 4];
  return { width: img.width, height: img.height, alpha };
}

const lumaAt = (p, i) => 0.299 * p[i] + 0.587 * p[i + 1] + 0.114 * p[i + 2];

/** The strong blocks of the decor (the same measure as environment-suitability.js: a block whose mean luma differs from its right or lower neighbour by more than the structure level), grouped in connected components. */
export function structureComponents(env) {
  const { width, height, pixels } = env; const B = Math.max(8, Math.round(width * SUITABILITY.structure_block_ratio));
  const nx = Math.floor(width / B); const ny = Math.floor(height / B); const mean = new Float32Array(nx * ny);
  for (let by = 0; by < ny; by += 1) for (let bx = 0; bx < nx; bx += 1) { let s = 0; for (let y = by * B; y < (by + 1) * B; y += 1) for (let x = bx * B; x < (bx + 1) * B; x += 1) s += lumaAt(pixels, (y * width + x) * 4); mean[by * nx + bx] = s / (B * B); }
  const strong = new Uint8Array(nx * ny);
  for (let by = 0; by < ny - 1; by += 1) for (let bx = 0; bx < nx - 1; bx += 1) if (Math.max(Math.abs(mean[by * nx + bx + 1] - mean[by * nx + bx]), Math.abs(mean[(by + 1) * nx + bx] - mean[by * nx + bx])) > SUITABILITY.structure_level) strong[by * nx + bx] = 1;
  const label = new Int32Array(nx * ny).fill(-1); const comps = [];
  for (let s0 = 0; s0 < strong.length; s0 += 1) {
    if (!strong[s0] || label[s0] >= 0) continue;
    const id = comps.length; const stack = [s0]; label[s0] = id; const c = { id, blocks: [], minx: nx, maxx: 0, miny: ny, maxy: 0 };
    while (stack.length) {
      const cur = stack.pop(); const cx = cur % nx; const cy = Math.floor(cur / nx); c.blocks.push(cur);
      c.minx = Math.min(c.minx, cx); c.maxx = Math.max(c.maxx, cx); c.miny = Math.min(c.miny, cy); c.maxy = Math.max(c.maxy, cy);
      for (let dy = -2; dy <= 2; dy += 1) for (let dx = -2; dx <= 2; dx += 1) { // a lit edge has gaps: fragments within 2 blocks are one structure
        const x = cx + dx; const y = cy + dy; if (x < 0 || y < 0 || x >= nx || y >= ny) continue; const j = y * nx + x;
        if (strong[j] && label[j] < 0) { label[j] = id; stack.push(j); }
      }
    }
    comps.push(c);
  }
  for (const c of comps) {
    const touches = c.minx <= 1 || c.miny <= 1 || c.maxx >= nx - 2 || c.maxy >= ny - 2;
    const spanW = ((c.maxx - c.minx + 1) * B) / width; const spanH = ((c.maxy - c.miny + 1) * B) / height; const thinHorizontal = spanW >= 0.5 && c.maxy - c.miny + 1 <= 3; // a wall/floor line
    c.kind = thinHorizontal || (touches && (spanW >= FOOTPRINT.architecture_span_share || spanH >= FOOTPRINT.architecture_span_share)) ? 'ARCHITECTURE' : 'OBJECT';
    c.rect_px = { x: c.minx * B, y: c.miny * B, width: (c.maxx - c.minx + 1) * B, height: (c.maxy - c.miny + 1) * B };
  }
  return { B, nx, ny, label, comps };
}

const blocksOfRect = (g, r) => { const set = new Set(); for (let by = Math.max(0, Math.floor(r.y / g.B)); by <= Math.min(g.ny - 1, Math.floor((r.y + r.height) / g.B)); by += 1) for (let bx = Math.max(0, Math.floor(r.x / g.B)); bx <= Math.min(g.nx - 1, Math.floor((r.x + r.width) / g.B)); bx += 1) set.add(by * g.nx + bx); return set; };
/** The blocks the silhouette of the mask covers when shifted by dx, grown by one block. */
function blocksOfMask(g, mask, dx) {
  const set = new Set();
  for (let y = 0; y < mask.height; y += 2) for (let x = 0; x < mask.width; x += 2) {
    if (mask.alpha[y * mask.width + x] <= 13) continue;
    const bx = Math.floor((x + dx) / g.B); const by = Math.floor(y / g.B);
    for (let j = -1; j <= 1; j += 1) for (let i = -1; i <= 1; i += 1) { const xx = bx + i; const yy = by + j; if (xx >= 0 && yy >= 0 && xx < g.nx && yy < g.ny) set.add(yy * g.nx + xx); }
  }
  return set;
}
/** The compact OBJECT components that touch a set of blocks. */
const objectsTouching = (g, blocks) => { const ids = new Set(); for (const b of blocks) { const id = g.label[b]; if (id >= 0 && g.comps[id].kind === 'OBJECT' && g.comps[id].blocks.length >= FOOTPRINT.min_object_blocks) ids.add(id); } return [...ids].map((id) => ({ kind: 'OBJECT', rect_px: g.comps[id].rect_px, blocks: g.comps[id].blocks.length })); };

const coreRect = (contact, box, dx) => { const half = contact.base_w_px / 2; return { x: contact.x + dx - half, y: box.y0, width: contact.base_w_px, height: contact.y + FOOTPRINT.strip_px - box.y0 }; };

/** Is the title zone STAGE chose free of the (padded) silhouette, with the compositor's own geometry? */
export function titleZoneFree({ stage, canvas, box, mask, dx }) {
  const [W, H] = canvas; const F = FOOTPRINT; const m = F.title_margin_px; const place = stage?.text_placement; if (!place) return { free: true, zone: null };
  const left = place.endsWith('LEFT') || place === 'LEFT_COLUMN';
  const prodRight = box.x0 + dx + box.w; const prodLeft = box.x0 + dx;
  const col = place === 'RIGHT_COLUMN' ? Math.max(W * F.title_column_min_share, W - prodRight - 2 * m) : place === 'LEFT_COLUMN' ? Math.max(W * F.title_column_min_share, prodLeft - 2 * m) : W * F.title_corner_share;
  const x = left ? m : W - m - col; const y = /COLUMN/.test(place) ? Math.round(H * F.title_column_top_share) : place.startsWith('TOP') ? m : H - m - F.title_block_h_px - F.title_bottom_reserve_px;
  const zone = { x, y, width: col, height: F.title_block_h_px }; const pad = Math.max(6, Math.round(F.title_pad_share * W));
  let hits = 0; // the silhouette pixels (sampled every 2 px) inside the padded title zone: a move must never make it worse, even when the zone is already touched at the slot
  for (let yy = 0; yy < mask.height; yy += 2) { if (yy < zone.y - pad || yy > zone.y + zone.height + pad) continue; for (let xx = 0; xx < mask.width; xx += 2) if (mask.alpha[yy * mask.width + xx] > 13) { const px = xx + dx; if (px >= zone.x - pad && px <= zone.x + zone.width + pad) hits += 1; } }
  return { free: hits === 0, overlap_samples: hits, zone };
}

/**
 * @param {{ decorPng, mask: {width,height,alpha}, plate: { canvas, box, contact_front, body_anchor }, stage }} input the plate is the meta written by scene_plate.py
 * @returns {{ admissible: boolean, dx: number, rejection: string|null, reasons: string[], checks: object }}
 */
export function chooseFootprint({ decorPng, mask, plate, stage }) {
  const env = decodePng(decorPng); const g = structureComponents(env); const [W, H] = plate.canvas; const F = FOOTPRINT;
  const contact = { ...plate.body_anchor, x: plate.contact_front[0], y: plate.contact_front[1] }; const box = plate.box;
  const maxShift = Math.round(F.max_shift_share * W); const shifts = [0, F.step_px, -F.step_px].filter((d) => Math.abs(d) <= maxShift);
  const supportSurface = stage?.support_surface ?? 'FLOOR';
  const checks = { max_shift_px: maxShift, tried: [] };
  const base = (dx) => {
    const core = assessEnvironment({ environment: env, productBox: coreRect(contact, box, dx), ignoreHorizon: true });
    const shifted = { ...contact, x: contact.x + dx };
    const support = measureSupportContact({ decorPng, contact: shifted, supportSurface });
    const cable = { inside_frame: box.x0 + dx >= F.frame_margin_px && box.x0 + dx + box.w <= W - F.frame_margin_px && box.y0 + box.h <= H - 4 };
    const title = titleZoneFree({ stage, canvas: plate.canvas, box, mask, dx });
    return { dx, core: { suitable: core.suitable, structure_share: core.measured.structure_share ?? null, limit: core.limit.max_structure_share }, support: { status: support.status, missing: support.missing }, cable, title };
  };
  const at0 = base(0); checks.tried.push(at0);
  const worse = (a) => (at0.support.status === CONTACT_STATUS.CONFIRMED && a.support.status !== CONTACT_STATUS.CONFIRMED) ? 'MOVE_BREAKS_SUPPORT' : (at0.cable.inside_frame && !a.cable.inside_frame) ? 'MOVE_BREAKS_CABLE_VISIBILITY' : (a.title.overlap_samples > at0.title.overlap_samples) ? 'MOVE_BREAKS_TITLE_SPACE' : null;
  if (at0.core.suitable) { checks.chosen = at0; return { admissible: true, dx: 0, rejection: null, reasons: [], checks }; }
  // SWEPT: the body zone is NOT calm at the stage slot. If a compact object (4 blocks or more) lies anywhere in the zone the product could reach, the variant is refused WHATEVER the move (no bypass: a move may dodge
  // architecture, never an object). A room that is calm at the slot is accepted as before and never reaches this guard (the calibrated limit tolerates specks).
  const swept = new Set();
  for (const dx of [-maxShift, 0, maxShift]) { blocksOfMask(g, mask, dx).forEach((b) => swept.add(b)); blocksOfRect(g, coreRect(contact, box, dx)).forEach((b) => swept.add(b)); }
  const sweptObjects = objectsTouching(g, swept); checks.swept_objects = sweptObjects;
  if (sweptObjects.length) return { admissible: false, dx: 0, rejection: 'PARASITE_OBJECT_NEAR_PRODUCT', reasons: [`a compact object (${sweptObjects.length}) lies where the product stands or could stand within ${maxShift} px: a move may dodge architecture, never an object`], checks };
  const reasons = [`the body zone is not calm (structure ${at0.core.structure_share} against ${at0.core.limit}) and the room holds no object near the product: the structure is architecture or texture`];
  for (const dx of shifts.filter((d) => d !== 0)) {
    const a = base(dx); checks.tried.push(a);
    if (!a.core.suitable) { reasons.push(`move ${dx} px: the body zone is still not calm (${a.core.structure_share})`); continue; }
    const broke = worse(a); if (broke) { reasons.push(`move ${dx} px refused: ${broke}`); continue; }
    checks.chosen = a; return { admissible: true, dx, rejection: null, reasons: [`moved ${dx} px (within ${maxShift} px): body zone calm, support not worse, cable visible, title zone free`], checks };
  }
  return { admissible: false, dx: 0, rejection: 'PRODUCT_ZONE_NOT_EMPTY', reasons, checks };
}
