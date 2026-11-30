// NORDLA NOW - the offline end-to-end mission demonstration stays runnable: Core context -> Growth -> mission -> briefs -> results.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

test('N4-1 the offline HABB mission runs end to end, says what is simulated, and never claims an attribution or an increment without proof', () => {
  const dir = mkdtempSync(join(tmpdir(), 'n4-demo-'));
  try {
    const env = { ...process.env }; for (const k of ['ANTHROPIC_API_KEY', 'GROWTH_AI_API_KEY', 'GROWTH_AI_PROVIDER', 'TAVILY_API_KEY']) delete env[k];
    execFileSync(process.execPath, ['scripts/nordla-now-demo.mjs', '--out', dir], { env, stdio: 'pipe' });
    const md = readFileSync(join(dir, 'demo-mission-habb.md'), 'utf8'); const mission = JSON.parse(readFileSync(join(dir, 'mission.json'), 'utf8'));
    for (const n of [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]) assert.match(md, new RegExp(`## ${n}\. `), `step ${n}`);
    assert.match(md, /aucun appel IA/); assert.match(md, /AI_BUDGET_NOT_CONFIGURED/); assert.match(md, /CONTEXT_BAD_SIGNATURE/);
    assert.match(md, /Réellement supplémentaire : NOT_ESTABLISHED/); assert.match(md, /SIMULATION/);
    assert.equal(mission.status, 'TO_IMPROVE'); assert.equal(mission.executedVersion, mission.proposal.version);
    const brief = readFileSync(join(dir, 'brief-mission.md'), 'utf8');
    assert.match(brief, /Coque personnalisée – Apple iPhone 17/); assert.match(brief, /À COMPLÉTER : lien de la fiche produit/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
