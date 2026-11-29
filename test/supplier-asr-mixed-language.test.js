// English + Mandarin supplier conversations through the EXISTING case reducer (via tools/supplier-asr-proof/to-case.mjs): every fact PROPOSED with its source segment, nothing auto-confirmed,
// references/amounts/currencies preserved, and the language of a turn never decides whether spoken English numbers are read.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { newCase, dispatch } from '../src/sourcing/core/case.js';
import { ingestTranscript } from '../tools/supplier-asr-proof/to-case.mjs';
import { writeWav16 } from '../tools/asr-bench/audio.mjs';

const start = () => dispatch(newCase({ id: 'c', name: 'c' }), { type: 'CONVERSATION_START', supplierRef: null, lang: 'auto' });
const S = (text, a, b) => ({ text, startSec: a, endSec: b });
const run = (segs) => ingestTranscript(start(), segs, { provider: 'soniox', version: 'stt-async-v5' });
const by = (s, key) => s.candidates.filter((c) => c.key === key);

test('English then Mandarin in ONE turn: the English spoken numbers are still read (order must not matter)', () => {
  const en = S('MOQ is five hundred pieces and the price is three point five dollars.', 0, 4); const zh = S('交期20天，定金30%。', 4.5, 7);
  for (const s of [run([en, zh]), run([{ ...zh, startSec: 0, endSec: 2.5 }, { ...en, startSec: 3, endSec: 7 }])]) {
    assert.equal(by(s, 'quote.moq')[0].value, '500'); assert.equal(by(s, 'quote.unitPrice')[0].value, '3.5'); assert.equal(by(s, 'quote.currency')[0].value, 'USD');
    assert.equal(by(s, 'quote.leadTime')[0].value.min, '20'); assert.equal(by(s, 'payment.depositPct')[0].value, '30');
  }
});

test('references, amounts and currencies of both languages are kept; each fact points at its own segment; all PROPOSED', () => {
  const s = run([S('Hello, this one is model RB-980HB.', 1, 4), S('价格是 3.2 美元，FOB 深圳。', 6, 9), S('如果人民币的话，每个 23 元，含税。', 18, 21), S('The other model is ZF-024.', 40, 42)]);
  assert.deepEqual(by(s, 'identifier.model').map((c) => c.value), ['RB-980HB', 'ZF-024']);
  assert.deepEqual(by(s, 'quote.currency').map((c) => c.value).sort(), ['CNY', 'USD']);
  assert.deepEqual(by(s, 'quote.unitPrice').map((c) => c.value).sort(), ['23', '3.2']);
  assert.equal(by(s, 'quote.port')[0].value, 'Shenzhen'); assert.equal(by(s, 'quote.port')[0].rawText, '深圳', 'the Chinese original stays in rawText');
  assert.ok(s.candidates.length >= 7);
  for (const c of s.candidates) { assert.equal(c.state, 'PROPOSED'); assert.ok(c.segmentIds?.length); assert.ok(c.flags.includes('MACHINE_DERIVED')); assert.notEqual(c.confidence, 'HIGH'); }
  const seg = s.conversations[0].items.flatMap((i) => i.segments).find((x) => x.id === by(s, 'quote.unitPrice').find((c) => c.value === '23').segmentIds[0]);
  assert.match(seg.text, /23 元/); assert.equal(seg.startTime, 18); assert.equal(seg.provider, 'soniox');
});

test('uncertain facts are never confirmed by ingestion (no CANDIDATE_CONFIRM, no confirmed ledger entry)', () => {
  const s = run([S('起订量500个，交期20天。', 0, 3), S('Actually MOQ is 1000 pieces.', 4, 6)]);
  assert.ok(s.candidates.every((c) => c.state === 'PROPOSED'));
  assert.equal(by(s, 'quote.moq').length, 2, 'both contradictory statements are kept');
});

function sandboxHome(withKey = true) {
  const home = mkdtempSync(join(tmpdir(), 'sap-g-')); if (withKey) { mkdirSync(join(home, '.nordla')); writeFileSync(join(home, '.nordla', 'supplier-asr.env'), 'SONIOX_API_KEY=KEYVALUE-NOT-PRINTED\n'); }
  return { home, env: { ...process.env, USERPROFILE: home, HOME: home } };
}
const cli = (env, ...a) => spawnSync(process.execPath, ['tools/supplier-asr-proof/run.mjs', '--provider', 'soniox', '--approve-send', 'soniox', ...a], { env, encoding: 'utf8' });

test('CLI guards before any send: too long -> exit 5, not labelled SYNTHETIC without consent -> exit 6; the key is never printed', () => {
  const { home, env } = sandboxHome(); const wav = (n) => { const p = join(home, n); writeFileSync(p, writeWav16([new Float32Array(16000 * 10)], 16000)); return p; };
  let r = cli(env, '--audio', wav('SYNTHETIC-x.wav'), '--max-audio-sec', '5'); assert.equal(r.status, 5); assert.match(r.stderr, /trop long/);
  r = cli(env, '--audio', wav('someone.wav')); assert.equal(r.status, 6); assert.match(r.stderr, /consent-recorded/);
  assert.ok(!(r.stdout + r.stderr).includes('KEYVALUE-NOT-PRINTED')); rmSync(home, { recursive: true, force: true });
});
