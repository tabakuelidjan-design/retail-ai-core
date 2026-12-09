// Finance opened from the Nordla Core menu: the three states (valid / Nordla session ended / Finance not answering) and the end of the technical token form.
// The browser behaviour is proven by test/e2e/finance-core-menu.e2e.js (real Core, real gateway, real Finance server). This file guards what that e2e cannot see
// cheaply: the file that is actually SHIPPED must parse (the generator once produced a file that did not), carry the fix, and the Core decision must stay exact.
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const embed = read('../src/finance-embed/finance-embed.js');
const ui = read('../src/finance/ui/app.js');
const coreUi = read('../src/sourcing/ui/app.js');

test('the shipped Finance embed parses as a script and declares finPrefetchedSession once (a plain generator run on the current sources does not)', () => {
  assert.doesNotThrow(() => new vm.Script(embed, { filename: 'finance-embed.js' }));
  assert.equal((embed.match(/\blet finPrefetchedSession\b/g) ?? []).length, 1);
});

test('the shipped embed carries the session screens, the same text as the UI source', () => {
  for (const marker of ['function renderCoreNotice(kind)', 'function isEmbedded()', 'function unavailableError(e)', 'let coreNoticeOn = false;']) {
    assert.ok(embed.includes(marker), `embed lacks: ${marker}`);
    assert.ok(ui.includes(marker), `UI source lacks: ${marker}`);
  }
  const block = (s) => s.slice(s.indexOf('function renderCoreNotice(kind)'), s.indexOf('// ---------- login ----------'));
  assert.equal(block(embed), block(ui), 'renderCoreNotice is identical in the source and in the shipped embed');
});

test('under Core the token form is unreachable: renderLogin and the startup failure end in the reconnect / unavailable screens', () => {
  for (const s of [ui, embed]) {
    assert.match(s, /function renderLogin\(\) \{\n  if \(isEmbedded\(\)\) \{ renderCoreNotice\('expired'\); return; \}/);
    assert.ok(s.includes("return isEmbedded() ? renderCoreNotice(e instanceof ApiError && e.status === 401 ? 'expired' : 'unavailable') : renderLogin();"));
    assert.ok(s.includes("if (res.status === 401 && path !== 'api/login' && isEmbedded()) { state.csrf = null; renderCoreNotice('expired');"));
    assert.ok(s.includes("if (method === 'GET') renderCoreNotice('unavailable')"), 'a failed READ ends in the unavailable screen');
    assert.ok(s.includes("(res.status === 502 || res.status === 503 || res.status === 504)"));
    // a write that fails is reported by its own form (which keeps what was typed): only reads replace the screen
    assert.ok(!/method !== 'GET'[^;]*renderCoreNotice/.test(s));
  }
});

test('the wording is exactly the requested one, in French and Dutch', () => {
  const fr = read('../src/finance/ui/lang-fr.js'); const nl = read('../src/finance/ui/lang-nl.js');
  assert.ok(fr.includes("'Reconnect to Nordla': 'Reconnectez-vous à Nordla'"));
  assert.ok(fr.includes("'Finance is temporarily unavailable': 'Finance est temporairement indisponible'"));
  assert.ok(fr.includes("'Back to the Nordla sign-in': 'Retour à la connexion Nordla'"));
  assert.ok(fr.includes("'Retry': 'Réessayer'"));
  for (const k of ['Reconnect to Nordla', 'Finance is temporarily unavailable', 'Back to the Nordla sign-in', 'Retry', 'Your Nordla session has ended. Sign in again to open Finance.', 'Your Nordla session is still valid, but Finance is not answering. Try again in a moment.']) {
    assert.ok(nl.includes(`'${k}':`), `Dutch lacks: ${k}`);
    assert.ok(embed.includes(`'${k}':`), `the shipped embed lacks the translation of: ${k}`);
  }
});

// ---- the Core side: why did Finance not open?
const financeFailureKind = (() => {
  const m = coreUi.match(/^const financeFailureKind = [^\n]*;$/m);
  assert.ok(m, 'financeFailureKind is defined in the Core UI source');
  return new Function(`${m[0]}\nreturn financeFailureKind;`)();
})();

test('Core decision: 401 = the Nordla session ended; no status / gateway errors = Finance does not answer; everything else keeps the generic message', () => {
  assert.equal(financeFailureKind(Object.assign(new Error('x'), { status: 401 })), 'expired');
  assert.equal(financeFailureKind(new Error('finance session')), 'unavailable'); // ticket exchange or session call failed
  assert.equal(financeFailureKind(new TypeError('Failed to fetch')), 'unavailable');
  assert.equal(financeFailureKind(Object.assign(new Error('x'), { status: 502 })), 'unavailable');
  assert.equal(financeFailureKind(Object.assign(new Error('x'), { status: 504 })), 'unavailable');
  assert.equal(financeFailureKind(Object.assign(new Error('NOT_CONNECTED'), { status: 503 })), 'other'); // Finance not configured here: not a temporary outage
  assert.equal(financeFailureKind(Object.assign(new Error('MODULE_NOT_ENABLED'), { status: 403 })), 'other');
  assert.equal(financeFailureKind(undefined), 'unavailable');
});

test('Core shows the requested words and a way back / a retry, built with text nodes (no markup from data)', () => {
  const fn = coreUi.slice(coreUi.indexOf('async function openFinance()'), coreUi.indexOf('const CORE_EMBED_MODULES'));
  for (const t of ['Reconnectez-vous à Nordla', 'Retour à la connexion Nordla', 'Finance est temporairement indisponible', 'Réessayer']) assert.ok(fn.includes(t), t);
  assert.ok(fn.includes("action.href = '/'"), 'the way back is the Core address');
  assert.ok(!/innerHTML\s*=\s*[^;]*\b(e|kind)\b/.test(fn.slice(fn.indexOf('const fail = '))), 'no markup built from the error');
});
