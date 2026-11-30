// Minimal Shopify Admin GraphQL client. No SDK dependency - just fetch.
// Read-only by contract: this module never issues a mutation. If a future
// change needs one, it belongs in its own reviewed module, not here.
//
// Auth: apps created via the Shopify Dev Dashboard (mandatory for all new
// custom apps since 2026-01-01) authenticate with the OAuth 2.0 client
// credentials grant - there is no long-lived static token to copy from the
// UI anymore. See docs/security/shopify-auth.md for the full explanation
// and setup steps.

import { SHOPIFY_DEFAULT_API_VERSION } from './api-version.js';

export class ShopifyConfigError extends Error {}

export function loadShopifyConfigFromEnv(env = process.env) {
  const shopDomain = env.SHOPIFY_SHOP_DOMAIN;
  const clientId = env.SHOPIFY_CLIENT_ID;
  const clientSecret = env.SHOPIFY_CLIENT_SECRET;
  const apiVersion = env.SHOPIFY_API_VERSION || SHOPIFY_DEFAULT_API_VERSION;

  if (!shopDomain) throw new ShopifyConfigError('SHOPIFY_SHOP_DOMAIN is not set');
  if (!clientId) throw new ShopifyConfigError('SHOPIFY_CLIENT_ID is not set');
  if (!clientSecret) throw new ShopifyConfigError('SHOPIFY_CLIENT_SECRET is not set');

  return { shopDomain, clientId, clientSecret, apiVersion };
}

// Refresh this many seconds before actual expiry, so a slow request never
// straddles the token's real cutoff.
const TOKEN_REFRESH_SKEW_SECONDS = 60;

/** The store refuses this app: the merchant must reconnect it. Carries a stable code, never a secret. */
function reauthRequired(status, where) {
  return Object.assign(new Error(`Shopify ${where} HTTP ${status}: reconnectez la boutique (accès refusé).`), { code: 'REAUTH_REQUIRED', status });
}

/**
 * Exchanges client_id/client_secret for a short-lived Admin API access
 * token via the client credentials grant. Only works when the app and the
 * target store are in the same Shopify organization (Dev Dashboard apps
 * are org-scoped by design).
 */
async function requestAccessToken(config, fetchImpl) {
  const res = await fetchImpl(`https://${config.shopDomain}/admin/oauth/access_token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'client_credentials',
      client_id: config.clientId,
      client_secret: config.clientSecret,
    }),
  });

  if (!res.ok) {
    // 401/403 here = the app's credentials were refused (revoked or rotated): only the merchant can fix that.
    if (res.status === 401 || res.status === 403) throw reauthRequired(res.status, 'token exchange');
    const body = await res.text().catch(() => '');
    // Deliberately not including client_secret in the error - it's already
    // in the request, but never echo it back into logs.
    throw new Error(`Shopify token exchange HTTP ${res.status}: ${body.slice(0, 300)}`);
  }

  const json = await res.json();
  if (!json.access_token) {
    throw new Error('Shopify token exchange succeeded but returned no access_token');
  }
  return { accessToken: json.access_token, expiresInSeconds: json.expires_in ?? 0 };
}

/**
 * Create a Shopify Admin GraphQL client bound to one shop, using the client
 * credentials grant. Tokens are fetched lazily and cached in memory only -
 * never persisted, never logged.
 * @param {{shopDomain: string, clientId: string, clientSecret: string, apiVersion: string}} config
 * @param {{fetchImpl?: typeof fetch}} [deps] injectable fetch for tests
 */
export function createShopifyClient(config, deps = {}) {
  const fetchImpl = deps.fetchImpl ?? fetch;
  const endpoint = `https://${config.shopDomain}/admin/api/${config.apiVersion}/graphql.json`;

  let cachedToken = null;
  let cachedTokenExpiresAt = 0; // epoch ms
  let renewedToken = null; // per-merchant: the token obtained by a silent renewal, used from then on by this client
  let renewing = null; // single-flight: concurrent refusals share ONE renewal

  async function getValidAccessToken() {
    // Per-merchant path: the token was obtained from Vault by the caller (server side) and is used as is. Global path: client credentials.
    if (renewedToken) return renewedToken;
    if (config.accessToken) return config.accessToken;
    const now = Date.now();
    if (cachedToken && now < cachedTokenExpiresAt) return cachedToken;

    const { accessToken, expiresInSeconds } = await requestAccessToken(config, fetchImpl);
    cachedToken = accessToken;
    cachedTokenExpiresAt = now + Math.max(0, expiresInSeconds - TOKEN_REFRESH_SKEW_SECONDS) * 1000;
    return cachedToken;
  }

  /** One renewal for every request that was refused with the same token (single-flight). A renewal that fails propagates its own state. */
  function renewOnce(usedToken) {
    if (renewedToken && renewedToken !== usedToken) return Promise.resolve(); // someone already renewed past the refused token
    if (!renewing) {
      renewing = Promise.resolve().then(() => deps.renewAccessToken()).then((token) => { renewedToken = token; }).finally(() => { renewing = null; });
    }
    return renewing;
  }

  async function graphql(query, variables = {}, { retried = false } = {}) {
    const accessToken = await getValidAccessToken();

    const res = await fetchImpl(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Shopify-Access-Token': accessToken,
      },
      body: JSON.stringify({ query, variables }),
    });

    if (res.status === 401 && deps.renewAccessToken && !retried) {
      await renewOnce(accessToken); // refused: renew once (a state error from the renewal is thrown as is), then retry this request once
      return graphql(query, variables, { retried: true });
    }
    // Global path (client credentials): a refused token is dropped from the cache at once - never reused until its stated expiry. One fresh
    // token and one retry; a store that still refuses is REAUTH_REQUIRED (the next call asks for a new token again).
    if (res.status === 401 && !deps.renewAccessToken && !config.accessToken) {
      if (cachedToken === accessToken) { cachedToken = null; cachedTokenExpiresAt = 0; }
      if (!retried) return graphql(query, variables, { retried: true });
      throw reauthRequired(401, 'GraphQL');
    }

    if (!res.ok) {
      const body = await res.text().catch(() => '');
      throw new Error(`Shopify GraphQL HTTP ${res.status}: ${body.slice(0, 500)}`);
    }

    const json = await res.json();
    if (json.errors && json.errors.length > 0) {
      throw new Error(`Shopify GraphQL errors: ${JSON.stringify(json.errors)}`);
    }
    return json.data;
  }

  return { graphql };
}
