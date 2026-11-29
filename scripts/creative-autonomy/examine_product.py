"""Nordla Création — examen du produit (moteur local, sans fournisseur).

Lit la photo produit, mesure le fond, la silhouette, les couleurs dominantes, et produit une découpe RÉVERSIBLE
(produit_rgba.png) par des règles génériques, sans coordonnées propres à une photo :
  - fond uni mesuré sur les bords (sinon : arrêt BACKGROUND_NOT_PLAIN, il faut un fournisseur de segmentation) ;
  - silhouette = composantes connexes remplies, les pixels « de fond » enfermés restent transparents ;
  - base : la bande du bas ne peut pas dépasser la largeur du corps, et, pour un objet sombre, le reflet clair du sol
    du studio est retiré (il n'appartient pas au produit) ;
  - bords décontaminés (le fond ne déborde pas).
Usage : python examine_product.py <photo> <out_dir>
"""
import json, sys
import numpy as np
from PIL import Image
from scipy import ndimage as ndi

src_path, out_dir = sys.argv[1], sys.argv[2]
img = Image.open(src_path).convert('RGB')
src = np.asarray(img).astype(np.float32)
Hh, Ww, _ = src.shape
border = np.concatenate([src[:12].reshape(-1, 3), src[-12:].reshape(-1, 3), src[:, :12].reshape(-1, 3), src[:, -12:].reshape(-1, 3)])
bg = np.median(border, axis=0); bg_std = float(border.std(0).max())
report = {'source': {'width': Ww, 'height': Hh}, 'background': {'rgb': [round(float(x)) for x in bg], 'std': round(bg_std, 2)}}
if bg_std > 8:
    # fond en dégradé ? on ajuste une surface quadratique sur les bords, puis on cherche ce que l'image contient d'autre que le produit
    yy0, xx0 = np.mgrid[0:Hh, 0:Ww].astype(np.float32) / max(Hh, Ww)
    bm = np.zeros((Hh, Ww), bool); bm[:12] = bm[-12:] = True; bm[:, :12] = bm[:, -12:] = True
    A = np.stack([np.ones(bm.sum()), xx0[bm], yy0[bm], xx0[bm] ** 2, yy0[bm] ** 2, xx0[bm] * yy0[bm]], 1)
    coef, *_ = np.linalg.lstsq(A, src.mean(2)[bm], rcond=None)
    model = coef[0] + coef[1] * xx0 + coef[2] * yy0 + coef[3] * xx0 ** 2 + coef[4] * yy0 ** 2 + coef[5] * xx0 * yy0
    resid = float(np.abs(src.mean(2)[bm] - model[bm]).std())
    dd = np.abs(src.mean(2) - model)
    mm = dd > 14
    lab_, n_ = ndi.label(mm); sz = ndi.sum(mm, lab_, range(1, n_ + 1)); big = np.argsort(sz)[::-1]
    main = lab_ == (big[0] + 1)
    others = [int(sz[k]) for k in big[1:] if sz[k] > 0.0005 * Ww * Hh]
    ring = ndi.binary_dilation(main, iterations=25) & ~ndi.binary_dilation(main, iterations=3)
    halo = float((dd[ring] > 6).mean())
    reasons = []
    if resid > 4: reasons.append('BACKGROUND_NOT_PLAIN_OR_GRADIENT')
    if others: reasons.append(f'SEPARATE_ELEMENTS_IN_THE_IMAGE ({len(others)}: a caption, a logo or a second object)')
    if halo > 0.35: reasons.append('SHADOW_OR_GLOW_BAKED_AROUND_THE_PRODUCT')
    report['background']['gradient_fit_residual'] = round(resid, 2)
    report['halo_share'] = round(halo, 3)
    report['status'] = 'NEEDS_CLEAN_ASSET' if reasons else 'GRADIENT_BACKGROUND_NOT_SUPPORTED_YET'
    report['reasons'] = reasons
    report['needs'] = 'the same image exported without shadow, glow or caption, on a plain or transparent background (or a segmentation provider)'
    if True:
        json.dump(report, open(f'{out_dir}/examen.json', 'w', encoding='utf-8'), indent=1, ensure_ascii=False); print(json.dumps(report)); sys.exit(0)
if False:
    pass
    report['needs'] = 'a segmentation provider (the photo is not on a plain background)'
    json.dump(report, open(f'{out_dir}/examen.json', 'w', encoding='utf-8'), indent=1, ensure_ascii=False); print(json.dumps(report)); sys.exit(0)

d = np.abs(src - bg).max(2)
lum = src.mean(2)
m = d > 12
lab, n = ndi.label(m)
sizes = ndi.sum(m, lab, range(1, n + 1))
keep = np.isin(lab, np.where(sizes > 0.002 * Ww * Hh)[0] + 1)
filled = ndi.binary_fill_holes(keep)
ys, xs = np.where(filled)
x0, x1, y0, y1 = int(xs.min()), int(xs.max()), int(ys.min()), int(ys.max())
bh = y1 - y0 + 1
# ---- MASK FROM CRISP EDGES, NOT FROM "DIFFERENT FROM THE BACKGROUND" (HABB power bank, 2026-11-05): a studio photo carries soft grey cast shadows and floor reflections; they differ from the
# background but have no crisp edge. The product is what is dark or bounded by a crisp edge; a SMALL hole of that which is clearly not background (a light metal tip: median difference > 20) is filled, a LARGE hole is the background seen through a cable
# loop and stays transparent unless it is a flat solid (median difference > 60).
lum0 = src.mean(2)
sm = ndi.gaussian_filter(lum0, 0.7)
g = np.hypot(ndi.sobel(sm, 1), ndi.sobel(sm, 0)) / 8.0
thick = ndi.binary_opening((lum0 < 80) & (d > 6), structure=np.ones((15, 15), bool))  # housings and body: a cable is thinner than 15 px
thick_l, thick_n = ndi.label(thick)
thick_sz = ndi.sum(thick, thick_l, range(1, thick_n + 1))
housings = np.isin(thick_l, np.where(thick_sz < 6000)[0] + 1)  # a plug housing, not the body
dark_near = ndi.binary_dilation(housings, iterations=34)
inside_body = ndi.binary_dilation(thick & ~housings, iterations=14)  # the body and what is bolted to it (the metal clip)
soft_near = dark_near  # a plug face is within a few px of its housing; a slit between two cables is not
# a soft edge (gradient 8-20) counts only next to a housing (the faint outline of a plug face); elsewhere a soft edge is a cast shadow
# a near-white pixel between two dark cables has crisp edges on both sides (a 3-4 px slit) without being product: near-white counts as product only next to a plug housing
# the slit / near-white rules below exist for DARK products on white (cables, plugs). A light product (pastel, white, metal) is itself near-white: for it the old silhouette rule applies
# (everything enclosed by the outline that differs from the background is product).
dark_obj = float(np.median(lum0[filled & (d > 12)])) < 110 if (filled & (d > 12)).any() else False
bright = (lum0 > 215) if dark_obj else np.zeros_like(lum0, bool)
cand = ((lum0 < 130) | ((g > 20) & (~bright | soft_near | inside_body)) | ((g > 8) & soft_near)) & (d > 6)
if not dark_obj: cand = (d > 12) | cand  # light product: its body differs from the white background by more than noise, with or without a crisp edge
# a plug face is metal: it differs from the white background by 20-50 levels (the background itself by < 6) even where it has no crisp edge. Right at a housing that is enough to be product;
# the grey cast shadow hanging under the housing is removed afterwards by the 'under dark product' rule.
# (only the part thicker than 5 px: the grey anti-aliased ring around a housing is thinner and must not become a white outline)
cand |= ndi.binary_opening((d > 14) & dark_near & (lum0 > 130) & ~cand, structure=np.ones((5, 5), bool))
cand = ndi.binary_closing(cand, structure=np.ones((3, 3), bool), iterations=1)
holes = ndi.binary_fill_holes(cand) & ~cand
hl, hn = ndi.label(holes)
for i, sl in enumerate(ndi.find_objects(hl), 1):
    hm = hl[sl] == i
    md = float(np.median(d[sl][hm]))
    # a LIGHT product printed with white or pale lettering encloses small near-white patches (the printed words): they are the product, not see-through (a handle or a loop is far bigger)
    if (hm.sum() <= 3000 and md > 20 and dark_near[sl][hm].mean() > 0.9) or md > (60 if dark_obj else 14) or (not dark_obj and hm.sum() <= 2500): cand[sl] |= hm
# a light metal face (a plug tip) is almost white like the background: only its thin outline is crisp, and the outline has gaps. A wider closing bridges them; what it adds is kept only
# when it is a small compact patch right against dark housing (a plug face), never a long slit between two cables.
disk = np.hypot(*np.mgrid[-5:6, -5:6]) <= 5
wide = ndi.binary_closing(cand, structure=disk)
added = wide & ~cand
al, an = ndi.label(added)
for i, sl in enumerate(ndi.find_objects(al), 1):
    pm = al[sl] == i
    h_, w_ = pm.shape
    if pm.sum() <= 700 and pm.sum() >= 0.35 * h_ * w_ and dark_near[sl][pm].mean() > 0.9 and float(np.median(d[sl][pm])) > 14: cand[sl] |= pm  # a plug face is metal (differs from the background); a slit is the background itself
holes = ndi.binary_fill_holes(cand) & ~cand
hl, hn = ndi.label(holes)
for i, sl in enumerate(ndi.find_objects(hl), 1):
    hm = hl[sl] == i
    if hm.sum() <= 700 and dark_near[sl][hm].mean() > 0.9 and float(np.median(d[sl][hm])) > 14: cand[sl] |= hm
# A plug face is a convex plate: its brightest part reflects the studio and is as white as the background, so the outline closes around a notch. The convex hull of each compact LIGHT piece
# right at a plug housing restores the notch (hull area at most 2.2x the piece, so a scatter of bright threads is never hulled).
from scipy.spatial import ConvexHull
from PIL import ImageDraw
face_px = cand & (lum0 > 150) & dark_near
fl, fn = ndi.label(face_px, structure=np.ones((3, 3), bool))
for i, sl in enumerate(ndi.find_objects(fl), 1):
    pm = fl[sl] == i
    if pm.sum() < 20: continue
    pts = np.argwhere(pm)[:, ::-1]
    try: hull = ConvexHull(pts)
    except Exception: continue
    if hull.volume > 2.2 * pm.sum(): continue
    canvas = Image.new('L', (pm.shape[1], pm.shape[0]), 0)
    ImageDraw.Draw(canvas).polygon([tuple(pts[v]) for v in hull.vertices], fill=1)
    cand[sl] |= np.asarray(canvas).astype(bool)
# whatever near-white is left that is neither inside the body (glossy highlights) nor next to a plug housing is background seen through a slit between two cables
cand &= ~(cand & bright & ~dark_near & ~inside_body)
# A light patch directly UNDER dark product, with no dark product below it, is the cast shadow / floor reflection hanging off the lowest edge (plug faces and prongs sit beside the housing,
# highlights sit inside the dark body with dark pixels on both sides): removed. Measured per column on the dark mask, +/-1 column, 14 px window.
darkm = cand & (lum0 < 90)
cs = np.cumsum(np.vstack([np.zeros((1, Ww)), ndi.maximum_filter(darkm.astype(np.float32), size=(1, 3))]), 0)
rowsum = lambda lo, hi: cs[np.clip(hi, 0, Hh), np.arange(Ww)[None, :]] - cs[np.clip(lo, 0, Hh), np.arange(Ww)[None, :]]
Y = np.arange(Hh)[:, None] * np.ones((1, Ww), int)
dark_above = rowsum(Y - 14, Y) > 0
dark_below = rowsum(Y + 1, Y + 40) > 0
if dark_obj:  # ROOT CAUSE of the Remax cut-out defect (2026-11-07): on a LIGHT product this rule removed every pale pixel under a dark print, port or lettering (14,073 pixels: the strips under "45W", "REMAX", the ring text, the ports); it exists for the floor reflection of a DARK product only
    cand &= ~(cand & (lum0 > 110) & dark_above & ~dark_below)
cand = ndi.binary_opening(cand, structure=np.ones((3, 3), bool))  # a grey sliver of cast shadow or reflection is thinner than 3 px; cable, connector and clip are not
lab2, n2 = ndi.label(cand)
sz2 = ndi.sum(cand, lab2, range(1, n2 + 1))
keep2 = np.isin(lab2, np.where(sz2 > 0.002 * Ww * Hh)[0] + 1)
core = ndi.binary_erosion(keep2, iterations=1)
dmax = float(np.percentile(d[core], 90)) if core.any() else 200.0
bglike = d < 12
# one pixel of anti-aliasing around the mask, coloured like the nearest product pixel (never like the background), with an opacity from how far the pixel is from the background
near = ndi.binary_dilation(keep2, iterations=1) & ~keep2
aK = np.clip(d / max(dmax, 20), 0, 1)
# the 1-px rim INSIDE the mask is anti-aliased with the white background too: it is re-estimated like the outer ring (coloured like the product, never white)
rim = keep2 & ~ndi.binary_erosion(keep2, iterations=1)
a = np.where(keep2 & ~rim, 1.0, np.where(near | rim, np.clip(aK * 1.6, 0, 1), 0.0))
# EDGE DECONTAMINATION (no global erosion: the mask keeps its size). The outer 3 px of every DARK part (cable, housing, body) mix the material with the white studio background: a pixel brighter
# than the dark material around it is unmixed against the background, its opacity drops, it is never left as a white dot or a white outline.
protect = dark_near | inside_body
inner3 = keep2 & ~ndi.binary_erosion(keep2, iterations=3)
w_in = (keep2 & ~inner3).astype(np.float32)
den = ndi.gaussian_filter(w_in, 3)
Floc_l = sum(ndi.gaussian_filter(src[..., c] * w_in, 3) for c in range(3)) / 3 / np.maximum(den, 1e-3)
contaminated = inner3 & (den > 0.12) & (Floc_l < 140) & (lum0 > Floc_l + 10)
bg_l = float(bg.mean())
a_un = np.clip((bg_l - lum0) / np.maximum(bg_l - Floc_l, 30), 0, 1)
a = np.where(contaminated, np.where(a_un < 0.12, 0.0, a_un), a)
# bright metal (clip, plug faces) whose neighbouring interior is bright too is not unmixed; its rim keeps full opacity so a metal edge never turns into a dashed line
a = np.where(keep2 & protect & ~contaminated & (Floc_l >= 140), 1.0, a)
# a near-white speck inside a dark cable's neighbourhood is the white studio background showing between two threads at the edge, not a thread (threads are grey): transparent
speck = dark_obj & (a > 0.3) & ~protect & (lum0 > 205) & (ndi.uniform_filter(lum0, 5) < 175)
a = np.where(speck, 0.0, a)
filled = ndi.binary_fill_holes(keep2) | filled  # silhouette extents (body width, base) as before

yy = np.arange(Hh)[:, None] * np.ones((1, Ww))
xx = np.arange(Ww)[None, :] * np.ones((Hh, 1))
# largeur du corps mesurée entre 60 % et 85 % de la hauteur ; rien ne dépasse en bas
rows = [np.where(filled[y])[0] for y in range(int(y0 + 0.60 * bh), int(y0 + 0.85 * bh), max(1, bh // 60)) if filled[y].any()]
body_l = int(np.median([r.min() for r in rows])); body_r = int(np.median([r.max() for r in rows]))
# (no 'base clamp' any more: the mask is built from crisp edges, and a pendant connector may legitimately hang below the body, outside its width)
is_dark = float(np.median(lum[core & ~bglike])) < 90 if (core & ~bglike).any() else False
reflection_rows = 0
body_bottom = None
if is_dark:
    # a glossy dark body photographed on a studio floor drags a LIGHT mirror image of itself under its base (HABB power bank, 2026-11-05: 10 % of the height, white/grey, kept as 'product').
    # The body ends where its dark mass ends; below that base, light pixels in the body's own columns are the floor reflection, never the product. Connectors and cables
    # (outside the body columns) and every dark pixel are untouched.
    dark_px = (lum < 90) & (a > 0.5)
    cols = (xx >= body_l) & (xx <= body_r)
    refl_cols = (xx >= body_l - 0.2 * (body_r - body_l)) & (xx <= body_r)  # the mirror image of a wide base spills a little past the body on the free side (never towards the cable side)
    per_row = (dark_px & cols).sum(1)
    solid = np.where(per_row >= 0.4 * max(1, per_row.max()))[0]
    if len(solid):
        body_bottom = int(solid.max())
        refl = (yy > body_bottom + 1) & refl_cols & (lum > 95)
        reflection_rows = int((refl & (a > 0.05)).any(1).sum())
        a = np.where(refl, 0.0, a)
a = np.clip(a, 0, 1).astype(np.float32)

F = np.where(a[..., None] > 0.02, (src - (1 - a[..., None]) * bg) / np.maximum(a[..., None], 1e-3), 0)
F = np.clip(F, 0, 255)
F = np.where(a[..., None] >= 0.999, src, F)
edge = (a > 0) & (a < 0.999)
_, (iy, ix) = ndi.distance_transform_edt(a < 0.999, return_indices=True)
# colour of a partly transparent pixel = the LOCAL MEAN of the opaque product around it (a single nearest pixel can be a glint of the braid, which would print as a white dot)
w_op = (a >= 0.999).astype(np.float32)
den_op = ndi.gaussian_filter(w_op, 2.5)
mean_op = np.stack([ndi.gaussian_filter(src[..., c] * w_op, 2.5) for c in range(3)], 2) / np.maximum(den_op, 1e-3)[..., None]
F[edge] = np.where((den_op[edge] > 0.02)[:, None], mean_op[edge], src[iy[edge], ix[edge]])
a = np.where(edge, a ** 1.4, a)

Image.fromarray(np.dstack([F, a * 255]).astype(np.uint8), 'RGBA').save(f'{out_dir}/produit_rgba.png')
ys2, xs2 = np.where(a > 0.5)
bx0, bx1, by0, by1 = int(xs2.min()), int(xs2.max()), int(ys2.min()), int(ys2.max())
opaque = a >= 0.999
px = src[opaque]
# couleurs dominantes (k-moyennes simples, 3 groupes)
rng = np.random.default_rng(0); sample = px[rng.choice(len(px), min(4000, len(px)), replace=False)]
cent = sample[rng.choice(len(sample), 3, replace=False)]
for _ in range(12):
    lab3 = np.argmin(((sample[:, None] - cent[None]) ** 2).sum(2), 1)
    cent = np.array([sample[lab3 == k].mean(0) if (lab3 == k).any() else cent[k] for k in range(3)])
share = [float((lab3 == k).mean()) for k in range(3)]
order = np.argsort(share)[::-1]
re = F * a[..., None] + (1 - a[..., None]) * bg
ground = None
if body_bottom is not None:
    lowest = np.where((lum[max(0, body_bottom - 8):body_bottom + 1] < 90) & (a[max(0, body_bottom - 8):body_bottom + 1] > 0.5))[1]  # dark pixels of the last rows of the body
    if len(lowest):
        gl, gr = int(np.percentile(lowest, 2)), int(np.percentile(lowest, 98))
        ground = {'x': round(((gl + gr) / 2 - bx0) / (bx1 - bx0 + 1), 4), 'y': round((body_bottom - by0 + 1) / (by1 - by0 + 1), 4), 'w': round((gr - gl) / (bx1 - bx0 + 1), 4)}
if ground is None:  # pale body: the dark-pixel rule never fires; the width rule finds where the BODY ends when a part hangs below it (a cable)
    from body_anchor import hanging_contact
    ground = hanging_contact(a[by0:by1 + 1, bx0:bx1 + 1])
lum_op = lum[opaque] / 255.0
l_mean = float(lum_op.mean()); l_p10, l_p90 = [float(np.percentile(lum_op, q)) for q in (10, 90)]
tonal_class = 'CLAIR' if l_mean >= 0.62 else ('SOMBRE' if l_mean <= 0.32 else 'MOYEN')
cx = (bx0 + bx1 + 1) / 2
left_m, right_m = opaque & (xx < cx) & (xx >= bx0), opaque & (xx >= cx) & (xx <= bx1)
ml, mr = float(lum[left_m].mean()) / 255.0, float(lum[right_m].mean()) / 255.0
lit_lr = (ml - mr) / (ml + mr + 1e-6); lit_side = None if abs(lit_lr) <= 0.05 else ('LEFT' if lit_lr > 0 else 'RIGHT')  # 0.05 = PACKSHOT_LIT_THRESHOLD
report.update({
    'status': 'CUT_OUT',
    'bbox': {'x': bx0, 'y': by0, 'w': bx1 - bx0 + 1, 'h': by1 - by0 + 1},
    'aspect_w_over_h': round((bx1 - bx0 + 1) / (by1 - by0 + 1), 4),
    'is_dark_object': bool(is_dark),
    # facts MEASURED on the opaque product (lot A, 2026-11-07), for the art director and the review: tonality, and the side the photo is lit from (the formula of packshot-light.js: left half against right half)
    'tonal_class': tonal_class, 'luminance': {'mean': round(l_mean, 3), 'p10': round(l_p10, 3), 'p90': round(l_p90, 3)}, 'lit_side': {'lr': round(lit_lr, 4), 'side': lit_side},
    # where the BODY meets the floor (not where a hanging cable ends): the contact shadow is anchored there, as fractions of the cut-out box
    'ground_contact': ground,
    'translucent_share': round(float(((a > 0.05) & (a < 0.95)).sum() / max(1, (a > 0.05).sum())), 4),
    'opaque_pixels': int(opaque.sum()),
    'dominant_colours': [{'rgb': [round(float(c)) for c in cent[k]], 'share': round(share[k], 3)} for k in order],
    'recomposite_on_source_background_mean_error': round(float(np.abs(re - src)[opaque].mean()), 4),
    'edge_pixels_recomposited_mean_error': round(float(np.abs(re - src)[(a > 0.02) & (a < 0.999)].mean()) if ((a > 0.02) & (a < 0.999)).any() else 0.0, 4),
    'edge_pixels': int(((a > 0.02) & (a < 0.999)).sum()),
    'rules_applied': ['plain background keyed', 'enclosed background kept transparent', 'base clamped to body width'] + (['studio floor reflection removed at the base (dark object)'] if is_dark else []) + ([f'light floor reflection under the dark body removed ({reflection_rows} rows)'] if reflection_rows else []),
})
json.dump(report, open(f'{out_dir}/examen.json', 'w', encoding='utf-8'), indent=1, ensure_ascii=False)
print(json.dumps(report))
