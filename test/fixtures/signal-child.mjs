// Test-only "service program" for test/service-start-signals.test.js. Behaviour chosen by FIXTURE_MODE; markers go to FIXTURE_DIR.
import { createServer } from 'node:net';
import { openSync, writeSync, closeSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
const dir = process.env.FIXTURE_DIR; const mode = process.env.FIXTURE_MODE;
const mark = (name, text = '1') => writeFileSync(join(dir, name), String(text));
mark('child.pid', process.pid);
const server = createServer().listen(0, '127.0.0.1');               // an open connection endpoint
const fd = openSync(join(dir, 'journal.txt'), 'a'); writeSync(fd, 'write-1\n'); // an open file with a pending write
const closeAll = () => new Promise((r) => { writeSync(fd, 'write-2-flushed\n'); closeSync(fd); server.close(() => { mark('closed'); r(); }); });
server.on('listening', () => mark('ready'));
if (mode === 'crash-code7') setTimeout(() => process.exit(7), 150);
if (mode === 'crash-throw') setTimeout(() => { throw new Error('boom'); }, 150);
if (mode === 'self-sigkill') setTimeout(() => process.kill(process.pid, 'SIGKILL'), 150);     // what an out-of-memory kill looks like
if (mode === 'self-sigsegv') setTimeout(() => process.kill(process.pid, 'SIGSEGV'), 150);
if (mode === 'clean-then-resignal') for (const s of ['SIGTERM', 'SIGINT']) process.once(s, (sig) => closeAll().finally(() => process.kill(process.pid, sig))); // = procurement/server/hosted.js
if (mode === 'clean-exit0') for (const s of ['SIGTERM', 'SIGINT']) process.once(s, () => closeAll().then(() => process.exit(0)));
if (mode === 'fail-while-closing') for (const s of ['SIGTERM', 'SIGINT']) process.once(s, () => closeAll().then(() => process.exit(3)));
if (mode === 'ignore') for (const s of ['SIGTERM', 'SIGINT']) process.on(s, () => mark('ignored-' + s));
// 'default' (no handler: Growth) just keeps the event loop alive and dies from the default signal action.
if (mode === 'default') setInterval(() => {}, 1000);
