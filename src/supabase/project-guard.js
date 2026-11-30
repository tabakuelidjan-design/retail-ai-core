// Supabase PROJECT guard for the Core sync, Finance and Analytics (fail-closed, before any database access).
//
// It reuses the existing check of the Sourcing hosted server (supabaseProjectPin in src/sourcing/server/hosted.js): the pinned project
// is NORDLA_SUPABASE_PROJECT_REF; SUPABASE_URL must be exactly https://<ref>.supabase.co; a JWT-shaped service or anon key must name
// the same project. It adds one rule: in HOSTED mode the pin is REQUIRED (the existing helper only requires it on Railway).
//
// Hosted = the service's own hosted flag (FINANCE_HOSTED / ANALYTICS_HOSTED) or the Railway markers (RAILWAY_*).
// Not hosted and no pin set: nothing is checked (local development keeps working). Not hosted and a pin set: it is checked.
//
// Limit: opaque keys (sb_secret_ / sb_publishable_) do not name their project in their shape; they are NOT checked here. The Sourcing
// server checks them over the network at start (verifyPinnedProject); that check reads the database, so it is not repeated at boot here.

import { supabaseProjectPin, HostedConfigError } from '../sourcing/server/hosted.js';

export class ProjectGuardError extends Error {
  constructor(code, message) { super(message); this.name = 'ProjectGuardError'; this.code = code; }
}

/** Railway's own markers (set on every Railway service). */
// The same markers as the Finance and Analytics hosting checks (RAILWAY_ENVIRONMENT / RAILWAY_ENVIRONMENT_NAME / RAILWAY_PROJECT_ID), plus the service id.
export const onRailway = (env = process.env) => Boolean(String(env.RAILWAY_SERVICE_ID ?? env.RAILWAY_ENVIRONMENT_ID ?? env.RAILWAY_ENVIRONMENT ?? env.RAILWAY_ENVIRONMENT_NAME ?? env.RAILWAY_PROJECT_ID ?? '').trim());

/**
 * Throws ProjectGuardError (fail-closed) when the configured Supabase project is not the pinned one. Returns the pinned ref, or null
 * when not hosted and no pin is configured. Pure: reads only `env`; never touches the network or the database.
 * @param {object} env
 * @param {{ hosted?: boolean }} [opts] hosted: the service's own hosted flag; defaults to the Railway markers
 */
export function assertSupabaseProject(env = process.env, { hosted } = {}) {
  const hostedMode = hosted ?? onRailway(env);
  const ref = String(env.NORDLA_SUPABASE_PROJECT_REF ?? '').trim();
  if (!ref) {
    if (hostedMode) throw new ProjectGuardError('SUPABASE_PROJECT_REF_REQUIRED', 'hosted mode needs NORDLA_SUPABASE_PROJECT_REF: the one Supabase project this service may use. Nothing was started.');
    return null;
  }
  try {
    return supabaseProjectPin({ ...env, NORDLA_SUPABASE_PROJECT_REF: ref });
  } catch (e) {
    if (e instanceof HostedConfigError) throw new ProjectGuardError(e.code, e.message);
    throw e;
  }
}
