// PERMANENT RULE (owner, 30/11/2026): the exchanges between Nordla modules and the retrieval of existing knowledge never trigger a paid AI
// call. This test walks the static imports of every exchange path and fails if one of them can reach a paid AI provider's address.
// The only AI access in Croissance is the agents' provider, INJECTED at start-up (serve.js / hosted-main.js), never imported by these paths.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { resolve, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const PAID_AI = /api\.anthropic\.com|api\.openai\.com|generativelanguage\.googleapis|aiplatform\.googleapis|vision\.googleapis|api\.mistral\.ai|api\.x\.ai|api\.deepseek|api\.perplexity|api\.soniox|api\.eu\.soniox|api\.minimax|runwayml\.com|dashscope|maas\.aliyuncs|api\.dataforseo/;
const EXCHANGE_PATHS = [
  'src/core-pilot/commercial-context.js', 'src/core-pilot/ask.js', 'src/core-pilot/finance-reader.js', 'src/core-pilot/analytics-reader.js',
  'src/identity/context-envelope.js', 'src/identity/exchange-contracts.js',
  'src/growth/server/nordla-context.js', 'src/growth/server/missions-routes.js', 'src/growth/missions/service.js', 'src/growth/missions/briefs.js',
  'src/growth/server/app.js', 'src/growth/server/hosted.js', 'src/growth/finance-scope.js',
];

function reachable(entry) {
  const seen = new Set(); const hits = [];
  const walk = (f) => {
    if (seen.has(f) || !existsSync(f)) return; seen.add(f);
    const s = readFileSync(f, 'utf8');
    if (PAID_AI.test(s)) hits.push(f.slice(ROOT.length + 1));
    for (const m of s.matchAll(/(?:import|export)\s[^'"`]*?from\s*['"](\.[^'"]+)['"]|import\s*['"](\.[^'"]+)['"]|import\(\s*['"`](\.[^'"`]+)['"`]\s*\)/g)) walk(resolve(dirname(f), m[1] ?? m[2] ?? m[3]));
  };
  walk(resolve(ROOT, entry));
  return { files: seen.size, hits };
}

test('NPA-1 no exchange or knowledge-retrieval path can reach a paid AI provider', () => {
  for (const entry of EXCHANGE_PATHS) {
    assert.ok(existsSync(resolve(ROOT, entry)), `${entry} exists`);
    const r = reachable(entry);
    assert.deepEqual(r.hits, [], `${entry} reaches a paid AI address through: ${r.hits.join(', ')}`);
  }
});

test('NPA-2 the detector is alive: the agents provider (injected, never imported by the paths above) is caught', () => {
  assert.ok(reachable('src/growth/agents/provider.js').hits.length > 0);
});
