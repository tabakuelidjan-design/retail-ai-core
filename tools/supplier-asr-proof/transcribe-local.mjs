#!/usr/bin/env node
// Runs the LOCAL whisper.cpp engine (models outside the repo, nothing leaves the machine) on a WAV and measures wall time, real-time factor, peak RAM and CPU time.
// node tools/supplier-asr-proof/transcribe-local.mjs --audio <wav> --lang en|zh|auto [--out <dir>] [--threads 4]
// Output <dir>/<name>.<lang>.whisper.json = { engine, model, tokens[{text,startSec,endSec,confidence}], metrics }. The tokens are the ENGINE's words, untouched.
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { parseWav } from '../asr-bench/audio.mjs';

const M = join(homedir(), '.nordla', 'asr-models');
export const CLI = join(M, 'whisper-bin', 'x64', 'Release', 'whisper-cli.exe');
export const MODEL = join(M, 'whisper-model', 'ggml-base-q5_1.bin');
const arg = (n, d) => { const i = process.argv.indexOf(`--${n}`); return i < 0 ? d : process.argv[i + 1]; };

/** Whisper's JSON "transcription" entries -> segments {text,startSec,endSec,words?}. Offsets are in ms. */
export function segmentsFromWhisperJson(j) {
  return (j.transcription ?? []).map((s) => ({ text: String(s.text).trim(), startSec: s.offsets.from / 1000, endSec: s.offsets.to / 1000 })).filter((s) => s.text);
}

if (import.meta.url === `file:///${process.argv[1].replace(/\\/g, '/')}` || process.argv[1]?.endsWith('transcribe-local.mjs')) {
  const audio = resolve(arg('audio')); const lang = arg('lang', 'auto'); const threads = arg('threads', '4'); const prompt = arg('prompt', ''); const out = resolve(arg('out', 'data/local/supplier-asr-proof/transcripts'));
  if (!existsSync(CLI) || !existsSync(MODEL)) { console.error('Moteur local absent (whisper.cpp / ggml-base-q5_1.bin sous %USERPROFILE%\\.nordla\\asr-models).'); process.exit(4); }
  mkdirSync(out, { recursive: true }); const stem = `${basename(audio, '.wav')}.${lang}${prompt ? '.prompt' : ''}`; const prefix = join(out, stem);
  const w = parseWav(readFileSync(audio)); const audioSec = w.frames / w.sampleRate;
  // peak working set and CPU seconds are sampled from a PowerShell wrapper (the process handle is polled until exit)
  const ps = `$p = Start-Process -FilePath '${CLI}' -ArgumentList @('-m','${MODEL}','-f','${audio}','-l','${lang}','-t','${threads}','-oj','-of','${prefix}','-np'${prompt ? ",'--prompt','" + prompt.replace(/'/g, "''") + "'" : ''}) -PassThru -NoNewWindow -RedirectStandardError '${prefix}.stderr.txt' -RedirectStandardOutput '${prefix}.stdout.txt'; $peak = 0; $sw = [Diagnostics.Stopwatch]::StartNew(); while (-not $p.HasExited) { try { $p.Refresh(); if ($p.PeakWorkingSet64 -gt $peak) { $peak = $p.PeakWorkingSet64 } } catch {}; Start-Sleep -Milliseconds 30 }; $sw.Stop(); $cpu = 0; try { $cpu = $p.TotalProcessorTime.TotalSeconds } catch {}; "{0}|{1}|{2}|{3}" -f $sw.Elapsed.TotalSeconds, $peak, $cpu, $p.ExitCode`;
  const r = spawnSync('powershell', ['-NoProfile', '-Command', ps], { encoding: 'utf8' });
  const [wall, peak, cpu, code] = r.stdout.trim().split('|').map(Number);
  if (code !== 0) { console.error(`whisper-cli a échoué (code ${code}).`); process.exit(1); }
  const j = JSON.parse(readFileSync(`${prefix}.json`, 'utf8'));
  const segs = segmentsFromWhisperJson(j);
  const metrics = { audioSec: +audioSec.toFixed(2), wallSec: +wall.toFixed(2), realTimeFactor: +(wall / audioSec).toFixed(3), peakRamMB: Math.round(peak / 1048576), cpuSec: +cpu.toFixed(2), threads: Number(threads), cpuLoadAvgCores: +(cpu / wall).toFixed(2) };
  const result = { engine: 'whisper.cpp b5454 (CPU)', model: 'ggml-base-q5_1', language: lang, simulated: false, synthetic_input: /SYNTHETIC/.test(audio), segments: segs, rawText: segs.map((s) => s.text).join(' '), metrics };
  writeFileSync(`${prefix}.whisper.json`, JSON.stringify(result, null, 1));
  console.log(JSON.stringify({ file: stem, metrics, text: result.rawText }, null, 1));
}
