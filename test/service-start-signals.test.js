// How the dispatcher (src/service-start.js) ends: a stop REQUESTED by the host is a success, every real failure keeps a non-zero code.
// Part 1 (all platforms): the classification table and the dispatcher driven with a fake process/child.
// Part 2 (POSIX only - Windows emulates signals and cannot deliver them to handlers): the REAL dispatcher + real child + real SIGTERM/SIGINT.
import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { spawn } from 'node:child_process';
import { existsSync, readFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { classifyChildExit, runDispatcher, STOP_SIGNALS, exitCodeFor } from '../src/service-start.js';

const ROOT = new URL('../', import.meta.url);

test('classification: only a REQUESTED stop (or code 0) is success; every failure keeps a non-zero code', () => {
  const c = (code, signal, stopSignal) => classifyChildExit({ code, signal, stopSignal }).exitCode;
  assert.equal(c(0, null, null), 0); assert.equal(c(0, null, 'SIGTERM'), 0);
  assert.equal(c(null, 'SIGTERM', 'SIGTERM'), 0, 'host asked SIGTERM, child ended by SIGTERM');
  assert.equal(c(null, 'SIGINT', 'SIGINT'), 0);
  assert.equal(c(1, null, null), 1, 'application crash'); assert.equal(c(7, null, null), 7, 'real code kept');
  assert.equal(c(3, null, 'SIGTERM'), 3, 'failure while closing keeps its code');
  assert.equal(c(null, 'SIGTERM', null), 143, 'SIGTERM nobody asked for is a failure');
  assert.equal(c(null, 'SIGKILL', null), 137, 'out-of-memory / forced kill'); assert.equal(c(null, 'SIGKILL', 'SIGTERM'), 137, 'killed after the stop timeout');
  assert.equal(c(null, 'SIGSEGV', 'SIGTERM'), 139); assert.equal(c(null, 'SIGINT', 'SIGTERM'), 130, 'a different signal than the one requested is not a clean stop');
  assert.equal(classifyChildExit({ code: null, signal: null }).exitCode, 1, 'neither code nor signal: failure, never silently 0');
  assert.equal(exitCodeFor('core-once', 143), 0, 'run-once services still always exit 0'); assert.equal(exitCodeFor('growth', 143), 143);
});

const fakeEnv = () => {
  const proc = Object.assign(new EventEmitter(), { execPath: 'node', env: {}, exited: null, exit(code) { this.exited = code; } });
  const child = Object.assign(new EventEmitter(), { kills: [], kill(sig) { this.kills.push(sig); return true; } });
  const logs = { out: [], err: [] };
  return { proc, child, logs, log: { log: (m) => logs.out.push(m), error: (m) => logs.err.push(m) }, spawnFn: () => child };
};
const target = { name: 'growth', entry: 'x.js', args: [] };

test('dispatcher (fake child): SIGTERM and SIGINT are forwarded once, a child ended by that signal = exit 0, logged as a normal stop', () => {
  for (const sig of ['SIGTERM', 'SIGINT']) {
    const { proc, child, logs, log, spawnFn } = fakeEnv();
    runDispatcher(target, { proc, spawnFn, log, graceMs: 50 });
    proc.emit(sig); proc.emit(sig); proc.emit('SIGHUP'); // repeated requests are not re-forwarded
    assert.deepEqual(child.kills, [sig]);
    child.emit('exit', null, sig);
    assert.equal(proc.exited, 0); assert.match(logs.out.join('\n'), /stopped on request/); assert.deepEqual(logs.err, []);
  }
  assert.deepEqual([...STOP_SIGNALS], ['SIGTERM', 'SIGINT', 'SIGHUP']);
});

test('dispatcher (fake child): real failures are never masked', () => {
  const run = (emit, stop) => { const e = fakeEnv(); runDispatcher(target, { proc: e.proc, spawnFn: e.spawnFn, log: e.log, graceMs: 50 }); if (stop) e.proc.emit(stop); e.child.emit('exit', ...emit); return e; };
  assert.equal(run([1, null]).proc.exited, 1); assert.equal(run([7, null]).proc.exited, 7);
  assert.equal(run([3, null], 'SIGTERM').proc.exited, 3);
  const oom = run([null, 'SIGKILL']); assert.equal(oom.proc.exited, 137); assert.match(oom.logs.err.join('\n'), /FAILED.*SIGKILL.*no stop requested/);
  assert.equal(run([null, 'SIGTERM']).proc.exited, 143, 'unrequested SIGTERM');
  assert.equal(run([0, null]).proc.exited, 0);
});

test('dispatcher (fake child): a child that ignores the stop is SIGKILLed after the grace period and that is a failure (137)', async () => {
  const { proc, child, logs, log, spawnFn } = fakeEnv();
  runDispatcher(target, { proc, spawnFn, log, graceMs: 20 });
  proc.emit('SIGTERM'); await new Promise((r) => setTimeout(r, 60));
  assert.deepEqual(child.kills, ['SIGTERM', 'SIGKILL']); assert.match(logs.err.join('\n'), /no exit 20 ms after SIGTERM; killing it/);
  child.emit('exit', null, 'SIGKILL'); assert.equal(proc.exited, 137);
});

test('dispatcher (fake child): a child that exits in time cancels the kill timer; run-once services still end with 0', async () => {
  const a = fakeEnv(); runDispatcher(target, { proc: a.proc, spawnFn: a.spawnFn, log: a.log, graceMs: 30 });
  a.proc.emit('SIGTERM'); a.child.emit('exit', null, 'SIGTERM'); await new Promise((r) => setTimeout(r, 60));
  assert.deepEqual(a.child.kills, ['SIGTERM'], 'no late SIGKILL');
  const b = fakeEnv(); runDispatcher({ name: 'core-once', entry: 'x.js', args: ['all'] }, { proc: b.proc, spawnFn: b.spawnFn, log: b.log });
  b.child.emit('exit', 1, null); assert.equal(b.proc.exited, 0);
  const c = fakeEnv(); runDispatcher(target, { proc: c.proc, spawnFn: c.spawnFn, log: c.log });
  c.child.emit('error', new Error('ENOENT')); assert.equal(c.proc.exited, 1);
});

// ---------- Part 2: real processes and real signals (POSIX) ----------
const POSIX = process.platform !== 'win32' ? false : 'POSIX signals are emulated on Windows; these run on Linux (CI) or in Docker';
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };
const waitFor = async (fn, ms = 8000) => { const t = Date.now(); while (Date.now() - t < ms) { if (fn()) return true; await new Promise((r) => setTimeout(r, 25)); } return false; };

async function runReal(mode, { signal, graceMs = 8000, sendAfterReady = true } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'nordla-sig-'));
  const p = spawn(process.execPath, ['test/fixtures/dispatcher-harness.mjs'], { cwd: ROOT, env: { PATH: process.env.PATH, FIXTURE_DIR: dir, FIXTURE_MODE: mode, HARNESS_GRACE_MS: String(graceMs) }, stdio: ['ignore', 'pipe', 'pipe'] });
  let out = ''; p.stdout.on('data', (d) => { out += d; }); p.stderr.on('data', (d) => { out += d; });
  const done = new Promise((res) => p.on('exit', (code, sig) => res({ code, sig })));
  if (sendAfterReady && signal) { assert.ok(await waitFor(() => existsSync(join(dir, 'ready'))), 'child ready'); p.kill(signal); }
  const exit = await done;
  const childPid = existsSync(join(dir, 'child.pid')) ? Number(readFileSync(join(dir, 'child.pid'), 'utf8')) : null;
  const read = (f) => (existsSync(join(dir, f)) ? readFileSync(join(dir, f), 'utf8') : null);
  return { ...exit, out, childPid, closed: existsSync(join(dir, 'closed')), journal: read('journal.txt'), ignored: [read('ignored-SIGTERM'), read('ignored-SIGINT')], cleanup: () => rmSync(dir, { recursive: true, force: true }) };
}

for (const sig of ['SIGTERM', 'SIGINT']) {
  test(`real ${sig}: child closes its connection and flushes its write, re-raises the signal (procurement pattern) -> dispatcher exit 0, no orphan`, { skip: POSIX }, async () => {
    const r = await runReal('clean-then-resignal', { signal: sig });
    assert.equal(r.code, 0, r.out); assert.equal(r.closed, true, 'the server was closed before exit'); assert.match(r.journal, /write-2-flushed/);
    assert.match(r.out, /stopped on request/); assert.equal(alive(r.childPid), false, 'no orphan process'); r.cleanup();
  });
  test(`real ${sig}: child without any handler (Growth pattern) dies by the forwarded signal -> exit 0`, { skip: POSIX }, async () => {
    const r = await runReal('default', { signal: sig }); assert.equal(r.code, 0, r.out); assert.equal(alive(r.childPid), false); r.cleanup();
  });
}

test('real SIGTERM: child that closes cleanly and exits 0 -> exit 0; child failing while closing keeps its code 3', { skip: POSIX }, async () => {
  const ok = await runReal('clean-exit0', { signal: 'SIGTERM' }); assert.equal(ok.code, 0, ok.out); assert.equal(ok.closed, true); ok.cleanup();
  const bad = await runReal('fail-while-closing', { signal: 'SIGTERM' }); assert.equal(bad.code, 3, bad.out); assert.match(bad.out, /FAILED.*failed-while-stopping/); bad.cleanup();
});

test('real failures are detected: crash code 7, uncaught exception (1), self SIGKILL (137 = OOM-style kill), SIGSEGV (139)', { skip: POSIX }, async () => {
  for (const [mode, code] of [['crash-code7', 7], ['crash-throw', 1], ['self-sigkill', 137], ['self-sigsegv', 139]]) {
    const r = await runReal(mode, {}); assert.equal(r.code, code, `${mode}: ${r.out}`); assert.match(r.out, /FAILED/, mode); assert.equal(alive(r.childPid), false, `${mode}: no orphan`); r.cleanup();
  }
});

test('real forced stop: a child that ignores SIGTERM is SIGKILLed after the grace period, the dispatcher fails (137) and leaves no orphan', { skip: POSIX }, async () => {
  const r = await runReal('ignore', { signal: 'SIGTERM', graceMs: 300 });
  assert.equal(r.code, 137, r.out); assert.equal(r.ignored[0], '1', 'the child really ignored SIGTERM'); assert.match(r.out, /killing it \(SIGKILL\)/); assert.equal(alive(r.childPid), false); r.cleanup();
});
