// C4 offline replay (no provider, no network, no cost): builds the manual review pack from an ARCHIVED proposal.
// The archived decor (the room the model drew, without the product) and the archived stage are used as they are; the plate geometry is recomputed with C2 (the body on the contact line) and the compositor is run locally.
// usage: node scripts/creative-autonomy/replay-review-pack.mjs <run_dir> <out_dir>      (run_dir holds cnc_*/decor_r0.png + stage_r0.json, examen/, faits.json)
import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildReviewPack } from '../../src/creative-autonomy/review-pack.js';

const [runDir, outDir] = process.argv.slice(2); if (!runDir || !outDir) throw new Error('usage: replay-review-pack.mjs <run_dir> <out_dir>');
const PY = process.env.NORDLA_PYTHON || (process.platform === 'win32' ? 'python' : 'python3'); const S = join(dirname(fileURLToPath(import.meta.url)));
const cnc = join(runDir, readdirSync(runDir).find((d) => d.startsWith('cnc_'))); mkdirSync(outDir, { recursive: true });
const decor = join(outDir, 'decor_r0.png'); copyFileSync(join(cnc, 'decor_r0.png'), decor);
const stagePath = join(outDir, 'stage_r0.json'); copyFileSync(join(cnc, 'stage_r0.json'), stagePath); const stage = JSON.parse(readFileSync(stagePath, 'utf8'));
const exam = join(runDir, 'examen', 'examen.json'); const rgba = join(runDir, 'examen', 'produit_rgba.png'); const facts = join(runDir, 'faits.json');
for (const f of [exam, rgba, facts]) if (!existsSync(f)) throw new Error(`missing ${f}`);
// the C2 plate: the body on the contact line (the archived decor.json predates it)
const platePath = join(outDir, 'scene_plate.png');
const plate = JSON.parse(execFileSync(PY, [join(S, 'scene_plate.py'), exam, rgba, stagePath, '1080', '1350', platePath, '--empty'], { encoding: 'utf8' }).trim().split('\n').pop());
const archivedMeta = JSON.parse(readFileSync(join(cnc, 'decor_r0.png.json'), 'utf8'));
const meta = { ...archivedMeta, bottom_front: plate.bottom_front, top_front: plate.top_front, contact_front: plate.contact_front, body_anchor: plate.body_anchor };
writeFileSync(`${decor}.json`, JSON.stringify(meta));
const finalPath = join(outDir, 'proposition_r0.png');
const report = JSON.parse(execFileSync(PY, [join(S, 'compose_stage.py'), stagePath, decor, rgba, exam, facts, finalPath], { encoding: 'utf8', maxBuffer: 1 << 26 }).trim().split('\n').pop());
const pack = buildReviewPack({ outDir: join(outDir, 'revue'), finalPath, noTitlePath: `${finalPath}.notitle.png`, decorPath: decor, plate: meta, box: report.placement.box, canvas: report.placement.canvas, stage, facts: report.text_used });
console.log(JSON.stringify({ out: join(outDir, 'revue'), stage: { placement: stage.text_placement, position: stage.camera.product_position, support_surface: stage.support_surface ?? '(absent, archived before C1)' }, compose_defects: report.technical.defects, fidelity_max_levels: report.fidelity.max_level_difference_after_removing_layers,
  ancrage: pack.ancrage_boitier, contact: { status: pack.contact_decor.status, label: pack.contact_decor.label, missing: pack.contact_decor.missing, owner_actions: pack.contact_decor.owner_actions }, pieces: pack.pieces }, null, 1));
