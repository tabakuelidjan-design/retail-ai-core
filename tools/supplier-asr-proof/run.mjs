#!/usr/bin/env node
// SUPPLIER ASR PROOF runner.
//   node tools/supplier-asr-proof/run.mjs --provider fake --fixture <json> [--out dir]          simulated: no key, no network
//   node tools/supplier-asr-proof/run.mjs --check-key                                             says whether a key is installed (never its value)
//   node tools/supplier-asr-proof/run.mjs --provider soniox --audio <file> --dry-run              prints EXACTLY what would be sent; sends NOTHING (exit 0)
//   node tools/supplier-asr-proof/run.mjs --provider soniox --audio <file> --approve-send soniox  the real call (needs the key, the explicit flag, a SYNTHETIC name or --consent-recorded)
// The key is read only from %USERPROFILE%\.nordla\supplier-asr.env (outside the repository) and is never printed, logged or written anywhere.
// Exit codes: 0 ok | 2 bad arguments | 3 send not approved | 4 key missing | 5 audio too long | 6 not SYNTHETIC and no consent flag | 7 cost cap | 8 provider refused/failed | 9 stopped by the operator
import { writeFileSync, mkdirSync, existsSync, readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join, resolve, basename } from 'node:path';
import { parseWav } from '../asr-bench/audio.mjs';
import { loadKeyFile, KEY_FILE, tokensToSegments, analyse, renderMarkdown } from './lib.mjs';
import { buildCreateBody } from './providers/soniox-batch.mjs';
import { assertAllowedBase } from '../../src/sourcing/adapters/soniox.js';

export const USD_PER_HOUR = 0.10; // Soniox async, https://soniox.com/pricing (read 2026-10-19)
const arg = (n, d = null) => {
  const i = process.argv.indexOf(`--${n}`); if (i < 0) return d;
  const v = process.argv[i + 1]; return v === undefined || v.startsWith('--') ? true : v;
};
const providerId = arg('provider', 'fake'); const out = resolve(String(arg('out', 'data/local/supplier-asr-proof')));
let stopRequested = false; process.on('SIGINT', () => { stopRequested = true; console.error('\nArrêt demandé : la transcription distante et le fichier envoyé vont être supprimés chez Soniox, puis le programme s\'arrête.'); });

const keyState = (env) => { const k = env.SONIOX_API_KEY; return { present: Boolean(k), length: k ? k.length : 0, wellFormed: Boolean(k) && /^\S{16,}$/.test(k), file: KEY_FILE, regionBase: env.SONIOX_API_BASE ? 'custom (checked against the allow-list)' : 'default https://api.soniox.com' }; };

async function main() {
  if (arg('check-key')) { const s = keyState(loadKeyFile()); console.log(JSON.stringify({ ...s, note: 'the value is never shown' }, null, 2)); return s.present && s.wellFormed ? 0 : 4; }
  let r;
  if (providerId === 'fake') {
    r = await (await import('./providers/fake.mjs')).default.transcribe({ fixture: resolve(String(arg('fixture'))) });
  } else if (providerId === 'soniox') {
    const audioPath = arg('audio');
    if (!audioPath || audioPath === true || !existsSync(audioPath)) { console.error('Fichier audio manquant (--audio).'); return 2; }
    const bytes = readFileSync(audioPath); const sha = createHash('sha256').update(bytes).digest('hex');
    let sec = null; try { const w = parseWav(bytes); sec = w.frames / w.sampleRate; } catch { /* not a WAV */ }
    const maxSec = Number(arg('max-audio-sec', 180)); const capUsd = Number(arg('max-cost-usd', 0.05)); const est = sec === null ? null : (sec / 3600) * USD_PER_HOUR;
    const terms = String(arg('terms', '')).split(',').map((s) => s.trim()).filter((s) => s && s !== 'true'); const languageHints = String(arg('lang', 'zh,en')).split(',');
    const env = loadKeyFile(); const base = (() => { try { return assertAllowedBase(env.SONIOX_API_BASE || 'https://api.soniox.com'); } catch (e) { console.error(`${e.message}. Rien n'a été envoyé.`); return null; } })(); if (!base) return 2;
    if (arg('dry-run')) {
      console.log(JSON.stringify({ DRY_RUN: 'nothing is sent', destination: base, steps: ['POST /v1/files (multipart, field "file")', 'POST /v1/transcriptions', 'GET /v1/transcriptions/{id} (poll)', 'GET /v1/transcriptions/{id}/transcript', 'DELETE /v1/transcriptions/{id}', 'DELETE /v1/files/{id}'], file: { name: basename(audioPath), bytes: bytes.length, sha256: sha, seconds: sec === null ? 'unknown (not a WAV)' : Number(sec.toFixed(1)), synthetic: /SYNTHETIC/i.test(basename(audioPath)) }, transcriptionRequest: buildCreateBody({ fileId: '<file id returned by Soniox>', languageHints, terms }), headers: { Authorization: 'Bearer <key from the key file: never printed>' }, alsoSeenBySoniox: 'your IP address, the request time, the size of the file; nothing about Nordla cases, suppliers or users', estimatedCostUsd: est === null ? 'unknown' : Number(est.toFixed(5)), costCapUsd: capUsd, key: keyState(env), keepRemote: Boolean(arg('keep-remote')) ? 'YES (stays on Soniox for up to 30 days)' : 'NO (deleted right after the run)' }, null, 2));
      return 0;
    }
    if (!env.SONIOX_API_KEY) { console.error(`Clé absente : aucun SONIOX_API_KEY dans ${KEY_FILE}. Rien n'a été envoyé.`); return 4; }
    if (arg('approve-send') !== 'soniox') { console.error("Envoi non approuvé : ajouter --approve-send soniox (l'audio quitte la machine). Rien n'a été envoyé."); return 3; }
    if (sec !== null && sec > maxSec) { console.error(`Audio trop long (${sec.toFixed(0)} s > ${maxSec} s, --max-audio-sec). Rien n'a été envoyé.`); return 5; }
    if (!/SYNTHETIC/i.test(basename(String(audioPath))) && !arg('consent-recorded')) { console.error("Fichier non étiqueté SYNTHETIC : ajouter --consent-recorded seulement si la personne enregistrée a donné son accord explicite à l'envoi. Rien n'a été envoyé."); return 6; }
    if (est === null || est > capUsd) { console.error(`Coût non vérifiable ou au-dessus du plafond (${est === null ? 'durée inconnue' : `${est.toFixed(4)} $`} ; plafond ${capUsd} $). Rien n'a été envoyé.`); return 7; }
    console.error(`Envoi à ${base} : ${basename(audioPath)} (${sec.toFixed(1)} s, coût estimé ${est.toFixed(4)} $). Ctrl+C pour arrêter et nettoyer.`);
    try { r = await (await import('./providers/soniox-batch.mjs')).default.transcribe({ audioPath, env, languageHints, terms, keepRemote: Boolean(arg('keep-remote')), shouldStop: () => stopRequested }); }
    catch (e) { if (e.code === 'ABORTED') { console.error('Arrêté par l\'opérateur. Suppression distante demandée.'); return 9; } console.error(`Soniox : ${e.code ?? 'ERREUR'} — ${e.message}. Suppression distante demandée.`); return 8; }
  } else { console.error(`fournisseur inconnu : ${providerId}`); return 2; }
  const segs = tokensToSegments(r.tokens);
  const res = analyse(segs, { source: { provider: r.provider, model: r.model, simulated: r.simulated } });
  const label = r.simulated ? 'SIMULÉ — aucun vrai moteur, aucun vrai fournisseur' : `${r.provider} ${r.model}`;
  const raw = `\n## Transcription brute renvoyée (segments)\n${segs.map((s) => `- [${String(Math.floor(s.startSec / 60)).padStart(2, '0')}:${String(Math.floor(s.startSec % 60)).padStart(2, '0')}] ${s.text}`).join('\n')}\n`;
  const md = (r.simulated ? "> **SIMULÉ : transcription de test écrite à la main, ce n'est pas la sortie d'un moteur.**\n\n" : '') + renderMarkdown(res, { label }) + raw;
  mkdirSync(out, { recursive: true });
  const tag = r.simulated ? 'simulated' : new Date().toISOString().replace(/[:.]/g, '-');
  writeFileSync(join(out, `proof-${tag}.json`), JSON.stringify({ ...res, segments: segs }, null, 2));
  writeFileSync(join(out, `proof-${tag}.md`), md);
  if (!r.simulated) writeFileSync(join(out, `proof-${tag}.tokens.json`), JSON.stringify(r.tokens, null, 1));
  console.log(md);
  return 0;
}
main().then((c) => process.exit(c), (e) => { console.error(`Échec : ${String(e.message).replace(/Bearer\s+\S+/gi, 'Bearer [masqué]')}`); process.exit(1); });
