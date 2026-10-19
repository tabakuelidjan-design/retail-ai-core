// Supplier ASR proof (tools/supplier-asr-proof): contract tests on a SIMULATED provider and a mocked fetch. No network, no key, no real engine.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { tokensToSegments, analyse, renderMarkdown, loadKeyFile } from '../tools/supplier-asr-proof/lib.mjs';
import fake from '../tools/supplier-asr-proof/providers/fake.mjs';
import soniox, { buildCreateBody, toTokens } from '../tools/supplier-asr-proof/providers/soniox-batch.mjs';

const FIXTURE = 'tools/supplier-asr-proof/fixtures/simulated-conversation.json';
const seg = (text, startSec, endSec = startSec + 3, conf) => ({ text, startSec, endSec, ...(conf ? { words: [{ text, confidence: conf }] } : {}) });
const find = (res, key) => res.facts.filter((f) => f.key === key);

test('fake provider -> segments -> facts by section, every fact A_CONFIRMER with its source segment and timestamps', async () => {
  const r = await fake.transcribe({ fixture: FIXTURE });
  assert.equal(r.simulated, true);
  const res = analyse(tokensToSegments(r.tokens));
  assert.ok(res.facts.length >= 10);
  for (const f of res.facts) {
    assert.equal(f.status, 'A_CONFIRMER');
    assert.ok(f.source.segments.length && Number.isFinite(f.source.startSec) && f.source.endSec >= f.source.startSec);
    assert.ok(f.flags.includes('MACHINE_DERIVED'));
    assert.notEqual(f.extractorConfidence, 'HIGH'); // a machine reading is never presented as certain
  }
  const sections = new Set(res.facts.map((f) => f.section));
  for (const s of ['MOQ', 'Délai', 'Incoterm / port', 'Paiement', 'Certification', 'Emballage', 'Modèle / référence', 'Prix']) assert.ok(sections.has(s), s);
  const md = renderMarkdown(res);
  assert.match(md, /À CONFIRMER/); assert.doesNotMatch(md, /CONFIRMÉ(?!\s*PAR)/);
});

test('decimal prices and hyphenated references survive the whole chain (the normaliser used to turn 3.5 dollars into 5 and RB-980HB into RB 980HB)', () => {
  const res = analyse([seg('The model is RB-980HB.', 0), seg('Actually the price is 3.5 dollars for the one thousand.', 5)]);
  assert.equal(find(res, 'identifier.model')[0].value, 'RB-980HB');
  assert.deepEqual(find(res, 'quote.unitPrice').map((f) => f.value), ['3.5']);
  assert.ok(!res.uncertainties.some((u) => u.type === 'SPOKEN_DECIMAL_UNREADABLE'));
  assert.ok(find(res, 'identifier.model')[0].flags.includes('IDENTIFIER_VERIFY_ON_LABEL'));
});

test('Chinese digits are filed; Chinese numerals in letters are NOT invented but flagged', () => {
  const res = analyse([seg('起订量500个，交期20天，定金30%。', 0), seg('如果一千个，单价三块五。', 8)]);
  assert.equal(find(res, 'quote.moq')[0].value, '500');
  assert.equal(find(res, 'quote.leadTime')[0].value.min, '20');
  assert.equal(find(res, 'payment.depositPct')[0].value, '30');
  assert.equal(res.facts.filter((f) => f.source.startSec === 8).length, 0, 'nothing is read from 一千 / 三块五');
  assert.ok(res.uncertainties.some((u) => u.type === 'NUMBER_NOT_FILED' && u.startSec === 8));
  assert.match(res.notices.join(' '), /ne sont PAS lus/);
});

test('contradictory statements are both kept and reported, never resolved', () => {
  const res = analyse([seg('MOQ is 500 pieces.', 0), seg('MOQ is 1000 pieces.', 20)]);
  assert.equal(find(res, 'quote.moq').length, 2);
  assert.ok(res.uncertainties.some((u) => u.type === 'DIVERGING_VALUES' && u.key.startsWith('quote.moq')));
});

test('low ASR confidence is surfaced on the fact and in the uncertainties', () => {
  const res = analyse([seg('MOQ is 500 pieces.', 0, 3, 0.4)]);
  assert.ok(find(res, 'quote.moq')[0].flags.includes('ASR_LOW_CONFIDENCE'));
  assert.ok(res.uncertainties.some((u) => u.type === 'ASR_LOW_CONFIDENCE'));
});

test('a price and its quantity said in two close sentences are read together (turn grouping)', () => {
  const res = analyse([seg('For 1000 pieces,', 0, 2), seg('the price is 3 dollars.', 2.5, 5)]);
  assert.ok(find(res, 'quote.tiers').length + find(res, 'quote.unitPrice').length >= 1);
});

test('key file: parsed from KEY=VALUE lines, absent file gives {}', () => {
  const d = mkdtempSync(join(tmpdir(), 'sap-')); const p = join(d, 'k.env');
  writeFileSync(p, '# c\nSONIOX_API_KEY="abc123"\nSONIOX_API_BASE=https://api.eu.soniox.com\n');
  assert.deepEqual(loadKeyFile(p), { SONIOX_API_KEY: 'abc123', SONIOX_API_BASE: 'https://api.eu.soniox.com' });
  assert.deepEqual(loadKeyFile(join(d, 'nope.env')), {}); rmSync(d, { recursive: true, force: true });
});

test('CLI: without a key file nothing is sent (exit 4); with a key but no --approve-send nothing is sent (exit 3); the key is never printed', () => {
  const home = mkdtempSync(join(tmpdir(), 'sap-home-')); const audio = join(home, 'a.wav'); writeFileSync(audio, 'RIFF');
  const env = { ...process.env, USERPROFILE: home, HOME: home };
  const run = () => spawnSync(process.execPath, ['tools/supplier-asr-proof/run.mjs', '--provider', 'soniox', '--audio', audio], { env, encoding: 'utf8' });
  let r = run(); assert.equal(r.status, 4); assert.match(r.stderr, /Clé absente/);
  mkdirSync(join(home, '.nordla')); writeFileSync(join(home, '.nordla', 'supplier-asr.env'), 'SONIOX_API_KEY=SECRET-VALUE-XYZ\n');
  r = run(); assert.equal(r.status, 3); assert.match(r.stderr, /Envoi non approuvé/);
  assert.ok(!r.stdout.includes('SECRET-VALUE-XYZ') && !r.stderr.includes('SECRET-VALUE-XYZ'));
  rmSync(home, { recursive: true, force: true });
});

test('CLI on the simulated fixture is labelled SIMULÉ and writes files', () => {
  const out = mkdtempSync(join(tmpdir(), 'sap-out-'));
  const r = spawnSync(process.execPath, ['tools/supplier-asr-proof/run.mjs', '--provider', 'fake', '--fixture', FIXTURE, '--out', out], { encoding: 'utf8' });
  assert.equal(r.status, 0); assert.match(r.stdout, /SIMULÉ/); rmSync(out, { recursive: true, force: true });
});

test('Soniox batch adapter: request shape, polling, token mapping, remote cleanup (mocked fetch; the real API is unverified)', async () => {
  const d = mkdtempSync(join(tmpdir(), 'sap-au-')); const audioPath = join(d, 'a.wav'); writeFileSync(audioPath, 'RIFFxxxx');
  const calls = []; let polls = 0;
  const fetchImpl = async (url, o = {}) => {
    calls.push([o.method ?? 'GET', url.replace('https://api.soniox.com', ''), o.headers?.Authorization]);
    const ok = (b) => ({ ok: true, status: 200, json: async () => b });
    if (url.endsWith('/v1/files') && o.method === 'POST') return ok({ id: 'f1' });
    if (url.endsWith('/v1/transcriptions') && o.method === 'POST') { assert.deepEqual(JSON.parse(o.body), buildCreateBody({ fileId: 'f1', languageHints: ['zh', 'en'], terms: ['RB-980HB'] })); return ok({ id: 't1' }); }
    if (url.endsWith('/v1/transcriptions/t1') && !o.method) return ok({ status: ++polls < 2 ? 'processing' : 'completed' });
    if (url.endsWith('/transcript')) return ok({ tokens: [{ text: '起订量', start_ms: 100, end_ms: 600, confidence: 0.9, language: 'zh' }, { text: '<end>' }] });
    return { ok: true, status: 204, json: async () => null };
  };
  const r = await soniox.transcribe({ audioPath, env: { SONIOX_API_KEY: 'k' }, languageHints: ['zh', 'en'], terms: ['RB-980HB'], pollMs: 1, fetchImpl });
  assert.deepEqual(r.tokens, [{ text: '起订量', startSec: 0.1, endSec: 0.6, confidence: 0.9, language: 'zh' }]);
  assert.ok(calls.every(([, , auth]) => auth === 'Bearer k'));
  assert.ok(calls.some(([m, u]) => m === 'DELETE' && u === '/v1/transcriptions/t1') && calls.some(([m, u]) => m === 'DELETE' && u === '/v1/files/f1'), 'remote audio and transcript are deleted');
  assert.equal(toTokens([{ text: 'a' }]).length, 1);
  await assert.rejects(() => soniox.transcribe({ audioPath, env: {}, fetchImpl }), /SONIOX_API_KEY/);
  rmSync(d, { recursive: true, force: true });
});

test('scoring helpers: WER/CER, identifier exactness, whisper JSON segments', async () => {
  const { wer, cer, identifierExact } = await import('../tools/supplier-asr-proof/evaluate.mjs');
  const { segmentsFromWhisperJson } = await import('../tools/supplier-asr-proof/transcribe-local.mjs');
  assert.equal(wer('The price is 3.2 dollars', 'the price is $3.2').errors, 0);
  assert.equal(wer('the model is RB-980HB', 'the model is RB980HB').errors, 0);
  assert.equal(wer('one two three four', 'one two three').rate, 0.25);
  assert.equal(cer('起订量五百个', '旗订量五百个').errors, 1);
  assert.ok(identifierExact('model RB980HB.', 'RB-980HB') && !identifierExact('model RB98HB', 'RB-980HB'));
  assert.deepEqual(segmentsFromWhisperJson({ transcription: [{ text: ' hi ', offsets: { from: 500, to: 1500 } }, { text: ' ', offsets: { from: 0, to: 1 } }] }), [{ text: 'hi', startSec: 0.5, endSec: 1.5 }]);
});
