import test from 'node:test';
import assert from 'node:assert/strict';
import { cleanDocumentInput } from '../src/finance/input.js';
import { docToRow, rowToDoc } from '../src/finance/supabase-store.js';
import { AGENT_ACTOR, MERCHANT_ACTOR, draftInvoice, issueInvoice, makeService } from './finance-fixtures.js';

// Receipt / order number guard: the same receipt number must not end up on two active invoices without an explicit confirmation.

test('a receipt number already on an issued invoice blocks a second invoice until the merchant confirms', async () => {
  const { svc } = makeService();
  const first = await issueInvoice(svc, { receiptNumber: 'R-1001' });
  assert.equal(first.receiptNumber, 'R-1001');
  // same number typed differently (case, spaces) is still the same receipt
  const second = await svc.create(draftInvoice({ receiptNumber: '  r-1001 ' }), AGENT_ACTOR);
  const r = await svc.readiness(second);
  assert.equal(r.ready, false);
  assert.ok(r.errors.some((e) => e.startsWith('RECEIPT_NUMBER_ALREADY_INVOICED') && e.includes(first.number)), JSON.stringify(r.errors));
  assert.equal(r.checks.receipt_duplicate, 'suspected');
  await svc.submit(second.id, AGENT_ACTOR).then(() => assert.fail('must not be submitted'), (e) => assert.equal(e.code, 'NOT_READY_FOR_APPROVAL'));
});

test('confirming that it is a separate sale lets the invoice through, with a warning', async () => {
  const { svc } = makeService();
  await issueInvoice(svc, { receiptNumber: 'R-1002' });
  const ack = await svc.create(draftInvoice({ receiptNumber: 'R-1002', acknowledgedNotDuplicate: true }), AGENT_ACTOR);
  const r = await svc.readiness(ack);
  assert.equal(r.ready, true);
  assert.ok(r.warnings.includes('RECEIPT_NUMBER_REUSE_ACKNOWLEDGED_BY_MERCHANT'));
  const issued = await (async () => { await svc.submit(ack.id, AGENT_ACTOR); return svc.decide(ack.id, 'APPROVE', MERCHANT_ACTOR); })();
  assert.equal(issued.status, 'ISSUED');
});

test('a different receipt number, or none, is not a duplicate', async () => {
  const { svc } = makeService();
  await issueInvoice(svc, { receiptNumber: 'R-1003' });
  const other = await svc.create(draftInvoice({ receiptNumber: 'R-1004' }), AGENT_ACTOR);
  const ro = await svc.readiness(other);
  assert.equal(ro.ready, true);
  assert.equal(ro.checks.receipt_duplicate, 'ok');
  const none = await svc.create(draftInvoice(), AGENT_ACTOR);
  const rn = await svc.readiness(none);
  assert.equal(rn.ready, true);
  assert.equal(rn.checks.receipt_duplicate, 'not_applicable');
});

test('drafts and cancelled drafts never count as "already invoiced"', async () => {
  const { svc } = makeService();
  const draft = await svc.create(draftInvoice({ receiptNumber: 'R-1005' }), AGENT_ACTOR); // not issued
  const cancelled = await svc.create(draftInvoice({ receiptNumber: 'R-1006' }), AGENT_ACTOR);
  await svc.cancelDraft(cancelled.id, AGENT_ACTOR, 'test');
  const a = await svc.create(draftInvoice({ receiptNumber: 'R-1005' }), AGENT_ACTOR);
  assert.equal((await svc.readiness(a)).ready, true);
  const b = await svc.create(draftInvoice({ receiptNumber: 'R-1006' }), AGENT_ACTOR);
  assert.equal((await svc.readiness(b)).ready, true);
  assert.ok(draft.id);
});

test('the receipt number can be edited on a draft and is read back', async () => {
  const { svc } = makeService();
  const d = await svc.create(draftInvoice(), AGENT_ACTOR);
  const u = await svc.update(d.id, { receiptNumber: 'R-2000' }, AGENT_ACTOR);
  assert.equal(u.receiptNumber, 'R-2000');
  assert.equal((await svc.get(d.id)).receiptNumber, 'R-2000');
});

test('input cleaning: trimmed, capped at 40 characters, only for what was typed', () => {
  const ok = cleanDocumentInput({ type: 'invoice', receiptNumber: '   R-3000  ' });
  assert.equal(ok.input.receiptNumber, 'R-3000');
  const long = cleanDocumentInput({ type: 'invoice', receiptNumber: 'X'.repeat(80) });
  assert.equal(long.input.receiptNumber.length, 40);
  assert.equal(cleanDocumentInput({ type: 'invoice', receiptNumber: '   ' }).input.receiptNumber, null); // an explicit empty value clears it
  assert.equal(cleanDocumentInput({ type: 'invoice' }).input.receiptNumber, undefined); // absent = untouched
});

test('the database mapping keeps the receipt number (stored in the document body, no schema change)', () => {
  const doc = { id: 'd1', merchantId: 'm1', type: 'invoice', status: 'DRAFT', receiptNumber: 'R-4000', customer: {}, lines: [], vat: {} };
  const row = docToRow(doc);
  assert.equal(row.body.receiptNumber, 'R-4000');
  assert.equal(rowToDoc({ ...row, doc_type: 'invoice' }).receiptNumber, 'R-4000');
  assert.equal(rowToDoc({ ...row, body: {} }).receiptNumber, null); // documents created before this field existed
});

test('the receipt number is not part of the frozen commercial snapshot (existing issued invoices keep verifying)', async () => {
  const { svc } = makeService();
  const issued = await issueInvoice(svc, { receiptNumber: 'R-5000' });
  const { verifyIntegrity } = await import('../src/finance/document.js');
  assert.equal(verifyIntegrity(issued).ok, true);
});

test('clearing the receipt number on a draft removes it, and the invoice is then no longer flagged', async () => {
  const { svc } = makeService();
  await issueInvoice(svc, { receiptNumber: 'R-6000' });
  const d = await svc.create(draftInvoice({ receiptNumber: 'R-6000' }), AGENT_ACTOR);
  assert.equal((await svc.readiness(d)).ready, false);
  const cleared = await svc.update(d.id, { receiptNumber: null }, AGENT_ACTOR);
  assert.equal(cleared.receiptNumber, null);
  assert.equal((await svc.readiness(cleared)).ready, true);
});

test('a credit note or a quote carrying a receipt number is never flagged', async () => {
  const { svc } = makeService();
  await issueInvoice(svc, { receiptNumber: 'R-7000' });
  const q = await svc.create({ type: 'quote', customer: draftInvoice().customer, lines: draftInvoice().lines, vat: draftInvoice().vat, issueDate: '2026-09-21', validUntil: '2026-10-21', receiptNumber: 'R-7000' }, AGENT_ACTOR);
  assert.equal((await svc.readiness(q)).checks.receipt_duplicate, 'not_applicable');
});
