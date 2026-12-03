// LOCAL BENCH of the E-commerce journey (never deployed). The REAL Core server, gateway, Growth hosted routes, engine, missions and agent
// gateway; FICTITIOUS shop data (test/fixtures/ecommerce-demo.js), an in-memory store, a stub sign-in and a SIMULATED AI provider.
// No network call leaves this computer, no paid call, nothing is read from any real database or shop.
//   node docs/ecommerce/local-bench.mjs            -> http://127.0.0.1:4451/?ouvrir=ecommerce     (BENCH_PORT, BENCH_ROLE=VIEWER)
import http from 'node:http';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { createSourcingApp } from '../../src/sourcing/server/app.js';
import { createFileStore } from '../../src/sourcing/store/file-store.js';
import { createCoreHttp } from '../../src/core-pilot/http.js';
import { createGateway } from '../../src/shared/nordla-gateway.js';
import { createEcommerceHost } from '../../src/ecommerce/server/host.js';
import { createEcommerceCoreApi } from '../../src/ecommerce/server/core-api.js';
import { createEcommerceSource } from '../../src/ecommerce/server/source.js';
import { createHostedGrowth } from '../../src/growth/server/hosted.js';
import { createGrowthApp } from '../../src/growth/server/app.js';
import { createMemoryFollowUpStore } from '../../src/growth/server/follow-up-store.js';
import { proxySecretGuard } from '../../src/growth/server/proxy-guard.js';
import { providerFromEnv } from '../../src/growth/agents/provider.js';
import { createAgentBudget, budgetConfigFromEnv, createMemoryBudgetStore } from '../../src/growth/agents/budget.js';
import { demoSupabase, demoNow, MERCHANT } from '../../test/fixtures/ecommerce-demo.js';

const port = Number(process.env.BENCH_PORT || 4451);
const role = process.env.BENCH_ROLE || 'OWNER';
const origin = `http://127.0.0.1:${port}`;
const secret = 'bench-only-proxy-secret-not-a-real-one-000000';
const here = fileURLToPath(new URL('.', import.meta.url));
const json = (res, status, body, headers = {}) => { res.writeHead(status, { 'content-type': 'application/json', ...headers }); res.end(JSON.stringify(body)); };
const access = { userId: 'bench-user', role, merchantId: MERCHANT, sessionId: 'bench' };
const gate = {
  authorize: async () => ({ ok: true, access }),
  handle: async (req, res, pathname) => { if (pathname !== '/api/auth/session') return false; json(res, 200, { mode: 'session', authenticated: true, role }); return true; },
};

// ---------- Growth (own server, as in production) ----------
const URL_A = 'https://example.be/frais-vendeur';
const DRAFT = 'RÉPONSE SIMULÉE (banc local, aucun modèle appelé) : coques personnalisées, à tester petit sur la boutique en ligne. La Belgique est prise en charge pour les fiches gratuites (cite index="20-7">selon l’aide officielle</cite> ; l’éligibilité du commerçant reste à vérifier. Rien n’est publié, dépensé ou ouvert. Part de 28,5 % en 2024.';
const cut = JSON.stringify(DRAFT).slice(1, -1); const at = cut.indexOf('</cite>') + 7;
const fakeFetch = async () => ({ ok: true, status: 200, headers: new Headers(), json: async () => ({ stop_reason: 'end_turn', usage: { input_tokens: 9000, output_tokens: 700, server_tool_use: { web_search_requests: 1 } }, content: [
  { type: 'server_tool_use', id: 's1', name: 'web_search', input: { query: 'recherche simulée' } },
  { type: 'web_search_tool_result', tool_use_id: 's1', content: [{ type: 'web_search_result', url: URL_A, title: 'Page simulée (banc local)', page_age: 'simulé', encrypted_content: 'x' }] },
  { type: 'text', text: '{"draft": "' },
  { type: 'text', text: cut.slice(0, at), citations: [{ type: 'web_search_result_location', url: URL_A, title: 'Page simulée (banc local)', cited_text: 'extrait simulé', encrypted_index: 'e' }] },
  { type: 'text', text: cut.slice(at) + '", "reason": "Texte fictif servant à vérifier l’écran.", "limits": ["réponse simulée"], "sources": ["' + URL_A + '"]}' },
] }) });
const agentEnv = { GROWTH_AI_PROVIDER: 'anthropic', GROWTH_AI_API_KEY: 'simulated', GROWTH_AI_MODEL: 'agent-non-active', GROWTH_AI_MODEL_MARKET: 'claude-sonnet-5-5', GROWTH_AI_MONTHLY_BUDGET_EUR: '5', GROWTH_AI_PRICES_EUR_PER_MTOK: '{"claude-sonnet-5-5":[2,10]}', GROWTH_AI_SEARCH_PRICE_EUR_PER_1000: '9' };
const supabase = demoSupabase();
const growthApp = createGrowthApp({ hosted: true, merchantId: MERCHANT, now: demoNow, productPotential: async () => ({ rows: (await supabase.selectAll('products', {})).map((p) => ({ name: p.title })) }), agentProvider: providerFromEnv(agentEnv, { fetchImpl: fakeFetch }), agentConfig: { missing: [], unknownProvider: false }, agentBudget: createAgentBudget({ config: budgetConfigFromEnv(agentEnv), store: createMemoryBudgetStore() }) });
const growth = createHostedGrowth({ gate, merchantId: MERCHANT, historyScope: createHash('sha256').update(MERCHANT).digest('hex'), app: growthApp, store: createMemoryFollowUpStore(), ecommerce: createEcommerceSource({ supabase, merchantId: MERCHANT, now: demoNow }), now: demoNow });
const growthServer = http.createServer(proxySecretGuard(growth, secret));
await new Promise((r) => growthServer.listen(0, '127.0.0.1', r));
const upstream = `http://127.0.0.1:${growthServer.address().port}`;
if (process.env.BENCH_GROWTH === 'down') await new Promise((r) => growthServer.close(r)); // the Growth service is STOPPED: the Core still has its address and secret, nothing answers there

// ---------- Core ----------
const dir = await mkdtemp(join(tmpdir(), 'nordla-ecommerce-bench-'));
const store = createFileStore(join(dir, 'cases'));
const env = { NORDLA_ECOMMERCE_MODULE: '1', GROWTH_UPSTREAM_URL: upstream, GROWTH_PROXY_SECRET: secret, GROWTH_PUBLIC_URL: `${origin}/growth`, GROWTH_SSO_SECRET: 'bench-only-sso-secret-not-a-real-one-0000' };
const rights = new Set(String(process.env.BENCH_ENTITLEMENTS ?? 'sourcing,ecommerce,growth').split(',').filter(Boolean)); // e.g. BENCH_ENTITLEMENTS=sourcing,ecommerce = Croissance right OFF
const scope = createHash('sha256').update(MERCHANT).digest('hex');
const ecommerce = createEcommerceCoreApi({ source: createEcommerceSource({ supabase, merchantId: MERCHANT, now: demoNow }), store: createMemoryFollowUpStore(), merchantId: MERCHANT, historyScope: scope, now: demoNow });
const core = createCoreHttp({ runtime: null, env, store, ecommerce, entitlements: async () => rights, merchantId: MERCHANT });
const financeGateway = createGateway({ publicOrigin: origin, services: { finance: { enabled: false }, analytics: { enabled: false }, growth: { enabled: true, upstream, secret } }, authorize: async () => ({ ok: true }) });
const app = createSourcingApp({ gate, core, store, financeGateway, ecommerce: createEcommerceHost(), uiDir: join(here, '..', '..', 'src', 'sourcing', 'ui'), coreDir: join(here, '..', '..', 'src', 'sourcing', 'core') });
http.createServer(app.handler).listen(port, '127.0.0.1', () => console.log(`E-commerce bench (fictitious data, simulated AI, role ${role}): ${origin}/?ouvrir=ecommerce`));
