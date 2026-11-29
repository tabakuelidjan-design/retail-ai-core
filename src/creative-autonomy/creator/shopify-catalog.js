// The Creator's product picker over a REAL Shopify connector (src/connectors/shopify.js): the tenant's ACTIVE products and their variants, READ ONLY.
// The same connector later serves the verified source photo (product-media.js), so what the owner picks here is exactly what the pipeline resolves.
// It asks for nothing but id / title / status / variant title and price: no customer, order, e-mail, cost, stock or metafield. The query is one read query that fits Shopify's
// single-request cost limit (20 products x 20 variants + the shop currency); a longer catalog is read page by page up to a cap, with a short cache so the screen never hammers Shopify.
export const CATALOG_PAGE = 20;
export const CATALOG_VARIANTS = 20;
export const CATALOG_MAX_PRODUCTS = 200;
export const CREATOR_CATALOG_QUERY = `query NordlaCreatorCatalog($first: Int!, $after: String) { shop { currencyCode } products(first: $first, after: $after, query: "status:active") { nodes { id title status variants(first: ${CATALOG_VARIANTS}) { nodes { id title price } } } pageInfo { hasNextPage endCursor } } }`;

export class CatalogUnavailable extends Error {
  constructor(reason) { super(`the product catalog is unavailable: ${reason}`); this.name = 'CatalogUnavailable'; this.code = 'CATALOG_UNAVAILABLE'; }
}
const tidy = (t) => String(t ?? '').replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 200);
const money = (price, currency) => {
  const n = Number(price); if (typeof price !== 'string' || !Number.isFinite(n) || n < 0) return '';
  const fixed = n.toFixed(2); return currency === 'EUR' ? `${fixed.replace('.', ',')} €` : `${fixed} ${currency ?? ''}`.trim();
};

/** @returns {() => Promise<{product_id, title, variants: {variant_id, title, price}[]}[]>} the `catalog` function of createCreatorApp. */
export function createShopifyCatalog({ shopify, now = () => Date.now(), ttlMs = 60_000 }) {
  let cached = null;
  return async function catalog() {
    if (cached && now() - cached.at < ttlMs) return cached.list;
    if (shopify?.kind !== 'shopify' || typeof shopify.graphql !== 'function') throw new CatalogUnavailable('no Shopify connector');
    let list;
    try {
      if (typeof shopify.state === 'function') { const st = await shopify.state(); if (st === 'NOT_CONFIGURED') throw new CatalogUnavailable('Shopify is not configured'); }
      const out = []; let after = null; let currency = null;
      for (let page = 0; page < Math.ceil(CATALOG_MAX_PRODUCTS / CATALOG_PAGE); page += 1) {
        const data = await shopify.graphql(CREATOR_CATALOG_QUERY, { first: CATALOG_PAGE, after });
        currency = data?.shop?.currencyCode ?? currency;
        for (const p of data?.products?.nodes ?? []) {
          if (p?.status !== 'ACTIVE' || typeof p.id !== 'string') continue;
          const variants = (p.variants?.nodes ?? []).filter((v) => typeof v?.id === 'string').map((v) => ({ variant_id: v.id, title: tidy(v.title), price: money(v.price, currency) }));
          if (variants.length) out.push({ product_id: p.id, title: tidy(p.title), variants });
        }
        if (!data?.products?.pageInfo?.hasNextPage || out.length >= CATALOG_MAX_PRODUCTS) break;
        after = data.products.pageInfo.endCursor;
      }
      list = out.slice(0, CATALOG_MAX_PRODUCTS).sort((a, b) => a.title.localeCompare(b.title, 'fr'));
    } catch (e) {
      if (e instanceof CatalogUnavailable) throw e;
      throw new CatalogUnavailable('Shopify did not answer'); // the provider's message may carry parameters: never repeated
    }
    cached = { at: now(), list };
    return list;
  };
}
