#!/usr/bin/env node
// NORDLA NOW - Chantier 2: compact comparison of AI models on the Growth agents. See src/growth/eval/compare.js.
//
//   node scripts/growth-agent-compare.mjs --bound <number of cases>            maximum cost BEFORE the cases exist (no network)
//   node scripts/growth-agent-compare.mjs --plan <cases.json>                  exact maximum cost of these cases (no network)
//   node scripts/growth-agent-compare.mjs --run <cases.json> --max-usd <X> --out <dir> [--sample] [--models a,b]
//        PAID: only after the owner's explicit GO. Keys are read from this process's environment only (GROWTH_AI_API_KEY for
//        Anthropic, GROWTH_AI_OPENAI_API_KEY for OpenAI), set by scripts/growth-agent-compare.ps1, never printed, never written.
//        The run refuses to start when the planned maximum is above --max-usd, or when a key of a chosen model is missing.
//        Every call goes through the real gateway and a budget whose ceiling is --max-usd (prices in USD, counted as EUR: while 1 EUR is
//        worth more than 1 USD this over-counts, so the ceiling holds). One provider retry at most on 429 / 5xx, no other retry.
//        --sample: the first case only, on every model (checks the keys and both providers before the full run).
// Outputs in --out: blind-answers.json and grading-sheet.csv (for the graders, no model name), key.json (letters -> models: keep it apart
// until the grading is done), results-private.json and summary.md (cost, latency, automatic checks: read AFTER the grading).
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { randomBytes } from 'node:crypto';
import { join } from 'node:path';
import { providerFromEnv } from '../src/growth/agents/provider.js';
import { createAgentBudget, createMemoryBudgetStore } from '../src/growth/agents/budget.js';
import { DEFAULT_CANDIDATES, LIST_PRICES_USD, planComparison, boundBeforeCases, runCase, blindLabels, blindAnswers, gradingSheet, costAndChecksByModel } from '../src/growth/eval/compare.js';

const args = process.argv.slice(2);
const opt = (name) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : null; };
const usage = () => { console.log('Usage: --bound <n> | --plan <cases.json> | --run <cases.json> --max-usd <X> --out <dir> [--sample] [--models spec,spec]'); process.exit(2); };
const candidates = opt('--models') ? opt('--models').split(',').map((s) => s.trim()).filter(Boolean) : [...DEFAULT_CANDIDATES];
const loadCases = async (f) => { const j = JSON.parse(await readFile(f, 'utf8')); return Array.isArray(j) ? j : j.cases; };
const usd = (n) => `${n.toFixed(2)} $`;

if (opt('--bound')) {
  const n = Number(opt('--bound')); if (!Number.isInteger(n) || n < 1) usage();
  const b = boundBeforeCases({ caseCount: n, candidates });
  console.log(`Borne avant écriture des cas : ${n} cas × ${candidates.length} modèles = ${n * candidates.length} appels`);
  for (const [s, v] of Object.entries(b.perCallUsd)) console.log(`  ${s.padEnd(30)} ${usd(v)} par appel au pire`);
  console.log(`Maximum : ${usd(b.maxUsd)} (entrée bornée à ${b.inputTokensBound} jetons, sortie à 8 000 jetons, chaque réponse supposée au maximum)`);
} else if (opt('--plan')) {
  const p = await planComparison(await loadCases(opt('--plan')), candidates);
  for (const [s, v] of Object.entries(p.perModel)) console.log(`  ${s.padEnd(30)} ${usd(v)}`);
  const refused = p.calls.filter((c) => !c.sent);
  if (refused.length) console.log(`Refusés avant envoi (0 $) : ${[...new Set(refused.map((c) => `${c.caseId} (${c.refusedBeforeSending})`))].join(', ')}`);
  console.log(`Maximum exact de ces cas : ${usd(p.maxUsd)} pour ${p.calls.filter((c) => c.sent).length} appels`);
} else if (opt('--run')) {
  const maxUsd = Number(opt('--max-usd')); const out = opt('--out');
  if (!Number.isFinite(maxUsd) || maxUsd <= 0 || !out) usage();
  let cases = await loadCases(opt('--run'));
  if (args.includes('--sample')) cases = cases.slice(0, 1); // one case on every model: checks the keys and both providers before the full run
  const plan = await planComparison(cases, candidates);
  if (plan.maxUsd > maxUsd) { console.error(`Refusé : maximum prévu ${usd(plan.maxUsd)} > plafond autorisé ${usd(maxUsd)}. Aucun appel envoyé.`); process.exit(1); }
  const needs = new Set(candidates.map((s) => s.split(':')[0]));
  const missing = [...needs].filter((p) => !String(process.env[p === 'anthropic' ? 'GROWTH_AI_API_KEY' : `GROWTH_AI_${p.toUpperCase()}_API_KEY`] ?? '').trim());
  if (missing.length) { console.error(`Refusé : clé absente pour ${missing.join(', ')} (noms des variables seulement). Aucun appel envoyé.`); process.exit(1); }
  const provider = providerFromEnv({ ...process.env, GROWTH_AI_PROVIDER: 'anthropic', GROWTH_AI_MODEL: 'claude-sonnet-5-5' });
  const prices = Object.fromEntries(candidates.map((s) => [s.split(':')[1], LIST_PRICES_USD[s.split(':')[1]]]));
  const budget = createAgentBudget({ config: { ceilingEur: maxUsd, inEurPerMTok: null, outEurPerMTok: null, prices: Object.fromEntries(Object.entries(prices).map(([m, [i, o]]) => [m, { in: i, out: o }])), missing: [] }, store: createMemoryBudgetStore() });
  await mkdir(out, { recursive: true });
  const results = [];
  for (const c of cases) {
    for (const spec of candidates) {
      const r = await runCase(c, { provider, spec, budget, scope: 'compare' });
      results.push(r);
      const st = budget.status('compare');
      console.log(`${c.id} ${spec} -> ${r.ok ? 'réponse' : r.error.code} · dépensé ${usd(st.spentEur)} / ${usd(maxUsd)}`);
      await writeFile(join(out, 'results-private.json'), JSON.stringify(results, null, 2)); // written after every call: nothing is lost on a stop
    }
  }
  const labels = blindLabels(cases.map((c) => c.id), candidates, randomBytes(16).toString('hex'));
  await writeFile(join(out, 'key.json'), JSON.stringify(labels, null, 2));
  await writeFile(join(out, 'blind-answers.json'), JSON.stringify(blindAnswers(results, labels), null, 2));
  await writeFile(join(out, 'grading-sheet.csv'), gradingSheet(results, labels));
  const by = costAndChecksByModel(results);
  await writeFile(join(out, 'summary.md'), ['# Comparaison des modèles — à lire APRÈS la notation à l’aveugle', '', '| Modèle | Appels | Refus | Coût réel | Coût par mission | Latence médiane | Format OK | Chiffres OK |', '|---|---|---|---|---|---|---|---|',
    ...Object.entries(by).map(([s, m]) => `| ${s} | ${m.calls} | ${m.refused} | ${m.costEur} | ${m.costPerMissionEur} | ${m.latencyMedianMs} ms | ${m.formatOk} | ${m.figuresOk} |`), '', `Dépense totale relevée : ${usd(budget.status('compare').spentEur)} (plafond ${usd(maxUsd)})`].join('\n') + '\n');
  console.log(`Terminé. Fichiers dans ${out}. Notez d’abord blind-answers.json avec grading-sheet.csv, puis ouvrez key.json et summary.md.`);
} else usage();
