// READINESS of the first Soniox trial, proven WITHOUT any external call: the key cannot leave through the browser files, the logs, the output, the repository or a wrong address; the dry-run sends
// nothing; every guard stops before any network; the operator's stop deletes what was sent. A stubbed fetch stands in for Soniox (and for "any network", to prove nothing else is called).
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, readdirSync, rmSync, existsSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { spawnSync, execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { createSonioxTranscriber, assertAllowedBase, ALLOWED_HOSTS } from '../src/sourcing/adapters/soniox.js';
import { writeWav16 } from '../tools/asr-bench/audio.mjs';
import { startSourcingServer } from '../src/sourcing/server/index.js';

const KEY = 'SECRET-TRIAL-KEY-0123456789-abcdefXYZ';
const root = mkdtempSync(join(tmpdir(), 'sx-ready-'));
const home = join(root, 'home'); mkdirSync(join(home, '.nordla'), { recursive: true });
const wavPath = (name, sec) => { const p = join(root, name); writeFileSync(p, writeWav16([new Float32Array(16000 * sec)], 16000)); return p; };
// a preload that REPLACES fetch: mode "throw" (any network call fails and is logged) or "soniox" (answers like the API and logs every request without the Authorization value)
const stub = join(root, 'fetch-stub.mjs');
writeFileSync(stub, `import { appendFileSync } from 'node:fs';
const log = (o) => appendFileSync(process.env.STUB_LOG, JSON.stringify(o) + '\\n');
const res = (s, b) => new Response(b === undefined ? null : JSON.stringify(b), { status: s, headers: { 'content-type': 'application/json' } });
let polls = 0;
globalThis.fetch = async (url, o = {}) => {
  const u = String(url); const auth = o.headers?.Authorization ?? o.headers?.authorization ?? null;
  log({ url: u, method: o.method ?? 'GET', hasAuth: Boolean(auth), authIsBearerOfKey: auth === 'Bearer ' + process.env.STUB_KEY, bodyHasKey: typeof o.body === 'string' && o.body.includes(process.env.STUB_KEY) });
  if (process.env.STUB_MODE === 'throw') throw new Error('network call attempted: ' + u);
  const p = u.replace('https://api.soniox.com', ''); const m = o.method ?? 'GET';
  if (p === '/v1/files' && m === 'POST') return res(201, { id: 'f1' });
  if (p === '/v1/transcriptions' && m === 'POST') return res(201, { id: 't1' });
  if (p === '/v1/transcriptions/t1/transcript') return res(200, { tokens: [{ text: 'MOQ 500 pieces, price 3.2 dollars.', start_ms: 1000, end_ms: 4000, confidence: 0.9 }, { text: ' 起订量500个。', start_ms: 5000, end_ms: 7000, confidence: 0.9 }] });
  if (p === '/v1/transcriptions/t1' && m === 'GET') { polls += 1; return res(200, { status: process.env.STUB_STALL ? 'processing' : (polls > 1 ? 'completed' : 'processing') }); }
  if (m === 'DELETE') return res(204);
  return res(404, {});
};
`);
const runCli = (args, { mode = 'throw', extraEnv = {}, withKey = true, baseLine = '' } = {}) => {
  const envFile = join(home, '.nordla', 'supplier-asr.env'); if (withKey) writeFileSync(envFile, `SONIOX_API_KEY=${KEY}\n${baseLine}`); else rmSync(envFile, { force: true });
  const log = join(root, `stub-${Math.random().toString(36).slice(2)}.log`);
  const r = spawnSync(process.execPath, ['--import', pathToFileURL(stub).href, 'tools/supplier-asr-proof/run.mjs', ...args], { encoding: 'utf8', env: { ...process.env, USERPROFILE: home, HOME: home, STUB_LOG: log, STUB_MODE: mode, STUB_KEY: KEY, ...extraEnv }, timeout: 60_000 });
  const calls = existsSync(log) ? readFileSync(log, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)) : [];
  return { ...r, calls, all: `${r.stdout}\n${r.stderr}` };
};
const SYN = (sec = 10, name = 'SYNTHETIC-trial.wav') => wavPath(name, sec);

test('allow-list: the key and the audio can only go to Soniox API hosts over HTTPS; anything else is refused BEFORE any request', async () => {
  for (const ok of ['https://api.soniox.com', 'https://api.soniox.com/', 'https://api.eu.soniox.com']) assert.ok(assertAllowedBase(ok).startsWith('https://api.'));
  for (const bad of ['http://api.soniox.com', 'https://evil.example', 'https://api.soniox.com.evil.example', 'https://api.soniox.com:8443', 'https://user:pw@api.soniox.com', 'https://api.soniox.com/v1', 'not a url', 'https://soniox.com']) assert.throws(() => assertAllowedBase(bad), (e) => e.code === 'PROVIDER_BASE_NOT_ALLOWED', bad);
  let called = 0; assert.throws(() => createSonioxTranscriber({ apiKey: KEY, apiBase: 'https://evil.example', fetchImpl: async () => { called += 1; } }), (e) => e.code === 'PROVIDER_BASE_NOT_ALLOWED' && !String(e.message).includes(KEY));
  assert.equal(called, 0); assert.deepEqual([...ALLOWED_HOSTS].sort(), ['api.eu.soniox.com', 'api.in.soniox.com', 'api.jp.soniox.com', 'api.soniox.com']);
});

test('the key travels only in the Authorization header of requests to the Soniox host: never in a URL, a body or an error', async () => {
  const seen = []; const res = (s, b) => ({ ok: s < 400, status: s, json: async () => b });
  const fetchImpl = async (url, o = {}) => { seen.push({ url: String(url), method: o.method ?? 'GET', auth: o.headers?.Authorization, body: typeof o.body === 'string' ? o.body : '[binary]' }); if (String(url).endsWith('/v1/files')) return res(201, { id: 'f' }); if (String(url).endsWith('/v1/transcriptions') && o.method === 'POST') return res(201, { id: 't' }); if (String(url).endsWith('/transcript')) return res(200, { tokens: [] }); if ((o.method ?? 'GET') === 'GET') return res(200, { status: 'completed' }); return res(204); };
  await createSonioxTranscriber({ apiKey: KEY, fetchImpl, pollMs: 1 }).transcribe({ bytes: Buffer.from('x'), filename: 'SYNTHETIC-trial.wav', languageHints: ['zh', 'en'], terms: ['RB-980HB'] });
  assert.ok(seen.length >= 6 && seen.every((s) => s.url.startsWith('https://api.soniox.com/')));
  for (const s of seen) { assert.ok(!s.url.includes(KEY) && !s.body.includes(KEY)); assert.equal(s.auth, `Bearer ${KEY}`); }
  const failing = async () => { throw new Error(`socket error while sending Authorization: Bearer ${KEY}`); };
  await assert.rejects(() => createSonioxTranscriber({ apiKey: KEY, fetchImpl: failing }).transcribe({ bytes: Buffer.from('x') }), (e) => !String(e.message).includes(KEY) && !String(e.stack).includes(KEY));
});

test('operator stop: the run ends with ABORTED and the file and transcription are DELETED at Soniox', async () => {
  const calls = []; const res = (s, b) => ({ ok: s < 400, status: s, json: async () => b });
  const fetchImpl = async (url, o = {}) => { calls.push(`${o.method ?? 'GET'} ${String(url).replace('https://api.soniox.com', '')}`); const u = String(url); if (u.endsWith('/v1/files')) return res(201, { id: 'f9' }); if (u.endsWith('/v1/transcriptions') && o.method === 'POST') return res(201, { id: 't9' }); if (o.method === 'DELETE') return res(204); return res(200, { status: 'processing' }); };
  let n = 0; await assert.rejects(() => createSonioxTranscriber({ apiKey: KEY, fetchImpl, pollMs: 1 }).transcribe({ bytes: Buffer.from('x'), shouldStop: () => ++n > 2 }), (e) => e.code === 'ABORTED');
  assert.ok(calls.includes('DELETE /v1/transcriptions/t9') && calls.includes('DELETE /v1/files/f9'), calls.join(' | '));
});

test('--check-key and --dry-run: no network at all (any fetch would fail and be logged), the key value is never printed', () => {
  const a = runCli(['--check-key']); assert.equal(a.status, 0); assert.equal(a.calls.length, 0); assert.ok(!a.all.includes(KEY)); const j = JSON.parse(a.stdout); assert.equal(j.present, true); assert.equal(j.length, KEY.length); assert.equal(j.wellFormed, true);
  const d = runCli(['--provider', 'soniox', '--audio', SYN(), '--dry-run', '--terms', 'RB-980HB,ZF-024']); assert.equal(d.status, 0, d.stderr); assert.equal(d.calls.length, 0, 'the dry-run made no request'); assert.ok(!d.all.includes(KEY));
  const p = JSON.parse(d.stdout); assert.equal(p.destination, 'https://api.soniox.com'); assert.equal(p.file.synthetic, true); assert.match(p.file.sha256, /^[0-9a-f]{64}$/); assert.equal(p.transcriptionRequest.model, 'stt-async-v5'); assert.deepEqual(p.transcriptionRequest.context.terms, ['RB-980HB', 'ZF-024']); assert.ok(p.estimatedCostUsd < 0.05); assert.equal(p.keepRemote.startsWith('NO'), true);
  assert.equal(runCli(['--check-key'], { withKey: false }).status, 4);
});

test('every guard stops BEFORE any network: no approval, no key, too long, not synthetic, cost cap, a hostile base address', () => {
  const syn = SYN(10);
  const cases = [[['--provider', 'soniox', '--audio', syn], { withKey: true }, 3], [['--provider', 'soniox', '--audio', syn, '--approve-send', 'soniox'], { withKey: false }, 4], [['--provider', 'soniox', '--audio', SYN(200, 'SYNTHETIC-long.wav'), '--approve-send', 'soniox'], {}, 5],
    [['--provider', 'soniox', '--audio', wavPath('somebody.wav', 5), '--approve-send', 'soniox'], {}, 6], [['--provider', 'soniox', '--audio', syn, '--approve-send', 'soniox', '--max-cost-usd', '0.0001'], {}, 7],
    [['--provider', 'soniox', '--audio', syn, '--approve-send', 'soniox'], { baseLine: 'SONIOX_API_BASE=https://evil.example\n' }, 2]];
  writeFileSync(join(root, 'x.mp3'), Buffer.from('ID3 not a wav'));
  for (const [args, opt, code] of cases) { const r = runCli(args, opt); assert.equal(r.status, code, `${args.slice(2).join(' ')} -> ${r.status}: ${r.stderr.slice(0, 200)}`); assert.equal(r.calls.length, 0, 'no request was attempted'); assert.ok(!r.all.includes(KEY)); }
  const nonWav = writeFileSync(join(root, 'SYNTHETIC-x.mp3'), Buffer.from('ID3 not a wav')); void nonWav;
  const r7 = runCli(['--provider', 'soniox', '--audio', join(root, 'SYNTHETIC-x.mp3'), '--approve-send', 'soniox']); assert.equal(r7.status, 7); assert.equal(r7.calls.length, 0);
});

test('the real command, against a stub that answers like Soniox: one file, one job, results written locally, remote objects deleted, only api.soniox.com contacted, key never in output', () => {
  const out = join(root, 'out-real');
  const r = runCli(['--provider', 'soniox', '--audio', SYN(12), '--approve-send', 'soniox', '--terms', 'RB-980HB', '--out', out], { mode: 'soniox' });
  assert.equal(r.status, 0, r.stderr); assert.ok(!r.all.includes(KEY));
  assert.ok(r.calls.every((c) => c.url.startsWith('https://api.soniox.com/')), 'only the Soniox host'); assert.ok(r.calls.every((c) => c.hasAuth && c.authIsBearerOfKey && !c.bodyHasKey));
  const seq = r.calls.map((c) => `${c.method} ${c.url.replace('https://api.soniox.com', '')}`); assert.equal(seq[0], 'POST /v1/files'); assert.equal(seq[1], 'POST /v1/transcriptions'); assert.deepEqual(seq.slice(-2).sort(), ['DELETE /v1/files/f1', 'DELETE /v1/transcriptions/t1']);
  const files = readdirSync(out); assert.ok(files.some((f) => f.endsWith('.md')) && files.some((f) => f.endsWith('.tokens.json'))); for (const f of files) assert.ok(!readFileSync(join(out, f), 'utf8').includes(KEY));
  const md = readFileSync(join(out, files.find((f) => f.endsWith('.md'))), 'utf8'); assert.match(md, /Transcription brute renvoyée/); assert.match(md, /À CONFIRMER/); assert.match(md, /起订量/);
});

test('the browser never sees the key: no served UI/core file mentions the key variable, the provider address or an Authorization header; a running server (key set) leaks it in no route, no log', async () => {
  const served = (dir) => { const out = []; const walk = (d) => { for (const e of readdirSync(d, { withFileTypes: true })) { const p = join(d, e.name); if (e.isDirectory()) walk(p); else if (/\.(js|html|css|json|webmanifest)$/.test(e.name)) out.push(p); } }; walk(dir); return out; };
  for (const f of [...served('src/sourcing/ui'), ...served('src/sourcing/core')]) { const s = readFileSync(f, 'utf8'); assert.ok(!/SONIOX_API|api\.(eu\.)?soniox\.com|supplier-asr\.env/i.test(s), `${f} must not reference the key, the provider host or the key file`); }
  const logs = []; const dir = mkdtempSync(join(tmpdir(), 'sx-srv-')); const port = await new Promise((r) => { const s = http.createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => r(p)); }); });
  const TOKEN = 'readiness-token-0123456789-abcdefghij'; const fetchImpl = async (u) => { if (String(u).startsWith('https://api.soniox.com')) return new Response('{}', { status: 401, headers: { 'content-type': 'application/json' } }); throw new Error('no network'); };
  const srv = await startSourcingServer({ env: { SOURCING_TOKEN: TOKEN, NORDLA_SUPPLIER_AUDIO: '1', SONIOX_API_KEY: KEY }, log: (...a) => logs.push(a.join(' ')), port, dir, fetchImpl, ecb: async () => ({ date: '2026-10-20', rates: {} }) });
  const base = `http://127.0.0.1:${port}`; const bodies = []; const get = async (p, h = {}) => { const r = await fetch(base + p, { headers: { 'x-sourcing-token': TOKEN, ...h } }); bodies.push(await r.text()); return r; };
  await get('/shell-manifest.json'); const manifest = JSON.parse(bodies.at(-1)); for (const f of manifest.files) await get(f); await get('/api/audio/status'); await get('/api/cases'); await get('/api/health');
  await fetch(`${base}/api/cases/zz/audio/k`, { method: 'PUT', headers: { 'x-sourcing-token': TOKEN, 'content-type': 'audio/wav' }, body: writeWav16([new Float32Array(1600)], 16000) });
  assert.ok(bodies.length > 20); assert.ok(!bodies.some((b) => b.includes(KEY)), 'no response body holds the key'); assert.ok(!logs.join('\n').includes(KEY), 'no log line holds the key'); assert.match(logs.join('\n'), /Supplier audio: ENABLED/);
  await new Promise((r) => srv.server.close(r)); rmSync(dir, { recursive: true, force: true });
});

test('the repository cannot carry the key: the key file is outside it, ignored by git, and no tracked file holds a key-like value', () => {
  const ignore = readFileSync('.gitignore', 'utf8'); assert.match(ignore, /supplier-asr\.env/); assert.match(ignore, /^data\/local\/$/m);
  const tracked = execFileSync('git', ['ls-files', 'src', 'tools', 'test', 'docs', 'scripts', 'config', 'deploy', 'package.json', '.gitignore'],{ encoding: 'utf8' }).split('\n').filter(Boolean);
  assert.ok(!tracked.some((f) => /supplier-asr\.env$/.test(f) || /(^|\/)\.env$/.test(f)));
  const keyLike = /SONIOX_API_KEY\s*[=:]\s*['"]?([A-Za-z0-9_-]{20,})/g;
  for (const f of tracked.filter((x) => /\.(js|mjs|md|json|ps1|yml|yaml|txt|env)$/.test(x) && statSync(x).size < 600_000)) {
    const s = readFileSync(f, 'utf8'); for (const m of s.matchAll(keyLike)) assert.match(m[1], /^(test-key-not-real|SECRET|KEYVALUE|dummy|<)/i, `${f} holds a key-like value`);
  }
  assert.ok(relative(process.cwd(), join(process.env.USERPROFILE ?? '', '.nordla')).startsWith('..'), 'the key folder is outside the repository');
});
