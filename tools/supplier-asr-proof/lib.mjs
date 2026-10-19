// Lab-side helpers of the supplier ASR proof. The pure logic (tokens -> segments -> facts) lives in src/sourcing/core/supplier-audio.js and is shared with the server module; this file keeps what
// only the CLI needs: the owner's out-of-repo key file and the Markdown rendering.
import { readFileSync, existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { SECTION_ORDER } from '../../src/sourcing/core/supplier-audio.js';

export { tokensToSegments, analyse, sectionOf, SECTION_ORDER } from '../../src/sourcing/core/supplier-audio.js';

export const KEY_FILE = join(homedir(), '.nordla', 'supplier-asr.env');
/** Reads KEY=VALUE lines from the owner's out-of-repo file. Returns {} if absent. Values are never logged. */
export function loadKeyFile(path = KEY_FILE) {
  if (!existsSync(path)) return {};
  const out = {};
  for (const l of readFileSync(path, 'utf8').split(/\r?\n/)) {
    if (l.trim().startsWith('#')) continue;
    const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/.exec(l);
    if (m) out[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
  return out;
}


const mmss = (t) => `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
const val = (v) => (typeof v === 'object' ? JSON.stringify(v) : String(v));
export function renderMarkdown(res, { label = '' } = {}) {
  const L = [];
  L.push(`# Preuve ASR fournisseur — faits à confirmer${label ? ` (${label})` : ''}`, '', `Source : ${JSON.stringify(res.source)} · ${res.segmentCount} segments · langues : ${res.languagesDetected.join(', ')}`, '');
  for (const n of res.notices) L.push(`> ${n}`);
  L.push('');
  for (const sec of SECTION_ORDER) {
    const fs = res.facts.filter((f) => f.section === sec);
    if (!fs.length) continue;
    L.push(`## ${sec}`);
    for (const f of fs) {
      const fl = f.flags.filter((x) => x !== 'MACHINE_DERIVED');
      L.push(`- **${f.key}${f.context && f.context !== 'product' ? `@${f.context}` : ''}** = \`${val(f.value)}\` — **À CONFIRMER** — dit : « ${f.said} » — [${mmss(f.source.startSec)}–${mmss(f.source.endSec)}] « ${f.source.segments.map((s) => s.text).join(' / ')} »${fl.length ? ` — ⚠ ${fl.join(', ')}` : ''}`);
    }
    L.push('');
  }
  L.push('## Incertitudes');
  if (!res.uncertainties.length) L.push("- (aucune détectée — ce n'est PAS une garantie)");
  for (const u of res.uncertainties) L.push(`- **${u.type}**${u.startSec !== undefined ? ` [${mmss(u.startSec)}]` : ''} ${u.key ?? ''} ${u.text ? `« ${u.text} » ` : ''}— ${u.note}`);
  if (res.unparsed.length) L.push('', '## Non rangé (dit mais non lu par une rubrique)', ...res.unparsed.map((u) => `- ${u}`));
  return `${L.join('\n')}\n`;
}
