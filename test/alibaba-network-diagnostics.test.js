// A request that ends WITHOUT an answer (the connection, not the service) used to be journaled as a bare REQUEST_FAILED: the real cause was lost (2026-11-05, two real runs died after 63 s and 102 s).
// The diagnostics keep WHY as safe scalars only (names, codes, errno, syscall, member codes): never a message, a URL, a host, a header or a key. Nothing about retries changes: ONE request, then the same error.
import test from 'node:test';
import assert from 'node:assert/strict';
import { alibabaJsonRequest, networkDiagnostics, AlibabaProviderError } from '../src/marketing-creative/alibaba/http.js';
import { createMarketingCopy } from '../src/marketing-creative/alibaba/qwen-text.js';
import { loadAlibabaCreativeConfig } from '../src/marketing-creative/alibaba/config.js';
import { SpendGuard } from '../src/marketing-creative/alibaba/budget.js';
import { safeCause } from '../src/creative-brain/model-port.js';

const WS = 'ws-secretworkspace01'; const KEY = 'sk-secret-key-0123456789';
const URL_TEXT = `https://${WS}.eu-central-1.maas.aliyuncs.com/compatible-mode/v1/chat/completions`;
const connectTimeout = () => Object.assign(new TypeError('fetch failed'), { cause: Object.assign(new Error(`Connect Timeout Error (attempted address: ${WS}.eu-central-1.maas.aliyuncs.com:443, timeout: 10000ms) Bearer ${KEY}`), { name: 'ConnectTimeoutError', code: 'UND_ERR_CONNECT_TIMEOUT' }) });
const aggregate = () => Object.assign(new TypeError('fetch failed'), { cause: Object.assign(new AggregateError([Object.assign(new Error('x'), { code: 'ETIMEDOUT' }), Object.assign(new Error('y'), { code: 'ENETUNREACH' })], 'both addresses failed'), { code: 'ETIMEDOUT' }) });
const noSecret = (value) => { const s = JSON.stringify(value); assert.ok(!s.includes(WS) && !s.includes(KEY) && !/Bearer|maas\.aliyuncs|attempted address/i.test(s), s); };

test('networkDiagnostics keeps names and codes, and nothing else: no message, no host, no key', () => {
  const d = networkDiagnostics(connectTimeout());
  assert.deepEqual(d, { error_name: 'TypeError', cause_name: 'ConnectTimeoutError', cause_code: 'UND_ERR_CONNECT_TIMEOUT' }); noSecret(d);
  const a = networkDiagnostics(aggregate()); assert.equal(a.cause_code, 'ETIMEDOUT'); assert.equal(a.member_codes, 'ETIMEDOUT,ENETUNREACH'); noSecret(a);
  assert.deepEqual(networkDiagnostics({ name: 'Weird Name With Spaces', code: 'has a space', cause: { code: 'https://host/x' } }), {}, 'anything that is not a plain token is dropped');
  assert.deepEqual(networkDiagnostics(null), {});
});

test('a request that gets no answer: the SAME error comes out once (no retry, one fetch) carrying the diagnostics; a provider answer or a timeout is not touched', async () => {
  let calls = 0; const err = connectTimeout();
  await assert.rejects(alibabaJsonRequest({ url: URL_TEXT, apiKey: KEY, body: {}, fetchImpl: async () => { calls += 1; throw err; } }), (e) => e === err && e.network.cause_code === 'UND_ERR_CONNECT_TIMEOUT');
  assert.equal(calls, 1, 'exactly one request: no automatic retry');
  await assert.rejects(alibabaJsonRequest({ url: URL_TEXT, apiKey: KEY, body: {}, fetchImpl: async () => ({ ok: false, status: 400, text: async () => JSON.stringify({ code: 'InvalidParameter', request_id: 'r-1' }) }) }), (e) => e instanceof AlibabaProviderError && e.code === 'InvalidParameter' && e.network === undefined);
  await assert.rejects(alibabaJsonRequest({ url: URL_TEXT, apiKey: KEY, body: {}, timeoutMs: 20, fetchImpl: (u, init) => new Promise((_, rej) => init.signal.addEventListener('abort', () => rej(Object.assign(new Error('aborted'), { name: 'AbortError' })))) }), (e) => e instanceof AlibabaProviderError && e.code === 'TIMEOUT' && e.network === undefined);
});

test('the text journal row of a failed call carries the real cause next to REQUEST_FAILED, with no secret in it, and the reservation is held', async () => {
  const rows = []; const journal = { append: async (r) => { rows.push(r); } };
  const config = loadAlibabaCreativeConfig({ ALIBABA_MODEL_STUDIO_API_KEY: KEY, ALIBABA_MODEL_STUDIO_WORKSPACE_ID: WS });
  const budget = new SpendGuard({ maxSpendEur: 0.5, maxImages: 0, maxVideoSeconds: 0 });
  await assert.rejects(createMarketingCopy({ config, brief: 'bonjour', systemPrompt: 'test', dataPolicy: { classification: 'PUBLIC', contains_personal_data: false, contains_face: false, reason: 'test' }, budget, journal, operationId: 'diag-1', maxTokens: 50, fetchImpl: async () => { throw aggregate(); } }));
  const failed = rows.find((r) => r.event === 'FAILED');
  assert.equal(failed.reason, 'REQUEST_FAILED'); assert.deepEqual(failed.network, { error_name: 'TypeError', cause_name: 'AggregateError', cause_code: 'ETIMEDOUT', member_codes: 'ETIMEDOUT,ENETUNREACH' }); noSecret(failed);
  assert.ok(budget.snapshot().reserved_eur > 0, 'the failed call stays reserved: the ledger stays conservative');
});

test('the Brain port failure keeps the network scalars (safe tokens only) so the run error and the report show WHY', () => {
  const c = safeCause(Object.assign(new Error('x'), { network: { cause_code: 'UND_ERR_CONNECT_TIMEOUT', cause_name: 'ConnectTimeoutError', member_codes: 'ETIMEDOUT,ENETUNREACH', leak: `https://${WS}.eu-central-1.maas.aliyuncs.com/x` } }));
  assert.deepEqual(c.network, { cause_code: 'UND_ERR_CONNECT_TIMEOUT', cause_name: 'ConnectTimeoutError', member_codes: 'ETIMEDOUT,ENETUNREACH' }); noSecret(c);
});
