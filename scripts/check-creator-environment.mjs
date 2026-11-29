#!/usr/bin/env node
// OFFLINE check of the local Python prerequisites of the Creator pipeline (no network, no cost, no secret, no file written).
//   node scripts/check-creator-environment.mjs                 checks the interpreter the engines will use (NORDLA_PYTHON, else python / python3)
//   node scripts/check-creator-environment.mjs --all           also checks every other python found on PATH (to choose NORDLA_PYTHON)
//   node scripts/check-creator-environment.mjs --print-python  prints the absolute path of the first interpreter that passes (exit 1 if none)
//   add --blender to also require Blender's Python (non-scene path only)
import { spawnSync } from 'node:child_process';
import { checkLocalEnvironment, defaultPython } from '../src/creative-autonomy/local-environment.js';

const argv = process.argv.slice(2); const flag = (f) => argv.includes(f);
const lookup = () => {
  const r = process.platform === 'win32' ? spawnSync('where', ['python'], { encoding: 'utf8' }) : spawnSync('sh', ['-c', 'which -a python3 python'], { encoding: 'utf8' });
  const found = (r.stdout || '').split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
  if (process.platform === 'win32') { const py = spawnSync('py', ['-3', '-c', 'import sys;print(sys.executable)'], { encoding: 'utf8' }); if (!py.error && py.status === 0) found.push(py.stdout.trim()); }
  return found;
};
const candidates = flag('--all') || flag('--print-python') ? [...new Set([process.env.NORDLA_PYTHON, ...lookup(), defaultPython()].filter(Boolean))] : [defaultPython()];
const results = candidates.map((python) => checkLocalEnvironment({ python, needsBlender: flag('--blender') }));
const good = results.find((r) => r.ok);
if (flag('--print-python')) { if (good) { console.log(good.executable); process.exit(0); } console.error('no interpreter passes: run without --print-python to see what is missing'); process.exit(1); }
for (const r of results) {
  console.log(`${r.ok ? 'PASS   ' : 'MISSING'} ${r.python}${r.executable ? ` -> ${r.executable} (${r.version})` : ''}`);
  for (const c of r.checks) if (!c.pass || !r.ok) console.log(`   ${c.pass ? 'PASS   ' : 'MISSING'} ${c.name}: ${c.detail}`);
}
console.log(good ? `\nOK. To pin it for a run: set NORDLA_PYTHON=${good.executable}` : '\nNo interpreter is ready. Install the declared dependencies into one: <python> -m pip install -r requirements-creator.txt');
process.exit(good ? 0 : 1);
