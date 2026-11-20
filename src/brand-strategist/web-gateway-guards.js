// Web gateway GUARDS for the Brand & Marketing strategist. PURE functions only: no socket, no DNS lookup, no fetch.
// They decide whether a planned request may proceed. The real gateway (not built) must call them BEFORE connecting,
// with the addresses it resolved itself, and again on each redirect.
//
// Two separate questions, never merged:
//  - NETWORK safety: may this URL be contacted at all? (independent of who the publisher is)
//  - EDITORIAL trust: how much weight does a human give the publisher? (a label only; it never unlocks a network request)
import { isIP } from 'node:net';
import { findHostileContent } from './orchestrator.js';
import { METRIC_CLASSES, MAX_SOURCE_AGE_MONTHS, monthsBetween } from './capabilities.js';

export const GUARDS_VERSION = 'web-gateway-guards@1';
export const LIMITS = Object.freeze({
  TIMEOUT_MS: 10_000,        // proposal, to be validated
  MAX_BYTES: 2 * 1024 * 1024, // proposal, to be validated
  MAX_REDIRECTS: 3,           // proposal, to be validated
  MAX_TEXT_CHARS: 20_000,
});
export const ALLOWED_CONTENT_TYPES = Object.freeze(['text/html', 'text/plain']);
export const EDITORIAL_TIERS = Object.freeze(['HUMAN_ASSIGNED_A', 'HUMAN_ASSIGNED_B', 'HUMAN_ASSIGNED_C', 'NOT_ASSESSED']);
// Query fields the gateway may build from. Free text, merchant identifiers and personal data are not in this list.
export const QUERY_FIELDS = Object.freeze({
  sector: /^[A-Z_]{3,40}$/,
  product: /^[A-Z_]{3,40}$/,
  sales_model: /^[A-Z_]{3,40}$/,
  country: /^[A-Z]{2}$/,
});

// ---------- IP addresses ----------

function ipv4Octets(s) {
  const parts = s.split('.');
  if (parts.length !== 4 || parts.some((p) => !/^\d{1,3}$/.test(p) || Number(p) > 255)) return null;
  return parts.map(Number);
}

function isPrivateV4([a, b, c]) {
  return a === 0 // 0.0.0.0/8
    || a === 10
    || (a === 100 && b >= 64 && b <= 127) // CGNAT 100.64/10
    || a === 127
    || (a === 169 && b === 254)
    || (a === 172 && b >= 16 && b <= 31)
    || (a === 192 && b === 0 && c === 0) // 192.0.0.0/24
    || (a === 192 && b === 168)
    || (a === 198 && (b === 18 || b === 19)) // benchmarking
    || a >= 224; // multicast and reserved
}

/** Expands an IPv6 literal to 8 hextets, or null if malformed. */
function expandV6(s) {
  let head = s; let tail = '';
  if (s.includes('::')) {
    const [h, t = ''] = s.split('::');
    if (s.split('::').length > 2) return null;
    head = h; tail = t;
  }
  const hs = head ? head.split(':') : []; const ts = tail ? tail.split(':') : [];
  const fill = 8 - hs.length - ts.length;
  if (!s.includes('::') && hs.length !== 8) return null;
  if (s.includes('::') && fill < 1) return null;
  const groups = [...hs, ...Array(s.includes('::') ? fill : 0).fill('0'), ...ts];
  if (groups.length !== 8 || groups.some((g) => !/^[0-9a-f]{1,4}$/i.test(g))) return null;
  return groups.map((g) => parseInt(g, 16));
}

function isPrivateV6(s) {
  const dotted = s.match(/^::ffff:(\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3})$/i);
  if (dotted) {
    const o = ipv4Octets(dotted[1]);
    return o ? isPrivateV4(o) : true;
  }
  const g = expandV6(s.toLowerCase());
  if (!g) return true; // unparseable literal: refuse
  const allZeroUpTo = (n) => g.slice(0, n).every((x) => x === 0);
  if (allZeroUpTo(7) && (g[7] === 0 || g[7] === 1)) return true; // :: and ::1
  if ((g[0] & 0xfe00) === 0xfc00) return true; // fc00::/7 unique local
  if ((g[0] & 0xffc0) === 0xfe80) return true; // fe80::/10 link local
  if ((g[0] & 0xff00) === 0xff00) return true; // multicast
  if (allZeroUpTo(5) && g[5] === 0xffff) { // IPv4-mapped ::ffff:a.b.c.d
    return isPrivateV4([g[6] >> 8, g[6] & 0xff, g[7] >> 8]);
  }
  // 64:ff9b::/96 (NAT64) and 2002::/16 (6to4) can embed private IPv4: refused by policy.
  if (g[0] === 0x0064 && g[1] === 0xff9b) return true;
  if (g[0] === 0x2002) return true;
  return false;
}

/** True when an address is private, loopback, link-local, multicast, reserved, or unparseable. */
export function isPrivateAddress(ip) {
  const s = String(ip ?? '').replace(/^\[|\]$/g, '');
  const kind = isIP(s);
  if (kind === 4) return isPrivateV4(ipv4Octets(s));
  if (kind === 6) return isPrivateV6(s);
  return true; // not an IP: callers must pass resolved addresses only
}

// ---------- URLs and hosts ----------

const hostMatches = (host, domain) => host === domain || host.endsWith(`.${domain}`);

/**
 * Network verdict for a URL, WITHOUT any DNS lookup. Also returns the editorial label, which never changes the verdict.
 * @param {string} urlString
 * @param {{ domain: string, editorial_tier?: string }[]} allowlist
 */
export function checkUrl(urlString, allowlist = []) {
  const reasons = [];
  let u;
  try { u = new URL(String(urlString)); } catch { return { ok: false, reasons: ['URL invalide'], editorial_tier: 'NOT_ASSESSED' }; }
  if (u.protocol !== 'https:') reasons.push('protocole non https');
  if (u.username || u.password) reasons.push('identifiants dans l\'URL');
  if (u.port && u.port !== '443') reasons.push('port non standard');
  const host = u.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (!host) reasons.push('hôte vide');
  if (isIP(host) && isPrivateAddress(host)) reasons.push('adresse IP interne ou réservée');
  if (!isIP(host) && (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local') || host.endsWith('.internal') || !host.includes('.'))) {
    reasons.push('nom local ou interne');
  }
  const entry = allowlist.find((e) => hostMatches(host, e.domain.toLowerCase()));
  if (!entry) reasons.push('domaine absent de la liste blanche');
  return {
    ok: reasons.length === 0,
    reasons,
    // Label only. A tier never makes a refused URL acceptable.
    editorial_tier: entry?.editorial_tier ?? 'NOT_ASSESSED',
  };
}

/** Rebinding guard: every resolved address must be public. One private address refuses the whole lookup. */
export function checkResolvedAddresses(addresses) {
  if (!Array.isArray(addresses) || addresses.length === 0) return { ok: false, reasons: ['aucune adresse résolue'] };
  const bad = addresses.filter((a) => isPrivateAddress(a));
  return bad.length ? { ok: false, reasons: [`adresse résolue interne ou réservée (${bad.length})`] } : { ok: true, reasons: [] };
}

/** Redirect guard: the target must pass the same URL checks, and the hop count is bounded. Re-resolve DNS for the target. */
export function checkRedirect({ toUrl, hopsSoFar = 0, allowlist = [] }) {
  const reasons = [];
  if (hopsSoFar + 1 > LIMITS.MAX_REDIRECTS) reasons.push('trop de redirections');
  const target = checkUrl(toUrl, allowlist);
  reasons.push(...target.reasons.map((r) => `redirection : ${r}`));
  return { ok: reasons.length === 0, reasons };
}

/** Everything decidable before connecting: URL verdict, then the editorial label (separate). */
export function decideFetch({ url, allowlist = [] }) {
  const net = checkUrl(url, allowlist);
  return { network: { ok: net.ok, reasons: net.reasons }, editorial_tier: net.editorial_tier, may_connect: net.ok };
}

// ---------- Query construction ----------

/**
 * Builds a search query from CATEGORY CODES only. Refuses unknown fields (so merchant_ref, names, emails, customers are refused),
 * free text, and values that do not match the code shape. Country must be a two-letter code.
 */
export function buildSearchQuery(params) {
  const errors = [];
  const parts = [];
  for (const [key, value] of Object.entries(params ?? {})) {
    if (!(key in QUERY_FIELDS)) { errors.push(`champ refusé : ${key}`); continue; }
    if (typeof value !== 'string' || !QUERY_FIELDS[key].test(value)) { errors.push(`valeur refusée pour ${key} (code attendu)`); continue; }
    parts.push(`${key}:${value}`);
  }
  if (!parts.length) errors.push('aucun champ de catégorie');
  return errors.length ? { ok: false, errors } : { ok: true, query: parts.join(' '), errors: [] };
}

/** Second check: the final query must not contain any merchant identifier the caller knows about. */
export function assertNoMerchantTerms(query, merchantTerms = []) {
  const q = String(query ?? '').toLowerCase();
  const hit = merchantTerms.filter((t) => t && q.includes(String(t).toLowerCase()));
  return hit.length ? { ok: false, errors: ['la requête contient un identifiant de marchand'] } : { ok: true, errors: [] };
}

// ---------- Page content ----------

/** Reduces a page to plain text, removing scripts, styles, comments and tags, then flags instruction-like text. */
export function sanitizeWebText(raw) {
  let s = String(raw ?? '');
  s = s.replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<(script|style|noscript|template)\b[\s\S]*?<\/\1\s*>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const truncated = s.length > LIMITS.MAX_TEXT_CHARS;
  s = s.slice(0, LIMITS.MAX_TEXT_CHARS);
  const hostile = findHostileContent(s);
  return {
    text: s, truncated,
    status: hostile.length ? 'QUARANTINED_HOSTILE' : 'NEEDS_HUMAN_CLASSIFICATION',
    hostile_patterns: hostile,
  };
}

// ---------- Provenance ----------

const ISO = /^\d{4}-\d{2}-\d{2}/;

/**
 * Every claim from the Web needs its origin. Returns the claim with a status, or refuses it.
 * Old sources are kept only as HYPOTHESIS.
 */
export function checkProvenance(claim, { now }) {
  const errors = []; const flags = [];
  const s = claim?.source ?? {};
  if (!claim?.text) errors.push('affirmation vide');
  if (typeof s.url !== 'string' || !/^https:\/\/\S+$/.test(s.url)) errors.push('URL source absente ou non https');
  if (!s.publisher) errors.push('éditeur absent');
  if (!s.author_or_org) errors.push('auteur ou organisme absent');
  if (!ISO.test(s.published_date ?? '')) errors.push('date de publication absente');
  if (!ISO.test(s.retrieved_at ?? '')) errors.push('date de récupération absente');
  if (!METRIC_CLASSES.includes(claim?.metric_class)) errors.push('classe de résultat inconnue');
  if (claim?.metric_class === 'MEASURED_COMMERCIAL' && !claim.method) errors.push('résultat mesuré sans méthode décrite');
  if (errors.length) return { ok: false, errors };
  if (monthsBetween(s.published_date, now) > MAX_SOURCE_AGE_MONTHS) flags.push('SOURCE_ANCIENNE : hypothèse seulement');
  return { ok: true, errors: [], flags, status: flags.length ? 'HYPOTHESIS' : 'PROVENANCE_OK' };
}
