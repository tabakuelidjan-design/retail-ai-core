"""Nordla Création : LISIBILITÉ DU PRODUIT dans l'image obtenue (local, 0 €, aucun réseau). Remplace la règle « produit clair = fond sombre » par une EXIGENCE sur le résultat qui laisse tous les décors ouverts,
lumineux et colorés compris : le contour du produit doit se détacher de ce qui l'entoure, PAR LA VALEUR, PAR LA TEINTE OU PAR UN LISERÉ DE LUMIÈRE, au choix du directeur artistique.
Mesure : pour chaque pixel du bord intérieur (3 px) du produit, l'écart de couleur CIELAB (ΔE76) avec la moyenne locale du décor juste à l'extérieur (anneau de 4 à 10 px). Résultat par section du contour
(haut, côtés, base) : part du contour dont ΔE >= SEUIL_NET, ΔE médian, ΔE du dixième le plus faible. La base (contact, ombre) est rapportée à part : un contact doit être sombre ou ombré, pas contrasté.
Rien ici ne note la beauté : c'est un signal de lisibilité, jugé par le propriétaire dans la revue.
Usage : python readability.py <image.png> <masque_alpha.png>      (le masque : alpha du produit à sa pose réelle, même taille que l'image)
"""
import json, sys
import numpy as np
from PIL import Image
from scipy import ndimage as ndi

DE_CLEAR = 15.0    # ΔE76 above which an edge is clearly visible (about 2 to 3 just-noticeable differences)
DE_WEAK = 8.0      # below this an edge is almost invisible


def srgb_to_lab(rgb):  # rgb in 0..1, shape (...,3)
    c = np.where(rgb <= 0.04045, rgb / 12.92, ((rgb + 0.055) / 1.055) ** 2.4)
    M = np.array([[0.4124564, 0.3575761, 0.1804375], [0.2126729, 0.7151522, 0.0721750], [0.0193339, 0.1191920, 0.9503041]])
    xyz = c @ M.T / np.array([0.95047, 1.0, 1.08883])
    f = np.where(xyz > 216 / 24389, np.cbrt(xyz), (24389 / 27 * xyz + 16) / 116)
    return np.stack([116 * f[..., 1] - 16, 500 * (f[..., 0] - f[..., 1]), 200 * (f[..., 1] - f[..., 2])], -1)


def separation(image_rgb, alpha):
    """image_rgb: HxWx3 float 0..1 (the FINAL image); alpha: HxW float 0..1 (the product at its real pose)."""
    H, W = alpha.shape
    m = alpha > 0.5
    inner = m & ~ndi.binary_erosion(m, iterations=3)
    ring = ndi.binary_dilation(m, iterations=10) & ~ndi.binary_dilation(m, iterations=3)
    lab = srgb_to_lab(image_rgb)
    w = ring.astype(np.float32)
    num = np.stack([ndi.uniform_filter(lab[..., k] * w, size=25) for k in range(3)], -1); den = ndi.uniform_filter(w, size=25)[..., None]
    out = num / np.maximum(den, 1e-6)
    de = np.sqrt(((lab - out) ** 2).sum(-1))
    ok = inner & (den[..., 0] > 0.05)
    ys, xs = np.nonzero(m); y0, y1, x0, x1 = ys.min(), ys.max(), xs.min(), xs.max()
    fy = (np.arange(H)[:, None] - y0) / max(y1 - y0, 1); fx = (np.arange(W)[None, :] - x0) / max(x1 - x0, 1)
    sections = {'haut (boucle, sommet)': ok & (fy < 0.30), 'côtés': ok & (fy >= 0.30) & (fy < 0.78), 'base et contact': ok & (fy >= 0.78), 'ensemble hors base': ok & (fy < 0.78)}
    res = {}
    for k, s in sections.items():
        v = de[s]
        res[k] = None if v.size < 30 else {'px': int(v.size), f'share_dE_ge_{int(DE_CLEAR)}': round(float((v >= DE_CLEAR).mean()), 3), 'median_dE': round(float(np.median(v)), 1), 'p10_dE': round(float(np.percentile(v, 10)), 1), f'share_dE_lt_{int(DE_WEAK)}': round(float((v < DE_WEAK).mean()), 3)}
    return res


if __name__ == '__main__':
    img = np.asarray(Image.open(sys.argv[1]).convert('RGB')).astype(np.float32) / 255
    a = np.asarray(Image.open(sys.argv[2]).convert('L')).astype(np.float32) / 255
    print(json.dumps(separation(img, a), indent=1, ensure_ascii=False))
