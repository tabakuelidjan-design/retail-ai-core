"""Nordla — où le CORPS d'un produit touche son appui (moteur local, sans fournisseur, sans modèle).

Un produit dont une partie PEND sous son corps (le câble d'une batterie, une dragonne) ne repose pas sur son appui par sa partie la plus basse : le bas de la boîte englobante est la POINTE du câble, pas le pied du boîtier.
Placer la boîte par son bas fait flotter le boîtier (Remax FC-02 : le bas du boîtier est 209 px au-dessus de la pointe du câble sur 1263, soit 16,5 %).
Mesure : le CORPS est l'ensemble des lignes dont la largeur opaque atteint au moins 60 % de la plus large ; son bas est la dernière de ces lignes ; le point de contact est le centre de la plus large course contiguë des dernières lignes du corps
(un câble à côté du boîtier n'est pas le boîtier). Rien n'est peint : seul l'alpha existant est lu.

hanging_contact() ne renvoie un contact que lorsqu'une partie pend vraiment (au moins 6 % de la hauteur sous le corps) : sinon le placement par la boîte reste celui de toujours.
"""
import numpy as np

BODY_WIDTH_SHARE = 0.6
MIN_DROP = 0.06  # a part must hang by at least this share of the height to change the placement


def body_contact(alpha, min_share=BODY_WIDTH_SHARE):
    """alpha : tableau 2D (le rognage de la boîte englobante, 0..1). Renvoie {x, y, w, drop, source} en fractions de la largeur / hauteur du rognage, ou None."""
    a = np.asarray(alpha) > 0.5
    h, w = a.shape
    rows = a.sum(1)
    mx = int(rows.max()) if rows.size else 0
    if mx == 0:
        return None
    bottom = int(np.where(rows >= min_share * mx)[0].max())
    band = a[max(0, bottom - max(1, int(0.04 * h))):bottom + 1]
    cols = np.where(band.any(0))[0]
    if not len(cols):
        return None
    runs = np.split(cols, np.where(np.diff(cols) > 1)[0] + 1)
    run = max(runs, key=len)
    left, right = int(run.min()), int(run.max())
    y = (bottom + 1) / h
    return {'x': round(((left + right) / 2 + 0.5) / w, 4), 'y': round(y, 4), 'w': round((right - left + 1) / w, 4), 'drop': round(1 - y, 4), 'source': 'BODY_WIDTH'}


def hanging_contact(alpha):
    """Le contact du corps SI une partie pend sous lui, sinon None (le placement par la boîte reste valable)."""
    c = body_contact(alpha)
    return c if c is not None and c['drop'] >= MIN_DROP else None
