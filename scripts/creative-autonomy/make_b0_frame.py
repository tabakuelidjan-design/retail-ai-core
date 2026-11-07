"""Nordla Création, test « Qwen pleins pouvoirs » B0 (local, 0 €, aucun réseau).
Construit la TRAME envoyée au modèle : le produit authentique (découpage corrigé) posé, à la position et à l'échelle prévues,
sur un fond gris neutre uni. Écrit aussi le fichier de placement que la restauration réutilise (mêmes pixels, même géométrie).
Usage : python make_b0_frame.py <produit_rgba.png> <examen.json> <frame.png> <frame.json> [cx] [body_tip_y] [height_px]
"""
import hashlib, json, sys
import numpy as np
from PIL import Image

W, H = 1080, 1350
GREY = (118, 118, 118)


def sha256(path):
    return hashlib.sha256(open(path, 'rb').read()).hexdigest()


def place(rgba_path, exam, cx, tip_y, height_px):
    bb = exam['bbox']
    prod = Image.open(rgba_path).convert('RGBA').crop((bb['x'], bb['y'], bb['x'] + bb['w'], bb['y'] + bb['h']))
    pw, ph = prod.size
    s = height_px / ph
    tw, th = max(1, round(pw * s)), max(1, round(ph * s))
    arr = np.asarray(prod).astype(np.float32) / 255
    prem = np.dstack([arr[..., :3] * arr[..., 3:4], arr[..., 3:4]])
    pr = np.asarray(Image.fromarray((prem * 255).round().astype(np.uint8), 'RGBA').resize((tw, th), Image.LANCZOS)).astype(np.float32) / 255
    # the body (cable excluded) is centred on cx and its lowest point sits on tip_y: the same rule the compositor uses for the body
    al = pr[..., 3] > 0.5
    body_cols = np.where(al[: int(0.88 * th)].any(0))[0]
    rows = al.sum(1)
    body_bottom = int(np.where(rows >= 0.5 * rows.max())[0].max())
    body_center = float((al[int(0.3 * th): int(0.8 * th)].any(0).nonzero()[0].min() + al[int(0.3 * th): int(0.8 * th)].any(0).nonzero()[0].max()) / 2)
    x0 = int(round(cx - body_center))
    y0 = int(round(tip_y - (body_bottom + 0.0) - 24))  # 24 px: the V-shaped base tip lies below the width-rule body bottom
    return pr, x0, y0, tw, th, s


def main():
    rgba_path, exam_path, out_png, out_json = sys.argv[1:5]
    cx = float(sys.argv[5]) if len(sys.argv) > 5 else 540
    tip_y = float(sys.argv[6]) if len(sys.argv) > 6 else 945
    height_px = float(sys.argv[7]) if len(sys.argv) > 7 else 662
    exam = json.load(open(exam_path, encoding='utf-8'))
    pr, x0, y0, tw, th, s = place(rgba_path, exam, cx, tip_y, height_px)
    base = np.full((H, W, 3), np.array(GREY, np.float32) / 255, np.float32)
    a = np.clip(pr[..., 3:4], 0, 1)
    src_c = np.minimum(np.clip(pr[..., :3], 0, 1), a)
    cx0, cy0, cx1, cy1 = max(x0, 0), max(y0, 0), min(x0 + tw, W), min(y0 + th, H)
    sl = (slice(cy0 - y0, cy1 - y0), slice(cx0 - x0, cx1 - x0))
    base[cy0:cy1, cx0:cx1] = src_c[sl] + base[cy0:cy1, cx0:cx1] * (1 - a[sl])
    out = Image.fromarray((np.clip(base, 0, 1) * 255).round().astype(np.uint8), 'RGB')
    out.save(out_png)
    meta = {
        'canvas': [W, H], 'background_grey': GREY[0], 'placement': {'x0': x0, 'y0': y0, 'w': tw, 'h': th}, 'scale': s,
        'product_cutout_sha256': sha256(rgba_path), 'frame_sha256': sha256(out_png),
        'planned_body_center_x': cx, 'planned_body_lowest_point_y': tip_y,
        'note': 'The product pixels of the frame are the authentic cut-out, premultiplied and scaled with LANCZOS (same rule as the compositor); only the grey background is invented.',
    }
    json.dump(meta, open(out_json, 'w', encoding='utf-8'), indent=1)
    print(json.dumps({'frame': out_png, 'placement': meta['placement'], 'frame_sha256': meta['frame_sha256']}))


if __name__ == '__main__':
    main()
