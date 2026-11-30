// The ONE default Shopify Admin API version of Nordla (used when SHOPIFY_API_VERSION / NORDLA_SHOPIFY_API_VERSION is not set).
// 2026-10 = latest stable on 2026-11-30 (publicApiVersions: 2026-01, 2026-04, 2026-07, 2026-10 supported; 2027-01 release candidate).
// Checked on the live HABB shop the same day: the 13 Core sync queries answer identically at 2026-07 and 2026-10 (read-only check).
// Shopify supports a stable version for about 12 months: move this forward (and re-run the check) before 2027-10.
export const SHOPIFY_DEFAULT_API_VERSION = '2026-10';
