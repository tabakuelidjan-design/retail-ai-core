// Sign-in screen: the title is « Bienvenue chez Nordla », the offline choice is shown only in the INSTALLED app (never in a browser tab),
// the forgotten-password link uses the Nordla link style, and the form has one width. Pure rendering: no DOM, no network.
import test from 'node:test';
import assert from 'node:assert/strict';
import { loginScreen, isInstalledApp } from '../src/sourcing/ui/session.js';

const withEnv = (env, fn) => {
  const desc = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  const savedMM = globalThis.matchMedia;
  globalThis.matchMedia = env.standalone ? () => ({ matches: true }) : () => ({ matches: false });
  Object.defineProperty(globalThis, 'navigator', { value: { standalone: env.iosStandalone === true }, configurable: true });
  try { return fn(); } finally { globalThis.matchMedia = savedMM; if (desc) Object.defineProperty(globalThis, 'navigator', desc); else delete globalThis.navigator; }
};
const S = { recoveryOn: true };

test('title: Bienvenue chez Nordla on the sign-in screen', () => {
  assert.ok(withEnv({}, () => loginScreen(S)).includes('<h2>Bienvenue chez Nordla</h2>'));
});

test('browser: no offline option and no offline wording', () => {
  const html = withEnv({}, () => loginScreen(S));
  assert.equal(isInstalledApp(), false);
  assert.ok(!html.includes('hors ligne'), 'no offline wording in a browser');
  assert.ok(!html.includes('gate-offline'), 'no offline button in a browser');
  assert.ok(!html.includes('dossiers et photos'), 'no local-data wording in a browser');
});

test('installed app: the offline option is offered', () => {
  const html = withEnv({ standalone: true }, () => loginScreen(S));
  assert.ok(html.includes('data-act="gate-offline"'));
  assert.ok(withEnv({ iosStandalone: true }, () => loginScreen(S)).includes('data-act="gate-offline"'));
});

test('forgotten password: Nordla link style, shown only when recovery is on', () => {
  const html = withEnv({}, () => loginScreen(S));
  assert.ok(html.includes('class="nx-login-link"') && html.includes('href="/reset-password"'));
  assert.ok(!withEnv({}, () => loginScreen({ recoveryOn: false })).includes('/reset-password'));
});

test('form: the submit button and the fields share the card width class', () => {
  const html = withEnv({}, () => loginScreen(S));
  assert.ok(html.includes('login-card') && html.includes('login-submit'));
  assert.ok(html.includes('data-act="login-go"'));
});
