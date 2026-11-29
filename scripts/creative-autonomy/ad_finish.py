"""Nordla Création, advertisement route: the FINISH of the restored variants (local, 0 EUR, no network).
Adds the headline decided by Nordla in the advertisement composition (never drawn by the image generator) with the EXISTING compositor (compose_stage.py), in the zone the composition chose, on each RESTORED variant,
then writes a phone-size preview. The product pixels are those of the restoration: the compositor re-measures their fidelity (the report says so).
Usage : python ad_finish.py <ad_composition.json> <render_dir> <produit_rgba.png> <examen.json> <faits.json> <out_dir> [--keep-features]
  render_dir holds restored_vN.png and drift_vN.json (restore_pair.py). faits.json = the compositor's facts (product_title, variant, price, features, merchant); the features line is dropped unless --keep-features
  (the advertisement is a headline and the name of the product, not a technical sheet).
"""
import glob, json, os, re, subprocess, sys
from pathlib import Path
from PIL import Image

HERE = Path(__file__).resolve().parent
comp_path, render_dir, rgba, examen, faits, out_dir = sys.argv[1:7]
keep_features = '--keep-features' in sys.argv[7:]
os.makedirs(out_dir, exist_ok=True)
raw = json.load(open(comp_path, encoding='utf-8'))
comp = raw.get('value', raw)
stage = {'backdrop_tone': 'COOL_GREY', 'key_light': {'kind': 'SOFTBOX', 'side': 'LEFT', 'intensity': 'MEDIUM', 'temperature': 'NEUTRAL'}, 'accent_lights': [], 'headline': comp['headline'], 'text_placement': comp['text_reserve']['zone'], 'show_price': 'NO'}
stage_path = os.path.join(out_dir, 'stage.json'); json.dump(stage, open(stage_path, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
facts = json.load(open(faits, encoding='utf-8'))
if not keep_features: facts['features'] = []
facts_path = os.path.join(out_dir, 'faits.json'); json.dump(facts, open(facts_path, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
results = []
for restored in sorted(glob.glob(os.path.join(render_dir, 'restored_v*.png'))):
    tag = re.search(r'restored_(v\d+)', restored).group(1)
    drift = json.load(open(os.path.join(render_dir, f'drift_{tag}.json'), encoding='utf-8'))['alignment']
    x0, y0 = drift['position_xy']; w, h = drift['size_wh']
    work = os.path.join(out_dir, f'base_{tag}.png'); Image.open(restored).convert('RGB').save(work)
    # the pose measured by the restoration is the pose of the product in this image: the compositor places the SAME pixels at the SAME place (scene mode: no light layer, no synthetic shadow)
    json.dump({'render_backend': 'SCENE_AROUND_PRODUCT', 'bottom_front': [x0 + w / 2, y0 + h], 'top_front': [x0 + w / 2, y0], 'contact_shadow': False}, open(work + '.json', 'w'))
    out = os.path.join(out_dir, f'annonce_{tag}.jpg')
    run = subprocess.run([sys.executable, str(HERE / 'compose_stage.py'), stage_path, work, rgba, examen, facts_path, out], capture_output=True, text=True, encoding='utf-8')
    if run.returncode != 0: print(json.dumps({'tag': tag, 'error': run.stderr[-500:]})); continue
    rep = json.loads(run.stdout.strip().splitlines()[-1])
    img = Image.open(out); mw = 390; img.resize((mw, round(img.height * mw / img.width)), Image.LANCZOS).save(os.path.join(out_dir, f'mobile_{tag}.png'))
    results.append({'tag': tag, 'defects': rep['technical']['defects'], 'contrast': rep['technical']['text_contrast_ratio'], 'headline_px': rep['technical']['headline_font_px'], 'headline_lines': rep['technical']['typography']['headline_lines'], 'zone_used': rep['text_used']['layout_zone'], 'product_fidelity_max_visible_diff': rep['fidelity']['max_visible_level_difference'], 'checked_pixels': rep['fidelity']['checked_pixels']})
print(json.dumps({'headline': comp['headline'], 'zone_decided': comp['text_reserve']['zone'], 'variants': results}, ensure_ascii=False))
