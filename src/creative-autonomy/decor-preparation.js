// DECOR PREPARATION (2026-11-07): the text-only step that comes BEFORE the paid image call, and the replay that follows it. Nothing here is new machinery: it re-uses the run (runAutonomous), the scene plate
// (scene_plate.py), the request of the scene engine (buildSceneRequest) and the provider's own prompt builder (buildProductEditPrompt).
//
//   1. PREPARE  the run is made with the real text model; its RENDER step builds the final request of the decor (productless, ENVIRONMENT FIRST) and STOPS there: nothing is sent to the image model.
//               The owner reads the decisions and the exact final prompt. `prepared.json` binds the sha256 of that prompt and of the text answers.
//   2. REPLAY   the render run serves the SAME archived text answers (no text call, no text cost), rebuilds the request, and the image call is refused unless the prompt is, byte for byte, the one the owner read.
import { readdirSync, readFileSync, writeFileSync, copyFileSync, mkdirSync, existsSync, statSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { buildSceneRequest, verifySceneTransmission } from './scene-engine.js';
import { buildProductEditPrompt } from '../marketing-creative/alibaba/qwen-image-edit.js';

export const PREPARED_CODE = 'SCENE_REQUEST_PREPARED';
export const REPLAY_DIVERGED = 'REPLAY_DIVERGED';
const sha = (v) => createHash('sha256').update(v).digest('hex');

/** The render step of a PREPARATION run: builds the final request, writes it, and stops the run. Needs the local engines only (examination and plate are local, free, and send nothing). */
export function createPrepareEngines({ local, profile, variants, python, scriptsDir, run = (cmd, args) => execFileSync(cmd, args, { maxBuffer: 1 << 24, timeout: 300_000, encoding: 'utf8' }) }) {
  return {
    ...local, productless: true, name: { ...(local.name ?? {}), render: 'decor-preparation (request only, nothing sent)' },
    async render({ stage, concept, artDirection, canvas, stagePath, examPath, rgbaPath, outPath, cuts = [] }) {
      const dir = dirname(outPath); const platePath = join(dir, 'scene_plate.png');
      const out = run(python, [join(scriptsDir, 'scene_plate.py'), examPath, rgbaPath, stagePath, String(canvas.width), String(canvas.height), platePath, '--empty']);
      const plate = JSON.parse(out.trim().split('\n').pop());
      const request = buildSceneRequest({ concept, artDirection, stage, width: canvas.width, height: canvas.height, n: variants, profile, productless: true, cuts, zone: { canvas: plate.canvas, box: plate.box, contact: plate.contact_front ?? null } });
      const provider = buildProductEditPrompt(request);
      const proof = verifySceneTransmission(request);
      writeFileSync(join(dir, 'decor_request.json'), JSON.stringify({ final_prompt: provider.prompt, final_negative_prompt: provider.negative_prompt, negative_dropped: provider.negative_dropped, proof_of_transmission: proof, structured_request: request,
        image_call: { model: 'qwen-image-3.0-pro', n: variants, size: request.size, sent_to_the_model: 'one empty neutral frame (no product pixel)' }, prompt_sha256: sha(provider.prompt), negative_sha256: sha(provider.negative_prompt) }, null, 1));
      throw Object.assign(new Error(`${PREPARED_CODE}: the text decisions are kept and the final request of the decor is built; nothing was sent to the image model`), { code: PREPARED_CODE });
    },
  };
}

/** Keeps the text answers of a preparation run (request, answer) and binds them, with the final prompt, in prepared.json. */
/** The decor request is written in the folder of the concept that reached the render (the selected one, or its fallback): found from the run's folder. */
export function findDecorRequest(workdir) {
  const hit = readdirSync(workdir).map((d) => join(workdir, d, 'decor_request.json')).find((p) => existsSync(p) && statSync(p).isFile());
  if (!hit) throw new Error(`no decor_request.json under ${workdir}`);
  return hit;
}
export function writePrepared({ brainCallsDir, decorRequestPath, outDir, preparedPlanId, product }) {
  const answers = join(outDir, 'prepared-answers'); mkdirSync(answers, { recursive: true });
  const tags = readdirSync(brainCallsDir).filter((f) => f.endsWith('.request.json')).map((f) => f.replace('.request.json', '')).sort();
  const calls = tags.map((tag) => {
    for (const ext of ['request.json', 'response.txt', 'merged.txt']) if (existsSync(join(brainCallsDir, `${tag}.${ext}`))) copyFileSync(join(brainCallsDir, `${tag}.${ext}`), join(answers, `${tag}.${ext}`));
    return { tag, request_sha256: sha(readFileSync(join(answers, `${tag}.request.json`))), response_sha256: sha(readFileSync(join(answers, `${tag}.response.txt`))) };
  });
  const req = JSON.parse(readFileSync(decorRequestPath, 'utf8'));
  const record = { kind: 'NORDLA_PREPARED_DECOR', prepared_plan_id: preparedPlanId, product, final_prompt_sha256: req.prompt_sha256, negative_sha256: req.negative_sha256, text_calls: calls, answers_sha256: sha(calls.map((c) => c.request_sha256 + c.response_sha256).join('')) };
  writeFileSync(join(outDir, 'prepared.json'), JSON.stringify(record, null, 1));
  return record;
}

/** A text port that serves the archived answers in order, and refuses (REPLAY_DIVERGED) the first instruction that differs from the archived one. */
export function createReplayTextPort(preparedDir) {
  const answers = join(preparedDir, 'prepared-answers');
  const calls = readdirSync(answers).filter((f) => f.endsWith('.request.json')).map((f) => f.replace('.request.json', '')).sort().map((tag) => ({
    tag, request: JSON.parse(readFileSync(join(answers, `${tag}.request.json`), 'utf8')), text: readFileSync(join(answers, `${tag}.response.txt`), 'utf8'),
  }));
  let i = 0;
  return {
    calls: calls.length,
    served: () => i,
    async text(instruction) {
      const e = calls[i];
      if (!e) throw Object.assign(new Error(`${REPLAY_DIVERGED}: the run asks for text call ${i + 1} but only ${calls.length} were archived`), { code: REPLAY_DIVERGED });
      if (instruction.system !== e.request.system || instruction.user !== e.request.user) throw Object.assign(new Error(`${REPLAY_DIVERGED}: text call ${i + 1} (${e.tag}) differs from the archived one`), { code: REPLAY_DIVERGED });
      i += 1;
      return { text: e.text, model: 'REPLAY_OF_ARCHIVED_ANSWERS', request_id: null, cost_eur: 0 };
    },
  };
}

/** Wraps the paid image call: refused unless the provider prompt is byte for byte the one the owner read in the preparation. */
export function guardEditAgainstPrepared(edit, prepared) {
  return async (args) => {
    const built = buildProductEditPrompt(args.request);
    if (sha(built.prompt) !== prepared.final_prompt_sha256 || sha(built.negative_prompt) !== prepared.negative_sha256) {
      throw Object.assign(new Error(`${REPLAY_DIVERGED}: the final request is not the one that was prepared and read (prompt ${sha(built.prompt).slice(0, 12)}, prepared ${prepared.final_prompt_sha256.slice(0, 12)}); no image call was made`), { code: REPLAY_DIVERGED });
    }
    return edit(args);
  };
}

/**
 * RESUME FROM WHERE A RUN STOPPED (2026-11-08). The work is kept in the run's folder (brain-calls + trace). The answers of every chain of calls that COMPLETED (a step, and its repair when it needed one) are served again, byte for byte,
 * and the first chain that failed, and everything after it, goes to the live provider: nothing that was bought is bought again, the run restarts exactly at the step named in reprise.json.
 * An instruction that differs from the archived one (the code changed an instruction) is refused (REPLAY_DIVERGED), never served.
 * @param {string} runDir  the run's folder (<out>/<product>: trace.json and brain-calls/)
 * @param {(instruction) => Promise} live  the live text port, used after the archived chains
 */
export function createResumeTextPort(runDir, live) {
  const trace = JSON.parse(readFileSync(join(runDir, 'trace.json'), 'utf8')).trace ?? [];
  const dir = join(runDir, 'brain-calls');
  const chainOf = (tag) => { const m = /^\d+-(.+?)(?:-(cnc_[0-9a-f]+))?$/.exec(tag); return `${m[1].replace(/_REPAIR$/, '')}|${m[2] ?? ''}`; };
  const completed = new Map();
  for (const e of trace) if (e.step) completed.set(`${String(e.step).replace(/_REPAIR$/, '')}|${e.concept_id ?? ''}`, e.outcome !== 'ERROR');
  const tags = readdirSync(dir).filter((f) => f.endsWith('.request.json')).map((f) => f.replace('.request.json', '')).sort();
  const load = (tag) => ({ tag, request: JSON.parse(readFileSync(join(dir, `${tag}.request.json`), 'utf8')), text: readFileSync(join(dir, `${tag}.response.txt`), 'utf8') });
  const served = [];
  for (const tag of tags) { if (!completed.get(chainOf(tag))) break; served.push(load(tag)); }
  // THE TAIL (the calls of the chain that failed): served too, but only while the instruction is the archived one. A fix made since (a rule that no longer refuses the first answer) changes what is asked next: the run then goes live there.
  const all = [...served, ...tags.slice(served.length).map(load)];
  let i = 0; let liveCalls = 0; let gone = false;
  return {
    digest: sha(served.map((s) => `${s.tag}${JSON.stringify(s.request)}${s.text}`).join('|')),
    archived_calls: served.length, archived_tags: served.map((s) => s.tag),
    counts: () => ({ served: i, live: liveCalls }),
    async text(instruction) {
      if (!gone && i < all.length) {
        const e = all[i];
        const same = instruction.system === e.request.system && instruction.user === e.request.user;
        if (same) { i += 1; return { text: e.text, model: 'RESUMED_FROM_ARCHIVED_ANSWERS', request_id: null, cost_eur: 0 }; }
        if (i < served.length) throw Object.assign(new Error(`${REPLAY_DIVERGED}: call ${i + 1} (${e.tag}) differs from the archived one: the run cannot resume from this folder with the current code`), { code: REPLAY_DIVERGED });
        gone = true; // the archived tail no longer applies
      }
      liveCalls += 1; return live(instruction);
    },
  };
}
