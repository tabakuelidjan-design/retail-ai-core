// CUSTOMER DELIVERABLE CREDITS. A credit is HELD when a job is created, COMMITTED only when a compliant deliverable exists, RELEASED in every other end (failure, rejection, cancel, timeout,
// interruption). Every operation is idempotent on the job id: calling it twice has the effect of calling it once, and a settled hold never changes to a contradictory state.
//   HELD -> COMMITTED -> REFUNDED (dispute)        HELD -> RELEASED        (a RELEASED hold may be HELD again by a customer retry of the same job)
// balance = credits granted - committed + refunded ; available = balance - credits currently HELD. One document per tenant. The production store must give the same atomicity (see docs).
export const CREDIT = Object.freeze({ HELD: 'HELD', COMMITTED: 'COMMITTED', RELEASED: 'RELEASED', REFUNDED: 'REFUNDED' });

export class CreditError extends Error {
  constructor(code, message) { super(message); this.name = 'CreditError'; this.code = code; }
}
const fresh = () => ({ balance: 0, holds: {}, events: [] });
const iso = (d) => (d instanceof Date ? d : new Date(d)).toISOString();

export function createCreditLedger({ store, now = () => new Date() }) {
  const key = (tenant) => { if (!/^[A-Za-z0-9._-]{1,80}$/.test(tenant ?? '')) throw new TypeError('tenant id'); return `credits-${tenant}`; };
  const available = (doc) => doc.balance - Object.values(doc.holds).filter((h) => h.state === CREDIT.HELD).length;
  const log = (doc, event, job_id) => { doc.events.push({ at: iso(now()), event, job_id }); };

  async function mutate(tenant, fn) { return store.update(key(tenant), (doc) => { const d = doc ?? fresh(); const out = fn(d); return out ?? d; }); }

  return Object.freeze({
    /** Add credits (purchase, plan renewal, grant). */
    async grant(tenant, amount, reason = 'GRANT') {
      if (!Number.isInteger(amount) || amount < 1) throw new TypeError('amount must be a positive integer');
      return mutate(tenant, (d) => { d.balance += amount; log(d, `GRANT:${reason}:${amount}`, null); });
    },
    /** Reserve ONE credit for a job. Idempotent; INSUFFICIENT_CREDIT when none is available. */
    async hold(tenant, jobId) {
      let outcome;
      await mutate(tenant, (d) => {
        const h = d.holds[jobId];
        if (h && h.state === CREDIT.HELD) { outcome = 'ALREADY_HELD'; return d; }
        if (h && (h.state === CREDIT.COMMITTED || h.state === CREDIT.REFUNDED)) throw new CreditError('CREDIT_ALREADY_SETTLED', 'this job already used its credit');
        if (available(d) < 1) throw new CreditError('INSUFFICIENT_CREDIT', 'no credit available');
        d.holds[jobId] = { state: CREDIT.HELD, since: iso(now()) }; log(d, 'HOLD', jobId); outcome = 'HELD'; return d;
      });
      return outcome;
    },
    /** The deliverable exists and is compliant: the credit is consumed. Idempotent. */
    async commit(tenant, jobId) {
      let outcome;
      await mutate(tenant, (d) => {
        const h = d.holds[jobId];
        if (!h) throw new CreditError('NO_HOLD', 'no credit was held for this job');
        if (h.state === CREDIT.COMMITTED || h.state === CREDIT.REFUNDED) { outcome = 'ALREADY_COMMITTED'; return d; }
        if (h.state !== CREDIT.HELD) throw new CreditError('HOLD_NOT_ACTIVE', 'the hold was released');
        h.state = CREDIT.COMMITTED; h.settled_at = iso(now()); d.balance -= 1; log(d, 'COMMIT', jobId); outcome = 'COMMITTED'; return d;
      });
      return outcome;
    },
    /** Any non-delivery: the credit goes back. Idempotent; releasing a committed credit is refused (use refund). */
    async release(tenant, jobId) {
      let outcome;
      await mutate(tenant, (d) => {
        const h = d.holds[jobId];
        if (!h) { outcome = 'NOTHING_TO_RELEASE'; return d; }
        if (h.state === CREDIT.RELEASED) { outcome = 'ALREADY_RELEASED'; return d; }
        if (h.state !== CREDIT.HELD) throw new CreditError('CREDIT_ALREADY_SETTLED', 'a committed credit is refunded, not released');
        h.state = CREDIT.RELEASED; h.settled_at = iso(now()); log(d, 'RELEASE', jobId); outcome = 'RELEASED'; return d;
      });
      return outcome;
    },
    /** Dispute upheld: a committed credit is given back once. Idempotent. */
    async refund(tenant, jobId) {
      let outcome;
      await mutate(tenant, (d) => {
        const h = d.holds[jobId];
        if (!h || (h.state !== CREDIT.COMMITTED && h.state !== CREDIT.REFUNDED)) throw new CreditError('NOT_COMMITTED', 'only a committed credit can be refunded');
        if (h.state === CREDIT.REFUNDED) { outcome = 'ALREADY_REFUNDED'; return d; }
        h.state = CREDIT.REFUNDED; h.refunded_at = iso(now()); d.balance += 1; log(d, 'REFUND', jobId); outcome = 'REFUNDED'; return d;
      });
      return outcome;
    },
    async state(tenant, jobId) { const d = await store.get(key(tenant)); return d?.holds?.[jobId]?.state ?? null; },
    async summary(tenant) { const d = (await store.get(key(tenant))) ?? fresh(); return { balance: d.balance, available: available(d), held: Object.values(d.holds).filter((h) => h.state === CREDIT.HELD).length }; },
  });
}
