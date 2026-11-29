// OPERATIONAL METRICS of the Créateur, computed from the durable job documents only (the traces and the ledger hold the detail). Pure.
//   completion rate    DELIVERED / (DELIVERED + FAILED), creations only; REJECTED_INPUT, CANCELLED and unfinished jobs are reported apart, never hidden in the denominator
//   time to delivery   created -> delivered, p50 / p95 (ms)
//   cost               internal EUR per job (failed and retried work included) and per ACCEPTED image
//   recovery rate      jobs that needed an automatic recovery (a second attempt) and still delivered / jobs that needed one
//   failure categories counts by category and by code
//   safety escapes     delivered jobs whose deliverable does not carry a passed fidelity proof, or that were flagged for safety review: target 0
const pct = (sorted, p) => (sorted.length ? sorted[Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1)] : null);
const r4 = (x) => Math.round(x * 10000) / 10000;
const rate = (a, b) => (b ? Math.round((a / b) * 10000) / 10000 : null);

export function computeMetrics(allJobs, { since = null, until = null } = {}) {
  const inWindow = (j) => (since == null || j.created_at >= since) && (until == null || j.created_at < until);
  const creations = allJobs.filter((j) => j.kind === 'CREATION' && inWindow(j));
  const delivered = creations.filter((j) => j.state === 'DELIVERED');
  const failed = creations.filter((j) => j.state === 'FAILED');
  const settled = delivered.length + failed.length;
  const times = delivered.map((j) => Date.parse(j.delivered_at) - Date.parse(j.created_at)).sort((a, b) => a - b);
  const accepted = delivered.filter((j) => j.decision === 'ACCEPTED');
  const totalCost = creations.reduce((s, j) => s + (j.cost?.spent_eur ?? 0), 0);
  const recovered = creations.filter((j) => (j.attempts?.length ?? 0) > 1);
  const byCategory = {}; const byCode = {};
  for (const j of failed) { const c = j.failure?.category ?? 'UNKNOWN'; byCategory[c] = (byCategory[c] ?? 0) + 1; const k = j.failure?.code ?? 'UNKNOWN'; byCode[k] = (byCode[k] ?? 0) + 1; }
  // a first-attempt failure that a later attempt turned into a delivery is a recovery too: count the attempts' failure categories separately
  const attemptFailures = {};
  for (const j of creations) for (const a of j.attempts ?? []) if (a.outcome === 'FAILED' || a.outcome === 'INTERRUPTED') { const c = a.failure?.category ?? 'UNKNOWN'; attemptFailures[c] = (attemptFailures[c] ?? 0) + 1; }
  const escapes = delivered.filter((j) => j.deliverable?.fidelity?.pass !== true || j.flags?.safety_review).length;
  return {
    window: { since, until },
    jobs: { creations: creations.length, delivered: delivered.length, failed: failed.length, rejected_input: creations.filter((j) => j.state === 'REJECTED_INPUT').length, cancelled: creations.filter((j) => j.state === 'CANCELLED').length, unfinished: creations.filter((j) => j.state === 'QUEUED' || j.state === 'RUNNING').length },
    completion_rate: rate(delivered.length, settled),
    time_to_delivery_ms: { p50: pct(times, 50), p95: pct(times, 95) },
    cost_eur: { total: r4(totalCost), per_job: creations.length ? r4(totalCost / creations.length) : null, per_delivered: delivered.length ? r4(totalCost / delivered.length) : null, per_accepted_image: accepted.length ? r4(totalCost / accepted.length) : null },
    acceptance: { decided: delivered.filter((j) => j.decision).length, accepted: accepted.length, first_pass_rate: rate(accepted.length, delivered.filter((j) => j.decision).length) },
    recovery: { jobs_with_recovery: recovered.length, delivered_after_recovery: recovered.filter((j) => j.state === 'DELIVERED').length, recovery_rate: rate(recovered.filter((j) => j.state === 'DELIVERED').length, recovered.length) },
    failures: { final_by_category: byCategory, final_by_code: byCode, attempt_failures_by_category: attemptFailures },
    credits: { committed_without_delivery: creations.filter((j) => j.credit_state === 'COMMITTED' && j.state !== 'DELIVERED').length, held_on_terminal_failure: creations.filter((j) => (j.state === 'FAILED' || j.state === 'CANCELLED') && j.credit_state === 'HELD').length },
    safety_escapes: escapes,
  };
}
