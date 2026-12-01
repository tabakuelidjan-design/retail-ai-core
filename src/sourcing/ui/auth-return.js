// Return from a Supabase Auth e-mail link (invitation, password recovery, e-mail confirmation). The provider sends the person back to the
// redirect address it allows, or to the project's Site URL (this root page) when that address is not on its list or none was given (the
// dashboard "Invite user" never gives one). Either way the result is in the URL FRAGMENT: #access_token=...&type=invite|recovery, or
// #error=...&error_code=otp_expired. The only page that consumes it is /reset-password (choose a password). This module is imported FIRST by
// app.js: it takes the fragment out of the address bar at once, then forwards it to /reset-password when this server offers that page;
// otherwise it is dropped. The fragment never reaches a server, a log or local storage.
export const RESET_PATH = '/reset-password';
const LINK_TYPES = new Set(['invite', 'recovery', 'signup', 'magiclink', 'email_change']);

/** The fragment to forward to /reset-password, or null when the address is not a return from an Auth e-mail link. Pure. */
export function authReturnFragment(hash) {
  const raw = String(hash ?? '').replace(/^#/, '');
  if (!raw || raw.length > 8192) return null;
  const f = new URLSearchParams(raw);
  if (f.get('access_token')) return LINK_TYPES.has(f.get('type') ?? '') ? raw : null;
  if (f.get('error_code') || (f.get('error') && f.get('error_description'))) return raw;
  return null;
}

/** 'NONE' (not a link return), 'FORWARDED' (sent to /reset-password) or 'DROPPED' (recovery page not offered by this server). */
export async function forwardAuthReturn({ location, history, fetchImpl, timeoutMs = 4000 }) {
  const frag = authReturnFragment(location?.hash);
  if (!frag || location.pathname === RESET_PATH) return 'NONE';
  history.replaceState(null, '', `${location.pathname}${location.search ?? ''}`); // out of the address bar before anything else
  let offered = false;
  const c = new AbortController(); const t = setTimeout(() => c.abort(), timeoutMs);
  try {
    const r = await fetchImpl('/api/auth/session', { credentials: 'same-origin', headers: { accept: 'application/json' }, signal: c.signal });
    offered = r.ok && (await r.json())?.recovery === true;
  } catch { offered = false; } finally { clearTimeout(t); }
  if (!offered) return 'DROPPED';
  location.replace(`${RESET_PATH}#${frag}`);
  return 'FORWARDED';
}

if (typeof window !== 'undefined' && window.location && typeof window.fetch === 'function') {
  await forwardAuthReturn({ location: window.location, history: window.history, fetchImpl: window.fetch.bind(window) });
}
