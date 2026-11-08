// TEXT PREPARATION FOR ARM B of the A/B comparison (PRODUCT_VISIBLE mode). Same discipline as decor-preparation.js: the run is made with the real text model; its RENDER step builds the final request and STOPS there,
// nothing is sent to the image model and no photograph leaves the machine. Differences from decor-preparation.js: the product is visible (productless = false, art direction in PRODUCT_VISIBLE mode with the product sheet),
// and the geometry of the request is the FIXED frame of the comparison (the one of arm A), not a plate computed from the stage. The request is built by buildProductVisibleRequest, so its transmission proof is checked here.
import { writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { buildProductSheet } from './product-sheet.js';
import { buildProductVisibleRequest, verifyTransmission } from './product-visible-request.js';
import { PREPARED_CODE } from './decor-preparation.js';
import { B0_NEGATIVE } from './full-power-b0.js';
import { abInvariantsText } from './full-power-tower-b.js';
import { nonEnglishProblems, nonEnglishMessage } from './generator-language.js';

const sha = (v) => createHash('sha256').update(v).digest('hex');

export function createProductVisiblePrepareEngines({ local, profile, productVisible, frameMeta, format = 'INSTAGRAM_FEED_4_5' }) {
  if (!productVisible?.definition || !productVisible?.snapshots) throw new TypeError('the product sheet definition and snapshots are required');
  if (!frameMeta?.canvas || !frameMeta?.placement?.h || !Number.isFinite(frameMeta.planned_body_lowest_point_y)) throw new TypeError('the fixed frame meta of the comparison is required');
  return {
    ...local, productless: false, productVisible: Object.freeze({ definition: productVisible.definition, snapshots: productVisible.snapshots }),
    name: { ...(local.name ?? {}), render: 'product-visible-preparation (request only, nothing sent)' },
    async render({ stage, concept, artDirection, examPath, outPath }) {
      const sheet = buildProductSheet({ definition: productVisible.definition, snapshots: productVisible.snapshots, exam: JSON.parse(readFileSync(examPath, 'utf8')) });
      const notEnglish = nonEnglishProblems(artDirection); if (notEnglish.length) throw Object.assign(new Error(`GENERATOR_TEXT_NOT_ENGLISH: ${nonEnglishMessage(notEnglish[0])}`), { code: 'GENERATOR_TEXT_NOT_ENGLISH', problems: notEnglish });
      // the idea sentence is the art director's own English rationale; the invariants and prohibitions are arm A's, so both arms carry the same text for them
      const pv = buildProductVisibleRequest({ concept, artDirection, stage, sheet, profile, brief: { format }, ideaFromRationale: true, invariantsText: abInvariantsText(), frame: { canvas: frameMeta.canvas, planned_body_lowest_point_y: frameMeta.planned_body_lowest_point_y, placement: { h: frameMeta.placement.h } } });
      const proof = verifyTransmission(pv);
      if (!proof.ok) throw Object.assign(new Error(`PRODUCT_VISIBLE_TRANSMISSION_NOT_PROVEN: ${proof.failures.length} excerpt(s) not found in the prompt`), { code: 'PRODUCT_VISIBLE_TRANSMISSION_NOT_PROVEN', failures: proof.failures });
      const held = pv.warnings.filter((x) => x.code === 'HELD_WORDING_IN_DECISION');
      if (held.length) throw Object.assign(new Error(`HELD_CLAIM_DEPICTED: a decision depicts an uncertain claim of the product sheet (${[...new Set(held.map((x) => x.wording))].join(', ')}); the owner has not confirmed it`), { code: 'HELD_CLAIM_DEPICTED', warnings: held });
      writeFileSync(join(dirname(outPath), 'decor_request.json'), JSON.stringify({
        mode: 'PRODUCT_VISIBLE_AB_ARM_B', final_prompt: pv.prompt, final_negative_prompt: B0_NEGATIVE, prompt_sha256: sha(pv.prompt), negative_sha256: sha(B0_NEGATIVE),
        note: 'arm B sends the negative prompt of arm A (B0_NEGATIVE); the negative prompt built from the decisions is kept here for reading and is NOT sent',
        negative_prompt_of_the_decisions_not_sent: pv.negative_prompt, warnings: pv.warnings, unconfirmed_invariants: pv.unconfirmed_invariants, held_wordings: pv.held_wordings,
        proof_of_transmission: { checked: proof.checked, ok: proof.ok }, transmission: pv.transmission, not_transmitted: pv.not_transmitted, frame: frameMeta, concept, art_direction: artDirection, stage,
      }, null, 1));
      throw Object.assign(new Error(`${PREPARED_CODE}: the text decisions are kept and the final request of arm B is built; nothing was sent to the image model`), { code: PREPARED_CODE });
    },
  };
}
