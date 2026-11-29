"""B2 comparison: present the TWO text directions (one per text model) in a hidden order, without naming the model.

    python mask_directions.py <run folder model 1> <run folder model 2> <out dir> [--seed N]

A run folder is the --out folder of `creative-autonomy-trial.mjs --prepare --product-visible` (it holds b_request.json and <product>/trace.json).
Writes, in <out dir>: direction_X.md and direction_Y.md (frame, the three concepts with composition and value lever, the choice of Nordla, the art direction, the stage, the EXACT final prompt, the negative that will be sent),
and CLE-modeles.json (which model is X and Y: DO NOT OPEN before the choice). The folder names are never written in the direction files. The tool judges nothing and makes no call.
"""
import json, random, sys
from pathlib import Path


def load(run):
    run = Path(run)
    req = json.loads((run / 'b_request.json').read_text(encoding='utf-8'))
    trace_path = next(p for p in run.glob('*/trace.json'))
    return req, json.loads(trace_path.read_text(encoding='utf-8'))


def render(req, trace, label):
    L = [f'# Direction {label}', '']
    fr = trace.get('frame') or {}
    L += ['## Cadrage (FRAME)'] + [f'- **{k}** : {fr[k]}' for k in ('what_we_show', 'audience', 'understood_immediately', 'felt', 'remembered', 'commercial_objective') if k in fr]
    L += ['- **leviers distinctifs** : ' + ' | '.join(fr.get('distinctive_levers', [])), '- **risques de banalité** : ' + ' | '.join(fr.get('generic_risks', [])), '']
    chosen = (trace.get('selection') or {}).get('selection', {}).get('concept_id') or (req.get('concept') or {}).get('concept_id')
    L += ['## Les trois concepts']
    for i, c in enumerate(trace.get('concepts', []), 1):
        mark = '  **<- retenu par Nordla**' if c.get('concept_id') == chosen else ''
        L += [f'### Concept {i}{mark}', f"- idée : {c.get('central_idea')}", f"- métaphore visuelle : {c.get('visual_metaphor')}", f"- composition : {c.get('composition')}", f"- levier de valeur : {c.get('value_lever')}", f"- rôle du produit : {c.get('product_role')}", '']
    sel = (trace.get('selection') or {}).get('selection', {})
    L += ['## Choix de Nordla', f"- issue : {sel.get('outcome')}", f"- raisons : {', '.join(sel.get('reasons', []) or [])}", '']
    a = req.get('art_direction') or {}
    L += ['## Direction artistique (ART_DIRECT)'] + [f'- **{k}** : {a.get(k)}' for k in ('atmosphere', 'material_language', 'lighting_intent', 'depth_model', 'product_relationship', 'emotional_temperature', 'negative_space_strategy', 'rationale')]
    L += ['- **éléments** : ' + ' | '.join(f"[{e.get('zone')}] {e.get('element')}" for e in a.get('narrative_elements', [])), '- **éléments secondaires** : ' + ' | '.join(a.get('permitted_secondary_elements', [])), '- **interdits de la direction** : ' + ' | '.join(a.get('forbidden_decorative_noise', [])), '']
    s = req.get('stage') or {}
    L += ['## Scène (STAGE)', f"- décor : {s.get('backdrop')} / ton {s.get('backdrop_tone')} / sol {s.get('floor_finish')} / support {s.get('support_surface')}", f"- caméra : {json.dumps(s.get('camera'), ensure_ascii=False)}", f"- lumière principale : {json.dumps(s.get('key_light'), ensure_ascii=False)}", f"- accents : {json.dumps(s.get('accent_lights'), ensure_ascii=False)}", f"- accessoires : {json.dumps(s.get('props'), ensure_ascii=False)}", f"- zone du titre : {s.get('text_placement')}", f"- titre : {s.get('headline')}", '']
    L += ['## Prompt final exact (celui qui sera envoyé)', '', '```', req['final_prompt'], '```', '', '## Négatif envoyé (celui du plan A, identique pour les deux)', '', '```', req['final_negative_prompt'], '```', '']
    L += ['## Avertissements de la requête', json.dumps(req.get('warnings', []), ensure_ascii=False), f"preuve de transmission : {json.dumps(req.get('proof_of_transmission'))}"]
    return '\n'.join(L)


def main():
    argv = sys.argv[1:]
    seed = None
    if '--seed' in argv:
        i = argv.index('--seed'); seed = int(argv[i + 1]); del argv[i:i + 2]
    if len(argv) != 3:
        sys.exit(__doc__)
    runs = [Path(argv[0]), Path(argv[1])]; out = Path(argv[2]); out.mkdir(parents=True, exist_ok=True)
    seed = seed if seed is not None else random.SystemRandom().randrange(1, 10 ** 9)
    order = [0, 1]; random.Random(seed).shuffle(order)
    key = {}
    for label, idx in zip(('X', 'Y'), order):
        req, trace = load(runs[idx])
        (out / f'direction_{label}.md').write_text(render(req, trace, label), encoding='utf-8')
        key[label] = {'run_folder': str(runs[idx]), 'final_prompt_sha256': req.get('prompt_sha256')}
    (out / 'CLE-modeles.json').write_text(json.dumps({'seed': seed, 'warning': 'do not open before the choice of the text', 'key': key}, indent=1), encoding='utf-8')
    print(json.dumps({'written': [str(out / 'direction_X.md'), str(out / 'direction_Y.md')], 'key_shown': False}))


main()
