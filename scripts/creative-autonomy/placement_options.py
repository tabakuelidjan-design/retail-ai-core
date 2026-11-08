"""Nordla Création, A/B B2: the MEASURED placement options of the product in the frame (local, 0 EUR, no network).
For every position and scale the scene plate knows (scene_plate.py: PRODUCT_X, PRODUCT_SHARE, BASE_Y), where the product box would stand in the canvas, computed with the SAME placement rule as the frame builder.
Usage : python placement_options.py <produit_rgba.png> <examen.json>      -> JSON on stdout
"""
import json, sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
from scene_plate import PRODUCT_SHARE, PRODUCT_X, BASE_Y  # noqa: E402
from make_b0_frame import place, W, H  # noqa: E402

rgba, examen = sys.argv[1:3]
exam = json.loads(Path(examen).read_text(encoding='utf-8'))
r = lambda v: round(v * 100)  # noqa: E731
options = []
for pos, px in PRODUCT_X.items():
    for framing, share in PRODUCT_SHARE.items():
        cx = round(W * px); tip = round(H * BASE_Y); hpx = round(H * share)
        _, x0, y0, tw, th, _ = place(rgba, exam, cx, tip, hpx)
        options.append({'product_position': pos, 'product_framing': framing, 'box_share_of_frame': {'left': r(x0 / W), 'right': r((x0 + tw) / W), 'top': r(y0 / H), 'bottom': r((y0 + th) / H), 'width': r(tw / W), 'height': r(th / H)},
                        'body_centre_x_share': r(cx / W), 'body_foot_y_share': r(tip / H), 'free_left_share_of_width': r(x0 / W), 'free_right_share_of_width': r((W - x0 - tw) / W),
                        'fits_in_frame': bool(x0 >= 0 and x0 + tw <= W and y0 >= 0 and y0 + th <= H)})
print(json.dumps({'canvas_px': [W, H], 'options': options}))
