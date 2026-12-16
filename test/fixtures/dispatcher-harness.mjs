// Test-only: runs the REAL runDispatcher of src/service-start.js on a fixture program (the production file only differs by its target).
import { runDispatcher } from '../../src/service-start.js';
runDispatcher({ name: process.env.HARNESS_NAME || 'fixture', entry: 'test/fixtures/signal-child.mjs', args: [] }, { graceMs: Number(process.env.HARNESS_GRACE_MS || 8000) });
