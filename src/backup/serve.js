// Entry of the Nordla backup service: `node src/backup/serve.js` (HTTP + daily run) or `node src/backup/serve.js --once` (one run, then exit).
import http from 'node:http';
import { pathToFileURL } from 'node:url';
import { backupConfig, createBackupHandler, nextRunAt, runDatabaseBackup } from './service.js';

export async function startBackupService({ env = process.env, log = console.log, once = false } = {}) {
  const c = backupConfig(env);
  if (!c.ok) { log(`Backup service NOT started: missing or invalid ${c.missing.join(', ')} (values are never printed).`); return { ok: false, missing: c.missing }; }
  const cfg = c.cfg;
  const run = async () => {
    try { const r = await runDatabaseBackup(cfg); log(`Database backup OK: ${r.name}, ${Math.round(r.bytes / 1024)} KiB sealed (dump ${Math.round(r.dump_bytes / 1024)} KiB, ${r.storage_objects} storage object(s)).`); return r; }
    catch (e) { log(`Database backup FAILED (${e.code ?? 'ERROR'}): ${String(e.message).slice(0, 300)}`); return null; }
  };
  if (once) return { ok: true, result: await run() };
  const server = http.createServer(createBackupHandler(cfg, { log }));
  await new Promise((r) => server.listen(cfg.port, '0.0.0.0', r));
  let timer = null;
  const schedule = () => { const at = nextRunAt(new Date(), cfg.hourUtc); timer = setTimeout(async () => { await run(); schedule(); }, at.getTime() - Date.now()); timer.unref?.(); log(`Next database backup: ${at.toISOString()} (UTC).`); };
  schedule();
  log(`Backup service listening on ${cfg.port}; sealed for key ${cfg.fingerprint}; keeps ${cfg.keep} archive(s) per kind in ${cfg.root}. It cannot open any archive.`);
  return { ok: true, server, run, stop: () => { clearTimeout(timer); server.close(); } };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const r = await startBackupService({ once: process.argv.includes('--once') });
  if (!r.ok || (process.argv.includes('--once') && !r.result)) process.exitCode = 1;
}
