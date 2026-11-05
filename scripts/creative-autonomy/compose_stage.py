"""Nordla Création — compositeur (local, 0 €). Pose la VRAIE photo du produit dans le plateau rendu, ajoute des couches
de lumière séparées et bornées (niveau de la scène, contour, nappe), remet les accessoires de premier plan devant le
produit, place le texte selon le STAGE, puis MESURE :
  - fidélité : après retrait des couches, les pixels opaques du produit = photo mise à l'échelle (écart en niveaux) ;
  - qualité technique : texte sur le produit, contraste du texte, marges, part du produit dans l'image.
Usage : python compose_stage.py <stage.json> <rendu.png> <produit_rgba.png> <examen.json> <faits.json> <sortie.jpg>
"""
import glob, json, os, re, sys
from functools import lru_cache
from pathlib import Path
import numpy as np
from PIL import Image, ImageDraw, ImageFont

sys.stdout.reconfigure(encoding='utf-8')  # the report goes to Node as UTF-8, whatever the Windows locale is
def load(p): return json.load(open(p, encoding='utf-8'))  # the files Node wrote are UTF-8 (headline, price, merchant), never the locale encoding
stage = load(sys.argv[1]); SET = sys.argv[2]; PROD = sys.argv[3]; exam = load(sys.argv[4]); facts = load(sys.argv[5]); OUT = sys.argv[6]
info = load(SET + '.json')
bg = Image.open(SET).convert('RGB'); W, H = bg.size
beauty = np.asarray(bg).astype(np.float32) / 255

bb = exam['bbox']
prod = Image.open(PROD).crop((bb['x'], bb['y'], bb['x'] + bb['w'], bb['y'] + bb['h']))
pw, ph = prod.size
bx, by = info['bottom_front']; tx, ty = info['top_front']
s = (by - ty) / ph; tw, th = max(1, round(pw * s)), max(1, round(ph * s))
arr = np.asarray(prod).astype(np.float32) / 255
prem = np.dstack([arr[..., :3] * arr[..., 3:4], arr[..., 3:4]])
pr = np.asarray(Image.fromarray((prem * 255).round().astype(np.uint8), 'RGBA').resize((tw, th), Image.LANCZOS)).astype(np.float32) / 255
x0 = round(bx - tw / 2); y0 = round(by - th)
a = np.clip(pr[..., 3:4], 0, 1); src_c = np.minimum(np.clip(pr[..., :3], 0, 1), a)  # Lanczos rings: premultiplied colour can never exceed the coverage (that overshoot printed white dots along dark edges)

# couches de lumière (séparées, bornées)
dark = stage['backdrop_tone'] in ('DEEP_BLACK', 'CHARCOAL', 'BRAND_NAVY')
key = stage['key_light']['intensity']
# scène générée autour du produit : le niveau est MESURÉ sur le produit redessiné par le modèle (scene_check.py), pas déduit du STAGE ;
# pas de liseré ajouté, la lumière de la scène est celle du modèle
scene_mode = info.get('render_backend') == 'SCENE_AROUND_PRODUCT'
scene_factor = 1.0 if scene_mode else (float(info['product_level']) if info.get('product_level') is not None else ({'LOW': 0.5, 'MEDIUM': 0.65, 'HIGH': 0.8}[key] if dark else 1.0))
L = (scene_factor - 1.0) * src_c
kinds = [] if scene_mode else [l['kind'] for l in [stage['key_light'], *stage['accent_lights']]]
xn = np.linspace(-1, 1, tw)[None, :]
if 'RIM' in kinds:
    edge = np.clip(1 - (1 - np.abs(xn)) / 0.14, 0, 1) ** 1.5
    L = L + (22 / 255) * edge[..., None] * np.ones((th, 1, 1)) * a
if info.get('slit_y') is not None:
    ys = np.arange(th)[:, None] + y0 + 0.5
    v = np.exp(-0.5 * ((ys - info['slit_y']) / (H * 0.0048)) ** 2)
    L = L + (90 / 255) * (v * np.sqrt(np.clip(1 - xn ** 2, 0, 1)) ** 0.7)[..., None] * a

base = beauty.copy()
yy_, xx_ = np.mgrid[0:H, 0:W].astype(np.float32)
gc = exam.get('ground_contact')  # a hanging cable must not pull the shadow down: it sits where the BODY touches the floor
sx, sy, sw_ = (x0 + gc['x'] * tw, y0 + gc['y'] * th, max(gc['w'], 0.2) * tw / 0.62 * 0.78) if gc else (bx, by, tw)
ell = ((xx_ - sx) / (sw_ * 0.62)) ** 2 + ((yy_ - sy) / (th * 0.018)) ** 2
if info.get('contact_shadow', True):  # l'ombre synthétique n'est posée que si la scène n'a pas la sienne
    base *= (1 - np.exp(-ell * 2.2) * 0.8)[..., None]
cx0, cy0 = max(x0, 0), max(y0, 0); cx1, cy1 = min(x0 + tw, W), min(y0 + th, H)
sl = (slice(cy0 - y0, cy1 - y0), slice(cx0 - x0, cx1 - x0))
region = base[cy0:cy1, cx0:cx1]
base[cy0:cy1, cx0:cx1] = src_c[sl] + L[sl] + region * (1 - a[sl])
# accessoires de premier plan : devant le produit
if info.get('foreground_mask'):
    fm = np.asarray(Image.open(info['foreground_mask']).convert('RGBA')).astype(np.float32)[..., 3:4] / 255
    base = base * (1 - fm) + beauty * fm
out = Image.fromarray((np.clip(base, 0, 1) * 255).round().astype(np.uint8))

# preuve de fidélité
opaque = a[..., 0] >= 0.999
fin = np.asarray(out).astype(np.float32)[cy0:cy1, cx0:cx1] / 255
back = np.round((fin - L[sl]) * 255).astype(np.int16); ref = np.round(src_c[sl] * 255).astype(np.int16)
clip = ((src_c[sl] + L[sl]) > 1).any(2) | ((src_c[sl] + L[sl]) < 0).any(2)
occluded = np.zeros(opaque[sl].shape, bool)
if info.get('foreground_mask'): occluded = fm[cy0:cy1, cx0:cx1, 0] > 0.02
ok = opaque[sl] & ~clip & ~occluded
checked_pixels = int(ok.sum())
minimum_checked_pixels = max(100, min(1000, int(np.ceil(0.02 * int(opaque[sl].sum())))))
diff = np.abs(back - ref)[ok] if checked_pixels else np.array([], dtype=np.int16)
visible_diff = np.abs(np.round(fin * 255).astype(np.int16) - ref)[ok] if checked_pixels else np.array([], dtype=np.int16)

# texte : position décidée par le STAGE, taille ajustée à la colonne, couleur choisie par contraste mesuré
@lru_cache(maxsize=64)
def font(name, size):
    # Inter is preferred. On Windows, Linux and macOS fall back to a real
    # system sans font instead of failing on a hard-coded Linux path.
    bold = 'SemiBold' in name
    candidates = [name, 'Inter-SemiBold.ttf' if bold else 'Inter-Regular.ttf',
                  'arialbd.ttf' if bold else 'arial.ttf',
                  'DejaVuSans-Bold.ttf' if bold else 'DejaVuSans.ttf']
    for candidate in candidates:
        try:
            return ImageFont.truetype(candidate, max(1, size))
        except OSError:
            pass
    roots = [os.environ.get('NORDLA_FONT_DIR'), str(Path.home() / 'AppData/Local/Microsoft/Windows/Fonts'),
             'C:/Windows/Fonts', '/usr/share/fonts', '/usr/local/share/fonts', '/Library/Fonts']
    for root in filter(None, roots):
        for candidate in candidates:
            for found in glob.glob(str(Path(root) / '**' / candidate), recursive=True):
                try:
                    return ImageFont.truetype(found, max(1, size))
                except OSError:
                    continue
    raise RuntimeError('NORDLA_FONT_NOT_AVAILABLE: install Inter or Arial, or set NORDLA_FONT_DIR')
d = ImageDraw.Draw(out); k = min(W, H) / 1080; m = round(88 * k)
place = stage['text_placement']; prod_box = (x0, y0, x0 + tw, y0 + th)

# ---- LAYOUT ENGINE (premium hierarchy, collision-free). Brand serif for the headline, geometric sans for the facts; text goes where the product's REAL silhouette (cables included) is not.
FONT_DIRS = [os.environ.get('NORDLA_FONT_DIR'), str(Path(__file__).resolve().parents[2] / 'resources' / 'fonts' / 'habb-benchmark')]
def vfont(files, size, weight):
    """A variable brand font at a given weight; None when it is not installed (the caller then falls back to the system fonts)."""
    for root in filter(None, FONT_DIRS):
        for f in files:
            p = Path(root) / f
            if p.exists():
                try:
                    ft = ImageFont.truetype(str(p), max(1, size))
                    try: ft.set_variation_by_axes([weight])
                    except Exception: pass
                    return ft
                except OSError: continue
    return None
def headline_font(size): return vfont(['PlayfairDisplay[wght].ttf'], size, 600) or font('InterDisplay-SemiBold.otf', size)
def sans(size, weight): return vfont(['Montserrat[wght].ttf'], size, weight) or font('InterDisplay-Regular.otf', size)

# the silhouette of the product (alpha > 5 %) in image coordinates, grown by a safety margin: no text may touch it
sil = np.zeros((H, W), bool)
sil[cy0:cy1, cx0:cx1] = (a[..., 0] > 0.05)[sl]
try:
    from scipy import ndimage as _ndi
    pad = max(6, round(0.03 * W)); sil_pad = _ndi.binary_dilation(sil, iterations=pad)
except Exception:
    sil_pad = np.zeros_like(sil); sil_pad[max(0, y0 - 20):y0 + th + 20, max(0, x0 - 20):x0 + tw + 20] = True
def hits(b):
    x1_, y1_, x2_, y2_ = [int(round(v)) for v in b]
    if x1_ < 0 or y1_ < 0 or x2_ > W or y2_ > H: return True
    return bool(sil_pad[y1_:y2_, x1_:x2_].any())
def overlap_px(b):
    x1_, y1_, x2_, y2_ = [int(round(v)) for v in b]
    return int(sil[max(0, y1_):max(0, y2_), max(0, x1_):max(0, x2_)].sum())

def glue(text): return re.sub(r'(?<=\d) (?=\d{3}\b|mAh|Wh|W\b|Go|GB|cm|mm|ml|L\b|€)', '\u00a0', text)
def wrap(text, f, width):
    words, lines_, cur = glue(text).split(' '), [], ''
    for w_ in words:
        t = (cur + ' ' + w_).strip()
        if d.textlength(t, font=f) <= width or not cur: cur = t
        else: lines_.append(cur); cur = w_
    return lines_ + ([cur] if cur else [])
def tracked_width(text, f, tr): return sum(d.textlength(ch, font=f) + tr for ch in text) - tr if text else 0
def draw_tracked(xy, text, f, fill, tr):
    x_, y_ = xy
    for ch in text:
        d.text((x_, y_), ch, font=f, fill=fill); x_ += d.textlength(ch, font=f) + tr

CREAM, SAND, TERRACOTTA, NAVY = (245, 240, 231), (214, 205, 192), (197, 110, 84), (24, 50, 71)
info_lines = [l for l in [f"{facts['product_title']}{' — ' + facts['variant'] if facts.get('variant') else ''}", facts['price'] if stage['show_price'] == 'YES' else None, (facts.get('merchant') or None)] if l]
features = [str(x) for x in (facts.get('features') or []) if str(x).strip()][:3]
col_pref = W * 0.46
def headline_block(size, col):
    fh_ = headline_font(size); ls = wrap(stage['headline'], fh_, col)
    lh_ = round(size * 1.14); return fh_, ls, lh_, max(d.textlength(l, font=fh_) for l in ls), lh_ * len(ls)
def info_block(col, with_features=True, with_variant=True):
    """name (2 lines max) / features / price / merchant, hierarchy by size and weight; returns the drawing plan, its width and height."""
    fn = sans(round(30 * k), 500); fp = sans(round(52 * k), 600); ff = sans(round(25 * k), 400); fm = sans(round(20 * k), 500)
    tl = wrap(facts['product_title'], fn, col)
    plan = [('rule', None, None, round(3 * k) + round(18 * k))]
    for t in tl: plan.append(('name', t, fn, round(38 * k)))
    if with_variant and facts.get('variant'): plan.append(('feat', str(facts['variant']), ff, round(34 * k)))
    if with_features and features:
        for t in wrap('  ·  '.join(features), ff, col): plan.append(('feat', t, ff, round(32 * k)))
    price = facts['price'] if stage['show_price'] == 'YES' else None
    if price: plan.append(('price', price, fp, round(66 * k)))
    if facts.get('merchant'): plan.append(('merchant', str(facts['merchant']).upper().replace(', ', '  ·  '), fm, round(34 * k)))
    wmax = max([d.textlength(t, font=f) if kind != 'merchant' else tracked_width(t, f, 3 * k) for kind, t, f, _ in plan if t] + [round(64 * k)])
    return plan, wmax, sum(h for *_, h in plan)

SIZES = [round(80 * k * s) for s in (1.0, 0.92, 0.84, 0.76, 0.68)]
ZONES = ['TOP_LEFT', 'TOP_RIGHT', 'LEFT_COLUMN', 'RIGHT_COLUMN', 'BOTTOM_LEFT', 'BOTTOM_RIGHT']
order = [place] + [z for z in ZONES if z != place]
def zone_box(z, sz):
    col = {'LEFT_COLUMN': max(W * 0.22, prod_box[0] - 2 * m), 'RIGHT_COLUMN': max(W * 0.22, W - prod_box[2] - 2 * m)}.get(z, col_pref)
    fh_, ls, lh_, tw_, th_ = headline_block(sz, col)
    left_ = z in ('TOP_LEFT', 'LEFT_COLUMN', 'BOTTOM_LEFT')
    xt = m if left_ else W - m - tw_
    yt = round(H * 0.18) if z in ('LEFT_COLUMN', 'RIGHT_COLUMN') else (m if z.startswith('TOP') else H - m - th_ - round(150 * k))
    return (sz, z, col, fh_, ls, lh_, (xt, yt, xt + tw_, yt + th_), left_)
chosen = None
for sz in SIZES:
    for z in order:
        cand_ = zone_box(z, sz)
        if len(cand_[4]) > (3 if sz > SIZES[2] else 4): continue
        if not hits(cand_[6]): chosen = cand_; break
    if chosen: break
if chosen is None:  # nothing is free: keep the stage's own zone at the smallest size; the overlap is then reported as a defect, never hidden
    chosen = zone_box(place, SIZES[-1])
size, zone_h, col_w, fh, lines, lh, text_box, left = chosen
x_text, y_text = text_box[0], text_box[1]; block_h = text_box[3] - text_box[1]
# the facts block: under the headline when the silhouette leaves room, else a free bottom corner, else the top
gap = round(46 * k)
def _contrast_at(box):
    reg = np.asarray(out).astype(np.float32)[max(0, int(box[1])):int(box[3]), max(0, int(box[0])):int(box[2])] / 255
    Lb = float(np.percentile(lum_(reg), 90)) if reg.size else 0.0
    return max((1.0 + 0.05) / (Lb + 0.05), (Lb + 0.05) / 0.056)
def lum_(c): c = np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4); return 0.2126 * c[..., 0] + 0.7152 * c[..., 1] + 0.0722 * c[..., 2]
# the facts block tries, in order: full -> wider -> without the feature line -> without the variant line. The name, the price and the shop are never dropped; what is dropped is reported.
CONFIGS = [(W * 0.32, True, True), (W * 0.40, True, True), (W * 0.32, False, True), (W * 0.40, False, True), (W * 0.32, False, False), (W * 0.40, False, False)]
info_xy = None; best = None; dropped = []
for (col_i, wf, wv) in CONFIGS:
    plan, info_w, info_h = info_block(col_i, wf, wv)
    spots = [(text_box[0], text_box[3] + gap), (W - m - info_w, m + round(40 * k)), (W - m - info_w, round(H * 0.18)), (m, H - m - info_h), (W - m - info_w, H - m - info_h), (m, m + round(40 * k)), (m, round(H * 0.18))]
    found = None
    for (ix, iy) in spots:
        ib = (ix, iy, ix + info_w, iy + info_h)
        apart = ib[2] <= text_box[0] or text_box[2] <= ib[0] or ib[3] <= text_box[1] or text_box[3] <= ib[1]
        if not apart or hits(ib): continue
        c_ = _contrast_at(ib)
        if c_ >= 4.8: found = (ix, iy); break
        if best is None or c_ > best[0]: best = (c_, (ix, iy), (col_i, wf, wv))
    if found: info_xy = found; dropped = ([] if wf else ['features']) + ([] if wv else ['variant']); break
if info_xy is None:
    if best is not None: info_xy = best[1]; plan, info_w, info_h = info_block(*best[2])
    else: plan, info_w, info_h = info_block(*CONFIGS[-1]); info_xy = (m, H - m - info_h)
x_info, y_info = info_xy
info_box = (x_info, y_info, x_info + info_w, y_info + info_h)
small = sans(round(30 * k), 500)  # the font the gates measure for the facts
def lum(c): c = np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4); return 0.2126 * c[..., 0] + 0.7152 * c[..., 1] + 0.0722 * c[..., 2]
def pick_ink(box):
    reg = np.asarray(out).astype(np.float32)[max(0, int(box[1])):int(box[3]), max(0, int(box[0])):int(box[2])] / 255
    Lb = float(np.percentile(lum(reg), 90)) if reg.size else 0.0
    cr_w = (1.0 + 0.05) / (Lb + 0.05); cr_b = (Lb + 0.05) / (0.0 + 0.05 + 0.006)
    return (CREAM, cr_w) if cr_w >= cr_b else (NAVY, cr_b)
def scrim(box, target=6.0):
    global out
    arr = np.asarray(out).astype(np.float32) / 255
    reg = arr[max(0, int(box[1])):int(box[3]), max(0, int(box[0])):int(box[2])]
    Lb = float(np.percentile(lum(reg), 90)) if reg.size else 0.0
    need = (float(lum(np.asarray(CREAM, np.float32)[None, None, :] / 255)[0, 0]) + 0.05) / target - 0.05
    if Lb <= need: return 1.0
    g = max(0.55, (need / Lb) ** (1 / 2.2))
    mask = np.zeros((H, W), np.float32); mask[max(0, int(box[1]) - 10):int(box[3]) + 10, max(0, int(box[0]) - 14):int(box[2]) + 14] = 1.0
    try: mask = _ndi.gaussian_filter(mask, 26 * k)
    except Exception: pass
    mask = np.where(sil_pad, 0.0, mask)  # the product and its margin are never touched
    out = Image.fromarray((np.clip(arr * (1 - mask[..., None] * (1 - g)), 0, 1) * 255).round().astype(np.uint8))
    return g
scrim_applied = [scrim(text_box), scrim(info_box)]
d = ImageDraw.Draw(out)
bg_info_pre = np.asarray(out).astype(np.float32)[max(0, int(info_box[1])):int(info_box[3]), max(0, int(info_box[0])):int(info_box[2])] / 255  # the scene UNDER the facts, measured before any glyph is drawn
ink, contrast = pick_ink(text_box)
ink_info, _ = pick_ink(info_box)
white, black = CREAM, NAVY
rule_ink = TERRACOTTA if ink_info == CREAM else NAVY
for i, l in enumerate(lines): d.text((x_text, y_text + i * lh), l, font=fh, fill=ink)
yy_ = y_info
for kind, t, f, h in plan:
    if kind == 'rule': d.rectangle((x_info, yy_, x_info + round(56 * k), yy_ + max(2, round(3 * k))), fill=rule_ink)
    elif kind == 'name': d.text((x_info, yy_), t, font=f, fill=ink_info)
    elif kind == 'feat': d.text((x_info, yy_), t, font=f, fill=tuple(int(c * 0.82 + (0 if ink_info == CREAM else 40) * 0.18) for c in ink_info))
    elif kind == 'price': d.text((x_info, yy_), t, font=f, fill=ink_info)
    elif kind == 'merchant': draw_tracked((x_info, yy_), t, f, tuple(int(c * 0.72) for c in ink_info) if ink_info == CREAM else ink_info, 3 * k)
    yy_ += h
text_hits_product = hits(text_box)
info_hits_product = hits(info_box)
def inter(b1, b2): return not (b1[2] <= b2[0] or b2[2] <= b1[0] or b1[3] <= b2[1] or b2[3] <= b1[1])
# ---- TYPOGRAPHY GATES (deterministic, measured on what was actually drawn; they do not judge taste)
def missing_glyphs(text, f):
    # a character the font cannot draw comes out as the .notdef box: compared with the box of a code point no font maps
    def glyph(ch):
        im = Image.new('L', (int(f.size * 2) + 4, int(f.size * 2) + 4), 0); ImageDraw.Draw(im).text((2, 2), ch, font=f, fill=255); return im.tobytes()
    notdef = glyph('\U0010FFFD')
    return sorted({ch for ch in set(text) if not ch.isspace() and glyph(ch) == notdef})
glyphs_missing = sorted(set(missing_glyphs(stage['headline'], fh)) | set(missing_glyphs(' '.join(info_lines), small)))
headline_overflow = max(d.textlength(l, font=fh) for l in lines) > col_w + 0.5
info_too_wide = info_w > W - 2 * m
bg_info = bg_info_pre
def contrast_with(ink_rgb, region):
    if not region.size: return None
    Lr = lum(region); Li = float(lum(np.asarray(ink_rgb, np.float32)[None, None, :] / 255)[0, 0])
    hi = np.maximum(Lr, Li); lo = np.minimum(Lr, Li)
    return float(np.percentile((hi + 0.05) / (lo + 0.05), 10))  # the WORST tenth of the background under the text, not its average
info_contrast = contrast_with(ink_info, bg_info)
defects = []
if checked_pixels < minimum_checked_pixels:
    defects.append('PRODUCT_FIDELITY_NOT_MEASURABLE')
if scene_mode and checked_pixels and int(visible_diff.max()) > 2:
    defects.append('PRODUCT_VISIBLE_COLOR_MISMATCH')
if text_hits_product: defects.append('HEADLINE_OVERLAPS_PRODUCT')
if info_hits_product: defects.append('INFO_OVERLAPS_PRODUCT')
if contrast < 4.5: defects.append('LOW_TEXT_CONTRAST')
if min(text_box[0], text_box[1], W - text_box[2], H - text_box[3]) < m * 0.6: defects.append('TEXT_OUTSIDE_MARGINS')
if min(info_box[0], info_box[1], W - info_box[2], H - info_box[3]) < m * 0.6: defects.append('INFO_TEXT_OUTSIDE_MARGINS')
if glyphs_missing: defects.append('TEXT_GLYPHS_MISSING_IN_FONT')
if headline_overflow: defects.append('HEADLINE_WORD_OVERFLOWS_COLUMN')
if info_too_wide: defects.append('INFO_LINE_TOO_WIDE')
if info_contrast is not None and info_contrast < 4.5: defects.append('LOW_INFO_TEXT_CONTRAST')
if (th / H) < 0.3: defects.append('PRODUCT_TOO_SMALL')
if x0 < 0 or y0 < 0 or x0 + tw > W or y0 + th > H: defects.append('PRODUCT_CROPPED_BY_FRAME')
out.save(OUT, quality=94)
report = {
    'fidelity': {'opaque_pixels': int(opaque.sum()), 'checked_pixels': checked_pixels, 'minimum_checked_pixels': minimum_checked_pixels, 'scene_mode': scene_mode, 'occluded_by_foreground': int((opaque[sl] & occluded).sum()),
                 'max_level_difference_after_removing_layers': int(diff.max()) if checked_pixels else None, 'mean_level_difference': round(float(diff.mean()), 4) if checked_pixels else None,
                 'max_visible_level_difference': int(visible_diff.max()) if checked_pixels else None, 'mean_visible_level_difference': round(float(visible_diff.mean()), 4) if checked_pixels else None,
                 'layers': {'scene_level_factor': scene_factor, 'rim_max_levels': 22 if 'RIM' in kinds else 0, 'slit_max_levels': 90 if info.get('slit_y') is not None else 0}},
    'technical': {'defects': defects, 'text_contrast_ratio': round(contrast, 2), 'product_height_share': round(th / H, 3), 'headline_font_px': size, 'text_ink': 'white' if ink == white else 'black',
                  'typography': {'headline_font': os.path.basename(getattr(fh, 'path', '') or ''), 'info_font': os.path.basename(getattr(small, 'path', '') or ''), 'headline_px': size, 'headline_line_height_px': lh,
                                 'headline_lines': len(lines), 'info_px': round(30 * k), 'info_contrast_ratio_worst_tenth': None if info_contrast is None else round(info_contrast, 2),
                                 'glyphs_missing': glyphs_missing, 'column_px': round(col_w)},
                  'resolution': [W, H]},
    'text_used': {'headline_proposed_by_brain': stage['headline'], 'facts_lines': info_lines, 'layout_dropped': dropped, 'layout_zone': zone_h, 'scrim_factors': [round(g_, 3) for g_ in scrim_applied]},
}
json.dump(report, open(OUT + '.report.json', 'w', encoding='utf-8'), indent=1, ensure_ascii=False)
print(json.dumps(report, ensure_ascii=False))
