#!/usr/bin/env node
// Launch the China Sourcing field mode:  npm run sourcing
// Binds 127.0.0.1 by default. To use it from a phone on your own network set SOURCING_HOST (e.g. 0.0.0.0): a token of 24+ characters is then mandatory.
// Nothing is deployed, nothing is sent to Shopify/Supabase; cases are local files under data/local/sourcing.
import { assertSupabaseProject, onRailway } from '../../supabase/project-guard.js';
import { buildHostedProcurement } from '../../procurement/server/hosted.js';
import { buildFinanceHandoff } from '../../procurement/server/finance-handoff-host.js';
import { randomBytes } from 'node:crypto';
import { mkdir, readdir, readFile, stat, statfs, writeFile } from 'node:fs/promises';
import http from 'node:http';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createSourcingApp } from './app.js';
import { createFileStore } from '../store/file-store.js';
import { createSupplierAudioFromEnv } from './supplier-audio.js';
import { createMarketRadar } from './market-radar-service.js';
import { createFilePhotoStore } from '../store/photo-store.js';
import { createFileWorkspaceStore } from '../store/workspace-store.js';
import { loadMerchantProfile } from './merchant-profile.js';
import { createSafetyGateAdapter } from '../adapters/safety-gate.js';
import { fetchEcb } from '../adapters/fx.js';
import { createDisabledProvider, createVisionProvider } from '../adapters/ai-provider.js';
import { assertSourcingRuntime } from '../runtime.js';
import { hostedConfig, isHosted, verifyPinnedProject } from './hosted.js';
import { createSessionGate } from './session-gate.js';
import { createMfaRule } from '../../settings-security/mfa-rule.js';
import { createIdentityService, loadIdentityServiceEnv } from '../../identity/service.js';
import { createHttpSecurity } from '../../security/index.js';
import { createSupabaseClient, loadSupabaseConfigFromEnv } from '../../supabase/client.js';
import { buildMerchantNameIdentity } from './merchant-name.js';
import { loadCoreConfig } from '../../core-pilot/config.js';
import { createFileJournal } from '../../core-pilot/journal.js';
import { checkJournalDeployment } from '../../core-pilot/deployment-guard.js';
import { createCoreRuntime } from '../../core-pilot/runtime.js';
import { createCoreHttp } from '../../core-pilot/http.js';
import { activeEntitlementsOf } from '../../identity/entitlements.js';
import { createAccessJournal } from './access-journal.js';
import { releaseOf } from './release.js';
import { parseSsoKey, ssoKeyReuseOf } from '../../identity/sso-keys.js';
import { createGateway } from '../../shared/nordla-gateway.js';
import { requiredProxySecret } from '../../shared/proxy-secret.js';

const HERE = dirname(fileURLToPath(import.meta.url));
export const DATA_DIR = 'data/local/sourcing';

async function ensureToken(env, dir) {
  if (env.SOURCING_TOKEN && env.SOURCING_TOKEN.length >= 24) return env.SOURCING_TOKEN;
  const file = join(dir, 'token.txt');
  try { const t = (await readFile(file, 'utf8')).trim(); if (t.length >= 24) return t; } catch { /* first run */ }
  const t = randomBytes(24).toString('hex'); await writeFile(file, `${t}\n`); return t;
}

/** The hosted sign-in: Core identity ('sourcing' module of THIS merchant) + Core HTTP security behind Railway. `services` lets a test inject both. */
export function buildHostedGate(env, hosted, services = null) {
  let identity = services?.identity;
  if (!identity) {
    const supabase = createSupabaseClient(loadSupabaseConfigFromEnv(env));
    // A one-time recovery code replaces the authenticator code when the phone is lost (Security V2). Enforcement of the second factor itself is ALWAYS on: an account with a verified authenticator cannot open a session without it.
    const recoveryCheck = async (userId, code) => {
      const { createRecoveryCodes } = await import('../../settings-security/recovery-codes.js');
      const ok = await createRecoveryCodes({ supabase }).consume(userId, code);
      if (ok) { try { const { createEventLog } = await import('../../identity/events.js'); await createEventLog({ supabase }).record({ merchantId: hosted.merchantId, userId, module: 'sourcing', type: 'MFA_RECOVERY_CODE_USED', outcome: 'SUCCESS' }); } catch { /* the code is spent either way */ } }
      return ok;
    };
    identity = createIdentityService({ merchantId: hosted.merchantId, moduleCode: 'sourcing', supabase, ...loadIdentityServiceEnv(env), recoveryCheck });
  }
  const security = services?.security ?? createHttpSecurity({ environment: 'hosted', proxy: 'railway', allowedHosts: hosted.allowedHosts, allowedOrigins: [hosted.origin], moduleCode: 'sourcing', csp: { frameSources: ["'self'"] }, csrfKey: env.NORDLA_CSRF_KEY, rateLimitKey: env.NORDLA_IDENTITY_RATE_LIMIT_KEY });
  let mfaRule = services?.mfaRule ?? null;
  if (!services?.identity) {
    mfaRule = createMfaRule({ supabase: createSupabaseClient(loadSupabaseConfigFromEnv(env)), ttlMs: 0 });
  }
  return createSessionGate({ identity, security, mfaRule, features: { recovery: String(env.NORDLA_SECURITY_MODULE ?? '') === '1' && String(env.NORDLA_RECOVERY_MODULE ?? '') === '1' } });
}

/** The Creator screen (staging module): built only when asked for AND hosted behind the Core identity. Any problem is logged and the server runs without it. */
export async function buildCreator({ env, gate, hosted, log = console.log }) {
  if (String(env.NORDLA_CREATOR_MODULE ?? '') !== '1') return null;
  if (!hosted || !gate) { log('Creator: NOT built (needs the hosted Core identity)'); return null; }
  try {
    const { createCreatorHost } = await import('./creator-host.js');
    const host = createCreatorHost({ gate, merchantId: hosted.merchantId, dataDir: hosted.dataDir, tenantName: env.NORDLA_CREATOR_TENANT_NAME || null, ...(env.NORDLA_CREATOR_REPLAY_DELAY_MS ? { delayMs: Number(env.NORDLA_CREATOR_REPLAY_DELAY_MS) } : {}) });
    log('Creator: ON (archived-run replay, no provider, nothing published)');
    return host;
  } catch (e) { log(`Creator: NOT built (${e?.code ?? e?.message ?? e})`); return null; }
}

/** Paramètres -> Connexions (staging module): built only when asked for AND hosted behind the Core identity. READ-ONLY provider scopes are forced. Any problem is logged and the server runs without it. */
export async function buildConnections({ env, gate, hosted, log = console.log, supabase: injected = null, fetchImpl = globalThis.fetch, langOf = null, disabledSections = null }) {
  if (String(env.NORDLA_CONNECTIONS_MODULE ?? '') !== '1') return null;
  if (!hosted || !gate) { log('Connections: NOT built (needs the hosted Core identity)'); return null; }
  try {
    const { createConnectionsHost } = await import('./connections-host.js');
    const { createRegistry } = await import('../../connections/registry.js');
    const { createConnectionsService } = await import('../../connections/service.js');
    const { createProviderConnectionsRuntime, APP_ENV } = await import('../../provider-connections/index.js');
    const { BELGIAN_BANKS } = await import('../../finance/bank-catalog-be.js');
    const supabase = injected ?? (await import('../../supabase/client.js')).createSupabaseClient((await import('../../supabase/client.js')).loadSupabaseConfigFromEnv(env));
    const runtime = createProviderConnectionsRuntime({ supabase, fetch: fetchImpl, env: { ...env, NORDLA_PROVIDER_SCOPE_MODE: 'read' } }); // read-only, whatever the environment says
    const registry = createRegistry();
    const origin = String(env.NORDLA_PUBLIC_ORIGIN ?? '').trim();
    const service = createConnectionsService({
      disabledSections: disabledSections ?? [...(String(env.NORDLA_TEAM_MODULE ?? '') === '1' ? [] : ['team']), ...(String(env.NORDLA_NOTIFICATIONS_MODULE ?? '') === '1' ? [] : ['notifications']), ...(String(env.NORDLA_PREFERENCES_MODULE ?? '') === '1' ? [] : ['preferences'])], // a card whose page is not built must not lead to a 404 (the Connexions shell passes its own list)
      registry, center: runtime.connectionCenter, connectorRepository: runtime.connectorRepository, appConfigPresent: runtime.appConfigPresent, appEnvNames: APP_ENV,
      redirectUriOf: (key) => { try { return runtime.appConfigFor(key).redirectUri; } catch { return origin ? `${origin}/api/connections/${key}/callback` : null; } },
      shopifySync: async (merchantId) => { const rows = await supabase.select('sync_runs', { merchant_id: `eq.${merchantId}`, order: 'started_at.desc', limit: '1' }); const r = rows?.[0]; return r ? { status: r.status, startedAt: r.started_at, finishedAt: r.finished_at } : null; },
      bankCatalog: BELGIAN_BANKS, bankProvider: { id: 'enable-banking', label: 'Enable Banking' },
      merchantLabel: async (merchantId) => { const rows = await supabase.select('merchants', { id: `eq.${merchantId}`, select: 'name', limit: '1' }); return rows?.[0]?.name ?? null; },
      environmentLabel: /^staging$/i.test(String(env.RAILWAY_ENVIRONMENT_NAME ?? env.NORDLA_ENV_LABEL ?? '').trim()) ? 'Staging' : (String(env.NORDLA_ENV_LABEL ?? '').trim() || null),
    });
    const { createInstagramReaderFor } = await import('../../provider-connections/instagram-reader.js');
    const { createInstagramReadService } = await import('../../connections/instagram-read.js');
    const reads = createInstagramReadService({ connectorRepository: runtime.connectorRepository, readerFor: ({ merchantId, connectorId, grantedScopes }) => createInstagramReaderFor({ tokenManager: runtime.tokenManager, merchantId, connectorId, graphVersion: runtime.appConfigFor('instagram').graphVersion, grantedScopes, fetchImpl }) });
    const host = await createConnectionsHost({ gate, merchantId: hosted.merchantId, runtime, service, registry, reads, langOf });
    log('Connections: ON (read-only; Instagram and TikTok ask read scopes only)');
    return Object.freeze({ ...host, settings: ({ tenant, role }) => service.settings({ tenant, role }), listConnections: ({ tenant }) => runtime.connectionCenter.listConnections({ tenant }) }); // the same menu, merchant name and environment are reused by Paramètres > Général
  } catch (e) { log(`Connections: NOT built (${e?.code ?? e?.message ?? e})`); return null; }
}

/** Paramètres > Général (staging module): built only when asked for AND hosted behind the Core identity. Any problem is logged and the server runs without it. */
/** The common Général service, built once and shared by every module that READS it. Null when the module is off or cannot be built (the modules then simply do not show Général data). */
export async function buildGeneralService({ env, log = console.log, supabase: injected = null }) {
  if (String(env.NORDLA_GENERAL_MODULE ?? '') !== '1') return null;
  try {
    const { createGeneralService } = await import('../../settings-general/service.js');
    const { createSupabaseGeneralRepository } = await import('../../settings-general/repository.js');
    const supabase = injected ?? (await import('../../supabase/client.js')).createSupabaseClient((await import('../../supabase/client.js')).loadSupabaseConfigFromEnv(env));
    return createGeneralService({ repo: createSupabaseGeneralRepository({ supabase }) });
  } catch (e) { log(`General service: NOT built (${e?.code ?? e?.message ?? e})`); return null; }
}

export async function buildGeneral({ env, gate, hosted, log = console.log, supabase: injected = null, shellOf = null, service: shared = null }) {
  if (String(env.NORDLA_GENERAL_MODULE ?? '') !== '1') return null;
  if (!hosted || !gate) { log('General: NOT built (needs the hosted Core identity)'); return null; }
  try {
    const { createGeneralHost } = await import('./general-host.js');
    const { createGeneralService } = await import('../../settings-general/service.js');
    const { createSupabaseGeneralRepository } = await import('../../settings-general/repository.js');
    const supabase = injected ?? (await import('../../supabase/client.js')).createSupabaseClient((await import('../../supabase/client.js')).loadSupabaseConfigFromEnv(env));
    const service = shared ?? createGeneralService({ repo: createSupabaseGeneralRepository({ supabase }) });
    const host = await createGeneralHost({ gate, merchantId: hosted.merchantId, service, shellOf });
    log('General: ON (Paramètres > Général)');
    return host;
  } catch (e) { log(`General: NOT built (${e?.code ?? e?.message ?? e})`); return null; }
}

/** Paramètres > Sécurité (staging module): built only when asked for AND hosted behind the Core identity. Reuses the identity layer (sessions, journal, Supabase Auth check). Any problem is logged and the server runs without it. */
export async function buildSecurity({ env, gate, hosted, log = console.log, supabase: injected = null, shellOf = null, services = null }) {
  if (String(env.NORDLA_SECURITY_MODULE ?? '') !== '1') return null;
  if (!hosted || !gate) { log('Security: NOT built (needs the hosted Core identity)'); return null; }
  try {
    const { createSecurityHost } = await import('./security-host.js');
    const { createSecurityService } = await import('../../settings-security/service.js');
    const { createAdminAuth } = await import('../../settings-security/admin-auth.js');
    const { createSessionStore } = await import('../../identity/sessions.js');
    const { createEventLog } = await import('../../identity/events.js');
    const { createGoTrueVerifier, loadGoTrueConfig } = await import('../../identity/gotrue.js');
    const { loadIdentityConfig, loadRateLimitConfig } = await import('../../identity/config.js');
    const cfg = (await import('../../supabase/client.js')).loadSupabaseConfigFromEnv(env);
    const supabase = injected ?? (await import('../../supabase/client.js')).createSupabaseClient(cfg);
    const sessionCfg = loadIdentityConfig(env); const rateCfg = loadRateLimitConfig(env);
    let verifier = null; try { verifier = createGoTrueVerifier({ config: loadGoTrueConfig(env) }); } catch { verifier = null; }
    const adminAuth = createAdminAuth({ url: cfg.url, serviceRoleKey: cfg.serviceRoleKey });
    const authCfg = loadGoTrueConfig(env);
    const { createMfaProvider } = await import('../../settings-security/mfa.js');
    const { createRecoveryProvider } = await import('../../settings-security/recovery.js');
    const { createRecoveryCodes } = await import('../../settings-security/recovery-codes.js');
    const features = { mfa: String(env.NORDLA_MFA_MODULE ?? '') === '1', recovery: String(env.NORDLA_RECOVERY_MODULE ?? '') === '1' };
    const service = services?.security ?? createSecurityService({ supabase, adminAuth, verifier, events: createEventLog({ supabase }), sessions: createSessionStore({ supabase, config: sessionCfg }), rules: { ...sessionCfg, ...rateCfg }, idleMs: sessionCfg.idleMs,
      mfa: createMfaProvider({ config: authCfg, adminAuth }), recoveryCodes: createRecoveryCodes({ supabase }), recovery: createRecoveryProvider({ config: authCfg }), context: { merchantId: hosted.merchantId, module: 'sourcing' }, resetUrl: `${hosted.origin}/reset-password`, features, mfaRule: gate.mfaRule ?? null,
      // the SHARED limiter (identity_rate_limits) for recovery and password/second-factor proofs, when the key is configured (hosted always has it)
      limiter: env.NORDLA_IDENTITY_RATE_LIMIT_KEY ? (await import('../../identity/rate-limit.js')).createRateLimiter({ supabase, key: env.NORDLA_IDENTITY_RATE_LIMIT_KEY, config: rateCfg }) : null });
    const host = await createSecurityHost({ gate, merchantId: hosted.merchantId, service, shellOf, features: { recovery: String(env.NORDLA_RECOVERY_MODULE ?? '') === '1' } });
    log('Security: ON (Paramètres > Sécurité)');
    return host;
  } catch (e) { log(`Security: NOT built (${e?.code ?? e?.message ?? e})`); return null; }
}

/** Paramètres > Équipe et accès (staging module): built only when asked for AND hosted behind the Core identity. Any problem is logged and the server runs without it. */
export async function buildTeam({ env, gate, hosted, log = console.log, supabase: injected = null, shellOf = null, fetchImpl = globalThis.fetch }) {
  if (String(env.NORDLA_TEAM_MODULE ?? '') !== '1') return null;
  if (!hosted || !gate) { log('Team: NOT built (needs the hosted Core identity)'); return null; }
  try {
    const { createTeamHost } = await import('./team-host.js');
    const { createTeamService } = await import('../../settings-team/service.js');
    const { createSupabaseTeamRepository } = await import('../../settings-team/repository.js');
    const { createAuthAdmin } = await import('../../settings-team/auth-admin.js');
    const { createGoTrueVerifier, loadGoTrueConfig } = await import('../../identity/gotrue.js');
    const client = await import('../../supabase/client.js');
    const cfg = client.loadSupabaseConfigFromEnv(env);
    const supabase = injected ?? client.createSupabaseClient(cfg);
    const gotrue = loadGoTrueConfig(env);
    const admin = createAuthAdmin({ baseUrl: gotrue.baseUrl, serviceKey: String(env.SUPABASE_SERVICE_ROLE_KEY ?? ''), fetchImpl });
    const verifier = createGoTrueVerifier({ config: gotrue, fetchImpl });
    const service = createTeamService({ repo: createSupabaseTeamRepository({ supabase }), auth: { createUser: admin.createUser, setPassword: admin.setPassword, verifyPassword: verifier.verifyPassword }, origin: hosted.origin });
    const host = await createTeamHost({ gate, merchantId: hosted.merchantId, service, origin: hosted.origin, shellOf });
    log('Team: ON (Paramètres > Équipe et accès; invitations by one-time link, no e-mail sending)');
    return host;
  } catch (e) { log(`Team: NOT built (${e?.code ?? e?.message ?? e})`); return null; }
}

/** Paramètres > Notifications (staging module): built only when asked for AND hosted behind the Core identity. Reads Connexions (read only) to raise "connexion à renouveler". Any problem is logged and the server runs without it. */
export async function buildNotifications({ env, gate, hosted, log = console.log, supabase: injected = null, shellOf = null, listConnections = null, procurement = null, onProcurementEvent = null, sweepEveryMs = 60_000 }) {
  if (String(env.NORDLA_NOTIFICATIONS_MODULE ?? '') !== '1') return null;
  if (!hosted || !gate) { log('Notifications: NOT built (needs the hosted Core identity)'); return null; }
  try {
    const { createNotificationsHost } = await import('./notifications-host.js');
    const { createNotificationsService } = await import('../../settings-notifications/service.js');
    const { createSupabaseNotificationsRepository } = await import('../../settings-notifications/repository.js');
    const { createConnectionReauthEmitter, createGrowthReviewEmitter, createReceiptEmitter, combineEmitters } = await import('../../settings-notifications/emitters.js');
    const client = await import('../../supabase/client.js');
    const supabase = injected ?? client.createSupabaseClient(client.loadSupabaseConfigFromEnv(env));
    const growthUrl = /^https:\/\/[a-z0-9.-]+(?::\d+)?\/?$/i.test(String(env.NORDLA_GROWTH_PUBLIC_URL ?? '').trim()) ? String(env.NORDLA_GROWTH_PUBLIC_URL).trim().replace(/\/$/, '') + '/' : null; // the page an "Action à revoir" alert leads to (Growth is its own service)
    const service = createNotificationsService({ repo: createSupabaseNotificationsRepository({ supabase }), links: growthUrl ? { growth_action_review: growthUrl } : {} });
    const tz = String(env.MERCHANT_TIMEZONE ?? '').trim() || 'Europe/Brussels';
    const today = () => { try { return new Intl.DateTimeFormat('en-CA', { timeZone: tz }).format(new Date()); } catch { return new Date().toISOString().slice(0, 10); } };
    const sources = [listConnections ? createConnectionReauthEmitter({ service, merchantId: hosted.merchantId, listConnections, log }) : null,
      growthUrl ? createGrowthReviewEmitter({ service, merchantId: hosted.merchantId, today, log, listEntries: async (m) => (await supabase.select('growth_follow_up', { merchant_id: `eq.${m}`, select: 'entry_key,value', limit: '2000' })) ?? [] }) : null]; // read only
    const receipts = procurement ? createReceiptEmitter({ service, merchantId: hosted.merchantId, log, poOf: async (id) => { const po = await procurement.queries.purchaseOrder(id); if (!po) return null; const sup = (await procurement.queries.suppliers()).find((x) => x.id === po.supplierId); return { number: po.number, status: po.status, supplierName: sup?.name ?? null }; }, listReceipts: (m) => procurement.queries.receipts() }) : null; // READ only
    if (receipts && onProcurementEvent) onProcurementEvent((e) => receipts.handle(e));
    sources.push(receipts);
    const emitter = sources.some(Boolean) ? combineEmitters(sources) : null;
    const host = await createNotificationsHost({ gate, merchantId: hosted.merchantId, service, emitter, shellOf, sweepEveryMs });
    log(`Notifications: ON (Paramètres > Notifications; in Nordla only, e-mail unavailable; events wired: connection to renew${listConnections ? '' : ' (OFF: Connexions is off)'}, purchase receipt${procurement ? '' : ' (OFF: Stock / Achats is off)'}, growth action to review${growthUrl ? '' : ' (OFF: NORDLA_GROWTH_PUBLIC_URL not set)'})`);
    return host;
  } catch (e) { log(`Notifications: NOT built (${e?.code ?? e?.message ?? e})`); return null; }
}

/** The personal preferences service (language, regional format, saved views): built once, shared by the Préférences host and by the hub (language). Null unless NORDLA_PREFERENCES_MODULE=1 or when it cannot be built. */
export async function buildPreferencesService({ env, log = console.log, supabase: injected = null, generalService = null }) {
  if (String(env.NORDLA_PREFERENCES_MODULE ?? '') !== '1') return null;
  try {
    const { createPreferencesService } = await import('../../settings-preferences/service.js');
    const { createSupabasePreferencesRepository } = await import('../../settings-preferences/repository.js');
    const supabase = injected ?? (await import('../../supabase/client.js')).createSupabaseClient((await import('../../supabase/client.js')).loadSupabaseConfigFromEnv(env));
    // currency / time zone: Général is the SOURCE (read only); without it the formatter says it uses its fallback instead of guessing
    const merchantRef = generalService ? async (tenant, role) => { const r = await generalService.read({ tenant, role, section: 'regional' }); return { currency: r?.data?.currency ?? null, timezone: r?.data?.timezone ?? null }; } : undefined;
    return createPreferencesService({ repo: createSupabasePreferencesRepository({ supabase }), ...(merchantRef ? { merchantRef } : {}) });
  } catch (e) { log(`Preferences service: NOT built (${e?.code ?? e?.message ?? e})`); return null; }
}

/** Paramètres > Préférences (staging module): built only when asked for AND hosted behind the Core identity. Any problem is logged and the server runs without it. */
export async function buildPreferences({ env, gate, hosted, log = console.log, shellOf = null, service = null }) {
  if (String(env.NORDLA_PREFERENCES_MODULE ?? '') !== '1') return null;
  if (!hosted || !gate || !service) { log('Preferences: NOT built (needs the hosted Core identity)'); return null; }
  try {
    const { createPreferencesHost } = await import('./preferences-host.js');
    const host = await createPreferencesHost({ gate, merchantId: hosted.merchantId, service, shellOf });
    log('Preferences: ON (Paramètres > Préférences: personal language, regional format, saved views; no permission is derived from them)');
    return host;
  } catch (e) { log(`Preferences: NOT built (${e?.code ?? e?.message ?? e})`); return null; }
}

/** The video drafts (staging module, "Ajouter une vidéo"): built only when asked for AND hosted behind the Core identity. Any problem is logged and the server runs without it. */
export async function buildVideos({ env, gate, hosted, log = console.log, contextOf = null }) {
  if (String(env.NORDLA_VIDEO_DRAFTS_MODULE ?? '') !== '1') return null;
  if (!hosted || !gate) { log('Video drafts: NOT built (needs the hosted Core identity)'); return null; }
  try {
    const { createVideoHost } = await import('./video-host.js');
    const host = await createVideoHost({ gate, merchantId: hosted.merchantId, dataDir: hosted.dataDir, contextOf });
    log('Video drafts: ON (an MP4 and two captions kept as drafts, nothing is published, no social account is connected)');
    return host;
  } catch (e) { log(`Video drafts: NOT built (${e?.code ?? e?.message ?? e})`); return null; }
}

/** The Google Business post drafts (staging module): built only when asked for AND hosted behind the Core identity. Any problem is logged and the server runs without it. */
/** E-commerce: the page (/ecommerce/) and its OWN API (/api/core/ecommerce) inside the Core. It reads the Shopify rows already synced into Nordla and keeps its declared inputs on the Core volume:
 *  no Growth service, no migration. Returns { host, api } or null (not asked for, not hosted, or it could not be built: the rest of the Core runs without it). */
export async function buildEcommerce({ env, gate, hosted, merchantId, dir, supabase: injected = null, log = console.log }) {
  if (String(env.NORDLA_ECOMMERCE_MODULE ?? '') !== '1') return null;
  if (!hosted || !gate) { log('E-commerce: NOT built (needs the hosted Core identity)'); return null; }
  try {
    const { createEcommerceHost } = await import('../../ecommerce/server/host.js');
    const { createEcommerceCoreApi } = await import('../../ecommerce/server/core-api.js');
    const { createEcommerceSource } = await import('../../ecommerce/server/source.js');
    const { createFileInputsStore } = await import('../../ecommerce/server/inputs-store.js');
    const { createHash } = await import('node:crypto');
    let supabase = injected;
    if (!supabase) { const { createSupabaseClient, loadSupabaseConfigFromEnv } = await import('../../supabase/client.js'); supabase = createSupabaseClient(loadSupabaseConfigFromEnv(env)); }
    const api = createEcommerceCoreApi({ source: createEcommerceSource({ supabase, merchantId }), store: createFileInputsStore(join(dir, 'ecommerce')), merchantId, historyScope: createHash('sha256').update(merchantId).digest('hex') });
    log('E-commerce: ON (/ecommerce/, own API /api/core/ecommerce, synced Shopify data read by the Core; missions and the agent are Growth functions, used only on demand; nothing is published or spent without a person)');
    return { host: createEcommerceHost(), api };
  } catch (e) { log(`E-commerce: NOT built (${e?.code ?? e?.message ?? e})`); return null; }
}

export async function buildGbp({ env, gate, hosted, log = console.log, contextOf = null }) {
  if (String(env.NORDLA_GBP_DRAFTS_MODULE ?? '') !== '1') return null;
  if (!hosted || !gate) { log('GBP drafts: NOT built (needs the hosted Core identity)'); return null; }
  try {
    const { createGbpHost } = await import('./gbp-host.js');
    const host = await createGbpHost({ gate, merchantId: hosted.merchantId, dataDir: hosted.dataDir, contextOf });
    log('GBP drafts: ON (review and approval only, nothing is published by Nordla)');
    return host;
  } catch (e) { log(`GBP drafts: NOT built (${e?.code ?? e?.message ?? e})`); return null; }
}

/** Nordla Core on this server: the merchant's core-decision.json + the decision journal in the data directory. Any problem (no config,
 *  a journal that does not verify) disables the Core with its reason and leaves China Sourcing working; the journal is never touched. */
export async function buildCore({ env, dir, merchantId, store, safety, log = () => {}, readers: injected = null, entitlements: entitlementsInjected = null, procurement = null, merchantIdentity = null, general = null, ecommerce = null, root = join(HERE, '..', '..', '..') }) {
  const { config, error } = await loadCoreConfig(env, root);
  if (!config) return { core: createCoreHttp({ runtime: null, configError: `CORE_NOT_CONFIGURED: ${error}`, store }), status: `Nordla Core OFF (${error})` };
  // the journal's guarantees need a volume on Railway (durability) and one service (one writer): refuse to record decisions where they would be lost
  const placement = checkJournalDeployment({ env, dir });
  if (!placement.ok) return { core: createCoreHttp({ runtime: null, configError: `${placement.code}: ${placement.reason}`, store }), status: `Nordla Core OFF (${placement.code})` };
  const runtime = createCoreRuntime({ merchantId, config, journal: createFileJournal({ merchantId, file: join(dir, 'core', 'decision-journal.jsonl') }) });
  try { await runtime.ready(); } catch (e) { return { core: createCoreHttp({ runtime: null, configError: e.code ? `${e.code}: ${e.message}` : 'JOURNAL_UNREADABLE', store }), status: `Nordla Core OFF: ${e.message}` }; }
  const externals = async () => { try { const g = await safety.get(); return g?.alerts ? { safety: g } : {}; } catch { return {}; } };
  const readers = { ...(injected ?? await buildReaders({ env, dir, merchantId, log })), procurement }; // injected: tests / the isolated demo (synthetic data) only
  const { createBrandingService, loadBrandProposal } = await import('../../core-pilot/branding.js');
  const { createCampaignService } = await import('../../core-pilot/campaign.js');
  let branding = null; // Branding needs the merchant's Nordla UUID (hosted mode); a local PC server has none: Branding is then "not connected", never a crash
  try { branding = createBrandingService({ merchantId, proposal: await loadBrandProposal(env, root), file: join(dir, 'core', 'brand-approved.json') }); } catch (e) { log(`Branding for the Core: NOT connected (${e.message}).`); }
  const campaigns = createCampaignService({ merchantId, branding, analytics: readers.analytics, file: join(dir, 'core', 'campaigns.jsonl'), env });
  let creation = null; // local visual (owner's photo + headline), only when the merchant's typography is configured; no provider, no network
  try { const { createCreationService, loadCreationConfig } = await import('../../core-pilot/creation.js'); const cfg = await loadCreationConfig(env, root); if (cfg) creation = createCreationService({ merchantId, config: cfg, branding, dir: join(dir, 'core', 'creations') }); } catch (e) { log(`Création (local visual): NOT connected (${e.message}).`); }
  let financeSso = buildFinanceSso(env, merchantId); let analyticsSso = buildAnalyticsSso(env, merchantId);
  // one key per module: the same value for Finance and Analyses is refused on both (no ticket can be replayed across audiences)
  if (financeSso && analyticsSso && ssoKeyReuseOf(financeSso.secret, { otherKeys: [analyticsSso.secret] })) { financeSso = null; analyticsSso = null; log('Nordla SSO: FINANCE_SSO_SECRET and ANALYTICS_SSO_SECRET must be different keys: both single sign-on links are OFF.'); }
  // ACTIVE modules of THIS merchant, read on each call (default deny). No Supabase configuration (local PC) = no entitlement reader = nothing opens.
  let entitlements = entitlementsInjected; // injected: tests only
  if (!entitlements) { try { const client = await import('../../supabase/client.js'); const supabase = client.createSupabaseClient(client.loadSupabaseConfigFromEnv(env)); entitlements = () => activeEntitlementsOf({ supabase, merchantId }); } catch { entitlements = null; } }
  return { core: createCoreHttp({ runtime, store, externals, ecommerce, ...readers, branding, campaigns, creation, financeSso, analyticsSso, merchantIdentity, merchantId, entitlements, general, env }), status: `Nordla Core ON for merchant ${merchantId} (owner rules: ${config.ownerRules.length || 'none configured'}); Finance ${readers.finance ? 'read-only' : 'not connected'}; Analytics ${readers.analytics ? 'read-only' : 'not connected'}` };
}

/** Read-only Finance and Analytics for the Core, on the SAME Supabase project and merchant as the sign-in (hosted mode only). Finance needs
 *  MERCHANT_TIMEZONE (no silent UTC). Analytics reports are rebuilt by Analytics' own report run (mode 'report': reads, writes no row)
 *  into a directory of this server's volume, at start then every ANALYTICS_REFRESH_HOURS (default 3); a failure is logged, never fatal. */
/** Finance dashboard single sign-on: FINANCE_PUBLIC_URL (https origin, no path) + FINANCE_SSO_SECRET (server-side only, 24+ characters). Anything missing or malformed: null (no dashboard link). */
export function buildFinanceSso(env, merchantId) {
  try {
    const u = new URL(String(env.FINANCE_PUBLIC_URL ?? '').trim()); const secret = String(env.FINANCE_SSO_SECRET ?? '');
    if (u.protocol !== 'https:' || u.pathname !== '/' || u.search || u.hash || u.username || u.password || !parseSsoKey(secret).ok) return null; // canonical base64url, 32 random bytes
    return { publicUrl: u.origin, secret, merchantId };
  } catch { return null; }
}

/** Analytics dashboard single sign-on: ANALYTICS_PUBLIC_URL (https origin, no path) + ANALYTICS_SSO_SECRET (server-side only, 24+ characters, distinct from the Finance and Growth ones). Otherwise null (the plain link, which asks for the access token). */
export function buildAnalyticsSso(env, merchantId) {
  try {
    const u = new URL(String(env.ANALYTICS_PUBLIC_URL ?? '').trim()); const secret = String(env.ANALYTICS_SSO_SECRET ?? '');
    const path = u.pathname.endsWith('/') ? u.pathname.slice(0, -1) : u.pathname; // '' (own domain) or '/analyses' (Analyses under the Nordla origin)
    if (u.protocol !== 'https:' || (path !== '' && path !== '/analyses') || u.search || u.hash || u.username || u.password || !parseSsoKey(secret).ok) return null; // canonical base64url, 32 random bytes
    // the server-side sales tiles call the Analytics service directly (the gateway needs a browser session), with the proxy secret
    const upstreamUrl = String(env.ANALYTICS_UPSTREAM_URL ?? '').trim(); const proxySecret = String(env.ANALYTICS_PROXY_SECRET ?? '').trim();
    const upstream = (() => { try { const v = new URL(upstreamUrl); return v.protocol === 'https:' && !v.search && !v.hash && !v.username && proxySecret.length >= 24 ? { url: v.origin, secret: proxySecret } : null; } catch { return null; } })();
    return { publicUrl: u.origin + path, secret, merchantId, ...(upstream ? { upstream } : {}) };
  } catch { return null; }
}

export async function buildReaders({ env, dir, merchantId, log = () => {}, schedule = true }) {
  if (!isHosted(env) || !String(env.SUPABASE_URL ?? '').trim()) return { finance: null, analytics: null };
  const { createSupabaseClient: client, loadSupabaseConfigFromEnv: cfg } = await import('../../supabase/client.js');
  const supabase = client(cfg(env)); const ref = (/^https:\/\/([a-z0-9]+)\./.exec(env.SUPABASE_URL) ?? [])[1] ?? 'supabase';
  const label = String(env.NORDLA_DATA_LABEL ?? '').trim() || `Supabase ${ref}`;
  let finance = null; let analytics = null;
  if (String(env.MERCHANT_TIMEZONE ?? '').trim()) {
    const { createSupabaseFinanceStore } = await import('../../finance/supabase-store.js');
    const { createFinanceReader } = await import('../../core-pilot/finance-reader.js');
    finance = createFinanceReader({ store: createSupabaseFinanceStore(supabase, { merchantId }), merchantId, timeZone: env.MERCHANT_TIMEZONE, source: `Finance · ${label}` });
    const { createAnalyticsReader } = await import('../../core-pilot/analytics-reader.js');
    const reportsDir = String(env.ANALYTICS_REPORTS_DIR ?? '').trim() || join(dir, '..', 'analytics-reports');
    await mkdir(reportsDir, { recursive: true });
    analytics = createAnalyticsReader({ reportsDir, merchantId, source: `Analytics · ${label}` });
    const refresh = async () => { try { const { runReport } = await import('../../report/index.js'); await runReport({ mode: 'report', env, supabase, outDir: reportsDir, log: () => {} }); log('Analytics reports refreshed for the Core.'); } catch (e) { log(`Analytics refresh FAILED (${e.code ?? 'ERROR'}): ${e.message} - answers say the data is unavailable or stale.`); } };
    if (schedule) { const first = setTimeout(refresh, 5_000); const every = setInterval(refresh, Math.max(1, Number(env.ANALYTICS_REFRESH_HOURS) || 3) * 3600_000); first.unref?.(); every.unref?.(); }
  } else log('Finance / Analytics for the Core: NOT connected (MERCHANT_TIMEZONE not set: no silent UTC).');
  return { finance, analytics };
}

/** Hosted on Railway, the whole data directory (cases, photos, workspace, Core journal, backups) must sit inside the attached volume; otherwise refuse to start
 *  (a loud failure at deploy beats supplier notes silently lost at the next one). Off Railway nothing is refused (checkJournalDeployment). */
export function assertDataOnVolume({ env, dir }) {
  const placement = checkJournalDeployment({ env, dir });
  if (!placement.ok) throw Object.assign(new Error(`DATA_NOT_ON_A_VOLUME: ${placement.reason}`), { code: 'DATA_NOT_ON_A_VOLUME' });
  return placement;
}

export async function startSourcingServer({ env = process.env, log = console.log, port = Number(env.SOURCING_PORT || (isHosted(env) ? env.PORT : '') || 8787), dir = DATA_DIR, fetchImpl, ecb = () => fetchEcb(), allowedHosts = [], services = null } = {}) {
  assertSourcingRuntime(); // China Sourcing requires Node 24
  // fail-closed, before any client is created. Required on Railway (every hosted deployment, as supabaseProjectPin already required); off Railway a
  // pin that is set is still checked. Not required for an off-Railway SOURCING_HOSTED run (local hosted runs and the hosted test servers).
  assertSupabaseProject(env, { hosted: onRailway(env) });
  const hosted = isHosted(env) ? hostedConfig(env) : null; // SOURCING_HOSTED=1: complete configuration or nothing starts (src/sourcing/server/hosted.js)
  if (hosted) { dir = hosted.dataDir; for (const h of hosted.allowedHosts) if (!allowedHosts.includes(h)) allowedHosts.push(h); }
  if (hosted) assertDataOnVolume({ env, dir }); // cases, photos, workspace and Core all live under this directory: on Railway outside the attached volume they would vanish at the next deploy
  if (hosted?.supabaseRef) log(`Supabase project check (${hosted.supabaseRef}): ${await verifyPinnedProject(env, hosted, fetchImpl ? { fetchImpl } : {})}`); // a key of another project refuses the start
  const host = hosted ? hosted.host : env.SOURCING_HOST || '127.0.0.1';
  await mkdir(dir, { recursive: true });
  const gate = hosted ? buildHostedGate(env, hosted, services) : null; // hosted: the Core identity is the ONLY sign-in (no development token)
  const token = gate ? null : await ensureToken(env, dir);
  const safety = createSafetyGateAdapter({ cacheDir: join(dir, 'safety-gate'), ...(fetchImpl ? { fetchImpl } : {}) });
  const mp = await loadMerchantProfile(env, join(HERE, '..', '..', '..')); const merchantProfile = mp.profile; // explicit choice (SOURCING_MERCHANT_ID / SOURCING_MERCHANT_PROFILE): no merchant is named in this code
  const store = createFileStore(join(dir, 'cases'));
  const merchantKey = hosted ? hosted.merchantId : merchantProfile?.merchantId ?? 'local';
  const financeHandoff = await buildFinanceHandoff({ env, merchantId: merchantKey, log }); // Stock/Achats -> Finance inbox (hosted + Supabase + MERCHANT_TIMEZONE), else null
  const procurementEvents = { sink: null }; // Stock / Achats audit outlet -> Notifications (set below when that module is on; null = nobody listens)
  const proc = await buildHostedProcurement({ dir, merchantId: merchantKey, env, log, financeHandoff, audit: async (e) => { await procurementEvents.sink?.(e); } }); // Stock / Achats on the same sign-in and volume; if it cannot open, Nordla runs without it
  const generalService = hosted ? await buildGeneralService({ env, log }) : null; // the common Général service (null unless NORDLA_GENERAL_MODULE=1): modules READ it, none rewrites it
  const merchantNameIdentity = hosted && !generalService ? await buildMerchantNameIdentity({ env, merchantId: merchantKey, log }) : null; // the dashboard title when the Général module is not there
  const ecommerce = await buildEcommerce({ env, gate, hosted, merchantId: merchantKey, dir, supabase: services?.ecommerceSupabase ?? null, log }); // optional, isolated: null unless NORDLA_ECOMMERCE_MODULE=1
  const core = await buildCore({ ecommerce: ecommerce?.api ?? null, env, dir, merchantId: merchantKey, store, safety, log, readers: services?.readers ?? null, entitlements: services?.entitlements ?? null, procurement: proc.assistant, general: generalService, merchantIdentity: generalService ? async () => { const t = { merchantId: merchantKey }; const name = (await generalService.contextFor({ tenant: t, module: 'core' })).profile.name; let context = null; try { const c = await generalService.contextFor({ tenant: t, module: 'sourcing' }); context = { activity: c.activity?.main ?? null, complementary: c.activity?.complementary ?? [], sellingModes: c.selling_modes?.modes ?? [], constraints: c.objectives?.constraints ?? null, places: (c.places ?? []).map((p) => ({ name: p.name, functions: p.functions, city: p.city })) }; } catch { context = null; } return { name, context }; } : merchantNameIdentity });
  let backups = null;
  const creator = await buildCreator({ env, gate, hosted, log }); // optional, isolated: null unless NORDLA_CREATOR_MODULE=1
  const preferencesService = hosted ? await buildPreferencesService({ env, log, generalService }) : null; // the person's saved language also reaches the Paramètres hub (below)
  const connections = await buildConnections({ env, gate, hosted, log, langOf: preferencesService ? ({ tenant, userId }) => preferencesService.languageOf({ tenant, userId }) : null }); // optional, isolated: null unless NORDLA_CONNECTIONS_MODULE=1
  const general = await buildGeneral({ env, gate, hosted, log, shellOf: connections?.settings ?? null, service: generalService }); // optional, isolated: null unless NORDLA_GENERAL_MODULE=1
  const preferences = await buildPreferences({ env, gate, hosted, log, service: preferencesService, shellOf: connections?.settings ? async ({ tenant, role, lang }) => (await import('../../settings-preferences/hub-i18n.js')).translateSettings(await connections.settings({ tenant, role }), lang) : null }); // optional, isolated: null unless NORDLA_PREFERENCES_MODULE=1
  const team = await buildTeam({ env, gate, hosted, log, shellOf: connections?.settings ?? null }); // optional, isolated: null unless NORDLA_TEAM_MODULE=1
  const security = await buildSecurity({ env, gate, hosted, log, shellOf: connections?.settings ?? null, services }); // optional, isolated: null unless NORDLA_SECURITY_MODULE=1
  const notifications = await buildNotifications({ env, gate, hosted, log, shellOf: connections?.settings ?? null, listConnections: connections?.listConnections ?? null, procurement: proc.procurement ?? null, onProcurementEvent: (fn) => { procurementEvents.sink = fn; } }); // optional, isolated: null unless NORDLA_NOTIFICATIONS_MODULE=1
  const marketingContext = generalService ? () => generalService.contextFor({ tenant: { merchantId: merchantKey }, module: 'marketing' }) : null;
  const videos = await buildVideos({ env, gate, hosted, log, contextOf: marketingContext }); // optional, isolated: null unless NORDLA_VIDEO_DRAFTS_MODULE=1
  const gbp = await buildGbp({ env, gate, hosted, log, contextOf: marketingContext }); // optional, isolated: null unless NORDLA_GBP_DRAFTS_MODULE=1
  const analyticsGatewayOn = Boolean(String(env.ANALYTICS_UPSTREAM_URL ?? '').trim() && String(env.ANALYTICS_PROXY_SECRET ?? '').trim()); // Analyses under /analyses/ on the Core origin (its own service, NORDLA_MODULE_BASE=/analyses/)
  const growthGatewayOn = Boolean(String(env.GROWTH_UPSTREAM_URL ?? '').trim() && String(env.GROWTH_PROXY_SECRET ?? '').trim()); // Growth under /growth/ on the Core origin (its service, NORDLA_MODULE_BASE=/growth/)
  const financeGateway = gate && ((env.FINANCE_UPSTREAM_URL && env.FINANCE_PROXY_SECRET) || analyticsGatewayOn || growthGatewayOn) ? createGateway({ publicOrigin: hosted.origin, services: { finance: { enabled: Boolean(env.FINANCE_UPSTREAM_URL && env.FINANCE_PROXY_SECRET), upstream: env.FINANCE_UPSTREAM_URL, secret: env.FINANCE_PROXY_SECRET ? requiredProxySecret(env, 'FINANCE_PROXY_SECRET') : undefined }, analytics: { enabled: analyticsGatewayOn, upstream: env.ANALYTICS_UPSTREAM_URL, secret: analyticsGatewayOn ? requiredProxySecret(env, 'ANALYTICS_PROXY_SECRET') : undefined, token: analyticsGatewayOn ? String(env.ANALYTICS_ACCESS_TOKEN ?? '') || undefined : undefined }, growth: { enabled: growthGatewayOn, upstream: env.GROWTH_UPSTREAM_URL, secret: growthGatewayOn ? requiredProxySecret(env, 'GROWTH_PROXY_SECRET') : undefined } }, authorize: async (req, key) => { const a = await gate.authorize(req); return a.ok ? { ok: true, ...(key === 'analytics' ? { identity: a.access } : {}) } : { ok: false, status: a.status, code: a.body?.error ?? 'SESSION_REQUIRED' }; } }) : null; // Finance under /finance/* on the Core origin (src/shared/nordla-gateway.js); analytics and growth stay closed here
  const app = createSourcingApp({ market: services?.market ?? createMarketRadar({ env, ecb, ...(fetchImpl ? { fetchImpl } : {}) }), financeGateway, redirect: hosted ? { canonicalOrigin: hosted.origin, legacyHosts: hosted.legacyHosts } : null, release: releaseOf(env),accessJournal: createAccessJournal({ file: join(dir, 'core', 'access-journal.jsonl') }), backupStatus: () => backups?.status() ?? null, gate, core: core.core, procurement: proc.handler, creator, gbp, videos, ecommerce: ecommerce?.host ?? null, connections, general, security, team, notifications, preferences, workspace: createFileWorkspaceStore(join(dir, 'cases')), merchantProfile, voiceDir: env.SOURCING_VOICE_DIR || join(HERE, '..', '..', '..', 'data', 'local', 'voice-bench'), token, store, photos: createFilePhotoStore(join(dir, 'photos')), audio: createSupplierAudioFromEnv({ env, dir: join(dir, 'audio'), store, log, ...(fetchImpl ? { fetchImpl } : {}) }), safety, ecb, ai: env.SOURCING_VISION_PROVIDER === 'anthropic' && env.ANTHROPIC_API_KEY ? createVisionProvider({ apiKey: env.ANTHROPIC_API_KEY }) : createDisabledProvider(), allowedHosts: (() => { for (const h of (env.SOURCING_ALLOWED_HOSTS ?? '').split(',').map((x) => x.trim()).filter(Boolean)) if (!allowedHosts.includes(h)) allowedHosts.push(h); return allowedHosts; })(), uiDir: join(HERE, '..', 'ui'), coreDir: join(HERE, '..', 'core') });
  const server = http.createServer(app.handler);
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(port, host, resolve); });
  const addr = server.address();
  log(`China Sourcing field mode: http://${host === '0.0.0.0' ? 'localhost' : host}:${addr.port}   (${hosted ? `HOSTED for ${hosted.origin}: Core identity sign-in (module sourcing, merchant ${hosted.merchantId}), Supabase project ${hosted.supabaseRef ?? 'not pinned'}, no development token` : host === '127.0.0.1' ? 'loopback only' : `listening on ${host}: token required`})`);
  log(merchantProfile ? `Merchant profile: ${merchantProfile.merchantId} (${mp.source === 'FILE' ? 'file' : 'config/merchants'}), status ${merchantProfile.status ?? 'n/a'}` : `No merchant profile loaded${mp.error ? ` (${mp.error})` : ''}: the fit checklist will say so. Set SOURCING_MERCHANT_ID to choose one.`);
  log(core.status);
  log(proc.status);
  log(`Process: Node ${process.versions.node}, uid ${process.getuid?.() ?? 'n/a'}${process.getuid?.() === 0 ? ' (ROOT: the image entrypoint was bypassed - see deploy/sourcing/Dockerfile)' : ''}, data ${dir}.`);
  log(`Access: ${hosted ? 'Nordla session (sign-in)' : env.SOURCING_TOKEN && env.SOURCING_TOKEN.length >= 24 ? 'token from SOURCING_TOKEN' : `token in ${join(dir, 'token.txt')}`} (never printed). Cases: ${join(dir, 'cases')}. Nothing is published or sent anywhere.`);
  backups = scheduleBackups({ env, dir, log });
  server.on('close', () => { backups.stop(); Promise.resolve(proc.close?.()).catch(() => { /* a pool that is already gone */ }); }); // release the Stock / Achats store (a PostgreSQL pool, if one was asked for)
  return { server, token, safety, port: addr.port, backups };
}

async function dirBytes(d) { let n = 0; for (const e of await readdir(d, { withFileTypes: true }).catch(() => [])) { const p = join(d, e.name); n += e.isDirectory() ? await dirBytes(p) : (await stat(p).catch(() => ({ size: 0 }))).size; } return n; }

/** Daily encrypted backup of the whole data directory (cases, photos, Core journal) + its off-server copy, when configured
 *  (SOURCING_BACKUP_PASSPHRASE + SOURCING_BACKUP_BUCKET + SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY). Local archives go to
 *  SOURCING_BACKUP_DIR (default: next to the data directory, never inside it). A failure is logged and retried next run: it never stops
 *  the service and never touches the data. Without that configuration nothing runs and the log says so. */
export function scheduleBackups({ env, dir, log, run = null, firstDelayMs = 10 * 60_000, everyMs = 24 * 3600_000, retryMs = 60 * 60_000, now = () => Date.now() }) {
  // Owner-key mode (preferred): the volume is sealed for the owner's PUBLIC key and handed to the backup service; no passphrase on this server.
  const pushMode = !run && !String(env.SOURCING_BACKUP_PASSPHRASE ?? '').trim() && Boolean(String(env.NORDLA_BACKUP_PUBLIC_KEY ?? '').trim() && String(env.NORDLA_BACKUP_PUSH_URL ?? '').trim() && String(env.NORDLA_BACKUP_PUSH_TOKEN ?? '').trim());
  if (pushMode) run = async () => { const r = await (await import('../../backup/push.js')).pushVolumeBackup({ dir, env }); return { files: r.files, offsite: r.stored ?? 'the backup service' }; };
  if (!pushMode && (!String(env.SOURCING_BACKUP_PASSPHRASE ?? '').trim() || !String(env.SOURCING_BACKUP_BUCKET ?? '').trim())) { log('Backups: NOT scheduled (neither NORDLA_BACKUP_PUBLIC_KEY + NORDLA_BACKUP_PUSH_URL + NORDLA_BACKUP_PUSH_TOKEN, nor SOURCING_BACKUP_PASSPHRASE + SOURCING_BACKUP_BUCKET).'); return { stop: () => {}, runNow: async () => null, status: () => ({ configured: false }) }; }
  // what an outside monitor needs (GET /healthz/backup): times and counts only, never a file name, a path or a key
  const state = { configured: true, started_at: now(), last_success_at: null, last_failure_at: null, consecutive_failures: 0, last_error_code: null };
  const out = String(env.SOURCING_BACKUP_DIR ?? '').trim() || join(dir, '..', 'sourcing-backups');
  // the local copies share the data volume (1 GB on the pilot): few of them (history lives off-server), and never when they could fill it
  const keep = Math.min(30, Math.max(1, Number.parseInt(env.SOURCING_BACKUP_KEEP ?? '3', 10) || 3));
  const once = run ?? (async () => {
    const size = await dirBytes(dir); const fs = await statfs(dir);
    const free = fs.bavail * fs.bsize; const need = 2 * size + 64 * 1024 * 1024; // the new archive (compressed, <= size) + head room
    if (free < need) throw Object.assign(new Error(`not enough free space on the volume (${Math.round(free / 1e6)} MB free, ${Math.round(need / 1e6)} MB needed): nothing written; enlarge the volume or lower SOURCING_BACKUP_KEEP`), { code: 'BACKUP_LOW_SPACE' });
    return (await import('../../../tools/sourcing-backup.mjs')).backupAndShip(dir, out, { env, keep });
  });
  // a failed run (bucket unreachable, quota, low space) is retried after `retryMs` instead of waiting a whole day: one pending retry at a time
  let retry = null;
  const runNow = async () => {
    try { const r = await once(); Object.assign(state, { last_success_at: now(), consecutive_failures: 0, last_error_code: null }); log(`Backup OK: ${r.files} file(s), copied off-server as ${r.offsite}${r.isolated ? ' and to the isolated immutable store' : ''}.`); return r; } catch (e) {
      Object.assign(state, { last_failure_at: now(), consecutive_failures: state.consecutive_failures + 1, last_error_code: String(e.code ?? 'ERROR').slice(0, 64) });
      if (!retry) { retry = setTimeout(() => { retry = null; runNow(); }, retryMs); retry.unref?.(); }
      log(`Backup FAILED (${e.code ?? 'ERROR'}): ${e.message} - retried in ${Math.round(retryMs / 60_000)} min; the data is untouched.`); return null;
    }
  };
  const first = setTimeout(runNow, firstDelayMs); const every = setInterval(runNow, everyMs); first.unref?.(); every.unref?.();
  if (pushMode) log(`Backups: every ${Math.round(everyMs / 3600_000)} h, first in ${Math.round(firstDelayMs / 60_000)} min, volume sealed for the owner's public key and sent to the backup service (no passphrase on this server).`);
  else log(`Backups: every ${Math.round(everyMs / 3600_000)} h, first in ${Math.round(firstDelayMs / 60_000)} min, ${keep} local copies in ${out}, off-server bucket ${env.SOURCING_BACKUP_BUCKET}, isolated immutable copy ${String(env.SOURCING_BACKUP_B2_BUCKET_ID ?? '').trim() ? 'ON' : 'OFF'}.`);
  return { stop: () => { clearTimeout(first); clearInterval(every); clearTimeout(retry); retry = null; }, runNow, status: () => ({ ...state }) };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const { safety } = await startSourcingServer();
  safety.refresh({ maxReports: Number(process.env.SOURCING_SAFETY_REPORTS || 26) }).then((r) => console.log(r.ok ? `Safety Gate cache refreshed (${r.added} new report(s)).` : `Safety Gate refresh failed (${r.error}): cached data, if any, stays CACHED - never shown as live.`));
}
