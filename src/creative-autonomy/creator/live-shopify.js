// Nordla Créateur — LIVE_LOCAL: the Shopify access of the local, single-shop (HABB) Creator. READ ONLY: the only calls are GraphQL QUERIES (the catalog picker and the variant photo
// resolution). No mutation can pass: a document that is not a plain `query` is refused before it leaves the process. The credentials are read from a private env file by the SERVER
// and never reach the browser, a log or a response.
import { createShopifyClient, loadShopifyConfigFromEnv } from '../../shopify/client.js';

/** Parses `KEY=value` lines of an env file and keeps ONLY the Shopify variables. */
export function loadShopifyEnv(text) {
  const env = {};
  for (const line of String(text).split(/\r?\n/)) {
    const m = /^\s*(SHOPIFY_[A-Z_]+)\s*=\s*(.*?)\s*$/.exec(line);
    if (m) env[m[1]] = m[2].replace(/^(['"])(.*)\1$/, '$2');
  }
  loadShopifyConfigFromEnv(env); // throws ShopifyConfigError (names only, never values) when one is missing
  return env;
}

const isPlainQuery = (doc) => /^\s*(query\b|\{)/.test(String(doc)) && !/\bmutation\b|\bsubscription\b/.test(String(doc));

/** The `shopify` object the creative route and the catalog expect: { kind, merchantId, state(), graphql(query, variables) }. */
export function createLiveShopify({ env, merchantId, fetchImpl = fetch }) {
  let client = null;
  const get = () => { client ??= createShopifyClient(loadShopifyConfigFromEnv(env), { fetchImpl }); return client; };
  return {
    kind: 'shopify', merchantId,
    async state() { return 'CONFIGURED'; },
    async graphql(query, variables) {
      if (!isPlainQuery(query)) throw Object.assign(new Error('LIVE_LOCAL Shopify access is read only'), { code: 'SHOPIFY_READ_ONLY' });
      return get().graphql(query, variables);
    },
  };
}
