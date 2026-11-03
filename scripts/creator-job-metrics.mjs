// node scripts/creator-job-metrics.mjs <jobs-store-dir> [--since ISO] [--until ISO]
// Prints the operational metrics of the Créateur from the durable job documents. Read only.
import { createFileStore } from '../src/creative-jobs/store.js';
import { computeMetrics } from '../src/creative-jobs/metrics.js';

const [dir, ...rest] = process.argv.slice(2);
if (!dir) { console.error('usage: node scripts/creator-job-metrics.mjs <jobs-store-dir> [--since ISO] [--until ISO]'); process.exit(2); }
const flag = (name) => { const i = rest.indexOf(name); return i >= 0 ? rest[i + 1] : null; };
const store = createFileStore(dir);
const jobs = await Promise.all((await store.keys('job-')).map((k) => store.get(k)));
console.log(JSON.stringify(computeMetrics(jobs, { since: flag('--since'), until: flag('--until') }), null, 2));
