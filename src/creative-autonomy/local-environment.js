// OFFLINE preflight of the LOCAL Python engines the Creator pipeline starts (examine_product, scene_plate, scene_check, compose_stage; Blender only for the non-scene path).
// It starts the SAME interpreter the engines will start (NORDLA_PYTHON, else python / python3), with the same environment, and proves, before any provider request:
//   the interpreter runs and is recent enough; every module the engines import imports (numpy, Pillow, scipy.ndimage, scipy.signal); every engine script compiles;
//   a regular and a bold font load exactly as compose_stage.py resolves them; a tiny numpy / SciPy / Pillow computation with accented text and the euro sign works;
//   (non-scene only) Blender's Python imports bpy. It makes no network call, writes no file and reads no secret.
// Declared dependencies: requirements-creator.txt. A failure names the missing piece and the install command for THAT interpreter.
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';

const SCRIPTS_DIR = fileURLToPath(new URL('../../scripts/creative-autonomy/', import.meta.url));
const REQUIREMENTS = fileURLToPath(new URL('../../requirements-creator.txt', import.meta.url));
export const ENGINE_SCRIPTS = Object.freeze(['examine_product.py', 'scene_plate.py', 'scene_check.py', 'compose_stage.py']);
export const REQUIRED_MODULES = Object.freeze(['numpy', 'PIL.Image', 'PIL.ImageDraw', 'PIL.ImageFont', 'scipy.ndimage', 'scipy.signal']);
export const MIN_PYTHON = Object.freeze([3, 10]);
/** The environment handed to the probe: the caller's own, WITHOUT any credential (the probe needs none and must never see one). */
export const probeEnv = (env) => Object.fromEntries(Object.entries(env).filter(([k]) => !/^ALIBABA_|API_KEY|SECRET|TOKEN|PASSWORD|AUTHORIZATION/i.test(k)));
/** The interpreter every engine starts (the same expression as run.js, scene-engine.js and product-media.js). */
export const defaultPython = (env = process.env, platform = process.platform) => env.NORDLA_PYTHON || (platform === 'win32' ? 'python' : 'python3');

const PROBE = `
import sys, os, json, glob, importlib
from pathlib import Path
cfg = json.loads(os.environ['NORDLA_ENV_PROBE'])
out = {'version': sys.version.split()[0], 'version_info': list(sys.version_info[:2]), 'executable': sys.executable, 'modules': {}, 'scripts': {}, 'fonts': {}, 'smoke': {'ok': False, 'error': 'not run'}}
for m in cfg['modules']:
    try:
        importlib.import_module(m); top = importlib.import_module(m.split('.')[0])
        out['modules'][m] = {'ok': True, 'version': str(getattr(top, '__version__', ''))}
    except BaseException as e:
        out['modules'][m] = {'ok': False, 'error': (type(e).__name__ + ': ' + str(e))[:200]}
for s in cfg['scripts']:
    try:
        compile(open(s, encoding='utf-8').read(), s, 'exec'); out['scripts'][os.path.basename(s)] = {'ok': True}
    except BaseException as e:
        out['scripts'][os.path.basename(s)] = {'ok': False, 'error': (type(e).__name__ + ': ' + str(e))[:200]}
fonts = {}
try:
    from PIL import ImageFont
    def find(bold):  # the lookup of compose_stage.py font(), in the same order
        candidates = ['Inter-SemiBold.ttf' if bold else 'Inter-Regular.ttf', 'arialbd.ttf' if bold else 'arial.ttf', 'DejaVuSans-Bold.ttf' if bold else 'DejaVuSans.ttf']
        for c in candidates:
            try: return ImageFont.truetype(c, 20), c
            except OSError: pass
        roots = [os.environ.get('NORDLA_FONT_DIR'), str(Path.home() / 'AppData/Local/Microsoft/Windows/Fonts'), 'C:/Windows/Fonts', '/usr/share/fonts', '/usr/local/share/fonts', '/Library/Fonts']
        for root in filter(None, roots):
            for c in candidates:
                for f in glob.glob(str(Path(root) / '**' / c), recursive=True):
                    try: return ImageFont.truetype(f, 20), c
                    except OSError: continue
        return None, None
    for label, bold in (('regular', False), ('bold', True)):
        f, name = find(bold); fonts[label] = f
        out['fonts'][label] = {'ok': f is not None, 'name': name, 'error': None if f else 'NORDLA_FONT_NOT_AVAILABLE: install Inter or Arial, or set NORDLA_FONT_DIR'}
except BaseException as e:
    out['fonts'] = {'regular': {'ok': False, 'error': (type(e).__name__ + ': ' + str(e))[:200]}, 'bold': {'ok': False, 'error': 'Pillow unavailable'}}
try:
    import numpy as np
    from PIL import Image, ImageDraw
    from scipy import ndimage as ndi
    from scipy.signal import fftconvolve
    a = np.zeros((16, 16), bool); a[4:12, 4:12] = True; a[7:9, 7:9] = False
    assert int(ndi.binary_fill_holes(a).sum()) == 64
    assert fftconvolve(np.ones((8, 8)), np.ones((3, 3)), mode='same').shape == (8, 8)
    im = Image.new('RGB', (160, 48), (20, 20, 20)); d = ImageDraw.Draw(im)
    d.text((2, 2), 'D\\u00e9tour \\u20ac19,90', font=fonts.get('bold') or ImageFont.load_default(), fill=(255, 255, 255))
    assert int(np.asarray(im).max()) == 255
    out['smoke'] = {'ok': True}
except BaseException as e:
    out['smoke'] = {'ok': False, 'error': (type(e).__name__ + ': ' + str(e))[:200]}
print(json.dumps(out))
`;

/**
 * @returns {{ ok: boolean, python: string, executable: string|null, version: string|null, checks: {name: string, pass: boolean, detail: string}[] }}
 * Never throws and never prints a secret: every failure is a named check.
 */
export function checkLocalEnvironment({ python = defaultPython(), env = process.env, needsBlender = false, modules = REQUIRED_MODULES,
  scripts = ENGINE_SCRIPTS.map((f) => join(SCRIPTS_DIR, f)), blenderPython = env.NORDLA_BLENDER_PYTHON || (process.platform === 'win32' ? 'python' : 'python3'), timeoutMs = 60_000 } = {}) {
  const checks = []; const add = (name, pass, detail) => checks.push({ name, pass: Boolean(pass), detail });
  const install = `${python} -m pip install -r ${REQUIREMENTS}`;
  const fail = (detail) => { add(`interpréteur Python (${python})`, false, detail); return { ok: false, python, executable: null, version: null, checks }; };
  const r = spawnSync(python, ['-X', 'utf8', '-'], { input: PROBE, encoding: 'utf8', timeout: timeoutMs, windowsHide: true,
    env: { ...probeEnv(env), NORDLA_ENV_PROBE: JSON.stringify({ modules, scripts }), PYTHONIOENCODING: 'utf-8' } });
  if (r.error) return fail(r.error.code === 'ENOENT' ? `introuvable : définir NORDLA_PYTHON sur un interpréteur Python ${MIN_PYTHON.join('.')}+ qui a les dépendances (${install})` : `ne démarre pas (${r.error.code ?? r.error.message})`);
  let probe = null; try { probe = JSON.parse(r.stdout.trim().split('\n').pop()); } catch { /* handled below */ }
  if (!probe) return fail(`a répondu sans résultat exploitable (code ${r.status}) : ${(r.stderr || '').split('\n').filter(Boolean).slice(-1)[0] ?? 'aucune sortie'}`);
  const tooOld = probe.version_info[0] < MIN_PYTHON[0] || (probe.version_info[0] === MIN_PYTHON[0] && probe.version_info[1] < MIN_PYTHON[1]);
  add(`interpréteur Python (${python})`, !tooOld, tooOld ? `version ${probe.version} : ${MIN_PYTHON.join('.')}+ requis` : `${probe.executable} (${probe.version})`);
  for (const m of modules) { const x = probe.modules[m]; add(`module ${m}`, x?.ok, x?.ok ? (x.version ? `version ${x.version}` : 'importé') : `${x?.error ?? 'absent'} - interpréteur ${probe.executable} ; installation : ${install}`); }
  for (const s of scripts) { const n = s.split(/[\\/]/).pop(); const x = probe.scripts[n]; add(`script ${n}`, existsSync(s) && x?.ok, !existsSync(s) ? 'fichier introuvable' : x?.ok ? 'compile' : x?.error ?? 'non vérifié'); }
  for (const label of ['regular', 'bold']) { const f = probe.fonts[label]; add(`police ${label === 'bold' ? 'grasse' : 'normale'} (comme compose_stage.py)`, f?.ok, f?.ok ? f.name : f?.error ?? 'non vérifiée'); }
  add('calcul numpy / SciPy / Pillow (accents et €)', probe.smoke.ok, probe.smoke.ok ? 'ok' : probe.smoke.error);
  if (needsBlender) {
    const b = spawnSync(blenderPython, ['-c', 'import bpy'], { encoding: 'utf8', timeout: timeoutMs, windowsHide: true, env: probeEnv(env) });
    add(`Blender (${blenderPython}) : import bpy`, !b.error && b.status === 0, b.error ? `introuvable (${b.error.code})` : b.status === 0 ? 'ok' : `échec : ${(b.stderr || '').trim().split('\n').slice(-1)[0] ?? ''}`);
  }
  return { ok: checks.every((c) => c.pass), python, executable: probe.executable, version: probe.version, checks };
}
