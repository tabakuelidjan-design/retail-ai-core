// The PRODUCTION SHAPE prepared for HABB (docs: NORDLA-FINANCE-CROISSANCE-PRODUCTION-GO.md): the variable NAMES and shapes planned for the two new services
// (finance-app, growth-app) and for nordla-app are checked against the REAL validators of the code, and the module rows the REAL Core then serves are fed to the
// Stock & Achats link decision. Placeholder values of the right shape only: no secret, no network.
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { randomBytes } from 'node:crypto';
import { createCoreHttp } from '../src/core-pilot/http.js';
import { buildFinanceSso } from '../src/sourcing/server/index.js';
import { resolveHosting } from '../src/finance/server/hosting.js';
import { financeSsoKeyOf, financeSsoOptions } from '../src/finance/sso-config.js';
import { growthHostedConfig } from '../src/growth/server/hosted-main.js';
import { requiredProxySecret } from '../src/shared/proxy-secret.js';
import { moduleLinkOutcome } from '../src/procurement/ui/logic.js';

const HABB = '36b1a1a7-2a48-416a-9dfe-ce66fe1ec2a5';
const OWNER = '5c2f4d6e-ea34-452d-8107-0197a3eb54da';
const key43 = () => randomBytes(32).toString('base64url');
const long = () => randomBytes(32).toString('hex'); // stands for Railway's ${{secret(64)}}
const FIN_HOST = 'finance-app-production-0000.up.railway.app'; const GRO_HOST = 'growth-app-production-0000.up.railway.app';

// ---- finance-app (NORDLA_SERVICE=finance, own volume, SSO-only, direct calls need the proxy secret) ----
const financeEnv = () => ({
  NORDLA_SERVICE: 'finance', FINANCE_HOSTED: '1', PORT: '8080', NORDLA_SSO_ONLY: '1', FINANCE_SSO_ENABLED: '1',
  FINANCE_ALLOWED_HOSTS: FIN_HOST, FINANCE_PROXY_SECRET: long(), FINANCE_SSO_KEY: key43(), FINANCE_DASHBOARD_TOKEN: long(), // the token exists (boot rule) but is unusable in SSO-only mode
  NORDLA_MERCHANT_ID: HABB, MERCHANT_TIMEZONE: 'Europe/Brussels', NORDLA_SUPABASE_PROJECT_REF: 'xbtzjabbseclmqfozjeo', SUPABASE_URL: 'https://xbtzjabbseclmqfozjeo.supabase.co',
  NORDLA_HOME_URL: 'https://app.nordla.app',
});

test('PS-1 finance-app: the hosting rules accept the planned variables, SSO has its own key (never the dashboard token), the proxy secret is required', () => {
  const env = financeEnv();
  const h = resolveHosting(env); assert.equal(h.hosted, true); assert.deepEqual(h.allowedHosts, [FIN_HOST]); assert.equal(h.secureCookie, true);
  assert.equal(financeSsoKeyOf(env, env.FINANCE_DASHBOARD_TOKEN).error, null);
  const sso = financeSsoOptions({ hosted: true, enabled: true, env, dashboardToken: env.FINANCE_DASHBOARD_TOKEN, supabase: { select: async () => [], rpc: async () => ({}) }, merchantId: HABB });
  assert.ok(sso && sso.requirePerson === true && typeof sso.checkAccess === 'function', 'a personal Nordla session is required');
  assert.ok(requiredProxySecret(env, 'FINANCE_PROXY_SECRET'));
  assert.throws(() => requiredProxySecret({ ...env, FINANCE_PROXY_SECRET: '' }, 'FINANCE_PROXY_SECRET'), undefined, 'no proxy secret, no start');
  assert.throws(() => resolveHosting({ ...env, FINANCE_ALLOWED_HOSTS: '' }), undefined, 'hosts are never unlimited');
  assert.throws(() => resolveHosting({ ...env, FINANCE_DASHBOARD_TOKEN: 'short' }), undefined);
  const reuse = financeSsoKeyOf({ ...env, FINANCE_SSO_KEY: env.FINANCE_DASHBOARD_TOKEN }, env.FINANCE_DASHBOARD_TOKEN);
  assert.ok(reuse.error || !reuse.key, 'the dashboard token can never be the SSO key');
});

// ---- growth-app (NORDLA_SERVICE=growth, ONE merchant, SSO-only, no AI variable) ----
const growthEnv = () => ({
  NORDLA_SERVICE: 'growth', GROWTH_HOSTED: '1', PORT: '8788', NORDLA_SSO_ONLY: '1', NORDLA_MERCHANT_ID: HABB, MERCHANT_TIMEZONE: 'Europe/Brussels',
  GROWTH_PUBLIC_ORIGIN: 'https://app.nordla.app', NORDLA_HOME_URL: 'https://app.nordla.app',
  GROWTH_PROXY_SECRET: long(), GROWTH_SSO_SECRET: long(), NORDLA_CSRF_KEY: long(), NORDLA_IDENTITY_RATE_LIMIT_KEY: long(),
  NORDLA_SUPABASE_PROJECT_REF: 'xbtzjabbseclmqfozjeo', SUPABASE_URL: 'https://xbtzjabbseclmqfozjeo.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'placeholder-service-role', SUPABASE_ANON_KEY: 'placeholder-anon',
  GROWTH_AI_BUDGET_FILE: '/app/data/growth/agent-budget.json',
});

test('PS-2 growth-app: the hosted configuration accepts the planned variables, is bound to HABB and the Core origin, and carries NO AI variable', () => {
  const env = growthEnv();
  const cfg = growthHostedConfig(env);
  assert.equal(cfg.merchantId, HABB); assert.equal(cfg.origin, 'https://app.nordla.app');
  assert.deepEqual(Object.keys(env).filter((k) => /^GROWTH_AI_/.test(k)), ['GROWTH_AI_BUDGET_FILE'], 'only the budget FILE path: no provider, key, model, ceiling or price');
  assert.throws(() => growthHostedConfig({ ...env, GROWTH_HOSTED: '' }), undefined, 'not hosted -> refused');
});

// ---- nordla-app, and the module rows the REAL Core serves for it ----
const coreEnvFor = (fin, gro) => ({
  FINANCE_PUBLIC_URL: 'https://app.nordla.app', FINANCE_SSO_SECRET: fin.FINANCE_SSO_KEY, FINANCE_UPSTREAM_URL: `https://${FIN_HOST}`, FINANCE_PROXY_SECRET: fin.FINANCE_PROXY_SECRET,
  GROWTH_PUBLIC_URL: 'https://app.nordla.app/growth', GROWTH_UPSTREAM_URL: `https://${GRO_HOST}`, GROWTH_PROXY_SECRET: gro.GROWTH_PROXY_SECRET, GROWTH_SSO_SECRET: gro.GROWTH_SSO_SECRET,
});

async function coreModules({ env, rights, finance = { read: true } }) {
  const core = createCoreHttp({ runtime: null, env, store: { list: async () => [] }, finance, financeSso: buildFinanceSso(env, HABB), entitlements: async () => new Set(rights), merchantId: HABB });
  const srv = http.createServer(async (req, res) => { const url = new URL(req.url, 'http://x'); if (!(await core.handle(req, res, url, { userId: OWNER, role: 'OWNER' }))) { res.writeHead(404); res.end(); } });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  try { return (await (await fetch(`http://127.0.0.1:${srv.address().port}/api/core/modules`)).json()).modules; } finally { await new Promise((r) => srv.close(r)); }
}

test('PS-3 nordla-app with the planned FINANCE_* / GROWTH_* variables: the Finance link is built from the Finance key, and the two keys are never the same', () => {
  const fin = financeEnv(); const gro = growthEnv(); const env = coreEnvFor(fin, gro);
  const sso = buildFinanceSso(env, HABB); assert.ok(sso, 'the Finance SSO is accepted'); assert.equal(sso.publicUrl, 'https://app.nordla.app');
  assert.equal(buildFinanceSso({ ...env, FINANCE_PUBLIC_URL: 'https://app.nordla.app/finance' }, HABB), null, 'a path in FINANCE_PUBLIC_URL is refused');
  assert.equal(buildFinanceSso({ ...env, FINANCE_PUBLIC_URL: 'http://app.nordla.app' }, HABB), null, 'plain http is refused');
  assert.equal(buildFinanceSso({ ...env, FINANCE_SSO_SECRET: 'too-short' }, HABB), null, 'a weak secret is refused');
  assert.notEqual(env.FINANCE_SSO_SECRET, env.GROWTH_SSO_SECRET); assert.notEqual(env.FINANCE_PROXY_SECRET, env.GROWTH_PROXY_SECRET);
});

test('PS-4 HABB TODAY (finance and growth not enabled): the real Core says so, and the Stock & Achats links turn that into explicit messages', async () => {
  const env = coreEnvFor(financeEnv(), growthEnv());
  const rows = await coreModules({ env, rights: ['sourcing', 'analytics', 'ecommerce'] });
  const fin = rows.find((r) => r.key === 'finance'); const gro = rows.find((r) => r.key === 'growth');
  assert.equal(fin.state, 'NON ACTIVÉ'); assert.equal(fin.dashboard, false);
  assert.equal(gro.state, 'NON ACTIVÉ'); assert.ok(!gro.growth_inframe);
  assert.equal(moduleLinkOutcome('finance', rows).reason, 'NOT_ENABLED'); assert.equal(moduleLinkOutcome('growth', rows).reason, 'NOT_ENABLED');
  assert.match(moduleLinkOutcome('finance', rows).message, /n’est pas activé pour votre entreprise/);
});

test('PS-5 AFTER the owner enables them: the same real Core opens both, and the links go to the routes the Core opens them with', async () => {
  const env = coreEnvFor(financeEnv(), growthEnv());
  const rows = await coreModules({ env, rights: ['sourcing', 'analytics', 'ecommerce', 'finance', 'growth'] });
  assert.equal(rows.find((r) => r.key === 'finance').dashboard, true);
  assert.equal(rows.find((r) => r.key === 'growth').growth_inframe, true);
  assert.deepEqual(moduleLinkOutcome('finance', rows), { go: true, href: '/?ouvrir=finance' });
  assert.deepEqual(moduleLinkOutcome('growth', rows), { go: true, href: '/?ouvrir=growth' });
});

test('PS-6 the gateways are OFF without their variables: before the services exist, the links say "not available on this server", never a dead click', async () => {
  const rows = await coreModules({ env: {}, rights: ['sourcing', 'analytics', 'ecommerce'], finance: null });
  assert.equal(moduleLinkOutcome('growth', rows).reason, 'NOT_ON_SERVER'); // no GROWTH_PUBLIC_URL -> no growth row at all (production today)
  assert.equal(moduleLinkOutcome('finance', rows).go, false);
});
