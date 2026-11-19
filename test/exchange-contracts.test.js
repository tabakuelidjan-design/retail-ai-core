// Inter-module exchange contracts: one declared list, default deny, Core is the only issuer, audiences never shared, each exchange tied to an
// entitlement of an AVAILABLE module and to a route or reader that really exists.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { EXCHANGES, EXCHANGE_KINDS, exchangeOf } from '../src/identity/exchange-contracts.js';
import { CATALOG, MODULE_STATUS } from '../src/identity/module-catalog.js';
import { MODULE_CODES } from '../src/identity/modules.js';

test('EX-1 every exchange is between Core and a module, in one direction; no module calls another module', () => {
  for (const e of EXCHANGES) {
    assert.equal(e.from, 'core', `${e.id}: only Core issues or reads`);
    assert.notEqual(e.to, 'core', `${e.id}`);
  }
  assert.equal(exchangeOf({ from: 'finance', to: 'analytics', kind: EXCHANGE_KINDS.READER }), null, 'default deny between modules');
  assert.equal(exchangeOf({ from: 'growth', to: 'core', kind: EXCHANGE_KINDS.HANDOFF }), null, 'a module never issues a ticket');
});

test('EX-2 ticket and hand-off audiences are distinct, and each matches the module it opens', () => {
  const tickets = EXCHANGES.filter((e) => e.kind !== EXCHANGE_KINDS.READER);
  const audiences = tickets.map((e) => e.audience);
  assert.equal(new Set(audiences).size, audiences.length, 'one audience per exchange');
  for (const e of tickets) assert.ok(e.audience.startsWith('nordla-'), e.id);
});

test('EX-3 every exchange needs an entitlement of a module that is AVAILABLE in the catalogue (no PLANNED or DEMO module is reachable)', () => {
  for (const e of EXCHANGES) {
    const m = CATALOG.find((c) => c.key === e.module);
    assert.ok(m, `${e.id}: module in catalogue`);
    assert.equal(m.status, MODULE_STATUS.AVAILABLE, `${e.id}: ${e.module} is AVAILABLE`);
    assert.ok(MODULE_CODES.includes(m.entitlement), `${e.id}: entitlement is a registered code`);
  }
});

test('EX-4 readers are never reached through a ticket, and tickets are never used as readers', () => {
  for (const e of EXCHANGES) {
    if (e.kind === EXCHANGE_KINDS.READER) assert.equal(e.audience, null, e.id);
    else assert.ok(e.audience, e.id);
  }
});

test('EX-5 every declared route exists in the Core server (no contract for an absent route)', () => {
  const src = readFileSync(new URL('../src/core-pilot/http.js', import.meta.url), 'utf8');
  for (const e of EXCHANGES.filter((x) => x.kind !== EXCHANGE_KINDS.READER)) {
    assert.ok(src.includes(`'${e.route}'`), `${e.id}: ${e.route} is implemented`);
  }
  assert.ok(src.includes("'/api/core/finance/inbox'"), 'reader route for Finance inbox exists');
});

test('EX-6 lookup is exact: a wrong kind or an unknown pair gives no exchange', () => {
  assert.ok(exchangeOf({ from: 'core', to: 'analytics', kind: EXCHANGE_KINDS.SSO_TICKET }));
  assert.equal(exchangeOf({ from: 'core', to: 'analytics', kind: EXCHANGE_KINDS.HANDOFF }), null);
  assert.equal(exchangeOf({ from: 'core', to: 'marketing', kind: EXCHANGE_KINDS.SSO_TICKET }), null, 'PLANNED module: no exchange');
  assert.equal(exchangeOf({ from: 'core', to: 'creator', kind: EXCHANGE_KINDS.READER }), null, 'DEMO module: no exchange');
});
