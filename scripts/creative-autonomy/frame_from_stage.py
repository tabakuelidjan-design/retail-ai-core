"""Nordla Création, A/B B2: the TRAME built FROM THE CHOSEN COMPOSITION (local, 0 EUR, no network).
The position and the scale of the product come from STAGE's own decisions through the SAME constants the scene plate uses (scene_plate.py: PRODUCT_X, PRODUCT_SHARE, BASE_Y); nothing is chosen here.
Usage : python frame_from_stage.py <stage.json> <produit_rgba.png> <examen.json> <frame.png> <frame.json>
"""
import json, subprocess, sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
from scene_plate import PRODUCT_SHARE, PRODUCT_X, BASE_Y  # noqa: E402

W, H = 1080, 1350
stage_path, rgba, examen, frame_png, frame_json = sys.argv[1:6]
cam = json.loads(Path(stage_path).read_text(encoding='utf-8'))['camera']
cx = round(W * PRODUCT_X[cam['product_position']])
tip_y = round(H * BASE_Y)
height_px = round(H * PRODUCT_SHARE[cam['framing']])
out = subprocess.run([sys.executable, str(Path(__file__).parent / 'make_b0_frame.py'), rgba, examen, frame_png, frame_json, str(cx), str(tip_y), str(height_px)], capture_output=True, text=True, check=True)
meta = json.loads(Path(frame_json).read_text(encoding='utf-8'))
meta['built_from_stage'] = {'product_position': cam['product_position'], 'framing': cam['framing'], 'cx': cx, 'body_foot_y': tip_y, 'height_px': height_px, 'constants': 'scene_plate.py PRODUCT_X / PRODUCT_SHARE / BASE_Y'}
Path(frame_json).write_text(json.dumps(meta, indent=1), encoding='utf-8')
print(json.dumps({'frame': frame_png, 'placement': meta['placement'], 'built_from_stage': meta['built_from_stage'], 'frame_sha256': meta['frame_sha256']}))
