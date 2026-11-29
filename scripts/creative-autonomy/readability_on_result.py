"""Readability of the product outline ON A FINISHED COMPOSITE (lot B). Local, free, no network.
   python readability_on_result.py <composite_without_title.png> <produit_rgba.png> <examen.json> <x0> <y0> <w> <h>
The product alpha is rebuilt exactly as compose_stage.py places it (crop to the examination bbox, resize to the placement box), then
readability.separation() measures the CIELAB difference between the product's inner edge and the decor just outside it. Prints one JSON object."""
import json
import sys

import numpy as np
from PIL import Image

from readability import separation


def main():
    img_p, rgba_p, exam_p, x0, y0, w, h = sys.argv[1:8]
    x0, y0, w, h = int(x0), int(y0), int(w), int(h)
    img = np.asarray(Image.open(img_p).convert('RGB')).astype(np.float32) / 255
    H, W = img.shape[:2]
    bb = json.load(open(exam_p, encoding='utf-8'))['bbox']
    crop = Image.open(rgba_p).convert('RGBA').crop((bb['x'], bb['y'], bb['x'] + bb['w'], bb['y'] + bb['h']))
    a = np.asarray(crop.getchannel('A').resize((w, h), Image.LANCZOS)).astype(np.float32) / 255
    alpha = np.zeros((H, W), np.float32)
    ya, yb, xa, xb = max(y0, 0), min(y0 + h, H), max(x0, 0), min(x0 + w, W)
    alpha[ya:yb, xa:xb] = a[ya - y0:yb - y0, xa - x0:xb - x0]
    print(json.dumps(separation(img, alpha), ensure_ascii=False))


if __name__ == '__main__':
    main()
