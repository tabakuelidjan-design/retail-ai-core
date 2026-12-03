// The merchant's name for the Core dashboard title, read (read only) from the merchant record Nordla already holds (`merchants.name`, the one the Shopify
// connection created) when the Général module is not there to say it. It reads ONE row of the signed-in merchant (the server's own merchant id, never a
// value from the request) and returns the name only: no activity, no places, nothing else. Unreadable or empty = null (the dashboard then shows its generic title).
const TTL_MS = 5 * 60_000;

/** @returns {() => Promise<{ name: string, context: null } | null>} the shape the Core's merchantIdentity expects */
export function createMerchantNameIdentity({ supabase, merchantId, now = () => Date.now() }) {
  let cache = null;
  return async () => {
    if (!supabase || !merchantId) return null;
    if (cache && now() - cache.at < TTL_MS) return cache.value;
    let value = null;
    try {
      const rows = await supabase.select('merchants', { select: 'name', id: `eq.${merchantId}`, limit: '1' });
      const name = String(rows?.[0]?.name ?? '').trim().slice(0, 80);
      value = name ? { name, context: null } : null;
    } catch { value = null; }
    cache = { at: now(), value };
    return value;
  };
}

/** Hosted only, on the Supabase connection the server already has; null when it is not configured (nothing is shown rather than a guess). */
export async function buildMerchantNameIdentity({ env, merchantId, log = () => {} }) {
  try {
    const { createSupabaseClient, loadSupabaseConfigFromEnv } = await import('../../supabase/client.js');
    return createMerchantNameIdentity({ supabase: createSupabaseClient(loadSupabaseConfigFromEnv(env)), merchantId });
  } catch (e) { log(`Core title: merchant name NOT read (${e.code ?? 'ERROR'}); the dashboard keeps its generic title.`); return null; }
}
