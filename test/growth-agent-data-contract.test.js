// The data contract every Growth agent receives (chantier 2, case strat-low1 of 30/11): the three answers claimed the person had asked for
// an 8-week horizon, wrote euros on a value without currency, "3 units sold" on a quantity without meaning, and messaged "existing customers"
// while the audience was unavailable. Source: the gateway sent the agent's default window as a bare `period` next to the question, and the
// rules said nothing on units, meanings or a missing source. Checked here on the EXACT request the real gateway builds (recording fake, no network).
import test from 'node:test';
import assert from 'node:assert/strict';
import { runCase } from '../src/growth/eval/compare.js';
import { AGENTS } from '../src/growth/agents/registry.js';
import { ANALYSIS_WINDOW_MEANING, UNAVAILABLE_MEANING } from '../src/growth/agents/gateway.js';

const DRAFT = JSON.stringify({ draft: 'Brouillon à valider.', reason: 'Données minces.', limits: ['Audience indisponible.'] });
function recorder() {
  const calls = [];
  return { calls, provider: { name: 'anthropic', model: 'fake', modelFor: () => ({ provider: 'anthropic', model: 'fake', effort: null }), complete: async (a) => { calls.push(a); return DRAFT; } } };
}

// FICTIF, same shape as strat-low1: no horizon in the question, a 2-week store source, a sales value and a quantity without unit or meaning
const LOW = {
  id: 'contract-low', agent: 'strategist', label: 'FICTIF', lowData: true,
  question: 'Je veux faire mieux cette semaine avant Noël, mais j’ai peu de chiffres et seulement 30 € à consacrer à une action. Que peux-tu raisonnablement me conseiller ?',
  goal: { weeklySalesTargetEur: 600 },
  sources: {
    priorities: { status: 'available', data: { items: [{ id: 'fix:product-costs', title: 'Coûts d’achat incomplets', count: 1 }] } },
    products: { status: 'available', data: { rows: [{ name: 'Coque personnalisée', units: 3, price: 25, stock: 4, margin: 'unverified' }] } },
    audience: { status: 'unavailable' },
    store: { status: 'available', data: { weeks: 2, sales: 190 } },
  },
};

test('DC-1 the default window is never sent as the person\'s request: no bare `period`, an analysisWindow said to be set by Nordla', async () => {
  const r = recorder();
  const out = await runCase(LOW, { provider: r.provider, spec: 'anthropic:fake' });
  assert.equal(out.ok, true, JSON.stringify(out.error));
  const user = JSON.parse(r.calls[0].user);
  assert.equal('period' in user, false, 'no bare period next to the question');
  assert.deepEqual(user.analysisWindow, { key: 'weeks8', setBy: 'nordla', meaning: ANALYSIS_WINDOW_MEANING });
  assert.match(ANALYSIS_WINDOW_MEANING, /pas une demande de la personne/);
  assert.equal(user.question, LOW.question, 'the question is the only request, unchanged');
  assert.equal(user.context.store.data.weeks, 2, 'the source keeps its own coverage');
});

test('DC-2 values reach the model exactly as the source gave them: no currency, unit or meaning is added by Nordla', async () => {
  const r = recorder();
  await runCase(LOW, { provider: r.provider, spec: 'anthropic:fake' });
  const ctx = JSON.parse(r.calls[0].user).context;
  assert.deepEqual(ctx.store.data, { weeks: 2, sales: 190 });
  assert.deepEqual(ctx.products.data.rows[0], { name: 'Coque personnalisée', units: 3, price: 25, stock: 4, margin: 'unverified' });
});

test('DC-3 a missing source says, in the data, that nothing can be inferred from it: no customer, no list, no reachable contact', async () => {
  const r = recorder();
  await runCase(LOW, { provider: r.provider, spec: 'anthropic:fake' });
  const ctx = JSON.parse(r.calls[0].user).context;
  assert.deepEqual(ctx.audience, { status: 'unavailable', meaning: UNAVAILABLE_MEANING });
  assert.match(UNAVAILABLE_MEANING, /ni clients/); assert.match(UNAVAILABLE_MEANING, /contact joignable/);
});

test('DC-4 every agent (not only the Stratège) carries the reading rules: request vs window, declared unit / currency / meaning only, missing source', () => {
  for (const a of AGENTS) {
    assert.match(a.system, /la seule demande de la personne est « question »/, a.id);
    assert.match(a.system, /jamais une demande de la personne/, a.id);
    assert.match(a.system, /sans unité ou devise déclarée, cite la valeur sans en ajouter/, a.id);
    assert.match(a.system, /n’est pas « vendue », « commandée » ou « en stock » si la source ne le dit pas/, a.id);
    assert.match(a.system, /aucun client, aucune liste ni aucun contact joignable/, a.id);
  }
});

test('DC-5 the same contract for every agent run through the gateway (no case-specific code): no bare period, missing sources explained', async () => {
  for (const a of AGENTS) {
    const r = recorder();
    const c = { id: `contract-${a.id}`, agent: a.id, label: 'FICTIF', question: 'Que me conseilles-tu ?', sources: Object.fromEntries(a.sources.filter((k) => k !== 'nordla').map((k, i) => [k, i === 0 ? { status: 'available', data: { value: 1 } } : { status: 'unavailable' }])) };
    const out = await runCase(c, { provider: r.provider, spec: 'anthropic:fake' });
    if (!out.ok) { assert.equal(out.error.code, 'AGENT_NO_DATA', `${a.id}: ${out.error.code}`); continue; } // e.g. Publicités requires its ad account
    const user = JSON.parse(r.calls[0].user);
    assert.equal('period' in user, false, a.id);
    assert.equal(user.analysisWindow.setBy, 'nordla', a.id);
    for (const k of a.sources) { const v = user.context[k]; if (v && v.status !== 'available') assert.equal(v.meaning, UNAVAILABLE_MEANING, `${a.id}.${k}`); } // the agent's sources (the goal has its own rule)
  }
});
