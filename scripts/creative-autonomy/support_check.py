"""SUPPORT CHECK (2026-11-08): is the planned point of support of the product ON a horizontal support surface that the generator really drew? Offline, no network, no cost.

Real runs 2026-11-08: the set is drawn around an EMPTY reserved area; the plan says where the product's base will rest (contact_front, the front edge of the support at about 84 % of the height). The generator ignored it
(the front edge of the step was drawn at 69 %, the product was then pasted 206 px lower, on the plain vertical face). The checks measured that the zone was EMPTY (a smooth face is), never that a SUPPORT was there.

Measure: in the columns of the product's body, the horizontal edges of the image are found slice by slice (a step of the luminance), linked from slice to slice into lines (tracks), and the lines are compared to the planned point:
  COMPATIBLE    the base lies on a horizontal edge (within the tolerance), or on a top plane that an upper line and a horizontal front edge bracket
  INCOMPATIBLE  the lowest line above the planned point is a clear HORIZONTAL edge and nothing else stands between: the base would rest on the face under the front edge
  UNCERTAIN     the line is diagonal (perspective), weak, mixed with others, or the plane behind it is not seen: a person (or a better measure) decides; never a silent pass
Usage:  python support_check.py measure <image.png> <plate.json>
        python support_check.py place   <image.png> <plate.json> <examen.json> <produit_rgba.png> <out.png> [<proposition.png.report.json>]   (a COPY with the product at the detected edge, only when it is coherent)"""
import json
import sys

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

TOL_FRAC = 0.035        # tolerance of the base on the edge, share of the frame height
WINDOW_ABOVE = 0.45     # search window above the planned point
WINDOW_BELOW = 0.12     # and below it
MIN_STEP = 7.0          # luminance levels (0..255) of a usable edge
MAX_SLOPE = 0.08        # a nearly horizontal line (dy/dx); beyond it the line is a perspective diagonal
SLICES = 6


def _luma(img):
    a = np.asarray(img.convert('RGB')).astype(np.float32)
    return 0.2126 * a[..., 0] + 0.7152 * a[..., 1] + 0.0722 * a[..., 2]


def _step_profile(prof):
    """SIGNED step of a vertical luminance profile: mean of 5 px below - mean of 5 px above, at every row (negative: the image gets darker going down, the signature of a lit top plane ending at its front edge)."""
    n = len(prof)
    s = np.zeros(n, np.float32)
    c = np.concatenate([[0.0], np.cumsum(prof, dtype=np.float64)])
    for y in range(6, n - 7):
        s[y] = (c[y + 7] - c[y + 2]) / 5.0 - (c[y - 1] - c[y - 6]) / 5.0
    return s


def _peaks(s, y_lo, y_hi, min_step):
    out = []
    for y in range(max(y_lo, 7), min(y_hi, len(s) - 8)):
        if abs(s[y]) >= min_step and abs(s[y]) == np.abs(s[y - 8:y + 9]).max():
            out.append((y, float(s[y])))
    return out


def _tracks(edges, pitch, cx):
    tracks = []
    link = 0.2 * pitch + 14
    for sx, e in edges:
        for y, st in e:
            for t in tracks:
                lx, ly = t['pts'][-1]
                if sx > lx and sx - lx <= 1.6 * pitch and abs(y - (ly + (t['slope'] or 0.0) * (sx - lx))) <= link:
                    t['pts'].append((sx, y)); t['steps'].append(st)
                    if len(t['pts']) >= 2:
                        t['slope'] = float(np.polyfit([p[0] for p in t['pts']], [p[1] for p in t['pts']], 1)[0])
                    break
            else:
                tracks.append({'pts': [(sx, y)], 'steps': [st], 'slope': None})
    out = []
    for t in tracks:
        if len(t['pts']) < 3:
            continue
        xs = np.array([p[0] for p in t['pts']]); ys = np.array([p[1] for p in t['pts']], float)
        a, b = np.polyfit(xs, ys, 1)
        med = float(np.median(t['steps']))
        out.append({'y': float(a * cx + b), 'slope': float(a), 'step': abs(med), 'down': med < 0, 'slices': len(t['pts'])})
    return out


def measure(img, plate):
    L = _luma(img)
    H, W = L.shape
    cx, cy = plate['contact_front']
    half = int(0.30 * plate['box']['w'])
    x_lo, x_hi = max(0, cx - half), min(W, cx + half)
    tol = TOL_FRAC * H
    y_lo, y_hi = int(cy - WINDOW_ABOVE * H), int(cy + WINDOW_BELOW * H)
    pitch = (x_hi - x_lo) / SLICES
    edges = []
    for k in range(SLICES):
        xa, xb = int(x_lo + k * pitch), int(x_lo + (k + 1) * pitch)
        edges.append(((xa + xb) / 2.0, sorted(_peaks(_step_profile(L[:, xa:xb].mean(axis=1)), y_lo, y_hi, MIN_STEP), key=lambda p: -abs(p[1]))))
    tracks = _tracks(edges, pitch, cx)
    result = {'planned_contact': [int(cx), int(cy)], 'footprint_columns': [int(x_lo), int(x_hi)], 'tolerance_px': round(tol, 1),
              'tracks': [{'y_at_contact_x': round(t['y'], 1), 'slope_dy_dx': round(t['slope'], 3), 'step_levels': round(t['step'], 1), 'darker_below': t['down'], 'slices': t['slices']} for t in sorted(tracks, key=lambda t: t['y'])]}
    strong = [t for t in tracks if t['step'] >= MIN_STEP]
    if not strong:
        return {**result, 'outcome': 'UNCERTAIN', 'reason': 'NO_USABLE_EDGE', 'detail': f'no line of at least {MIN_STEP} levels over three slices near the planned point'}
    near = [t for t in strong if abs(t['y'] - cy) <= tol]
    above = sorted([t for t in strong if t['y'] < cy - tol], key=lambda t: -t['y'])
    below = sorted([t for t in strong if cy + tol < t['y'] <= cy + WINDOW_BELOW * H], key=lambda t: t['y'])
    if near:
        t = max(near, key=lambda t: t['step'])
        if abs(t['slope']) <= MAX_SLOPE:
            return {**result, 'outcome': 'COMPATIBLE', 'reason': 'BASE_ON_THE_EDGE', 'detail': f"the planned point is {cy - t['y']:+.0f} px from a horizontal drawn edge (tolerance {tol:.0f})"}
        return {**result, 'outcome': 'UNCERTAIN', 'reason': 'DIAGONAL_EDGE', 'detail': f"the drawn edge at the planned point is diagonal (slope {t['slope']:.2f})"}
    full = [t for t in strong if t['slices'] >= SLICES - 1]          # lines drawn across the whole footprint (5 or 6 slices of 6)
    partial = [t for t in strong if 3 <= t['slices'] < SLICES - 1]    # lines that cover a part of it only (an end of the support, an object)
    above_full = sorted([t for t in full if t['y'] < cy - tol], key=lambda t: -t['y'])
    below_full = sorted([t for t in full if cy + tol < t['y'] <= cy + WINDOW_BELOW * H], key=lambda t: t['y'])
    if below_full and above_full:
        # the planned point lies between an upper line U and a lower line D: a TOP PLANE if D is the strong front edge (darker below) and U the back; a FACE if U is the strong front edge and D only a weak floor line
        U, D = above_full[0], below_full[0]
        if abs(D['slope']) <= MAX_SLOPE and D['down'] and D['step'] >= 2 * MIN_STEP and D['step'] >= 0.6 * U['step']:
            return {**result, 'outcome': 'COMPATIBLE', 'reason': 'BASE_ON_THE_TOP_PLANE', 'detail': f"the planned point lies between an upper line ({U['y']:.0f}) and a horizontal front edge {D['y'] - cy:.0f} px below it (darker below: a lit top plane ending at its edge)"}
        if abs(U['slope']) <= MAX_SLOPE and U['down'] and U['step'] >= 2 * MIN_STEP and D['step'] < 0.5 * U['step'] and not partial:
            return {**result, 'outcome': 'INCOMPATIBLE', 'reason': 'BASE_BELOW_THE_FRONT_EDGE', 'gap_px': round(cy - U['y'], 1),
                    'dominant_edge': {'y_at_contact_x': round(U['y'], 1), 'slope_dy_dx': round(U['slope'], 3), 'step_levels': round(U['step'], 1), 'slices_agreeing': U['slices']},
                    'detail': f"a strong horizontal front edge (darker below) is drawn {cy - U['y']:.0f} px ({(cy - U['y']) / H:.0%} of the height) above the planned point; the only line below it is weak ({D['step']:.1f} against {U['step']:.1f} levels): the base would rest on the face under the edge"}
        if abs(U['slope']) > MAX_SLOPE:
            return {**result, 'outcome': 'UNCERTAIN', 'reason': 'DIAGONAL_EDGE', 'detail': f"the line above the planned point is diagonal (slope {U['slope']:.2f}): a perspective that a height alone cannot judge"}
        return {**result, 'outcome': 'UNCERTAIN', 'reason': 'SURFACE_TYPE_AMBIGUOUS', 'detail': 'the planned point lies between two lines whose roles (front edge, back edge, floor line) cannot be told from the luminance alone'}
    if below_full and not above_full:
        return {**result, 'outcome': 'UNCERTAIN', 'reason': 'PLANE_BEHIND_NOT_SEEN', 'detail': f"a line lies {below_full[0]['y'] - cy:.0f} px under the planned point, but no upper line shows the plane it would stand on"}
    if not above_full:
        return {**result, 'outcome': 'UNCERTAIN', 'reason': 'NO_EDGE_ABOVE', 'detail': 'no line drawn across the footprint above the planned point'}
    front = above_full[0]
    gap = cy - front['y']
    if abs(front['slope']) > MAX_SLOPE:
        return {**result, 'outcome': 'UNCERTAIN', 'reason': 'DIAGONAL_EDGE', 'detail': f"the lowest line across the footprint above the planned point is diagonal (slope {front['slope']:.2f}), {gap:.0f} px above it"}
    if front['step'] < MIN_STEP * 1.5 or not front['down']:
        return {**result, 'outcome': 'UNCERTAIN', 'reason': 'WEAK_OR_UNSIGNED_EDGE', 'detail': f"the lowest line above the planned point is weak or not a front edge ({front['step']:.1f} levels, {'darker' if front['down'] else 'lighter'} below)"}
    between = [t for t in partial if front['y'] < t['y'] < cy + tol]
    if between:
        return {**result, 'outcome': 'UNCERTAIN', 'reason': 'PARTIAL_LINES', 'detail': f"a clear horizontal edge lies {gap:.0f} px above the planned point, but partial lines stand between: {[round(t['y']) for t in between][:4]}"}
    return {**result, 'outcome': 'INCOMPATIBLE', 'reason': 'BASE_BELOW_THE_FRONT_EDGE', 'gap_px': round(gap, 1),
            'dominant_edge': {'y_at_contact_x': round(front['y'], 1), 'slope_dy_dx': round(front['slope'], 3), 'step_levels': round(front['step'], 1), 'slices_agreeing': front['slices']},
            'detail': f"one clear horizontal front edge is drawn {gap:.0f} px ({gap / H:.0%} of the height) above the planned point and no other line stands between them: the base would rest on the face under it"}


def _ink_bbox(report_path):
    """Bounding box (x0, y0, x1, y1) of the title ink of a composite: the pixels that differ between proposition.png and proposition.png.notitle.png. None when the pair is not there."""
    import os
    if not report_path or not report_path.endswith('.report.json'):
        return None
    titled = report_path[:-len('.report.json')]
    plain = titled + '.notitle.png'
    if not (os.path.exists(titled) and os.path.exists(plain)):
        return None
    a = np.asarray(Image.open(titled).convert('RGB')).astype(np.int16); b = np.asarray(Image.open(plain).convert('RGB')).astype(np.int16)
    d = np.abs(a - b).max(axis=2) > 40
    ys, xs = np.where(d)
    return [int(xs.min()), int(ys.min()), int(xs.max()), int(ys.max())] if len(xs) else None


def place_copy(img, plate, exam, rgba, report_path, out_path, ignore_title=False):
    """A COPY (never the compositor's result) with the product moved so that its base lies on the detected edge, when that stays coherent. Returns the verdict of every coherence check."""
    m = measure(img, plate)
    res = {'measure': m}
    if m['outcome'] != 'INCOMPATIBLE':
        return {**res, 'placed': False, 'why': f"nothing to move: the measure says {m['outcome']} ({m.get('reason')})"}
    H, W = img.height, img.width
    box = plate['box']; cx, cy = plate['contact_front']
    edge = m['dominant_edge']['y_at_contact_x']
    new_cy = int(edge - max(22, 0.015 * H))  # the base a little BEHIND the front edge, on the top plane, never on the lip
    dy = new_cy - cy
    x0, y0, w, h = box['x0'], box['y0'] + dy, box['w'], box['h']
    checks = {'move_px': int(dy)}
    checks['product_inside_frame'] = bool(y0 >= 0 and y0 + h <= H and x0 >= 0 and x0 + w <= W)
    checks['edge_horizontal'] = abs(m['dominant_edge']['slope_dy_dx']) <= MAX_SLOPE
    bf = plate['bottom_front']
    checks['cable_tip_inside_frame'] = bool(bf[1] + dy < H)
    checks['cable_tip_xy'] = [int(bf[0]), int(bf[1] + dy)]
    # the TEXT: the ink of the title block, measured on the composite (titled image against its no-title twin), against the product's box after the move (a gap under 16 px counts as touching)
    ink = _ink_bbox(report_path)
    checks['title_ink_bbox'] = ink
    if ink:
        horizontal_gap = x0 - ink[2]
        vertical_overlap = not (y0 + h < ink[1] or y0 > ink[3])
        checks['title_gap_to_product_box_px'] = int(horizontal_gap)
        checks['text_overlaps_product_box'] = bool(vertical_overlap and horizontal_gap < 16)
    else:
        checks['text_overlaps_product_box'] = False
        checks['title_check'] = 'NOT_MEASURED (no composite to measure the title on)'
    checks['product_height_share_after'] = round(h / H, 3)
    # ignore_title: the placement is judged on the SUPPORT first (frame, edge, cable); the conflict with the title is reported and treated afterwards
    ok = checks['product_inside_frame'] and checks['edge_horizontal'] and checks['cable_tip_inside_frame'] and (ignore_title or not checks['text_overlaps_product_box'])
    res['checks'] = checks
    if not ok:
        failing = [k for k in ('product_inside_frame', 'edge_horizontal', 'cable_tip_inside_frame') if not checks[k]] + (['text_overlaps_product_box'] if checks['text_overlaps_product_box'] else [])
        return {**res, 'placed': False, 'why': 'a coherence check fails: ' + ', '.join(failing)}
    bb = exam['bbox']
    prod = Image.open(rgba).convert('RGBA').crop((bb['x'], bb['y'], bb['x'] + bb['w'], bb['y'] + bb['h'])).resize((w, h), Image.LANCZOS)
    base = img.convert('RGBA')
    shadow = Image.new('RGBA', base.size, (0, 0, 0, 0))
    ImageDraw.Draw(shadow).ellipse([cx - int(0.28 * w), new_cy - 10, cx + int(0.28 * w), new_cy + 14], fill=(0, 0, 0, 110))
    base = Image.alpha_composite(base, shadow.filter(ImageFilter.GaussianBlur(9)))
    layer = Image.new('RGBA', base.size, (0, 0, 0, 0)); layer.paste(prod, (x0, y0), prod)
    out = Image.alpha_composite(base, layer).convert('RGB')
    out.save(out_path)
    return {**res, 'placed': True, 'new_contact': [int(cx), int(new_cy)], 'copy': out_path, 'note': 'a demonstration copy: the product is pasted with its authentic pixels, a plain shadow and no scrim; the real compositor would redo the light, the shadow and the title'}


if __name__ == '__main__':
    cmd = sys.argv[1]
    if cmd == 'measure':
        print(json.dumps(measure(Image.open(sys.argv[2]), json.load(open(sys.argv[3], encoding='utf-8'))), ensure_ascii=False))
    elif cmd == 'place':
        rep = sys.argv[7] if len(sys.argv) > 7 and sys.argv[7] != '--ignore-title' else None
        ignore_title = '--ignore-title' in sys.argv[7:]
        print(json.dumps(place_copy(Image.open(sys.argv[2]).convert('RGB'), json.load(open(sys.argv[3], encoding='utf-8')), json.load(open(sys.argv[4], encoding='utf-8')), sys.argv[5], rep, sys.argv[6], ignore_title), ensure_ascii=False))
    else:
        raise SystemExit('measure | place')
