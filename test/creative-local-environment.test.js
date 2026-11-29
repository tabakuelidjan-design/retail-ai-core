// OFFLINE preflight of the local Python engines (src/creative-autonomy/local-environment.js): a missing interpreter, module, script, font or Blender is named BEFORE any
// provider request and before the one-attempt lock. Born from a real incident: trial-82a82782347e198d took its lock and listed the models, then examine_product.py died on
// "No module named 'numpy'".
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, readFileSync, readdirSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkLocalEnvironment, defaultPython, probeEnv, REQUIRED_MODULES, ENGINE_SCRIPTS } from '../src/creative-autonomy/local-environment.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const PY = defaultPython();
const ready = checkLocalEnvironment({ python: PY }).ok;
const OPT = { skip: !ready && `needs a Python with numpy, Pillow and scipy (NORDLA_PYTHON=${PY}); see requirements-creator.txt`, timeout: 120_000 };
const failed = (r) => r.checks.filter((c) => !c.pass);

test('a ready interpreter passes every check: modules, scripts, fonts, a real numpy / SciPy / Pillow computation with accents and the euro sign', OPT, () => {
  const r = checkLocalEnvironment({ python: PY });
  assert.equal(r.ok, true, JSON.stringify(failed(r)));
  const names = r.checks.map((c) => c.name);
  for (const m of REQUIRED_MODULES) assert.ok(names.includes(`module ${m}`), m);
  for (const s of ENGINE_SCRIPTS) assert.ok(names.includes(`script ${s}`), s);
  assert.ok(names.some((n) => /police normale/.test(n)) && names.some((n) => /police grasse/.test(n)) && names.some((n) => /calcul numpy/.test(n)));
  assert.ok(r.executable && r.version);
});

test('a missing interpreter is named with the way out; nothing throws', () => {
  const r = checkLocalEnvironment({ python: join(tmpdir(), 'no-such-python-nordla.exe') });
  assert.equal(r.ok, false); assert.equal(r.checks.length, 1);
  assert.match(r.checks[0].detail, /introuvable.*NORDLA_PYTHON/);
});

test('a missing module is named together with the interpreter and the install command', OPT, () => {
  const r = checkLocalEnvironment({ python: PY, modules: [...REQUIRED_MODULES, 'nordla_no_such_module'] });
  assert.equal(r.ok, false);
  const bad = failed(r); assert.deepEqual(bad.map((c) => c.name), ['module nordla_no_such_module']);
  assert.match(bad[0].detail, /ModuleNotFoundError/); assert.match(bad[0].detail, /pip install -r .*requirements-creator\.txt/); assert.ok(bad[0].detail.includes(r.executable));
});

test('an engine script that does not compile is named', OPT, () => {
  const dir = mkdtempSync(join(tmpdir(), 'env-check-')); const broken = join(dir, 'broken_engine.py'); writeFileSync(broken, 'def (:\n');
  const r = checkLocalEnvironment({ python: PY, scripts: [broken, join(ROOT, 'scripts/creative-autonomy/compose_stage.py'), join(dir, 'missing_engine.py')] });
  assert.deepEqual(failed(r).map((c) => c.name), ['script broken_engine.py', 'script missing_engine.py']);
  assert.match(failed(r)[0].detail, /SyntaxError/); assert.equal(failed(r)[1].detail, 'fichier introuvable');
});

test('the font lookup is the one of compose_stage.py: with no font anywhere both fonts are reported missing, never a late crash', OPT, () => {
  const r = checkLocalEnvironment({ python: PY, env: { ...process.env, NORDLA_FONT_DIR: join(tmpdir(), 'no-fonts-here') } });
  // On a machine that has Inter, Arial or DejaVu installed system-wide the lookup finds one: then both pass. Otherwise both are named. Either way the answer is deterministic and explained.
  const fonts = r.checks.filter((c) => /^police/.test(c.name));
  assert.equal(fonts.length, 2); assert.ok(fonts.every((c) => c.pass || /NORDLA_FONT_NOT_AVAILABLE/.test(c.detail)));
});

test('THE DEMONSTRATED CAUSE: packages that live only in the per-user site folder are invisible to an interpreter that cannot see it, and the check says so', OPT, () => {
  const where = spawnSync(PY, ['-c', 'import numpy, site; print(numpy.__file__.startswith(site.getusersitepackages()))'], { encoding: 'utf8' });
  if (where.stdout.trim() !== 'True') return; // numpy is in the interpreter's own folder on this machine: the failure cannot be reproduced here (the other tests cover the naming)
  const r = checkLocalEnvironment({ python: PY, env: { ...process.env, PYTHONNOUSERSITE: '1' } });
  assert.equal(r.ok, false);
  assert.ok(failed(r).some((c) => c.name === 'module numpy' && /No module named 'numpy'/.test(c.detail)), JSON.stringify(failed(r).map((c) => c.name)));
});

test('the probe never receives a credential', () => {
  const clean = probeEnv({ PATH: 'p', NORDLA_PYTHON: 'x', ALIBABA_MODEL_STUDIO_API_KEY: 'sk-test-0000000000', SOME_API_KEY: 'a', MY_TOKEN: 'b', DB_PASSWORD: 'c', NORDLA_TRIAL_AUTHORIZATION: 'd', APPDATA: 'e' });
  assert.deepEqual(Object.keys(clean).sort(), ['APPDATA', 'NORDLA_PYTHON', 'PATH']);
});

test('the declared dependencies cover every third-party import of the engine scripts (a new import without a declaration fails here)', () => {
  const declared = new Set(readFileSync(join(ROOT, 'requirements-creator.txt'), 'utf8').split(/\r?\n/).filter((l) => /^[A-Za-z]/.test(l)).map((l) => l.split('==')[0].toLowerCase()));
  for (const name of ['numpy', 'pillow', 'scipy']) assert.ok(declared.has(name), `${name} is declared`);
  assert.ok(readFileSync(join(ROOT, 'requirements-creator.txt'), 'utf8').split(/\r?\n/).filter((l) => /^[A-Za-z]/.test(l)).every((l) => /==\d+\.\d+/.test(l)), 'every dependency is pinned');
  const STDLIB = new Set(['json', 'sys', 'os', 'glob', 'math', 'functools', 'pathlib', 'hashlib', 'shutil']); /* hashlib (make_b0_frame.py) and shutil (restore_pair.py) are standard library: the B0 commits left this check red */ const PKG = { numpy: 'numpy', PIL: 'pillow', scipy: 'scipy' };
  const LOCAL = new Set(['scene_plate', 'body_anchor', 'readability']); /* readability: local module imported by readability_on_result.py */ const BLENDER_ONLY = new Set(['bpy', 'mathutils', 'bpy_extras', 'bmesh']);
  const dir = join(ROOT, 'scripts/creative-autonomy');
  for (const f of readdirSync(dir).filter((x) => x.endsWith('.py'))) {
    for (const m of readFileSync(join(dir, f), 'utf8').matchAll(/^\s*(?:import|from)\s+([A-Za-z_][A-Za-z0-9_]*)/gm)) {
      const top = m[1]; if (STDLIB.has(top) || LOCAL.has(top)) continue;
      if (BLENDER_ONLY.has(top)) { assert.equal(f, 'render_stage.py', `${top} is Blender-only, found in ${f}`); continue; }
      assert.ok(PKG[top] && declared.has(PKG[top]), `${f} imports ${top}: declare it in requirements-creator.txt and in REQUIRED_MODULES`);
    }
  }
});

test('BEFORE ANY PROVIDER REQUEST: a trial execution with a missing interpreter is refused by the preflight (exit 2), lists the missing local engine, lists NO model, takes NO lock', () => {
  const work = mkdtempSync(join(tmpdir(), 'env-trial-')); const photo = join(work, 'photo.png'); writeFileSync(photo, Buffer.from('not-a-real-photo'));
  const registry = join(work, 'locks');
  const env = { ...process.env, NORDLA_PYTHON: join(work, 'no-python.exe'), NORDLA_ATTEMPT_REGISTRY: registry, NORDLA_TRIAL_AUTHORIZATION: 'wrong-id-on-purpose', ALIBABA_MODEL_STUDIO_API_KEY: 'sk-test-double-0000000000', ALIBABA_MODEL_STUDIO_WORKSPACE_ID: 'ws-test' };
  delete env.NORDLA_PHOTO_RIGHTS; delete env.NORDLA_SCENE_MEDIA_AUTHORIZATION_FILE; delete env.NORDLA_MEDIA_AUTHORIZATION_FILE; delete env.NODE_OPTIONS;
  const r = spawnSync(process.execPath, [join(ROOT, 'scripts/creative-autonomy-trial.mjs'), '--execute', '--scene', '--out', join(work, 'out'), '--product', 'batterie-noire', '--photo', photo], { env, cwd: ROOT, encoding: 'utf8', timeout: 60_000 });
  assert.equal(r.status, 2, r.stderr.slice(0, 400));
  const refusal = JSON.parse(r.stderr.slice(r.stderr.indexOf('{')));
  assert.equal(refusal.refused, 'PREFLIGHT_FAILED');
  assert.ok(refusal.failed.some((f) => /moteurs locaux/.test(f.name) && /introuvable/.test(f.detail)), JSON.stringify(refusal.failed.map((f) => f.name)));
  assert.ok(!r.stdout.includes('model_list_check'), 'no provider request was made');
  assert.equal(existsSync(registry) ? readdirSync(registry).length : 0, 0, 'the attempt lock was not taken');
});
