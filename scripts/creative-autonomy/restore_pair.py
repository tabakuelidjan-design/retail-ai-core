"""Nordla Création, test « Qwen pleins pouvoirs » (local, 0 €, aucun réseau).
Pour UNE sortie du modèle, garde DEUX versions clairement identifiées et les montre côte à côte :
  raw_<tag>.png       la sortie BRUTE de Qwen, copiée telle quelle (octets identiques) ;
  restored_<tag>.png  la même image où les pixels AUTHENTIQUES du produit (découpage corrigé) sont remis par-dessus, à la position réellement occupée par le produit dans la sortie ;
  pair_<tag>.png      brute | restaurée, même taille ; crops_<tag>.png : la base et les marquages, brute | restaurée ;
  drift_<tag>.json    dérive du modèle sur le produit AVANT restauration, par zone (corrélation de luminance, écart moyen, décalage de teinte) et le décalage trouvé.
Le modèle REDESSINE le produit : il le déplace et change son échelle (essai réel B0 du 2026-11-07 : échelle 0,88 et 0,92, décalage de 40 à 85 px). La restauration cherche donc la POSE réelle
(échelle ET position) par corrélation de luminance, puis colle les pixels authentiques à cette pose. Un collage à la position prévue laissait un doublon de la boucle du câble (v2) ou ne trouvait rien (v1).
La restauration n'invente rien : si le produit n'est pas retrouvé (corrélation trop faible, ou échelle en butée de la recherche), rien n'est collé et le rapport le dit.
Usage : python restore_pair.py <raw.png> <frame.json> <produit_rgba_corrige.png> <examen.json> <out_dir> <tag>
"""
import json, shutil, sys
from pathlib import Path
import numpy as np
from PIL import Image, ImageDraw, ImageFont
from scipy.signal import fftconvolve

MIN_NCC = 0.85                  # real B0 poses scored 0.976 and 0.977; a wrong pose scored 0.43 to 0.68
SCALE_MIN, SCALE_MAX, SCALE_STEP = 0.60, 1.60, 0.04   # coarse search, relative to the planned scale of the frame
DS = 2                          # the coarse search runs at half resolution
# zones in SOURCE-photo pixels (same numbers as the step-0 close-ups)
ZONES = {
    'marquages (45W, REMAX, 20000mAh)': (600, 900, 960, 1060),
    'anneau (texte, vitre)': (640, 470, 950, 670),
    'ports du dessus': (700, 150, 950, 270),
    'boucle du cable': (160, 40, 420, 260),
    'cable pendant et connecteur': (160, 700, 760, 1275),
    'base': (300, 1000, 1000, 1230),
}


def scaled_layer(rgba_path, exam, s):
    bb = exam['bbox']
    prod = Image.open(rgba_path).convert('RGBA').crop((bb['x'], bb['y'], bb['x'] + bb['w'], bb['y'] + bb['h']))
    tw, th = max(1, round(prod.size[0] * s)), max(1, round(prod.size[1] * s))
    arr = np.asarray(prod).astype(np.float32) / 255
    prem = np.dstack([arr[..., :3] * arr[..., 3:4], arr[..., 3:4]])
    return np.asarray(Image.fromarray((prem * 255).round().astype(np.uint8), 'RGBA').resize((tw, th), Image.LANCZOS)).astype(np.float32) / 255


def lum(a):
    return a[..., :3].mean(-1)


def ncc(a, b):
    a = a - a.mean(); b = b - b.mean(); d = np.sqrt((a * a).sum() * (b * b).sum())
    return float((a * b).sum() / d) if d > 1e-9 else 0.0


def hue_deg(c):
    mx, mn = c.max(-1), c.min(-1); d = mx - mn + 1e-9; r, g, b = c[..., 0], c[..., 1], c[..., 2]
    h = np.where(mx == r, ((g - b) / d) % 6, np.where(mx == g, (b - r) / d + 2, (r - g) / d + 4)) * 60
    return h


def _masked_ncc_map(Lg, lay):
    """Normalised cross-correlation of the product's luminance (over its opaque core) against every position of the model's image."""
    lum_t = lay[..., :3].mean(-1) / np.maximum(lay[..., 3], 1e-3)
    h, w = lay.shape[0] // DS, lay.shape[1] // DS
    t = np.asarray(Image.fromarray((np.clip(lum_t * lay[..., 3], 0, 1) * 255).astype(np.uint8)).resize((w, h), Image.BILINEAR)).astype(np.float32) / 255
    mm = (np.asarray(Image.fromarray(((lay[..., 3] > 0.99) * 255).astype(np.uint8)).resize((w, h), Image.BILINEAR)).astype(np.float32) / 255 > 0.5).astype(np.float32)
    n = mm.sum()
    if n < 500 or Lg.shape[0] < h or Lg.shape[1] < w: return None
    tz = (t - (t * mm).sum() / n) * mm
    cc = fftconvolve(Lg, tz[::-1, ::-1], mode='valid'); sI = fftconvolve(Lg, mm[::-1, ::-1], mode='valid'); sI2 = fftconvolve(Lg * Lg, mm[::-1, ::-1], mode='valid')
    return cc / np.sqrt(np.maximum(sI2 - sI * sI / n, 1e-6) * (tz * tz).sum())


def find_pose(L, rgba_path, exam, s0):
    """The pose (scale relative to the frame, top-left x, y) where the model drew the product. Coarse: scale grid x FFT correlation at half resolution. Fine: scale 0.01, translation 1 px."""
    H, W = L.shape
    Ld = np.asarray(Image.fromarray((np.clip(L, 0, 1) * 255).astype(np.uint8)).resize((W // DS, H // DS), Image.BILINEAR)).astype(np.float32) / 255
    best = (-2.0, 1.0, 0, 0)
    for sc in np.arange(SCALE_MIN, SCALE_MAX + 1e-9, SCALE_STEP):
        m = _masked_ncc_map(Ld, scaled_layer(rgba_path, exam, s0 * sc))
        if m is None or m.size == 0: continue
        i = np.unravel_index(np.argmax(m), m.shape)
        if m[i] > best[0]: best = (float(m[i]), float(sc), int(i[1] * DS), int(i[0] * DS))
    _, sc0, cx, cy = best
    def score(sc, x, y, lay_cache={}):
        lay = lay_cache.get(round(sc, 3))
        if lay is None: lay = lay_cache.setdefault(round(sc, 3), scaled_layer(rgba_path, exam, s0 * sc))
        core = lay[..., 3] > 0.99; ys, xs = np.nonzero(core); py, px = ys[::5], xs[::5]
        yy, xx = py + y, px + x; ok = (yy >= 0) & (yy < H) & (xx >= 0) & (xx < W)
        return ncc(L[yy[ok], xx[ok]], lum(lay)[py, px][ok]) if ok.sum() >= 500 else -2.0
    fine = (best[0], sc0, cx, cy)
    for sc in np.arange(sc0 - SCALE_STEP, sc0 + SCALE_STEP + 1e-9, 0.01):
        for dy in range(-6, 7, 2):
            for dx in range(-6, 7, 2):
                v = score(sc, cx + dx, cy + dy)
                if v > fine[0]: fine = (v, float(sc), cx + dx, cy + dy)
    v0, sc1, fx, fy = fine
    for dy in range(-2, 3):
        for dx in range(-2, 3):
            v = score(sc1, fx + dx, fy + dy)
            if v > fine[0]: fine = (v, sc1, fx + dx, fy + dy)
    ncc_b, sc_b, x_b, y_b = fine
    return {'ncc': float(ncc_b), 'scale': float(sc_b), 'x': int(x_b), 'y': int(y_b), 'at_scale_bound': bool(sc_b <= SCALE_MIN + 1e-6 or sc_b >= SCALE_MAX - 1e-6)}


def paste(canvas, layer, x0, y0):
    H, W = canvas.shape[:2]; th, tw = layer.shape[:2]
    cx0, cy0, cx1, cy1 = max(x0, 0), max(y0, 0), min(x0 + tw, W), min(y0 + th, H)
    sl = (slice(cy0 - y0, cy1 - y0), slice(cx0 - x0, cx1 - x0)); a = np.clip(layer[sl][..., 3:4], 0, 1)
    out = canvas.copy(); src_c = np.minimum(np.clip(layer[sl][..., :3], 0, 1), a)
    out[cy0:cy1, cx0:cx1] = src_c + out[cy0:cy1, cx0:cx1] * (1 - a)
    return out


def main():
    raw_path, frame_json, rgba_path, exam_path, out_dir, tag = sys.argv[1:7]
    out = Path(out_dir); out.mkdir(parents=True, exist_ok=True)
    meta = json.load(open(frame_json, encoding='utf-8')); exam = json.load(open(exam_path, encoding='utf-8'))
    pl = meta['placement']; x0, y0 = pl['x0'], pl['y0']; s = meta['scale']
    raw_copy = out / f'raw_{tag}.png'; shutil.copyfile(raw_path, raw_copy)  # the raw output, byte for byte
    raw = Image.open(raw_path).convert('RGB'); W, H = meta['canvas']
    report = {'tag': tag, 'raw_file': raw_copy.name, 'raw_size': list(raw.size), 'expected_size': [W, H]}
    if list(raw.size) != [W, H]:
        report['status'] = 'REFUSED_SIZE_MISMATCH'; json.dump(report, open(out / f'drift_{tag}.json', 'w'), indent=1); print(json.dumps(report)); return
    rawf = np.asarray(raw).astype(np.float32) / 255
    L = lum(rawf)
    pose = find_pose(L, rgba_path, exam, s)
    s_real = s * pose['scale']                                   # the scale at which the model drew the product
    layer = scaled_layer(rgba_path, exam, s_real); th, tw = layer.shape[:2]
    a = layer[..., 3]; core = a > 0.99
    ax0, ay0, ncc_best = pose['x'], pose['y'], pose['ncc']
    report.update({'alignment': {'ncc_best': ncc_best, 'scale_vs_frame': pose['scale'], 'position_xy': [ax0, ay0], 'size_wh': [tw, th], 'planned_position_xy': [x0, y0], 'planned_size_wh': [pl['w'], pl['h']],
                                 'scale_search': [SCALE_MIN, SCALE_MAX], 'scale_at_search_bound': pose['at_scale_bound'], 'min_ncc': MIN_NCC}})
    found = ncc_best >= MIN_NCC and not pose['at_scale_bound']
    s = s_real                                                   # the zones below are mapped at the real scale
    zones = {}
    if found:
        for name, (sx0, sy0, sx1, sy1) in ZONES.items():
            bb = exam['bbox']; zx0 = int(round((sx0 - bb['x']) * s)); zy0 = int(round((sy0 - bb['y']) * s)); zx1 = int(round((sx1 - bb['x']) * s)); zy1 = int(round((sy1 - bb['y']) * s))
            zx0, zy0 = max(zx0, 0), max(zy0, 0); zx1, zy1 = min(zx1, tw), min(zy1, th)
            m = core[zy0:zy1, zx0:zx1]
            if m.sum() < 200: continue
            ref = layer[zy0:zy1, zx0:zx1, :3]; Ym0, Xm0 = ay0 + zy0, ax0 + zx0
            if Ym0 < 0 or Xm0 < 0 or Ym0 + (zy1 - zy0) > H or Xm0 + (zx1 - zx0) > W: continue
            got = rawf[Ym0:Ym0 + (zy1 - zy0), Xm0:Xm0 + (zx1 - zx0)]
            zones[name] = {
                'ncc_luminance': round(ncc(lum(got)[m], lum(ref)[m]), 4),
                'mean_abs_diff_levels_of_255': round(float(np.abs(got - ref).max(-1)[m].mean() * 255), 2),
                'mean_hue_shift_deg': round(float(((hue_deg(got)[m] - hue_deg(ref)[m] + 180) % 360 - 180).mean()), 2),
                'opaque_px': int(m.sum()),
            }
    report['drift_before_restoration_by_zone'] = zones
    if found:
        restored = paste(rawf, layer, ax0, ay0)
        Image.fromarray((np.clip(restored, 0, 1) * 255).round().astype(np.uint8)).save(out / f'restored_{tag}.png')
        report['status'] = 'RESTORED'
        # the restoration must not change a single authentic pixel of the product (checked on the opaque core)
        res = np.asarray(Image.open(out / f'restored_{tag}.png')).astype(np.float32) / 255
        patch = res[ay0:ay0 + th, ax0:ax0 + tw] if ay0 >= 0 and ax0 >= 0 and ay0 + th <= H and ax0 + tw <= W else None
        if patch is not None:
            ref8 = np.round(np.minimum(layer[..., :3], layer[..., 3:4]) * 255); got8 = np.round(patch * 255)
            strict = a >= 0.9995  # fully opaque pixels: the model's background contributes nothing there
            report['authentic_pixels_check'] = {'fully_opaque_px': int(strict.sum()), 'max_level_difference': int(np.abs(got8 - ref8).max(-1)[strict].max())}
    else:
        report['status'] = 'PRODUCT_NOT_FOUND_NOTHING_PASTED'  # below MIN_NCC, or the scale hit the end of the search
        shutil.copyfile(raw_path, out / f'restored_{tag}.png')
    json.dump(report, open(out / f'drift_{tag}.json', 'w'), indent=1, ensure_ascii=False)
    # side by side, same size, labelled
    try: F = ImageFont.truetype('arial.ttf', 28)
    except OSError: F = ImageFont.load_default()
    rest = Image.open(out / f'restored_{tag}.png').convert('RGB')
    pair = Image.new('RGB', (2 * W + 20, H + 50), (255, 255, 255)); d = ImageDraw.Draw(pair)
    d.text((10, 10), f'SORTIE BRUTE DE QWEN ({tag})', fill=(0, 0, 0), font=F); d.text((W + 30, 10), f'PIXELS AUTHENTIQUES RESTAURÉS ({tag})', fill=(0, 0, 0), font=F)
    pair.paste(raw, (0, 50)); pair.paste(rest, (W + 20, 50)); pair.save(out / f'pair_{tag}.png')
    crops = {'base et câble': (ax0 - 20, ay0 + int(th * 0.62), ax0 + tw + 20, ay0 + th + 30), 'marquages': (ax0 + int(tw * 0.05), ay0 + int(th * 0.70), ax0 + tw, ay0 + int(th * 0.86))}
    rows = []
    for nm, (a0, b0, a1, b1) in crops.items():
        a0, b0, a1, b1 = max(a0, 0), max(b0, 0), min(a1, W), min(b1, H); w, h = a1 - a0, b1 - b0; sc = 2 if w < 700 else 1
        t = Image.new('RGB', (2 * (w * sc) + 10, h * sc + 34), (255, 255, 255)); dd = ImageDraw.Draw(t); dd.text((4, 4), f'{nm} : brute | restaurée', fill=(0, 0, 0), font=F)
        t.paste(raw.crop((a0, b0, a1, b1)).resize((w * sc, h * sc), Image.LANCZOS), (0, 34)); t.paste(rest.crop((a0, b0, a1, b1)).resize((w * sc, h * sc), Image.LANCZOS), (w * sc + 10, 34)); rows.append(t)
    CW = max(r.width for r in rows); sheet = Image.new('RGB', (CW, sum(r.height for r in rows)), (255, 255, 255)); yy = 0
    for r in rows: sheet.paste(r, (0, yy)); yy += r.height
    sheet.save(out / f'crops_{tag}.png')
    print(json.dumps({'status': report['status'], 'scale_vs_frame': round(pose['scale'], 3), 'position_xy': [ax0, ay0], 'ncc_best': round(ncc_best, 4)}))


if __name__ == '__main__':
    main()
