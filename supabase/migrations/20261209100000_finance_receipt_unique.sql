-- Finance: the same receipt (same source) can be on at most ONE active invoice.
-- body.receiptKey = "<source>|<number>", case and spaces ignored (written by the application, see receiptKeyOf in src/finance/linking.js).
-- This is the last line of defence behind the service check: two simultaneous issuances for the same receipt cannot both succeed,
-- the loser's whole issuance transaction (number allocation included) is rolled back.
-- Drafts, cancelled invoices and fully credited invoices stay outside the index, so a credited sale can be invoiced again.
-- Additive and reversible:  drop index if exists fin_documents_one_active_invoice_per_receipt_uq;
create unique index if not exists fin_documents_one_active_invoice_per_receipt_uq
  on fin_documents (merchant_id, (body ->> 'receiptKey'))
  where doc_type = 'invoice'
    and status in ('ISSUED', 'SENT', 'PARTIALLY_PAID', 'PAID')
    and (body ->> 'receiptKey') is not null;
