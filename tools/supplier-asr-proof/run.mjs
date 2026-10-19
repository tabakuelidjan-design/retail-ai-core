#!/usr/bin/env node
// node tools/supplier-asr-proof/run.mjs --provider fake --fixture <json> [--out dir]          (simulated, no key, no network)
// node tools/supplier-asr-proof/run.mjs --provider soniox --audio <file> --approve-send soniox [--lang zh,en] [--terms RB-980HB,ZF-024] [--out dir] [--keep-remote]
// Real run ONLY with SONIOX_API_KEY in %USERPROFILE%\.nordla\supplier-asr.env (outside the repo). The key is never printed. Audio leaves the machine ONLY with --approve-send soniox.
import { writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { join, resolve, basename } from 'node:path';
import { readFileSync } from 'node:fs';
import { parseWav } from '../asr-bench/audio.mjs';
import { loadKeyFile, KEY_FILE, tokensToSegments, analyse, renderMarkdown } from './lib.mjs';

const arg = (n, d = null) => {
  const i = process.argv.indexOf(`--${n}`); if (i < 0) return d;
  const v = process.argv[i + 1]; return v === undefined || v.startsWith('--') ? true : v;
};
const providerId = arg('provider', 'fake'); const out = resolve(String(arg('out', 'data/local/supplier-asr-proof')));

async function main() {
  let r;
  if (providerId === 'fake') {
    r = await (await import('./providers/fake.mjs')).default.transcribe({ fixture: resolve(String(arg('fixture'))) });
  } else if (providerId === 'soniox') {
    const audioPath = arg('audio');
    if (!audioPath || audioPath === true || !existsSync(audioPath)) { console.error('Fichier audio manquant (--audio).'); return 2; }
    const env = loadKeyFile();
    if (!env.SONIOX_API_KEY) { console.error(`Clé absente : aucun SONIOX_API_KEY dans ${KEY_FILE}. Rien n'a été envoyé.`); return 4; }
    if (arg('approve-send') !== 'soniox') { console.error("Envoi non approuvé : ajouter --approve-send soniox (l'audio quitte la machine). Rien n'a été envoyé."); return 3; }
    // consent and cost guards: a file not named SYNTHETIC must be declared as recorded with consent; a long file is refused (cost cap: $0.10/h => 180 s default is about $0.005)
    const maxSec = Number(arg('max-audio-sec', 180)); let sec = null; try { const w = parseWav(readFileSync(audioPath)); sec = w.frames / w.sampleRate; } catch { /* non-wav: size check only */ }
    if (sec !== null && sec > maxSec) { console.error(`Audio trop long (${sec.toFixed(0)} s > ${maxSec} s, --max-audio-sec). Rien n'a été envoyé.`); return 5; }
    if (!/SYNTHETIC/i.test(basename(String(audioPath))) && !arg('consent-recorded')) { console.error("Fichier non étiqueté SYNTHETIC : ajouter --consent-recorded seulement si la personne enregistrée a donné son accord explicite à l'envoi. Rien n'a été envoyé."); return 6; }
    const terms = String(arg('terms', '')).split(',').map((s) => s.trim()).filter((s) => s && s !== 'true');
    r = await (await import('./providers/soniox-batch.mjs')).default.transcribe({ audioPath, env, languageHints: String(arg('lang', 'zh,en')).split(','), terms, keepRemote: !!arg('keep-remote') });
  } else { console.error(`fournisseur inconnu : ${providerId}`); return 2; }
  const segs = tokensToSegments(r.tokens);
  const res = analyse(segs, { source: { provider: r.provider, model: r.model, simulated: r.simulated } });
  const label = r.simulated ? 'SIMULÉ — aucun vrai moteur, aucun vrai fournisseur' : `${r.provider} ${r.model}`;
  const md = (r.simulated ? "> **SIMULÉ : transcription de test écrite à la main, ce n'est pas la sortie d'un moteur.**\n\n" : '') + renderMarkdown(res, { label });
  mkdirSync(out, { recursive: true });
  const tag = r.simulated ? 'simulated' : new Date().toISOString().replace(/[:.]/g, '-');
  writeFileSync(join(out, `proof-${tag}.json`), JSON.stringify({ ...res, segments: segs }, null, 2));
  writeFileSync(join(out, `proof-${tag}.md`), md);
  console.log(md);
  return 0;
}
main().then((c) => process.exit(c), (e) => { console.error(`Échec : ${e.message}`); process.exit(1); });
