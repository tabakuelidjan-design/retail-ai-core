"""Nordla Création : la réussite d'un essai se juge SUR L'IMAGE, côte à côte avec la référence (décision du propriétaire, 2026-11-07).
Place la référence et jusqu'à six images (sortie brute, version restaurée, de chaque variante) à la MÊME hauteur, avec une étiquette chacune, sur une seule planche. Local, 0 €, aucun réseau.
Usage : python compare_with_reference.py <reference.(webp|png|jpg)> <out.png> "<étiquette>=<image>" ["<étiquette>=<image>" ...] [--height 920]
"""
import sys
from PIL import Image, ImageDraw, ImageFont


def main():
    args = [a for a in sys.argv[1:]]
    height = 920
    if '--height' in args:
        i = args.index('--height'); height = int(args[i + 1]); del args[i:i + 2]
    ref_path, out_path, pairs = args[0], args[1], args[2:]
    if not pairs: raise SystemExit('give at least one "label=image"')
    items = [('RÉFÉRENCE', Image.open(ref_path).convert('RGB'))]
    for p in pairs:
        label, path = p.split('=', 1); items.append((label, Image.open(path).convert('RGB')))
    scaled = [(l, im.resize((round(im.width * height / im.height), height), Image.LANCZOS)) for l, im in items]
    try: F = ImageFont.truetype('arial.ttf', 24)
    except OSError: F = ImageFont.load_default()
    gap = 16; top = 40
    sheet = Image.new('RGB', (sum(im.width for _, im in scaled) + gap * (len(scaled) - 1), height + top), (255, 255, 255)); d = ImageDraw.Draw(sheet); x = 0
    for l, im in scaled:
        d.text((x + 6, 8), l, fill=(0, 0, 0), font=F); sheet.paste(im, (x, top)); x += im.width + gap
    sheet.save(out_path); print(out_path, sheet.size)


if __name__ == '__main__':
    main()
