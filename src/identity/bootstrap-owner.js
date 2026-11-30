// First OWNER of the merchant of THIS deployment (amorçage). Operator command, never an HTTP route.
//   node src/identity/bootstrap-owner.js --user-id <uuid>
// Trust model:
//   * the merchant comes ONLY from NORDLA_MERCHANT_ID (server configuration), never from the command line or a request;
//   * the only accepted option is --user-id; any other argument (including --merchant) is refused;
//   * BEFORE the membership is written, the Supabase Auth account is read with the service role: it must exist, its e-mail address
//     must be CONFIRMED (email_confirmed_at) and it must not be banned. Otherwise nothing is written, and the refusal is journalled
//     (MEMBER_ACTION_DENIED, action BOOTSTRAP, with the code only). A provider failure refuses too (fail closed);
//   * the database function identity_member_bootstrap_owner does the write: it refuses when the merchant already has any
//     membership (ALREADY_INITIALIZED), when the merchant or the user is unknown, and it journals the success (MEMBER_BOOTSTRAPPED);
//   * the command prints only { ok, code }: no key, no secret, no personal data.
// It runs once and exits: no background job, no data synchronisation, no network listener.

import { assertSupabaseProject } from '../supabase/project-guard.js';
import { fileURLToPath } from 'node:url';
import { createMemberService } from './members.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ACCOUNT_TIMEOUT_MS = 8000;

export class BootstrapError extends Error {
  constructor(code, message) { super(message); this.code = code; }
}

/** Accepts exactly `--user-id <uuid>`. Everything else is refused. */
export function parseBootstrapArgs(argv = []) {
  if (argv.length !== 2 || argv[0] !== '--user-id') {
    throw new BootstrapError('ARGUMENT_REFUSED', 'usage: bootstrap-owner --user-id <uuid> (no other option is accepted)');
  }
  const userId = argv[1];
  if (!UUID.test(userId)) throw new BootstrapError('USER_ID_INVALID', 'the user id is not a uuid');
  return { userId };
}

/** The merchant of this deployment, from server configuration only. */
export function merchantFromEnv(env = process.env) {
  const id = String(env.NORDLA_MERCHANT_ID ?? '').trim();
  if (!UUID.test(id)) throw new BootstrapError('MERCHANT_NOT_CONFIGURED', 'NORDLA_MERCHANT_ID is missing or is not a uuid');
  return id.toLowerCase();
}

/**
 * Reads the Auth account of one user with the service role (admin endpoint). Returns null when unknown, otherwise only the two facts
 * the bootstrap needs: { emailConfirmed, banned }. Never returns the address, the factors or any token. Throws on provider trouble.
 * @param {{ url: string, serviceRoleKey: string, fetchImpl?: typeof fetch, timeoutMs?: number }} cfg
 */
export function createAccountReader({ url, serviceRoleKey, fetchImpl = globalThis.fetch, timeoutMs = ACCOUNT_TIMEOUT_MS } = {}) {
  if (!url || !serviceRoleKey) throw new TypeError('createAccountReader needs the Supabase URL and the service role key');
  const base = String(url).replace(/\/+$/, '');
  return async function accountOf(userId) {
    if (!UUID.test(String(userId ?? ''))) return null;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    let res;
    try {
      res = await fetchImpl(`${base}/auth/v1/admin/users/${userId}`, { method: 'GET', headers: { apikey: serviceRoleKey, Authorization: `Bearer ${serviceRoleKey}`, Accept: 'application/json' }, signal: controller.signal, redirect: 'error' });
    } finally { clearTimeout(timer); }
    if (res.status === 404) return null;
    if (res.status !== 200) throw Object.assign(new Error('auth provider unavailable'), { code: 'AUTH_UNAVAILABLE' });
    let body = null; try { body = await res.json(); } catch { body = null; }
    if (!body || typeof body.id !== 'string') throw Object.assign(new Error('unexpected answer'), { code: 'AUTH_UNAVAILABLE' });
    const bannedUntil = body.banned_until ? Date.parse(body.banned_until) : NaN;
    return Object.freeze({
      emailConfirmed: typeof body.email_confirmed_at === 'string' && body.email_confirmed_at.length > 0,
      banned: Number.isFinite(bannedUntil) && bannedUntil > Date.now(),
    });
  };
}

/**
 * Runs the bootstrap once. `supabase` must expose select() and rpc() (the service role, held by the operator's environment).
 * `accountOf` (required) reads the Auth account (createAccountReader in production). `events` (optional) journals refusals.
 * Returns { ok, code }.
 */
export async function runBootstrapOwner({ argv = [], env = process.env, supabase, accountOf, events = null, now, newId } = {}) {
  const { userId } = parseBootstrapArgs(argv);
  const merchantId = merchantFromEnv(env);
  if (typeof accountOf !== 'function') throw new BootstrapError('ACCOUNT_CHECK_REQUIRED', 'the Auth account check is required: nothing is written without it');
  const refuse = async (code) => {
    try {
      await events?.record({ merchantId, userId, module: 'core', type: 'MEMBER_ACTION_DENIED', outcome: 'DENIED', detail: { action: 'BOOTSTRAP', code } });
    } catch { /* the refusal is still a refusal */ }
    return { ok: false, code };
  };
  let account;
  try { account = await accountOf(userId); } catch { return refuse('AUTH_UNAVAILABLE'); }
  if (!account) return refuse('USER_UNKNOWN');
  if (!account.emailConfirmed) return refuse('EMAIL_NOT_CONFIRMED');
  if (account.banned) return refuse('ACCOUNT_BLOCKED');
  const service = createMemberService({ supabase, merchantId, module: 'core', ...(now ? { now } : {}), ...(newId ? { newId } : {}) });
  const out = await service.bootstrapOwner({ userId });
  return { ok: out.ok, code: out.code };
}

// Operator entry point (only when run directly, never on import).
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const { loadSupabaseConfigFromEnv, createSupabaseClient } = await import('../supabase/client.js');
  const { createEventLog } = await import('./events.js');
  try {
    const cfg = loadSupabaseConfigFromEnv(process.env);
    assertSupabaseProject(process.env); // fail-closed before the client is created
    const supabase = createSupabaseClient(cfg);
    const out = await runBootstrapOwner({
      argv: process.argv.slice(2), env: process.env, supabase,
      accountOf: createAccountReader({ url: cfg.url, serviceRoleKey: cfg.serviceRoleKey }),
      events: createEventLog({ supabase }),
    });
    console.log(JSON.stringify(out));
    process.exit(out.code === 'BOOTSTRAPPED' ? 0 : 1);
  } catch (e) {
    console.error(JSON.stringify({ ok: false, code: e.code ?? 'BOOTSTRAP_FAILED' }));
    process.exit(1);
  }
}
