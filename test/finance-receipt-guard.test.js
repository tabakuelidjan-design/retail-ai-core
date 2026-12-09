import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { cleanDocumentInput } from '../src/finance/input.js';
import { docToRow, rowToDoc, translateDbError } from '../src/finance/supabase-store.js';
import { verifyIntegrity } from '../src/finance/document.js';
import { receiptKeyOf } from '../src/finance/linking.js';
import { AGENT_ACTOR, CUSTOMER, LINES, MERCHANT_ACTOR, VAT_OK, draftInvoice, issueInvoice, makeService } from './finance-fixtures.js';

// Receipt / order number guard.
//   1. same receipt (same source) already on an active invoice: HARD block, shows the existing invoice number, no way to pass it with the "separate sale" box
//   2. same amount, same customer, close dates, DIFFERENT receipt: warning that the merchant can confirm
//   3. two simultaneous requests can never produce two active invoices for the same receipt

const otherLines = [{ ...LINES[0], unitPrice: '77.00' }];
const submitAll = async (svc, ids) => { for (const id of ids) await svc.submit(id, AGENT_ACTOR); };

// ---------- 1. same receipt: hard block ----------
test('the same receipt on an issued invoice blocks a second invoice and names the existing one', async () => {
  const { svc } = makeService();
  const first = await issueInvoice(svc, { receiptNumber: 'R-1001' });
  assert.equal(first.receiptNumber, 'R-1001');
  const second = await svc.create(draftInvoice({ receiptNumber: '  r-1001 ' }), AGENT_ACTOR); // case and spaces do not matter
  const r = await svc.readiness(second);
  assert.equal(r.ready, false);
  assert.ok(r.errors.some((e) => e.startsWith('RECEIPT_NUMBER_ALREADY_INVOICED') && e.includes(first.number)), JSON.stringify(r.errors));
  assert.equal(r.checks.receipt_duplicate, 'blocked');
  await svc.submit(second.id, AGENT_ACTOR).then(() => assert.fail('must not be submitted'), (e) => assert.equal(e.code, 'NOT_READY_FOR_APPROVAL'));
});

test('the "separate sale" box can NOT pass a same-receipt duplicate', async () => {
  const { svc } = makeService();
  const first = await issueInvoice(svc, { receiptNumber: 'R-1002' });
  const ack = await svc.create(draftInvoice({ receiptNumber: 'R-1002', acknowledgedNotDuplicate: true }), AGENT_ACTOR);
  const r = await svc.readiness(ack);
  assert.equal(r.ready, false);
  assert.ok(r.errors.some((e) => e.startsWith('RECEIPT_NUMBER_ALREADY_INVOICED') && e.includes(first.number)));
  await svc.submit(ack.id, AGENT_ACTOR).then(() => assert.fail('must not be submitted'), (e) => assert.equal(e.code, 'NOT_READY_FOR_APPROVAL'));
});

test('the same number from ANOTHER source (another cash register) is a different receipt; the same source is not', async () => {
  const { svc } = makeService();
  await issueInvoice(svc, { receiptNumber: '1001', receiptSource: 'Caisse 1', lines: otherLines });
  const sameSource = await svc.create(draftInvoice({ receiptNumber: '1001', receiptSource: ' caisse 1 ' }), AGENT_ACTOR);
  assert.equal((await svc.readiness(sameSource)).ready, false);
  const otherSource = await svc.create(draftInvoice({ receiptNumber: '1001', receiptSource: 'Caisse 2' }), AGENT_ACTOR);
  const r = await svc.readiness(otherSource);
  assert.equal(r.checks.receipt_duplicate, 'ok');
  assert.ok(!r.errors.some((e) => e.startsWith('RECEIPT_NUMBER_ALREADY_INVOICED')));
  assert.equal(receiptKeyOf({ receiptNumber: '1001', receiptSource: 'Caisse 1' }), 'caisse1|1001');
  assert.equal(receiptKeyOf({ receiptNumber: ' ' }), '');
});

test('drafts, cancelled drafts, quotes and credit notes never count as "already invoiced"', async () => {
  const { svc } = makeService();
  await svc.create(draftInvoice({ receiptNumber: 'R-1005' }), AGENT_ACTOR); // a draft is not an issued invoice
  const cancelled = await svc.create(draftInvoice({ receiptNumber: 'R-1006' }), AGENT_ACTOR);
  await svc.cancelDraft(cancelled.id, AGENT_ACTOR, 'test');
  assert.equal((await svc.readiness(await svc.create(draftInvoice({ receiptNumber: 'R-1005' }), AGENT_ACTOR))).ready, true);
  assert.equal((await svc.readiness(await svc.create(draftInvoice({ receiptNumber: 'R-1006' }), AGENT_ACTOR))).ready, true);
  await issueInvoice(svc, { receiptNumber: 'R-7000' });
  const q = await svc.create({ type: 'quote', customer: CUSTOMER, lines: LINES, vat: VAT_OK, issueDate: '2026-09-21', validUntil: '2026-10-21', receiptNumber: 'R-7000' }, AGENT_ACTOR);
  assert.equal((await svc.readiness(q)).checks.receipt_duplicate, 'not_applicable');
});

// ---------- 2. same amount, different receipt: warning with confirmation ----------
test('same amount + same customer + close dates + a DIFFERENT receipt: blocked until the merchant confirms', async () => {
  const { svc } = makeService();
  const first = await issueInvoice(svc, { receiptNumber: 'R-2001' });
  const second = await svc.create(draftInvoice({ receiptNumber: 'R-2002' }), AGENT_ACTOR);
  const r = await svc.readiness(second);
  assert.equal(r.ready, false);
  assert.ok(r.errors.some((e) => e.startsWith('SAME_AMOUNT_DIFFERENT_RECEIPT') && e.includes(first.number)), JSON.stringify(r.errors));
  assert.equal(r.checks.receipt_amount, 'suspected');
  const ack = await svc.create(draftInvoice({ receiptNumber: 'R-2002', acknowledgedNotDuplicate: true }), AGENT_ACTOR);
  const r2 = await svc.readiness(ack);
  assert.equal(r2.ready, true);
  assert.ok(r2.warnings.includes('SAME_AMOUNT_DIFFERENT_RECEIPT_ACKNOWLEDGED_BY_MERCHANT'));
  await svc.submit(ack.id, AGENT_ACTOR);
  assert.equal((await svc.decide(ack.id, 'APPROVE', MERCHANT_ACTOR)).status, 'ISSUED');
});

test('another amount, another customer, or far-apart dates are not suspicious', async () => {
  const { svc } = makeService();
  await issueInvoice(svc, { receiptNumber: 'R-2101' });
  const amount = await svc.readiness(await svc.create(draftInvoice({ receiptNumber: 'R-2102', lines: otherLines }), AGENT_ACTOR));
  assert.equal(amount.ready, true); assert.equal(amount.checks.receipt_amount, 'ok');
  const customer = await svc.readiness(await svc.create(draftInvoice({ receiptNumber: 'R-2103', customer: { ...CUSTOMER, name: 'Another Customer SRL', vatNumber: 'BE0000000097', enterpriseNumber: '0000.000.097' } }), AGENT_ACTOR));
  assert.equal(customer.ready, true);
  const far = await svc.readiness(await svc.create(draftInvoice({ receiptNumber: 'R-2104', issueDate: '2026-10-30' }), AGENT_ACTOR));
  assert.equal(far.ready, true);
});

test('no receipt number typed: nothing is checked, as before', async () => {
  const { svc } = makeService();
  await issueInvoice(svc, { receiptNumber: 'R-2201' });
  const none = await svc.readiness(await svc.create(draftInvoice(), AGENT_ACTOR));
  assert.equal(none.ready, true);
  assert.equal(none.checks.receipt_duplicate, 'not_applicable');
});

// ---------- 3. concurrency ----------
test('two simultaneous issuances for the same receipt: exactly one invoice is issued, the other is refused and burns no number', async () => {
  const { svc } = makeService();
  const a = await svc.create(draftInvoice({ receiptNumber: 'R-3001' }), AGENT_ACTOR);
  const b = await svc.create(draftInvoice({ receiptNumber: 'R-3001' }), AGENT_ACTOR);
  await submitAll(svc, [a.id, b.id]); // both pass the readiness check while none is issued yet: this is the race
  const results = await Promise.allSettled([svc.decide(a.id, 'APPROVE', MERCHANT_ACTOR), svc.decide(b.id, 'APPROVE', MERCHANT_ACTOR)]);
  assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1);
  const lost = results.find((r) => r.status === 'rejected');
  assert.equal(lost.reason.code, 'RECEIPT_NUMBER_ALREADY_INVOICED');
  const next = await issueInvoice(svc, { receiptNumber: 'R-3002', lines: otherLines });
  assert.equal(next.number, 'INV-2026-0002', 'the refused attempt must not consume an invoice number');
});

test('a double click on the same document issues it once', async () => {
  const { svc } = makeService();
  const d = await svc.create(draftInvoice({ receiptNumber: 'R-3101' }), AGENT_ACTOR);
  await svc.submit(d.id, AGENT_ACTOR);
  const results = await Promise.allSettled([svc.decide(d.id, 'APPROVE', MERCHANT_ACTOR), svc.decide(d.id, 'APPROVE', MERCHANT_ACTOR), svc.decide(d.id, 'APPROVE', MERCHANT_ACTOR)]);
  assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1);
  assert.equal((await issueInvoice(svc, { receiptNumber: 'R-3102', lines: otherLines })).number, 'INV-2026-0002');
});

test('the database has the same rule as a unique index, and its error becomes the same code', () => {
  const sql = readFileSync(new URL('../supabase/migrations/20261209100000_finance_receipt_unique.sql', import.meta.url), 'utf8');
  assert.match(sql, /create unique index[^;]*fin_documents_one_active_invoice_per_receipt_uq/s);
  assert.match(sql, /body ->> 'receiptKey'|body->>'receiptKey'/);
  for (const s of ['ISSUED', 'SENT', 'PARTIALLY_PAID', 'PAID']) assert.ok(sql.includes(`'${s}'`), s);
  assert.ok(!/'CREDITED'|'CANCELLED'|'DRAFT'/.test(sql.replace(/--.*$/gm, '')), 'drafts, cancelled and credited invoices must stay outside the index');
  assert.equal(translateDbError(new Error('duplicate key value violates unique constraint "fin_documents_one_active_invoice_per_receipt_uq"')).code, 'RECEIPT_NUMBER_ALREADY_INVOICED');
});

// ---------- field plumbing ----------
test('the receipt number and source can be edited on a draft, and cleared', async () => {
  const { svc } = makeService();
  const d = await svc.create(draftInvoice(), AGENT_ACTOR);
  const u = await svc.update(d.id, { receiptNumber: 'R-4001', receiptSource: 'Caisse 1' }, AGENT_ACTOR);
  assert.equal(u.receiptNumber, 'R-4001'); assert.equal(u.receiptSource, 'Caisse 1');
  const cleared = await svc.update(d.id, { receiptNumber: null, receiptSource: null }, AGENT_ACTOR);
  assert.equal(cleared.receiptNumber, null);
});

test('input cleaning: trimmed, capped, an explicit empty value clears, absent = untouched', () => {
  const typed = cleanDocumentInput({ type: 'invoice', receiptNumber: '   R-3000  ', receiptSource: ' Caisse 2 ' }).input;
  assert.equal(typed.receiptNumber, 'R-3000');
  assert.equal(typed.receiptSource, 'Caisse 2');
  assert.equal(cleanDocumentInput({ type: 'invoice', receiptNumber: 'X'.repeat(80) }).input.receiptNumber.length, 40);
  assert.equal(cleanDocumentInput({ type: 'invoice', receiptSource: 'Y'.repeat(80) }).input.receiptSource.length, 30);
  assert.equal(cleanDocumentInput({ type: 'invoice', receiptNumber: '   ' }).input.receiptNumber, null);
  assert.equal(cleanDocumentInput({ type: 'invoice' }).input.receiptNumber, undefined);
});

test('the database mapping keeps the receipt number and source, and stores the normalised key the unique index uses', () => {
  const doc = { id: 'd1', merchantId: 'm1', type: 'invoice', status: 'DRAFT', receiptNumber: 'R-4000', receiptSource: 'Caisse 1', customer: {}, lines: [], vat: {} };
  const row = docToRow(doc);
  assert.equal(row.body.receiptNumber, 'R-4000'); assert.equal(row.body.receiptSource, 'Caisse 1'); assert.equal(row.body.receiptKey, 'caisse1|r-4000');
  const back = rowToDoc({ ...row, doc_type: 'invoice' });
  assert.equal(back.receiptNumber, 'R-4000'); assert.equal(back.receiptSource, 'Caisse 1');
  const old = rowToDoc({ ...row, body: {} }); // documents created before this field existed
  assert.equal(old.receiptNumber, null); assert.equal(docToRow(old).body.receiptKey, null);
});

test('the receipt number is not part of the frozen commercial snapshot (existing issued invoices keep verifying)', async () => {
  const { svc } = makeService();
  assert.equal(verifyIntegrity(await issueInvoice(svc, { receiptNumber: 'R-5000', receiptSource: 'Caisse 1' })).ok, true);
});
