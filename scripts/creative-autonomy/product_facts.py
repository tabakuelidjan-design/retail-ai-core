"""Nordla Création : faits MESURÉS d'une photo produit, hors ligne, 0 €, aucun réseau. Premier jet de la « fiche d'examen » (C3 du plan PLAN-DIRECTEUR-ARTISTIQUE-GENERAL.md).
Ce que cette fiche mesure sans modèle : dimensions, classe de tonalité, teintes dominantes, côté éclairé (même formule que packshot-light.js), partie pendante, et le DÉFAUT DE DÉTOURAGE
(pixels devenus transparents alors que la source n'y est pas du fond). Ce qu'elle ne peut PAS savoir (inscriptions, ports, câbles, matière) est listé dans `to_confirm` : un appel de vision, validé une fois par le propriétaire.
Usage : python product_facts.py <source.png> <produit_rgba.png> <examen.json> [<out.json>]
"""
import json, sys
import numpy as np
from PIL import Image
from scipy import ndimage as ndi


def facts(source_path, rgba_path, exam):
    src = np.asarray(Image.open(source_path).convert('RGB')).astype(np.float32)
    rgba = np.asarray(Image.open(rgba_path).convert('RGBA')).astype(np.float32)
    al = rgba[..., 3] / 255.0
    bg = np.array(exam.get('background', {}).get('rgb', [255, 255, 255]), np.float32)
    H, W = al.shape
    opaque = al >= 0.98
    lum = (0.299 * rgba[..., 0] + 0.587 * rgba[..., 1] + 0.114 * rgba[..., 2]) / 255.0
    ys, xs = np.nonzero(opaque)
    bbox = {'x': int(xs.min()), 'y': int(ys.min()), 'w': int(xs.max() - xs.min() + 1), 'h': int(ys.max() - ys.min() + 1)}
    mean_l = float(lum[opaque].mean()); p10, p90 = [float(np.percentile(lum[opaque], p)) for p in (10, 90)]
    tonal = 'CLAIR' if mean_l >= 0.62 else ('SOMBRE' if mean_l <= 0.32 else 'MOYEN')
    # lit side: the formula of packshot-light.js (left half against right half of the opaque pixels)
    x0, x1 = xs.min(), xs.max(); centre = (x0 + x1 + 1) / 2
    cols = np.arange(W)[None, :]
    left = opaque & (cols < centre) & (cols >= x0); right = opaque & (cols >= centre) & (cols <= x1)
    ml, mr = float(lum[left].mean()), float(lum[right].mean()); lr = (ml - mr) / (ml + mr + 1e-6)
    side = None if abs(lr) <= 0.03 else ('LEFT' if lr > 0 else 'RIGHT')
    # colours: dominant by coarse quantisation of the opaque pixels
    q = (rgba[opaque][:, :3] // 32).astype(int); keys, counts = np.unique(q[:, 0] * 64 + q[:, 1] * 8 + q[:, 2], return_counts=True)
    order = np.argsort(-counts)[:4]
    dom = [{'rgb': [int((k // 64) * 32 + 16), int(((k % 64) // 8) * 32 + 16), int((k % 8) * 32 + 16)], 'share': round(float(c / counts.sum()), 3)} for k, c in zip(keys[order], counts[order])]
    # CUT-OUT DEFECT: transparent (or nearly) although the source is NOT the background and the pixel is enclosed by the silhouette
    body = ndi.binary_fill_holes(al > 0.5)
    not_bg = np.abs(src - bg).max(2) > 18  # the source differs from the keyed background by more than the paper noise
    cand = (al < 0.5) & not_bg & body
    lab, n = ndi.label(cand); sizes = ndi.sum(cand, lab, range(1, n + 1)) if n else np.array([])
    # a see-through gap is a large enclosed region of BACKGROUND colour; reflections and print on the product are small and not background
    wrong = cand.copy()
    near_bg = np.abs(src - bg).max(2) <= 18
    gap_labels = [i + 1 for i in range(n) if sizes[i] >= 2000]
    wrong &= ~np.isin(lab, gap_labels)
    hang = exam.get('ground_contact') or {}
    return {
        'source_size': [W, H], 'product_bbox': bbox, 'aspect_w_over_h': round(bbox['w'] / bbox['h'], 3),
        'opaque_pixels': int(opaque.sum()), 'translucent_share': round(float(((al > 0.02) & (al < 0.98)).sum() / max((al > 0.02).sum(), 1)), 4),
        'tonal_class': tonal, 'mean_luminance': round(mean_l, 3), 'luminance_p10_p90': [round(p10, 3), round(p90, 3)], 'dominant_colours': dom,
        'lit_side': {'lr': round(lr, 4), 'side': side, 'note': 'null side = the photo is lit evenly (no preferred side)'},
        'hanging_part_share_of_height': hang.get('drop'),
        'cutout_defect': {'enclosed_non_background_pixels_made_transparent': int(wrong.sum()), 'share_of_opaque': round(float(wrong.sum() / max(opaque.sum(), 1)), 4), 'regions': int(ndi.label(wrong)[1]), 'rule': 'transparent although the source differs from the keyed background and the pixel is enclosed by the silhouette (see PROPOSITION-QWEN-PLEINS-POUVOIRS.md section 11)'},
        'to_confirm': ['marquages et inscriptions (texte, taille, priorité)', 'ports, prises, boutons', 'câbles (nombre, trajet, connecteurs)', 'matière (mate, brillante, translucide) et reflets', 'ce qui ne doit jamais changer (couleur de marque, forme)'],
    }


if __name__ == '__main__':
    src, rgba, exam_path = sys.argv[1:4]
    f = facts(src, rgba, json.load(open(exam_path, encoding='utf-8')))
    if len(sys.argv) > 4: json.dump(f, open(sys.argv[4], 'w', encoding='utf-8'), indent=1, ensure_ascii=False)
    print(json.dumps(f, indent=1, ensure_ascii=False))
