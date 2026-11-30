#!/usr/bin/env node
// NORDLA NOW - Chantier 2: grades the activation answers of the Growth agents (D36: one call per agent). OFFLINE: no provider is called.
//
// Usage: node scripts/growth-agent-activation-check.mjs <answers.json> [--out report.md]
//   answers.json = an array (or an object keyed by agent) of the JSON bodies returned by POST /api/growth/agents/run
// Exit codes: 0 = every answer passed; 1 = at least one check failed or an agent is missing; 2 = usage error.
import { readFile, writeFile } from 'node:fs/promises';
import { checkActivationSet, ACTIVATION_CHECKS } from '../src/growth/agents/activation-check.js';

const args = process.argv.slice(2);
const file = args.find((a) => !a.startsWith('--'));
const outIdx = args.indexOf('--out'); const out = outIdx >= 0 ? args[outIdx + 1] : null;
if (!file || args.includes('--help')) { console.log('Usage: node scripts/growth-agent-activation-check.mjs <answers.json> [--out report.md]'); process.exit(file ? 0 : 2); }
let answers;
try { answers = JSON.parse(await readFile(file, 'utf8')); } catch { console.error('answers file missing or not JSON'); process.exit(2); }

const r = checkActivationSet(answers);
const LABEL = { structured_output: 'Format JSON', french: 'Français', figures: 'Chiffres', unavailable_sources: 'Sources indisponibles', limits: 'Limites', cost: 'Coût' };
const lines = ['# Contrôle des appels d’activation des agents', '', 'Vérifie le fonctionnement et une qualité minimale. **Ne valide ni un retour sur investissement ni une comparaison de modèles.**', '',
  `| Agent | Modèle | ${ACTIVATION_CHECKS.map((k) => LABEL[k]).join(' | ')} | Résultat |`, `|---|---|${ACTIVATION_CHECKS.map(() => '---').join('|')}|---|`,
  ...r.graded.map((g) => `| ${g.agent ?? '?'} | ${g.model ?? '?'} | ${ACTIVATION_CHECKS.map((k) => `${g.checks[k].ok ? 'OK' : 'ÉCHEC'} — ${g.checks[k].note}`).join(' | ')} | ${g.passed ? 'RÉUSSI' : 'À REVOIR'} |`),
  '', `Agents sans réponse : ${r.missingAgents.length ? r.missingAgents.join(', ') : 'aucun'}`, `Coût total relevé : ${r.totalCostEur} €`, '', `**Verdict : ${r.allPassed && !r.missingAgents.length ? 'les 8 agents fonctionnent' : 'à revoir'}**`];
console.log(lines.join('\n'));
if (out) await writeFile(out, lines.join('\n') + '\n');
process.exit(r.allPassed && !r.missingAgents.length ? 0 : 1);
