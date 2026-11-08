// ADVERTISEMENT route, step between the composition and the image: BUILD THE FRAME from the placement Nordla chose (no fixed position), and write the exact image text. OFFLINE: no network, no key, no cost.
//   node scripts/creative-autonomy-ad-prepare.mjs --composition <ad_*.json> --rgba <cut-out.png> --examen <examen.json> --out <dir outside the repo>
// Writes <out>/frame/frame_final.png|json (frame_from_stage.py: the same constants as every other frame) and <out>/composition.json, <out>/prompt.txt (the text of the plan tc-: option C's prompt with the composition verbatim).
// The plan itself is then computed and simulated by scripts/creative-autonomy-t1-run.mjs --simulate --arm C --composition <out>/composition.json (which prints the plan id).
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { dirname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildTcPrompt } from '../src/creative-autonomy/full-power-tower-c.js';

const HERE = dirname(fileURLToPath(import.meta.url)); const REPO = resolve(HERE, '..');
const argv = process.argv.slice(2); const arg = (k) => { const i = argv.indexOf(`--${k}`); return i >= 0 ? argv[i + 1] : null; };
const need = (k) => arg(k) ?? (() => { console.error(`missing --${k}`); process.exit(2); })();
const out = resolve(need('out')); if (out === REPO || out.startsWith(REPO + sep)) { console.error('OUTPUT_FOLDER_INSIDE_THE_REPOSITORY'); process.exit(2); }
const raw = JSON.parse(readFileSync(resolve(need('composition')), 'utf8')); const comp = raw.value ?? raw;
const PY = process.env.NORDLA_PYTHON || (process.platform === 'win32' ? 'python' : 'python3');
mkdirSync(join(out, 'frame'), { recursive: true });
writeFileSync(join(out, 'frame', 'stage_final.json'), JSON.stringify({ camera: { height: 'HIGH', framing: comp.product_framing, product_position: comp.product_position } })); // the photograph is taken slightly from above
execFileSync(PY, [join(HERE, 'creative-autonomy', 'frame_from_stage.py'), join(out, 'frame', 'stage_final.json'), resolve(need('rgba')), resolve(need('examen')), join(out, 'frame', 'frame_final.png'), join(out, 'frame', 'frame_final.json')], { encoding: 'utf8' });
const frameMeta = JSON.parse(readFileSync(join(out, 'frame', 'frame_final.json'), 'utf8'));
writeFileSync(join(out, 'composition.json'), JSON.stringify(comp, null, 1));
writeFileSync(join(out, 'prompt.txt'), buildTcPrompt({ frameMeta, composition: comp }));
console.log(JSON.stringify({ placement: `${comp.product_position}/${comp.product_framing}`, frame_sha256: frameMeta.frame_sha256, built_from_stage: frameMeta.built_from_stage, headline: comp.headline, reserve: comp.text_reserve.zone, out }, null, 1));
