// Real-world wiring shared by the CLI and the dashboard server: tenant (Nordla identity) + Supabase + Retail Core loading, and
// Shopify as an OPTIONAL connector. The tenant comes from the shared resolver (ADR 0003): NORDLA_MERCHANT_ID only - Shopify never
// identifies the merchant (C6-F). Nothing here contacts Shopify at startup; the connector verifies its shop on first real use.
// Tests inject `supabase` / `createShopifyClient` / `log`; production passes nothing.

import { assertSupabaseProject } from '../supabase/project-guard.js';
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { mergeConfig } from '../metrics/config.js';
import { buildLedger } from '../metrics/ledger.js';
import { loadDataset } from '../metrics/load.js';
import { localMidnight } from '../metrics/windows.js';
import { createShopifyClient, loadShopifyConfigFromEnv } from '../shopify/client.js';
import { SHOP_QUERY } from '../shopify/queries.js';
import { readCoverage } from '../sync/history.js';
import { createSupabaseClient, loadSupabaseConfigFromEnv } from '../supabase/client.js';
import { resolveTenant } from '../tenant/index.js';
import { createConnectorRepository } from '../tenant/connectors.js';
import { createShopifyConnector, DEFAULT_SHOPIFY_TIMEOUT_MS, shopifyPathAvailable } from '../connectors/shopify.js';
import { createShopifyCredentialResolver } from '../provider-connections/shopify-credentials.js';
import { createProviderConnectionsRuntime } from '../provider-connections/runtime.js';
import { createRetailAccess } from './retail-access.js';
import { createSupabaseFinanceStore } from './supabase-store.js';
import { createNarrowIssuePathFromEnv } from './runtime/narrow-config.js';

/** Sales-source connector kinds: their presence means the merchant's sales come from a synced source. */
export const SALES_CONNECTOR_KINDS = Object.freeze(['shopify', 'woocommerce', 'prestashop', 'odoo']);

/**
 * The Finance tenant, shared by the dashboard and the CLI: NORDLA_MERCHANT_ID through the shared resolver, nothing else (no Shopify,
 * whatever credentials or flags are present). Logs the tenant and its source (never a secret).
 */
export async function resolveFinanceTenant({ env = process.env, supabase, log = console.log }) {
  const tenant = await resolveTenant({ supabase, env });
  log(`Finance tenant: ${tenant.merchant.name} (tenant source = ${tenant.source})`);
  return tenant;
}

/**
 * @param {{ env?: Record<string, string|undefined>, supabase?: object, createShopifyClient?: typeof createShopifyClient,
 *           log?: (line: string) => void, shopifyTimeoutMs?: number }} [deps]
 */
export async function createRuntime({ env = process.env, supabase: injectedSupabase, createShopifyClient: createClient = createShopifyClient, shopifyCredentialsFor = null, log = console.log, shopifyTimeoutMs = DEFAULT_SHOPIFY_TIMEOUT_MS } = {}) {
  if (!injectedSupabase || env.FINANCE_HOSTED) assertSupabaseProject(env, { hosted: Boolean(env.FINANCE_HOSTED) || undefined }); // fail-closed before the client is created
  const supabase = injectedSupabase ?? createSupabaseClient(loadSupabaseConfigFromEnv(env));
  const connectors = createConnectorRepository({ supabase });
  const tenant = await resolveFinanceTenant({ env, supabase, log });
  const merchant = { id: tenant.merchantId, name: tenant.merchant.name };

  // Optional Shopify connector: never contacted here; it verifies its shop against this tenant on first real use.
  // Shopify reads for this merchant: its own OAuth connection (Vault), or the legacy global setup only if it is explicitly the legacy merchant.
  const defaultShopifyCredentials = createShopifyCredentialResolver({ connectorRepository: connectors, tokenManagerFor: () => createProviderConnectionsRuntime({ supabase, env }).tokenManager });
  const shopify = createShopifyConnector({ env, merchantId: merchant.id, connectors, credentialsFor: shopifyCredentialsFor ?? defaultShopifyCredentials, createClient, timeoutMs: shopifyTimeoutMs });

  const retailConfig = mergeConfig(existsSync('data/local/marketing-policy.json') ? JSON.parse(await readFile('data/local/marketing-policy.json', 'utf8')) : {});
  const timeZone = env.MERCHANT_TIMEZONE || 'UTC';
  // Database mode: the service-role store by default. FINANCE_RUNTIME_DB=narrow-pilot routes getDocument and issueDocument through
  // the least-privilege role; a failed identity check stops the start-up here (no fallback to the service client).
  const narrow = await createNarrowIssuePathFromEnv({ env, merchantId: merchant.id, log });
  const serviceStore = createSupabaseFinanceStore(supabase, { merchantId: merchant.id, narrowIssuePath: narrow?.path ?? null });
  // PILOT: in narrow mode the legal archive's database rows (artifacts, seller versions, events) go through the archive role; the PDF/XML bytes stay in storage
  const store = narrow?.archive ? { ...serviceStore, ...narrow.archive } : serviceStore;

  const loadRetail = async (sinceDate) => {
    // Lower bound of the load: the start of the merchant's first day (local midnight), else an instant 400 days back (a technical look-back, not a business date).
    const since = sinceDate ? localMidnight(sinceDate, timeZone) : new Date(Date.now() - 400 * 86_400_000);
    // PILOT: the ledger read goes through the reader role in narrow mode (same tables, same loader, merchant from the login)
    const data = await loadDataset(narrow ? narrow.path.read : supabase, merchant.id, { since });
    return { data, ledger: buildLedger(data, { config: retailConfig }) };
  };
  const listOrderRefs = async () => {
    const rows = await supabase.selectAll('orders', { select: 'id,source_id', merchant_id: `eq.${merchant.id}` });
    return new Map(rows.map((r) => [r.id, String(r.source_id ?? '').split('/').pop()]));
  };
  /** True when the merchant has at least one sales-source connector (a Supabase read, no provider call). */
  // The tenant's sales source, as the sync pill shows it: NONE (no sales connector at all), NOT_CONFIGURED (only connectors that
  // Finance runs itself and whose credentials are missing here - Shopify), ACTIVE otherwise.
  const salesSource = async () => {
    const kinds = new Set((await connectors.listForMerchant(merchant.id)).map((c) => c.kind).filter((k) => SALES_CONNECTOR_KINDS.includes(k)));
    if (!kinds.size) return 'NONE';
    const shopifyOk = kinds.has('shopify') ? await shopifyPathAvailable({ env, merchantId: merchant.id, credentialsFor: shopifyCredentialsFor ?? defaultShopifyCredentials }) : false;
    return [...kinds].some((k) => (k === 'shopify' ? shopifyOk : true)) ? 'ACTIVE' : 'NOT_CONFIGURED';
  };
  const hasSalesSource = async () => (await salesSource()) !== 'NONE';
  const retail = createRetailAccess({ loadRetail, listOrderRefs, timeZone });
  return { shopify, supabase, merchant, tenant, connectors, salesSource, hasSalesSource, retailConfig, timeZone, store, retail, loadRetail, listOrderRefs, retailHistory: () => readCoverage(), dbMode: narrow ? 'narrow-pilot' : 'service', narrowPool: narrow?.pool ?? null };
}
