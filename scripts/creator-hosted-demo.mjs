#!/usr/bin/env node
// Nordla Créateur HOSTED — LOCAL DEMONSTRATION (npm run creator:hosted-demo -> http://127.0.0.1:4421). Loopback only, never deployed, DEMO only.
//
// What is REAL: the hosted Creator server (src/creative-autonomy/creator/hosted.js), the Core identity service (sessions, hashed tokens, memberships, module
// entitlement 'creator', rate limits, journal), the Core HTTP security in local mode (cookies, CSRF, origin and host checks), the session gate, the Creator screen
// and API, the integration hub, the variant-exact photo selection, the ledger rules and the Python engines that compose the image around the real product pixels.
// What is SIMULATED: the identity database and Supabase Auth (in-memory test doubles: no account exists anywhere), the Shopify catalog (a demonstration product),
// and the providers (a fetch double answers instead of Alibaba: no network, no key, no cost). Every result is flagged DÉMO and cannot be exported as a file.
// Real provider execution stays refused by the hub (NDR-D02). Nothing is ever published.
import { spawn } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import http from 'node:http';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const PY = process.env.NORDLA_PYTHON || (process.platform === 'win32' ? 'python' : 'python3');
const PORT = Number(process.env.CREATOR_HOSTED_PORT || 4421);

if (!process.env.NORDLA_CREATOR_DEMO_CHILD) {
  // The provider double must be loaded BEFORE anything else (it replaces fetch): re-run this file with it, in a private work directory.
  const work = mkdtempSync(join(tmpdir(), 'nordla-creator-hosted-demo-'));
  const env = { ...process.env, NORDLA_CREATOR_DEMO_CHILD: '1', NORDLA_CREATOR_DEMO_DIR: work, NORDLA_SCENE_DOUBLE_DIR: work, NORDLA_PYTHON: PY,
    // test-double credentials: the fetch double answers every call, nothing leaves the machine
    ALIBABA_MODEL_STUDIO_API_KEY: 'sk-test-double-0000000000', ALIBABA_MODEL_STUDIO_WORKSPACE_ID: 'ws-test-text-eu',
    ALIBABA_MODEL_STUDIO_IMAGE_API_KEY: 'sk-test-image-0000000000', ALIBABA_MODEL_STUDIO_IMAGE_WORKSPACE_ID: 'ws-test-image-global' };
  delete env.NODE_OPTIONS; delete env.NORDLA_MEDIA_AUTHORIZATION_FILE; delete env.NORDLA_SCENE_MEDIA_AUTHORIZATION_FILE;
  const child = spawn(process.execPath, ['--import', new URL('../test/fixtures/creative-autonomy/scene-fetch-double-preload.mjs', import.meta.url).href, fileURLToPath(import.meta.url)],
    { env, stdio: 'inherit', cwd: ROOT });
  for (const s of ['SIGINT', 'SIGTERM']) process.on(s, () => child.kill(s));
  child.on('exit', (code) => process.exit(code ?? 1));
} else {
  const { buildCreatorDemoWorld } = await import('./creator-demo-world.mjs');
  const { createHostedCreator } = await import('../src/creative-autonomy/creator/hosted.js');
  const { createSessionGate } = await import('../src/sourcing/server/session-gate.js');
  const { createIdentityService } = await import('../src/identity/service.js');
  const { createMemberService } = await import('../src/identity/members.js');
  const { createModuleProvisioning } = await import('../src/identity/provisioning.js');
  const { loadIdentityConfig, loadRateLimitConfig } = await import('../src/identity/config.js');
  const { createHttpSecurity } = await import('../src/security/index.js');
  const { createIdentityDb } = await import('../test/fixtures/identity-db.js');
  const { createFakeGoTrue } = await import('../test/fixtures/fake-gotrue.js');

  const { integration, catalog, revisions } = await buildCreatorDemoWorld({ work: process.env.NORDLA_CREATOR_DEMO_DIR });
  // the demonstration tenant of the Creator demo world; a second merchant exists only to show that its people cannot get in
  const M = '00000000-0000-4000-8000-00000000de01'; const OTHER = '00000000-0000-4000-8000-00000000de02';
  const secret = () => randomBytes(9).toString('base64url');
  const people = [['owner', 'OWNER'], ['viewer', 'VIEWER'], ['stranger', null]].map(([key, role], i) => ({ key, role, id: `0000000${i + 1}-7777-4777-8777-00000000000${i + 1}`, email: `${key}@demo.nordla.test`, password: secret() }));
  const by = Object.fromEntries(people.map((p) => [p.key, p]));
  const db = createIdentityDb({ merchants: [M, OTHER], users: people.map((p) => p.id) });
  const auth = createFakeGoTrue({ users: people });
  const members = (m) => createMemberService({ supabase: db.supabase, merchantId: m });
  await members(M).bootstrapOwner({ userId: by.owner.id });
  await members(M).addMember({ actorUserId: by.owner.id, targetUserId: by.viewer.id, role: 'VIEWER' });
  await members(OTHER).bootstrapOwner({ userId: by.stranger.id });
  const prov = createModuleProvisioning({ supabase: db.supabase });
  for (const m of [M, OTHER]) await prov.enableModule({ merchantId: m, moduleCode: 'creator', source: 'provisioning:manual' });

  const identity = createIdentityService({ merchantId: M, moduleCode: 'creator', supabase: db.supabase, auth: { baseUrl: 'https://demo.supabase.invalid', anonKey: `anon-${secret()}${secret()}` },
    sessions: loadIdentityConfig({}), rateLimits: loadRateLimitConfig({}), rateLimitKey: randomBytes(32), fetchImpl: auth.fetchImpl });
  const security = createHttpSecurity({ environment: 'local', proxy: 'none', allowedHosts: [`127.0.0.1:${PORT}`, `localhost:${PORT}`], allowedOrigins: [`http://127.0.0.1:${PORT}`, `http://localhost:${PORT}`], moduleCode: 'creator' });
  const gate = createSessionGate({ identity, security, moduleCode: 'creator' });
  const handler = createHostedCreator({ gate, merchantId: M, integrationFor: () => integration, catalogFor: () => catalog, tenantName: 'Boutique de démonstration (DÉMO)', revisions });

  const server = http.createServer(handler);
  server.keepAliveTimeout = 65_000; // a production briefly blocks this process (image probe): the default 5 s would drop idle sockets the browser then reuses (ECONNRESET)
  server.listen(PORT, '127.0.0.1', () => {
    console.log(`Nordla Créateur HÉBERGÉ — DÉMONSTRATION LOCALE (identité simulée, fournisseurs simulés, aucun appel payant, rien n'est publié) : http://127.0.0.1:${PORT}`);
    console.log('Comptes de démonstration (valables jusqu\'à l\'arrêt de ce programme, créés en mémoire, ils n\'existent nulle part ailleurs) :');
    console.log(`  Propriétaire (peut créer et décider)  ${by.owner.email}   mot de passe : ${by.owner.password}`);
    console.log(`  Lecteur (consulte seulement)          ${by.viewer.email}   mot de passe : ${by.viewer.password}`);
    console.log(`  Autre boutique (doit être refusé)     ${by.stranger.email}   mot de passe : ${by.stranger.password}`);
    console.log('Arrêt : Ctrl+C.');
  });
}
