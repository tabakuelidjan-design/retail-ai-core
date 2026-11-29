"""Image helper of the HABB ad studio (Pillow only, offline). Commands:
  convert <in> <out.png>                      any readable format (PNG/JPG/WebP/AVIF...) -> lossless RGBA PNG, EXIF orientation applied, pixels otherwise untouched
  info <in>                                   prints JSON {width,height,mode,alpha_clear,alpha_partial}
  diff <source> <final.png> x y w h           mean absolute difference (0-255) between the SOURCE resized to w x h and the final PNG region: proves the photo was only scaled
  bbox <in>                                   ground colour/uniformity of the border ring and the bounding box of what differs from it (JSON)
  diff2 <source> <final.png> x y w h          like diff, but the resized source may overflow the canvas (negative x/y): compares the visible part only
  zoom <final.png> <out.png> scale x,y,w,h..  nearest-neighbour crops stacked vertically, for edge inspection
"""
import json
import sys

import numpy as np
from PIL import Image, ImageOps

Image.MAX_IMAGE_PIXELS = None


def load(path):
    im = Image.open(path)
    im = ImageOps.exif_transpose(im)
    return im.convert('RGBA')


def main(argv):
    cmd = argv[1]
    if cmd == 'convert':
        load(argv[2]).save(argv[3], format='PNG', compress_level=3)
    elif cmd == 'info':
        im = load(argv[2]); a = np.asarray(im)[..., 3]
        print(json.dumps({'width': im.width, 'height': im.height, 'alpha_clear': float((a < 8).mean()), 'alpha_partial': float(((a >= 8) & (a < 248)).mean())}))
    elif cmd == 'diff':
        src = load(argv[2]).convert('RGB'); fin = Image.open(argv[3]).convert('RGB')
        x, y, w, h = (int(v) for v in argv[4:8])
        ref = np.asarray(src.resize((w, h), Image.LANCZOS)).astype(int)
        got = np.asarray(fin.crop((x, y, x + w, y + h))).astype(int)
        print(json.dumps({'mean_abs_diff': float(np.abs(ref - got).mean()), 'p99_abs_diff': float(np.percentile(np.abs(ref - got), 99))}))
    elif cmd == 'bbox':
        im = load(argv[2]).convert('RGB'); a = np.asarray(im).astype(float); r = 12
        ring = np.concatenate([a[:r].reshape(-1, 3), a[-r:].reshape(-1, 3), a[:, :r].reshape(-1, 3), a[:, -r:].reshape(-1, 3)])
        mean = ring.mean(axis=0); d = np.sqrt(((a - mean) ** 2).sum(axis=2)); ys, xs = np.where(d > 30)
        print(json.dumps({'width': im.width, 'height': im.height, 'ground': [int(round(v)) for v in mean], 'ring_std': float(ring.std(axis=0).max()), 'ring_range': float((ring.max(axis=0) - ring.min(axis=0)).max()),
                          'bbox': [int(xs.min()), int(ys.min()), int(xs.max()), int(ys.max())]}))
    elif cmd == 'diff2':
        src = load(argv[2]).convert('RGB'); fin = Image.open(argv[3]).convert('RGB'); x, y, w, h = (int(v) for v in argv[4:8])
        ref = np.asarray(src.resize((w, h), Image.LANCZOS)).astype(int); got = np.asarray(fin).astype(int)
        x0, y0, x1, y1 = max(0, x), max(0, y), min(fin.width, x + w), min(fin.height, y + h)
        if len(argv) >= 12:
            rx, ry, rw, rh = (int(v) for v in argv[8:12]); x0, y0, x1, y1 = max(x0, rx), max(y0, ry), min(x1, rx + rw), min(y1, ry + rh)
        diff = np.abs(ref[y0 - y:y1 - y, x0 - x:x1 - x] - got[y0:y1, x0:x1])
        print(json.dumps({'mean_abs_diff': float(diff.mean()), 'p99_abs_diff': float(np.percentile(diff, 99))}))
    elif cmd == 'zoom':
        fin = Image.open(argv[2]).convert('RGB'); s = int(argv[4]); tiles = []
        for spec in argv[5:]:
            x, y, w, h = (int(v) for v in spec.split(','))
            tiles.append(fin.crop((x, y, x + w, y + h)).resize((w * s, h * s), Image.NEAREST))
        sheet = Image.new('RGB', (max(t.width for t in tiles), sum(t.height for t in tiles) + 8 * (len(tiles) - 1)), (255, 255, 255))
        yy = 0
        for t in tiles:
            sheet.paste(t, (0, yy)); yy += t.height + 8
        sheet.save(argv[3])
    else:
        raise SystemExit('unknown command')


main(sys.argv)
