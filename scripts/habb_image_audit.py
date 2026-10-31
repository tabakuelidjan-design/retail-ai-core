"""Audit and rank ALL product photographs of a HABB product (Shopify media list, read-only) for an ad.
Input JSON (from the Shopify Admin API, never written back): [{ "product", "variants": [{ "title", "media_ids": [...] }], "media": [{ "id", "alt", "url", "width", "height" }] }]
Usage: python habb_image_audit.py media.json outdir [--only handle-substring]
For every image: original resolution (measured on the downloaded file), sharpness, TRUE alpha vs baked white/checkerboard ground, ground flatness, product share and border contact,
scene/people complexity, variant association and colour consistency (filename / alt / detected colour vs the variant title), cut-out ease, and two ranks:
  CUTOUT  = best for a clean product hero (already cut-out first, then an easy plain ground)
  PHOTO   = best to publish the WHOLE photograph (clean ground, sharp, product well framed)
Nothing is transformed: images are only downloaded into outdir/cache for measurement."""
import json
import os
import re
import sys
import urllib.request

import numpy as np
from PIL import Image, ImageDraw, ImageOps

Image.MAX_IMAGE_PIXELS = None
COL = {'noir': (20, 20, 20), 'blanc': (245, 245, 245), 'gris': (140, 140, 140), 'rose': (240, 150, 180), 'rouge': (190, 30, 40), 'orange': (240, 130, 30), 'jaune': (240, 215, 60),
       'vert': (60, 150, 80), 'bleu': (50, 100, 200), 'violet': (140, 90, 180), 'beige': (215, 195, 165), 'marron': (120, 80, 50)}
VARIANT_COL = {'rose': 'rose', 'rose violet': 'rose', 'noir': 'noir', 'black': 'noir', 'blanc': 'blanc', 'white': 'blanc', 'gris': 'gris', 'gray': 'gris', 'grey': 'gris', 'rouge': 'rouge', 'rouge cramoisi': 'rouge',
               'orange': 'orange', 'jaune': 'jaune', 'yellow': 'jaune', 'vert': 'vert', 'vert pastel': 'vert', 'bleu': 'bleu', 'bleu ciel': 'bleu', 'bleu pastel': 'bleu', 'bleu marine': 'bleu', 'violet': 'violet',
               'mauve': 'violet', 'beige': 'beige', 'bronze': 'marron', 'marron': 'marron'}
FILE_COL = {'pink': 'rose', 'black': 'noir', 'white': 'blanc', 'gray': 'gris', 'grey': 'gris', 'red': 'rouge', 'orange': 'orange', 'yellow': 'jaune', 'green': 'vert', 'blue': 'bleu', 'purple': 'violet',
            'mocha': 'marron', 'wine': 'rouge', 'navy': 'bleu', 'noire': 'noir', 'rouge': 'rouge', 'rose': 'rose', 'bleu': 'bleu'}


def nearest(rgb):
    return min(COL, key=lambda k: sum((a - b) ** 2 for a, b in zip(COL[k], rgb)))


def fetch(url, cache, tries=2, width=None):
    if width:
        url = url + f'&width={width}'
    f = os.path.join(cache, (f'w{width}_' if width else '') + re.sub(r'[^A-Za-z0-9._-]', '_', url.split('/files/')[-1].split('?')[0]))
    if os.path.exists(f):
        return f
    last = None
    for _ in range(tries):
        try:
            with urllib.request.urlopen(url, timeout=12) as r:
                data = r.read()
            if len(data) < 2000:
                raise ValueError('empty download')
            with open(f + '.part', 'wb') as o:
                o.write(data)
            os.replace(f + '.part', f)
            return f
        except Exception as e:  # network is slow: retry, never keep a partial file
            last = e
    raise RuntimeError(f'DOWNLOAD_FAILED {url.split("/files/")[-1][:60]}: {last}')


def analyse(path):
    im = ImageOps.exif_transpose(Image.open(path)).convert('RGBA'); w0, h0 = im.size
    t = im.copy(); t.thumbnail((700, 700)); a = np.asarray(t).astype(float); h, w = a.shape[:2]
    al = a[..., 3]; rgb = a[..., :3]
    clear = float((al < 8).mean())
    ring = np.concatenate([rgb[:12].reshape(-1, 3), rgb[-12:].reshape(-1, 3), rgb[:, :12].reshape(-1, 3), rgb[:, -12:].reshape(-1, 3)])
    ring_std = float(ring.std(axis=0).mean()); ring_mean = ring.mean(axis=0)
    # baked checkerboard: the top band alternates between two light values many times
    row = rgb[6:18].mean(axis=(0, 2)); sign = np.sign(np.diff(row)); flips = int((np.abs(np.diff(sign)) > 0).sum() if len(sign) > 1 else 0)
    q = np.bincount((ring.mean(axis=1) // 16).astype(int).clip(0, 15), minlength=16); two_valued = float(np.sort(q)[-2:].sum() / q.sum())
    checker = bool(clear < 0.02 and flips > 18 and 4 < ring_std < 40 and ring_mean.min() > 150 and two_valued > 0.9)
    ground_kind = 'TRUE_ALPHA' if clear > 0.05 else ('BAKED_CHECKERBOARD' if checker else ('FLAT_GROUND' if ring_std < 14 else 'SCENE'))
    if ground_kind == 'TRUE_ALPHA':
        fg = al > 128
    else:
        d = np.sqrt(((rgb - ring_mean) ** 2).sum(axis=2)); fg = d > 38
    share = float(fg.mean()); ys, xs = np.where(fg)
    bbox = (int(xs.min()), int(ys.min()), int(xs.max()), int(ys.max())) if len(xs) else (0, 0, 0, 0)
    touches = bool(len(xs) and (bbox[0] <= 1 or bbox[1] <= 1 or bbox[2] >= w - 2 or bbox[3] >= h - 2))
    bbox_share = float(((bbox[2] - bbox[0]) * (bbox[3] - bbox[1])) / (w * h)) if len(xs) else 0.0
    g = np.asarray(t.convert('L')).astype(float); lap = g[1:-1, 1:-1] * 4 - g[:-2, 1:-1] - g[2:, 1:-1] - g[1:-1, :-2] - g[1:-1, 2:]
    sharp = float(lap[fg[1:-1, 1:-1]].var()) if fg.any() else 0.0
    colour = nearest(tuple(int(v) for v in np.median(rgb[fg], axis=0))) if fg.any() else None
    skin = rgb[..., 0] > 95; skin &= (rgb[..., 0] > rgb[..., 1] + 12) & (rgb[..., 1] > rgb[..., 2] - 4) & (rgb[..., 0] < 250) & (rgb[..., 2] > 40)
    skin_share = float((skin & ~((rgb.min(axis=2)) > 235)).mean())
    return dict(width=w0, height=h0, ground=ground_kind, alpha_clear=round(clear, 3), ring_std=round(ring_std, 1), product_share=round(share, 3), bbox_share=round(bbox_share, 3), touches_border=touches,
                sharpness=round(sharp, 1), colour=colour, skin_share=round(skin_share, 3))


def score(m, alt, fname):
    complex_scene = m['ground'] == 'SCENE'
    usage = bool(re.search(r'usage|lifestyle|hand|model', fname, re.I))
    people = m['skin_share'] > 0.06 or usage
    res = min(m['width'], m['height'])
    res_pts = 20 if res >= 1500 else (14 if res >= 1000 else (8 if res >= 700 else 2))
    sharp_pts = 10 if m['sharpness'] > 150 else (6 if m['sharpness'] > 60 else 2)
    frame_pts = 10 if 0.3 <= m['bbox_share'] <= 0.9 and not m['touches_border'] else 3
    alt_bad = alt.startswith('http')
    cut = {'TRUE_ALPHA': 45, 'FLAT_GROUND': 30, 'BAKED_CHECKERBOARD': 0, 'SCENE': 0}[m['ground']] + res_pts + sharp_pts + frame_pts - (30 if people else 0) - (10 if m['touches_border'] else 0)
    photo = {'TRUE_ALPHA': 25, 'FLAT_GROUND': 35, 'BAKED_CHECKERBOARD': -40, 'SCENE': 12}[m['ground']] + res_pts + sharp_pts + frame_pts - (25 if people else 0) - (4 if alt_bad else 0)
    ease = 'DEJA_DETOURE' if m['ground'] == 'TRUE_ALPHA' else ('FACILE' if m['ground'] == 'FLAT_GROUND' and not m['touches_border'] else ('DAMIER_INCRUSTE (inutilisable)' if m['ground'] == 'BAKED_CHECKERBOARD' else 'DIFFICILE'))
    return cut, photo, ease, people


def main():
    src, out = sys.argv[1], sys.argv[2]; only = sys.argv[sys.argv.index('--only') + 1] if '--only' in sys.argv else None
    os.makedirs(os.path.join(out, 'cache'), exist_ok=True); cache = os.path.join(out, 'cache'); report = []
    for prod in json.load(open(src, encoding='utf8')):
        if only and only.lower() not in prod['product'].lower():
            continue
        vmap = {}
        for v in prod['variants']:
            for mid in v['media_ids']:
                vmap.setdefault(mid, []).append(v['title'])
        rows = []
        for i, m in enumerate(prod['media']):
            try:
                f = fetch(m['url'], cache, width=900)
            except RuntimeError as e:
                print('  !', e); continue
            a = analyse(f); a['width'], a['height'] = m['width'], m['height']; fname = os.path.basename(m['url'].split('?')[0])
            cut, photo, ease, people = score(a, m.get('alt') or '', fname)
            variants = vmap.get(m['id'], []); issues = []
            fn_col = next((FILE_COL[k] for k in FILE_COL if re.search(rf'(?<![a-z]){k}(?![a-z])', fname, re.I)), None)
            for vt in variants:
                vc = VARIANT_COL.get(vt.lower())
                if vc and a['colour'] and vc != a['colour'] and not (vc in ('rose', 'violet') and a['colour'] in ('rose', 'violet')) and a['ground'] != 'SCENE':
                    issues.append(f"couleur détectée {a['colour']} ≠ variante {vt}")
                if vc and fn_col and vc != fn_col:
                    issues.append(f"nom de fichier ({fn_col}) ≠ variante {vt}")
            if (m.get('alt') or '').startswith('http'):
                issues.append('texte alternatif = URL (non descriptif)')
            rows.append(dict(rank_index=i, file=fname, id=m['id'], variants=variants, cutout_score=cut, photo_score=photo, cutout_ease=ease, people_or_usage=people, issues=issues, path=f, **a))
        report.append(dict(product=prod['product'], images=rows))
        print('\n###', prod['product'], f'({len(rows)} images)')
        print(f"{'#':>2} {'fichier':44} {'res':>9} {'fond':18} {'net':>5} {'cadr':>5} {'CUT':>4} {'PHOTO':>5} variantes / alertes")
        for r in sorted(rows, key=lambda r: -max(r['cutout_score'], r['photo_score'])):
            print(f"{r['rank_index']:>2} {r['file'][:44]:44} {str(r['width'])+'x'+str(r['height']):>9} {r['ground']:18} {r['sharpness']:>5} {r['bbox_share']:>5} {r['cutout_score']:>4} {r['photo_score']:>5} {','.join(r['variants'])} {'; '.join(r['issues'])}")
        # contact sheet ordered by best score
        order = sorted(rows, key=lambda r: -max(r['cutout_score'], r['photo_score']))[:12]; T = 230
        sheet = Image.new('RGB', (T * 4, (T + 34) * ((len(order) + 3) // 4)), (255, 255, 255)); d = ImageDraw.Draw(sheet)
        for k, r in enumerate(order):
            im = Image.open(r['path']).convert('RGBA'); bg = Image.new('RGBA', im.size, (120, 150, 190, 255)); bg.alpha_composite(im); bg = bg.convert('RGB'); bg.thumbnail((T, T))
            x, y = (k % 4) * T, (k // 4) * (T + 34); sheet.paste(bg, (x + (T - bg.width) // 2, y)); d.text((x + 4, y + T + 2), f"#{r['rank_index']} CUT {r['cutout_score']} PHOTO {r['photo_score']}", fill=(0, 0, 0)); d.text((x + 4, y + T + 16), f"{r['ground']} {r['width']}px", fill=(60, 60, 60))
        sheet.save(os.path.join(out, re.sub(r'[^a-z0-9]+', '_', prod['product'].lower())[:50] + '_sheet.png'))
    json.dump(report, open(os.path.join(out, 'audit.json'), 'w', encoding='utf8'), ensure_ascii=False, indent=1)


main()
