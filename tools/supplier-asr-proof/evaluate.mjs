#!/usr/bin/env node
// Scores a REAL local-engine transcript against the known synthetic script (WER for English, CER for Mandarin, exact identifiers) and runs the engine's OWN words through the existing
// Nordla extractor (analyse -> facts by section, all "A CONFIRMER"). The reference script is used ONLY for scoring; it never reaches the extractor.
// node tools/supplier-asr-proof/evaluate.mjs --transcript <x.whisper.json> --script <SYNTHETIC-script.json> --set SYNTHETIC-en [--out <dir>]
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { analyse, renderMarkdown } from './lib.mjs';

const arg = (n, d) => { const i = process.argv.indexOf(`--${n}`); return i < 0 ? d : process.argv[i + 1]; };

/** Levenshtein distance over arrays of tokens. */
export function editDistance(a, b) {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return d[a.length][b.length];
}
const WORDS = { 'three point five': '3.5' };
/** English scoring form: lowercase, identifiers squeezed (RB-980HB = RB980HB), "$3.2" = "3.2 dollars", "30%" = "30 percent", spoken decimals as digits, no punctuation. */
export function normEn(t) {
  let s = String(t).toLowerCase().replace(/([a-z]{1,3})-(\d)/g, '$1$2').replace(/\$(\d[\d.,]*)/g, '$1 dollars').replace(/(\d)\s?%/g, '$1 percent');
  for (const [k, v] of Object.entries(WORDS)) s = s.replaceAll(k, v);
  return s.replace(/[^a-z0-9. ]/g, ' ').replace(/\.(?!\d)/g, ' ').split(/\s+/).filter(Boolean);
}
export const wer = (ref, hyp) => { const r = normEn(ref); return { errors: editDistance(r, normEn(hyp)), refWords: r.length, rate: editDistance(r, normEn(hyp)) / r.length }; };
/** Mandarin scoring: characters only (no punctuation, no spaces). STRICT: no traditional->simplified conversion, so a traditional character counts as an error. */
export const normZh = (t) => [...String(t).replace(/[\s，。,.!?！？：:；;、"'“”+]/g, '')];
export const cer = (ref, hyp) => { const r = normZh(ref); const e = editDistance(r, normZh(hyp)); return { errors: e, refChars: r.length, rate: e / r.length }; };
const canon = (s) => String(s).toUpperCase().replace(/[^A-Z0-9]/g, '');
export const identifierExact = (hyp, id) => canon(hyp).includes(canon(id));

if (process.argv[1]?.endsWith('evaluate.mjs')) {
  const tr = JSON.parse(readFileSync(resolve(arg('transcript')), 'utf8')); const script = JSON.parse(readFileSync(resolve(arg('script')), 'utf8')); const set = arg('set');
  const out = resolve(arg('out', 'data/local/supplier-asr-proof/evaluation')); mkdirSync(out, { recursive: true });
  const lines = script.files[set]; const refEn = lines.filter((l) => l.lang === 'en').map((l) => l.ref).join(' '); const refZh = lines.filter((l) => l.lang === 'zh').map((l) => l.ref).join('');
  const hyp = tr.rawText; const cjk = (hyp.match(/[㐀-鿿]/g) ?? []).length;
  const hypEn = hyp.replace(/[㐀-鿿，。、％]+/g, ' '); const hypZh = [...hyp].filter((c) => /[㐀-鿿0-9%％+元]/.test(c)).join('');
  const score = { set, engine: tr.engine, model: tr.model, language: tr.language, synthetic_input: true, cjkChars: cjk };
  if (refEn) score.english = { ...wer(refEn, hypEn), identifiers: script.identifiers.filter((i) => lines[i.line]?.lang === 'en' && set !== 'SYNTHETIC-zh').map((i) => ({ id: i.id, exact: identifierExact(hyp, i.id) })) };
  if (refZh) score.mandarin = cer(refZh, hypZh);
  score.metrics = tr.metrics;
  const res = analyse(tr.segments, { source: { engine: tr.engine, model: tr.model, input: 'SYNTHETIC audio (software voices, no person recorded)', language: tr.language } });
  const md = `> **ENTRÉE SYNTHÉTIQUE** (voix logicielles) — **sortie RÉELLE du moteur local ${tr.model}** ; le script de référence n'a servi qu'à la notation.\n\n${renderMarkdown(res, { label: `${tr.engine} ${tr.model} · ${set} · -l ${tr.language}` })}`;
  const stem = basename(arg('transcript')).replace('.whisper.json', '');
  writeFileSync(join(out, `${stem}.score.json`), JSON.stringify(score, null, 1)); writeFileSync(join(out, `${stem}.facts.md`), md); writeFileSync(join(out, `${stem}.facts.json`), JSON.stringify(res, null, 1));
  console.log(JSON.stringify(score, null, 1)); console.log(md);
}
