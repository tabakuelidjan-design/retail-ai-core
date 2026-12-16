#!/usr/bin/env node
// The ONE start command of every Nordla service deployed from this repository (railway.json and railpack.json both run it).
// Which service a deployment runs is an explicit, required variable - NORDLA_SERVICE - never implied by a config file:
//   core      -> the Shopify sync scheduler           (src/sync/scheduler.js)
//   finance   -> the Finance dashboard server          (src/finance/server/index.js)
//   analytics -> the Analytics Premium server          (src/analytics-premium/server/serve.js)
//   growth    -> Growth (Développement des ventes), hosted: Core identity sign-in, GROWTH_HOSTED=1 (src/growth/server/hosted-main.js)
//   sourcing  -> China Sourcing (hosted: Core identity sign-in, SOURCING_HOSTED=1; Node 24 required) (src/sourcing/server/index.js)
//   core-once -> ONE Core sync cycle, then stop        (src/sync/index.js all) - for controlled staging runs: it always ends with exit
//                code 0 (the cycle's own result is logged and recorded in sync_runs), so a restart-on-failure policy never repeats it
// Missing or unknown -> the process refuses to start (exit 1) and nothing runs: a service can never start another service's program
// by accident (e.g. an Analytics service running the Core sync because a shared config file said so).

import { spawn } from 'node:child_process';
import { constants as osConstants } from 'node:os';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const SERVICE_ENTRIES = Object.freeze({
  core: 'src/sync/scheduler.js',
  finance: 'src/finance/server/index.js',
  analytics: 'src/analytics-premium/server/serve.js',
  'core-once': 'src/sync/index.js',
  sourcing: 'src/sourcing/server/index.js',
  growth: 'src/growth/server/hosted-main.js',
});
/** Fixed arguments of a service's program (never taken from the environment or the command line). */
export const SERVICE_ARGS = Object.freeze({ 'core-once': Object.freeze(['all']) });
/** Services that run once and stop: their exit code is always 0 so the platform never re-runs them. */
export const RUN_ONCE_SERVICES = Object.freeze(['core-once']);
export const exitCodeFor = (name, childCode) => (RUN_ONCE_SERVICES.includes(name) ? 0 : childCode);
export const SERVICE_ENV = 'NORDLA_SERVICE';

export class ServiceStartError extends Error {}

/** The entry file for this deployment's NORDLA_SERVICE; throws ServiceStartError when it is missing or unknown. */
export function resolveServiceEntry(env = process.env) {
  const name = String(env[SERVICE_ENV] ?? '').trim().toLowerCase();
  if (!name) throw new ServiceStartError(`${SERVICE_ENV} is not set: this deployment does not say which Nordla service it is (${Object.keys(SERVICE_ENTRIES).join(', ')}). Nothing was started.`);
  const entry = SERVICE_ENTRIES[name];
  if (!entry) throw new ServiceStartError(`${SERVICE_ENV}="${name}" is not a Nordla service (${Object.keys(SERVICE_ENTRIES).join(', ')}). Nothing was started.`);
  return { name, entry, args: [...(SERVICE_ARGS[name] ?? [])] };
}

// --- How a stop is told apart from a failure (the dispatcher's exit code is what the host reads) --------------------------------------
// A host replaces a container by sending SIGTERM and waiting. Before this, ANY child killed by a signal became exit 1, so every normal
// replacement looked like a crash ("Deployment crashed" e-mails with no error anywhere in the logs). Now each ending is classified:
//   exit code 0                                   -> success (0)
//   exit code N > 0                               -> the REAL code N is kept (startup failure, application crash, failed shutdown)
//   killed by the signal WE forwarded on request  -> host-requested stop honoured: success (0)
//   killed by any other signal (SIGKILL = OOM kill or forced stop, SIGSEGV, SIGABRT, SIGTERM nobody asked for) -> failure 128+signal
//   no stop requested but child gone by a signal   -> failure (it was not asked to stop)
// A failure is never turned into 0: only "a stop was requested AND the child ended by that very signal (or with code 0)" is a success.
// A child that ignores the stop request is killed (SIGKILL) after STOP_GRACE_MS and the dispatcher then reports failure (137).
export const STOP_SIGNALS = Object.freeze(['SIGTERM', 'SIGINT', 'SIGHUP']);
export const STOP_GRACE_MS = 8_000;

/** Exit code and kind for the child's ending. `stopSignal` = the signal the host asked us to forward (null when none was requested). */
export function classifyChildExit({ code, signal, stopSignal = null }) {
  if (typeof code === 'number') return code === 0 ? { exitCode: 0, kind: stopSignal ? 'stopped-clean' : 'exited-clean' } : { exitCode: code, kind: stopSignal ? 'failed-while-stopping' : 'failed' };
  if (signal && stopSignal && signal === stopSignal) return { exitCode: 0, kind: 'stopped-on-request' };
  const n = signal ? osConstants.signals[signal] : undefined;
  return { exitCode: Number.isInteger(n) && n > 0 ? 128 + n : 1, kind: signal === 'SIGKILL' ? (stopSignal ? 'killed-after-stop-timeout-or-oom' : 'killed-oom-or-forced') : 'killed-by-signal' };
}

/**
 * Runs the service program as a child with the same environment and stdio; stop signals are forwarded once, the exit is classified.
 * `proc`, `spawnFn`, `graceMs` and `log` are injectable only so the tests can drive it; the production call uses the defaults.
 */
export function runDispatcher(target, { proc = process, spawnFn = spawn, graceMs = STOP_GRACE_MS, log = console, cwd = fileURLToPath(new URL('../', import.meta.url)) } = {}) {
  const child = spawnFn(proc.execPath, [target.entry, ...target.args], { cwd, env: proc.env, stdio: 'inherit' });
  let stopSignal = null; let timer = null;
  for (const sig of STOP_SIGNALS) proc.on(sig, () => {
    if (stopSignal) return; // the stop request is forwarded once; the grace timer below covers a child that does not obey
    stopSignal = sig; child.kill(sig);
    timer = setTimeout(() => { log.error(`Nordla service ${target.name}: no exit ${graceMs} ms after ${sig}; killing it (SIGKILL), this counts as a failure`); child.kill('SIGKILL'); }, graceMs);
    timer.unref?.();
  });
  child.on('exit', (code, signal) => {
    clearTimeout(timer);
    const { exitCode, kind } = classifyChildExit({ code, signal, stopSignal });
    const what = `program ${code != null ? `exit code ${code}` : `signal ${signal}`}${stopSignal ? `, stop requested by ${stopSignal}` : ', no stop requested'}`;
    if (RUN_ONCE_SERVICES.includes(target.name)) log.log(`Nordla service ${target.name}: finished (program exit code ${exitCode}; this run-once service exits 0 and is not restarted)`);
    else if (exitCode === 0 && stopSignal) log.log(`Nordla service ${target.name}: stopped on request (${what}) - normal stop, exit 0`);
    else if (exitCode !== 0) log.error(`Nordla service ${target.name}: FAILED (${what}; ${kind}) - exit ${exitCode}`);
    proc.exit(exitCodeFor(target.name, exitCode));
  });
  child.on('error', (e) => { log.error(`service start failed: ${e.message}`); proc.exit(1); });
  return child;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  let target;
  try { target = resolveServiceEntry(); } catch (e) { console.error(`service start refused: ${e.message}`); process.exit(1); }
  console.log(`Nordla service: ${target.name} (${[target.entry, ...target.args].join(' ')})`);
  runDispatcher(target);
}
