"""Nordla Création, direction by references (local, 0 EUR, no network).
Prepares the images a vision call will carry: each one downscaled to at most 1024 px on its long side (token control), saved as PNG, hashed on the EXACT bytes that will be sent (a consent record binds them),
and its dominant colours MEASURED (facts given to the director, never opinions).
Usage : python prepare_direction_images.py <manifest.json> <out dir>
manifest : { "images": [ { "id", "path", "kind": "POSITIVE"|"NEGATIVE"|"PRODUCT", "label", "owner_note" } ] }
Writes <out dir>/<id>.png and <out dir>/prepared.json
"""
import hashlib, json, sys
from pathlib import Path
from PIL import Image

MAX_SIDE = 1024


def measured_colours(im, k=6, merge=26):
    small = im.copy(); small.thumbnail((128, 128))
    q = small.quantize(colors=k * 2, method=Image.Quantize.MEDIANCUT)
    pal = q.getpalette(); counts = sorted(q.getcolors(), reverse=True)  # [(count, index)]
    total = sum(c for c, _ in counts); merged = []
    for c, i in counts:
        rgb = tuple(pal[i * 3:i * 3 + 3])
        for m in merged:
            if sum((a - b) ** 2 for a, b in zip(m['rgb'], rgb)) ** 0.5 < merge:
                m['count'] += c; break
        else:
            merged.append({'rgb': rgb, 'count': c})
    merged.sort(key=lambda m: -m['count'])
    return [{'hex': '#%02x%02x%02x' % m['rgb'], 'share': round(m['count'] / total, 3)} for m in merged[:5]]


def main():
    manifest, out = Path(sys.argv[1]), Path(sys.argv[2]); out.mkdir(parents=True, exist_ok=True)
    items = json.loads(manifest.read_text(encoding='utf-8'))['images']; prepared = []
    for it in items:
        im = Image.open(it['path']).convert('RGB'); w, h = im.size; s = min(1.0, MAX_SIDE / max(w, h))
        if s < 1.0: im = im.resize((round(w * s), round(h * s)), Image.LANCZOS)
        p = out / f"{it['id']}.png"; im.save(p, format='PNG', optimize=True)
        b = p.read_bytes()
        prepared.append({**{k: it.get(k) for k in ('id', 'kind', 'label', 'owner_note')}, 'source_path': it['path'], 'source_size': [w, h], 'sent_size': list(im.size), 'file': str(p), 'bytes': len(b),
                         'sha256': hashlib.sha256(b).hexdigest(), 'measured_colours': measured_colours(im)})
    (out / 'prepared.json').write_text(json.dumps({'images': prepared}, indent=1, ensure_ascii=False), encoding='utf-8')
    print(json.dumps({'prepared': len(prepared), 'file': str(out / 'prepared.json')}))


main()
