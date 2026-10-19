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
}    // RAW reading first (what the engine wrote, untouched). Then the same spoken-number normalisation as core/conversation.js, used ONLY to add facts the raw text did not give.
    // Measured defect of the existing normaliser (spoken.js): it rewrites '3.2 dollars' into '3.$2' (price 3.5 would be read as 5) and drops the hyphen of identifiers. Raw readings always win,
    // and a normalised turn showing that corruption is never used: it becomes an uncertainty instead.
    const rawParts = turn.map(({ seg }) => seg.text.trim());
    const normParts = turn.map(({ seg }) => (detectLang(seg.text) === 'en' ? normalizeSpoken(seg.text) : seg.text.trim()));
    const corrupted = normParts.some((p, k) => /d.$d/.test(p) && p !== rawParts[k]);
    const place = (parts) => { const text = parts.join(' '); const offs = []; let pos = 0; for (const p of parts) { offs.push([pos, pos + p.length]); pos += p.length + 1; } return { text, offs }; };
    const take = (parts, only) => {
      const { text, offs } = place(parts); const r = extractFacts({ text, lang: 'auto' }); const got = [];
      for (const c of r.candidates) {
        if (only && !only(c)) continue;
        const hit = turn.filter((_, k) => offs[k][0] < c.span[1] && offs[k][1] > c.span[0]); if (!hit.length) continue;
        got.push({ c, hit });
      }
      return { got, unparsed: r.unparsed };
    };
    const raw = take(rawParts); const rawKeys = new Set(raw.got.map(({ c }) => c.key + '|' + c.context));
    const norm = corrupted ? { got: [], unparsed: [] } : take(normParts, (c) => !rawKeys.has(c.key + '|' + c.context));
    if (corrupted) turn.forEach((t) => corruptTurnSegs.add(t.i));
    for (const { c, hit } of [...raw.got, ...norm.got]) {
      hit.forEach((h) => covered.add(h.i));
      const segsHit = hit.map((h) => h.seg);
      const conf = segsHit.flatMap((s) => (s.words ?? []).map((w) => w.confidence)).filter((x) => Number.isFinite(x));
      const flags = [...(c.flags ?? []), 'MACHINE_DERIVED']; const minConf = conf.length ? Math.min(...conf) : null;
      if (minConf !== null && minConf < LOW_CONF) flags.push('ASR_LOW_CONFIDENCE');
      if (c.key === 'identifier.model') flags.push('IDENTIFIER_VERIFY_ON_LABEL');
      facts.push({
        section: sectionOf(c.key), key: c.key, context: c.context, value: c.value, said: c.rawText, status: 'A_CONFIRMER',
        extractorConfidence: c.confidence === 'HIGH' ? 'MEDIUM' : c.confidence, needsCorrection: !!c.needsCorrection, flags, asrMinConfidence: minConf,
        source: { startSec: segsHit[0].startSec, endSec: segsHit.at(-1).endSec, segments: segsHit.map((s) => ({ text: s.text, startSec: s.startSec, endSec: s.endSec })) },
      });
    }
    const r = { unparsed: raw.unparsed };

