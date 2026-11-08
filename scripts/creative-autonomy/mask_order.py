"""A/B comparison: put the FOUR images (arm A v1, v2 and arm B v1, v2) in a hidden order, for a blind reading.

    python mask_order.py <dir arm A> <dir arm B> <out dir> [--seed N]

Each arm folder is the output folder of creative-autonomy-t1-run.mjs: qwen_raw_v1/2.png (the raw provider output) and restored_v1/2.png (the authentic product pixels put back).
Writes, in <out dir>:
  lecture/brut_1.png .. brut_4.png          the RAW outputs, in the hidden order  -> judge the STRENGTH OF THE DECOR (and what the model did to the product)
  lecture/restaure_1.png .. restaure_4.png  the RESTORED outputs, same order       -> judge the FIDELITY and the INTEGRATION of the product
  lecture/planche_brut.png, planche_restaure.png    the same four side by side, numbered 1..4, nothing else written on them
  CLE-ordre-masque.json                     which image is which (arm, variant). DO NOT OPEN before the three judgements are written.
The numbering is shuffled with a seed written ONLY in the key file; the same number is the same image in the raw and the restored series.
Nothing here judges anything. No network.
"""
import json, random, shutil, sys, hashlib
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont


def sha(p):
    return hashlib.sha256(Path(p).read_bytes()).hexdigest()


def sheet(paths, out):
    ims = [Image.open(p).convert('RGB') for p in paths]
    h = 675
    ims = [im.resize((int(im.width * h / im.height), h), Image.LANCZOS) for im in ims]
    gap = 16
    W = sum(im.width for im in ims) + gap * (len(ims) + 1)
    sh = Image.new('RGB', (W, h + 2 * gap + 40), (24, 24, 24))
    d = ImageDraw.Draw(sh)
    try:
        f = ImageFont.truetype('arial.ttf', 30)
    except Exception:
        f = ImageFont.load_default()
    x = gap
    for i, im in enumerate(ims):
        sh.paste(im, (x, gap + 40)); d.text((x + 4, gap), str(i + 1), fill=(240, 240, 240), font=f); x += im.width + gap
    sh.save(out)


def main():
    argv = sys.argv[1:]
    if '--seed' in argv:
        i = argv.index('--seed'); del argv[i:i + 2]
    a = argv
    if len(a) != 3:
        sys.exit(__doc__)
    dirA, dirB, out = Path(a[0]), Path(a[1]), Path(a[2])
    seed = int(sys.argv[sys.argv.index('--seed') + 1]) if '--seed' in sys.argv else random.SystemRandom().randrange(1, 10 ** 9)
    items = [(arm, v, d) for arm, d in (('A', dirA), ('B', dirB)) for v in (1, 2)]
    for arm, v, d in items:
        for f in (f'qwen_raw_v{v}.png', f'restored_v{v}.png'):
            if not (d / f).is_file():
                sys.exit(f'missing {d / f}')
    order = items[:]
    random.Random(seed).shuffle(order)
    lec = out / 'lecture'; lec.mkdir(parents=True, exist_ok=True)
    key = []
    for n, (arm, v, d) in enumerate(order, 1):
        shutil.copyfile(d / f'qwen_raw_v{v}.png', lec / f'brut_{n}.png')
        shutil.copyfile(d / f'restored_v{v}.png', lec / f'restaure_{n}.png')
        key.append({'number': n, 'arm': arm, 'variant': v, 'raw_sha256': sha(d / f'qwen_raw_v{v}.png'), 'restored_sha256': sha(d / f'restored_v{v}.png')})
    sheet([lec / f'brut_{n}.png' for n in range(1, 5)], lec / 'planche_brut.png')
    sheet([lec / f'restaure_{n}.png' for n in range(1, 5)], lec / 'planche_restaure.png')
    (out / 'CLE-ordre-masque.json').write_text(json.dumps({'seed': seed, 'warning': 'do not open before the three judgements (decor, fidelity, integration) are written', 'order': key}, indent=1), encoding='utf8')
    print(json.dumps({'written': str(lec), 'images': 4, 'key_file': str(out / 'CLE-ordre-masque.json'), 'key_shown': False}))


main()
