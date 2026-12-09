// Server-side validation and sanitising of everything the browser sends. The browser is never trusted: only whitelisted keys
// survive (no mass assignment of id / status / number / totals / merchantId), text is stripped of control characters and capped,
// numbers must match strict decimal patterns, and identifiers must look like identifiers. This is SHAPE validation; the finance
// engine remains the only authority for amounts, VAT and lifecycle rules.

import { normalizeBelgianNumber } from './company.js';
import { REVENUE_BASES } from './document.js';
import { isValidIban, sanitizeText } from './settings.js';
import { VAT_REGIMES } from './vat.js';

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const UUIDISH = /^[A-Za-z0-9_-]{1,64}$/;
const EMAIL = /^[^\s@<>"']{1,64}@[^\s@<>"']{1,190}\.[A-Za-z]{2,}$/;
const QTY = /^\d{1,9}(\.\d{1,3})?$/;
const PRICE = /^\d{1,9}(\.\d{1,4})?$/;
const MONEY = /^\d{1,9}(\.\d{1,2})?$/;
const PERCENT = /^\d{1,3}(\.\d{1,2})?$/;
const isDate = (s) => typeof s === 'string' && DATE.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`));
const plain = (v) => v && typeof v === 'object' && !Array.isArray(v);

/** Decimal input as a string, or null when it is not a plain non-negative decimal of the allowed precision. */
function decimal(v, re) {
  if (typeof v === 'number') v = String(v);
  if (typeof v !== 'string') return null;
  const s = v.trim().replace(',', '.');
  return re.test(s) ? s : null;
}

export function cleanAddress(a, errors, prefix) {
  const out = { street: null, postalCode: null, city: null, countryCode: null };
  if (!plain(a)) return out;
  out.street = sanitizeText(a.street, 120); out.postalCode = sanitizeText(a.postalCode, 20); out.city = sanitizeText(a.city, 80);
  out.countryCode = sanitizeText(a.countryCode, 2)?.toUpperCase() ?? null;
  if (out.countryCode && !/^[A-Z]{2}$/.test(out.countryCode)) errors.push({ field: `${prefix}.countryCode`, code: 'COUNTRY_CODE_INVALID' });
  return out;
}

/** Company identity fields shared by the directory and the invoice customer block. */
export function cleanCompany(c, errors, prefix = 'customer', { identityFromDirectory = false, allowNotes = false } = {}) {
  if (!plain(c)) { errors.push({ field: prefix, code: 'REQUIRED' }); return {}; }
  const out = { kind: c.kind === 'individual' ? 'individual' : 'business', name: sanitizeText(c.name, 120), address: cleanAddress(c.address, errors, `${prefix}.address`) };
  // With a directory company id the identity (name, numbers, address) is loaded server-side, so the client need not send it.
  if (!out.name && !(identityFromDirectory && typeof c.companyId === 'string')) errors.push({ field: `${prefix}.name`, code: 'REQUIRED' });
  for (const k of ['vatNumber', 'enterpriseNumber']) {
    const raw = sanitizeText(c[k], 30);
    if (!raw) continue;
    const n = normalizeBelgianNumber(raw);
    const belgian = out.address.countryCode === 'BE' || /^BE/i.test(raw) || k === 'enterpriseNumber';
    if (belgian) { if (!n.ok) errors.push({ field: `${prefix}.${k}`, code: `BELGIAN_NUMBER_${n.reason}` }); else { out[k] = k === 'vatNumber' ? n.vatNumber : n.enterpriseNumber; out.peppolId = n.peppolId; } }
    else out[k] = raw.toUpperCase();
  }
  const email = sanitizeText(c.email, 200);
  if (email) { if (EMAIL.test(email)) out.email = email; else errors.push({ field: `${prefix}.email`, code: 'EMAIL_INVALID' }); }
  const ref = sanitizeText(c.buyerReference, 60);
  if (ref) out.buyerReference = ref;
  if (c.companyId != null) { if (typeof c.companyId === 'string' && UUIDISH.test(c.companyId)) out.companyId = c.companyId; else errors.push({ field: `${prefix}.companyId`, code: 'ID_INVALID' }); }
  // Notes are a Contact-only field (an internal reminder for the merchant) - gated behind allowNotes so the
  // shared invoice/quote customer block (identityFromDirectory: true) can never pick one up into a document
  // snapshot. "Une note n'apparaît jamais sur les factures." c.notes !== undefined (rather than truthiness)
  // so sending an empty string can actually clear a previously saved note.
  if (allowNotes && c.notes !== undefined) out.notes = sanitizeText(c.notes, 2000);
  if (allowNotes) {
    // Contacts form only. Phone: digits with the usual separators, 6 to 15 digits (E.164 length), an optional leading +.
    if (c.phone !== undefined) { const ph = sanitizeText(c.phone, 30); if (!ph) out.phone = null; else if (/^\+?[0-9 ().\/-]+$/.test(ph) && ph.replace(/[^0-9]/g, '').length >= 6 && ph.replace(/[^0-9]/g, '').length <= 15) out.phone = ph; else errors.push({ field: `${prefix}.phone`, code: 'PHONE_INVALID' }); }
    // IBAN: the same ISO 13616 mod-97 check as the seller IBAN in Settings; stored compact and upper-case.
    if (c.iban !== undefined) { const ib = sanitizeText(c.iban, 40); if (!ib) out.iban = null; else { const compact = ib.toUpperCase().replace(/\s+/g, ''); if (isValidIban(compact)) out.iban = compact; else errors.push({ field: `${prefix}.iban`, code: 'IBAN_INVALID' }); } }
    // First name: individuals only (a company has a single legal name).
    if (c.firstName !== undefined) out.firstName = out.kind === 'individual' ? sanitizeText(c.firstName, 80) : null;
    // Declared roles: when given, at least one of customer / supplier.
    if (c.roles !== undefined) {
      const r = plain(c.roles) ? c.roles : {};
      out.declaredRoles = { customer: r.customer === true, supplier: r.supplier === true };
      if (!out.declaredRoles.customer && !out.declaredRoles.supplier) errors.push({ field: `${prefix}.roles`, code: 'ROLE_REQUIRED' });
    }
  }
  return out;
}

/** Traceability reference to the Retail Core product/variant a line was picked from. Copied data only; never looked up again. */
export function cleanCatalogRef(c) {
  if (!plain(c) || c.source !== 'retail_core') return null;
  const id = (v) => { const t = sanitizeText(v, 64); return t && /^[A-Za-z0-9_-]{8,64}$/.test(t) ? t : null; };
  const out = { source: 'retail_core', productId: id(c.productId), variantId: id(c.variantId), productTitle: sanitizeText(c.productTitle, 200), variantTitle: sanitizeText(c.variantTitle, 200), sku: sanitizeText(c.sku, 80) };
  if (!out.productId || !out.variantId) return null;
  if (plain(c.priceSnapshot)) { const amount = sanitizeText(c.priceSnapshot.amount, 20); if (amount && /^\d+(\.\d{1,4})?$/.test(amount)) out.priceSnapshot = { amount, taxesIncluded: c.priceSnapshot.taxesIncluded === true, at: sanitizeText(c.priceSnapshot.at, 40) }; }
  return out;
}

/** Validate the line editor rows. Returns the cleaned lines, or null (with errors recorded) when the array itself is unusable. */
export function cleanLines(rawLines, errors) {
  const e = (field, code) => errors.push({ field, code });
  if (!Array.isArray(rawLines) || rawLines.length === 0) { e('lines', 'AT_LEAST_ONE_LINE_REQUIRED'); return null; }
  if (rawLines.length > 100) { e('lines', 'TOO_MANY_LINES'); return null; }
  return rawLines.map((l, i) => {
    const p = `lines[${i}]`;
    if (!plain(l)) { e(p, 'LINE_INVALID'); return {}; }
    const line = { description: sanitizeText(l.description, 500), unit: sanitizeText(l.unit, 20), sku: sanitizeText(l.sku, 80), catalog: cleanCatalogRef(l.catalog) };
    if (!line.description) e(`${p}.description`, 'REQUIRED');
    line.quantity = decimal(l.quantity, QTY); if (line.quantity === null) e(`${p}.quantity`, 'QUANTITY_INVALID');
    if (l.priceOrigin === 'GROSS_CATALOGUE') {
      // the catalogue price incl. VAT is authoritative; the ex-VAT price is derived by the finance engine
      line.priceOrigin = 'GROSS_CATALOGUE';
      line.grossUnitPrice = decimal(l.grossUnitPrice, PRICE); if (line.grossUnitPrice === null) e(`${p}.grossUnitPrice`, 'GROSS_PRICE_INVALID');
      if (l.grossVatRate != null && l.grossVatRate !== '') { line.grossVatRate = decimal(l.grossVatRate, PERCENT); if (line.grossVatRate === null) e(`${p}.grossVatRate`, 'VAT_RATE_INVALID'); }
    } else {
      line.unitPrice = decimal(l.unitPrice, PRICE); if (line.unitPrice === null) e(`${p}.unitPrice`, 'UNIT_PRICE_INVALID');
    }
    line.vatRate = decimal(l.vatRate, PERCENT); if (line.vatRate === null) e(`${p}.vatRate`, 'VAT_RATE_INVALID');
    if (l.discountPercent != null && l.discountPercent !== '') { line.discountPercent = decimal(l.discountPercent, PERCENT); if (line.discountPercent === null) e(`${p}.discountPercent`, 'DISCOUNT_INVALID'); }
    if (l.discountAmount != null && l.discountAmount !== '') { line.discountAmount = decimal(l.discountAmount, MONEY); if (line.discountAmount === null) e(`${p}.discountAmount`, 'DISCOUNT_INVALID'); }
    return line;
  });
}

/** VAT treatment block: regime must be a known one; the merchant confirmation is an explicit boolean. */
export function cleanVat(v, errors) {
  const x = plain(v) ? v : {};
  if (x.regime != null && !VAT_REGIMES[x.regime]) errors.push({ field: 'vat.regime', code: 'VAT_REGIME_UNKNOWN' });
  return { regime: VAT_REGIMES[x.regime] ? x.regime : null, confirmed: x.confirmed === true, mention: sanitizeText(x.mention, 300) };
}

/** @returns {{input: object, errors: Array<{field: string, code: string}>}} */
export function cleanDocumentInput(body) {
  const errors = [];
  const e = (field, code) => errors.push({ field, code });
  const b = plain(body) ? body : {};
  const input = {};
  if (!['quote', 'invoice'].includes(b.type)) e('type', 'TYPE_MUST_BE_QUOTE_OR_INVOICE'); else input.type = b.type;
  input.customer = cleanCompany(b.customer, errors, 'customer', { identityFromDirectory: true });
  for (const k of ['issueDate', 'dueDate', 'validUntil']) { if (b[k] == null || b[k] === '') continue; if (isDate(b[k])) input[k] = b[k]; else e(k, 'DATE_INVALID'); }
  if (b.paymentTermsDays != null && b.paymentTermsDays !== '') { const n = Number(b.paymentTermsDays); if (Number.isInteger(n) && n >= 0 && n <= 365) input.paymentTermsDays = n; else e('paymentTermsDays', 'PAYMENT_TERMS_INVALID'); }
  input.paymentTerms = sanitizeText(b.paymentTerms, 500);
  input.notes = sanitizeText(b.notes, 2000);
  if (b.currency != null) { const c = sanitizeText(b.currency, 3)?.toUpperCase(); if (c && /^[A-Z]{3}$/.test(c)) input.currency = c; else e('currency', 'CURRENCY_INVALID'); }
  if (b.language != null) { if (['fr', 'nl', 'en'].includes(b.language)) input.language = b.language; else e('language', 'LANGUAGE_INVALID'); }
  input.vat = cleanVat(b.vat, errors);
  if (b.revenueBasis != null) { if (REVENUE_BASES.includes(b.revenueBasis)) input.revenueBasis = b.revenueBasis; else e('revenueBasis', 'REVENUE_BASIS_INVALID'); }
  if (b.sourceOrderId != null && b.sourceOrderId !== '') { if (typeof b.sourceOrderId === 'string' && UUIDISH.test(b.sourceOrderId)) input.sourceOrderId = b.sourceOrderId; else e('sourceOrderId', 'ID_INVALID'); }
  input.acknowledgedNotDuplicate = b.acknowledgedNotDuplicate === true;
  if ('receiptNumber' in b) input.receiptNumber = sanitizeText(b.receiptNumber, 40) || null; // an empty value clears it on a draft
  if ('receiptSource' in b) input.receiptSource = sanitizeText(b.receiptSource, 30) || null; // which cash register / channel produced the receipt

  const cleaned = cleanLines(b.lines, errors);
  if (cleaned) input.lines = cleaned;
  return { input, errors };
}

export function cleanPaymentInput(b) {
  const errors = [];
  const p = plain(b) ? b : {};
  const amount = decimal(p.amount, MONEY);
  if (amount === null && !(typeof p.amount === 'string' && /^-\d{1,9}(\.\d{1,2})?$/.test(p.amount.trim()))) errors.push({ field: 'amount', code: 'AMOUNT_INVALID' });
  if (!isDate(p.paidOn)) errors.push({ field: 'paidOn', code: 'DATE_INVALID' });
  const method = sanitizeText(p.method, 40);
  const METHODS = ['bank_transfer', 'cash', 'card', 'qr_kbc', 'other'];
  if (method && !METHODS.includes(method)) errors.push({ field: 'method', code: 'METHOD_INVALID' });
  // idempotency key: chosen by the client when the form opens, so a double click or a retry after a lost answer is the SAME operation (absent = a fresh operation each time)
  const idempotencyKey = typeof p.idempotencyKey === 'string' && /^[A-Za-z0-9_.:-]{8,120}$/.test(p.idempotencyKey) ? p.idempotencyKey : undefined;
  return { errors, payment: { amount: amount ?? String(p.amount ?? '').trim(), paidOn: p.paidOn, method: method ?? 'other', reference: sanitizeText(p.reference, 100) ?? undefined, idempotencyKey }, note: sanitizeText(p.note, 300) };
}


const KEY = /^[A-Za-z0-9_.:-]{8,120}$/;
const METHODS_V1 = ['cash', 'bank_transfer', 'card', 'bancontact', 'direct_debit', 'other'];
const SOURCE = /^[a-z][a-z0-9_:.-]{0,39}$/;

/** Shape validation of a payment COMMAND (receive, pay, refund). Only whitelisted keys survive; amounts are strict decimals; identifiers must look like identifiers. The service and the database stay the authority. */
export function cleanPaymentCommand(b, { allocations: wantsAllocations = true } = {}) {
  const errors = []; const p = plain(b) ? b : {};
  const amount = decimal(p.amount, MONEY); if (amount === null || Number(amount) <= 0) errors.push({ field: 'amount', code: 'AMOUNT_INVALID' });
  if (!isDate(p.paidOn)) errors.push({ field: 'paidOn', code: 'DATE_INVALID' });
  const method = p.method == null || p.method === '' ? 'other' : sanitizeText(p.method, 40); if (!METHODS_V1.includes(method)) errors.push({ field: 'method', code: 'METHOD_INVALID' });
  const source = p.source == null || p.source === '' ? 'manual' : String(p.source); if (!SOURCE.test(source)) errors.push({ field: 'source', code: 'SOURCE_INVALID' });
  const idempotencyKey = p.idempotencyKey == null || p.idempotencyKey === '' ? undefined : String(p.idempotencyKey); if (idempotencyKey !== undefined && !KEY.test(idempotencyKey)) errors.push({ field: 'idempotencyKey', code: 'KEY_INVALID' });
  const refundOfPaymentId = p.refundOfPaymentId == null || p.refundOfPaymentId === '' ? undefined : String(p.refundOfPaymentId); if (refundOfPaymentId !== undefined && !UUIDISH.test(refundOfPaymentId)) errors.push({ field: 'refundOfPaymentId', code: 'ID_INVALID' });
  const allocations = [];
  if (wantsAllocations && p.allocations !== undefined) {
    if (!Array.isArray(p.allocations) || p.allocations.length > 50) errors.push({ field: 'allocations', code: 'ALLOCATIONS_INVALID' });
    else p.allocations.forEach((a, i) => {
      const id = plain(a) ? (a.documentId ?? a.supplierInvoiceId) : null; const cents = plain(a) ? decimal(a.amount, MONEY) : null;
      if (typeof id !== 'string' || !UUIDISH.test(id)) errors.push({ field: 'allocations[' + i + '].documentId', code: 'ID_INVALID' });
      if (cents === null || Number(cents) <= 0) errors.push({ field: 'allocations[' + i + '].amount', code: 'AMOUNT_INVALID' });
      allocations.push(plain(a) && a.supplierInvoiceId ? { supplierInvoiceId: id, amount: cents } : { documentId: id, amount: cents });
    });
  }
  return { errors, command: { amount: amount ?? '', paidOn: p.paidOn, method, source, reference: sanitizeText(p.reference, 100) ?? undefined, externalReference: sanitizeText(p.externalReference, 200) ?? undefined,
    structuredReference: sanitizeText(p.structuredReference, 40) ?? undefined, bankReference: sanitizeText(p.bankReference, 200) ?? undefined, idempotencyKey, refundOfPaymentId, allocations } };
}

/** Shape validation of an allocate / reverse / void command. */
export function cleanPaymentFollowUp(b, { needsAllocations = false, needsReason = false } = {}) {
  const errors = []; const p = plain(b) ? b : {};
  const idempotencyKey = p.idempotencyKey == null || p.idempotencyKey === '' ? undefined : String(p.idempotencyKey); if (idempotencyKey !== undefined && !KEY.test(idempotencyKey)) errors.push({ field: 'idempotencyKey', code: 'KEY_INVALID' });
  const reason = sanitizeText(p.reason, 300); if (needsReason && !reason) errors.push({ field: 'reason', code: 'REQUIRED' });
  let amountCents = null; if (p.amount !== undefined && p.amount !== null && p.amount !== '') { const d = decimal(p.amount, MONEY); if (d === null || Number(d) <= 0) errors.push({ field: 'amount', code: 'AMOUNT_INVALID' }); else amountCents = Math.round(Number(d) * 100); }
  const allocations = [];
  if (needsAllocations) {
    if (!Array.isArray(p.allocations) || !p.allocations.length || p.allocations.length > 50) errors.push({ field: 'allocations', code: 'ALLOCATIONS_INVALID' });
    else p.allocations.forEach((a, i) => { const id = plain(a) ? (a.documentId ?? a.supplierInvoiceId) : null; const cents = plain(a) ? decimal(a.amount, MONEY) : null;
      if (typeof id !== 'string' || !UUIDISH.test(id)) errors.push({ field: 'allocations[' + i + '].documentId', code: 'ID_INVALID' }); if (cents === null || Number(cents) <= 0) errors.push({ field: 'allocations[' + i + '].amount', code: 'AMOUNT_INVALID' });
      allocations.push(plain(a) && a.supplierInvoiceId ? { supplierInvoiceId: id, amount: cents } : { documentId: id, amount: cents }); });
  }
  return { errors, command: { idempotencyKey, reason: reason ?? undefined, amountCents, allocations } };
}

/** Shape validation of a bank reconciliation command. The suggestion evidence is NEVER taken from the client (fromSuggestion only asks the server to attach its own scoring). */
export function cleanBankReconcile(b) {
  const errors = []; const p = plain(b) ? b : {};
  const idempotencyKey = p.idempotencyKey == null || p.idempotencyKey === '' ? undefined : String(p.idempotencyKey); if (idempotencyKey !== undefined && !/^[A-Za-z0-9_.:-]{8,200}$/.test(idempotencyKey)) errors.push({ field: 'idempotencyKey', code: 'KEY_INVALID' });
  const out = { idempotencyKey, fromSuggestion: p.fromSuggestion === true };
  const alloc = (a, i, base) => { const id = plain(a) ? (a.documentId ?? a.supplierInvoiceId) : null; const c = plain(a) ? decimal(a.amount, MONEY) : null;
    if (typeof id !== 'string' || !UUIDISH.test(id)) errors.push({ field: base + '[' + i + '].id', code: 'ID_INVALID' }); if (c === null || Number(c) <= 0) errors.push({ field: base + '[' + i + '].amount', code: 'AMOUNT_INVALID' });
    return plain(a) && a.supplierInvoiceId ? { supplierInvoiceId: id, amount: c } : { documentId: id, amount: c }; };
  if (Array.isArray(p.payments)) { if (!p.payments.length || p.payments.length > 50) errors.push({ field: 'payments', code: 'PAYMENTS_INVALID' }); out.payments = p.payments.map((a, i) => { const id = plain(a) ? a.paymentId : null; const c = plain(a) ? decimal(a.amount, MONEY) : null;
    if (typeof id !== 'string' || !UUIDISH.test(id)) errors.push({ field: 'payments[' + i + '].paymentId', code: 'ID_INVALID' }); if (c === null || Number(c) <= 0) errors.push({ field: 'payments[' + i + '].amount', code: 'AMOUNT_INVALID' }); return { paymentId: id, amount: c }; }); }
  else if (plain(p.create)) {
    const c = p.create; const amount = decimal(c.amount, MONEY); if (amount === null || Number(amount) <= 0) errors.push({ field: 'create.amount', code: 'AMOUNT_INVALID' });
    const method = c.method == null || c.method === '' ? 'bank_transfer' : sanitizeText(c.method, 40); if (!METHODS_V1.includes(method)) errors.push({ field: 'create.method', code: 'METHOD_INVALID' });
    const allocations = Array.isArray(c.allocations) ? c.allocations.slice(0, 50).map((a, i) => alloc(a, i, 'create.allocations')) : [];
    out.create = { amount: amount ?? '', method, reference: sanitizeText(c.reference, 100) ?? undefined, externalReference: sanitizeText(c.externalReference, 200) ?? undefined, allocations };
  } else errors.push({ field: 'payments', code: 'REQUIRED' });
  return { errors, command: out };
}

export { isDate };
