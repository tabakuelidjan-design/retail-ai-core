#!/usr/bin/env bash
# Finance receipt guard: TWO REAL CONNECTIONS issue invoices through the REAL fin_issue_document() on a database that has the migrations applied.
# Proves: one invoice only for the same receipt, the other one refused by fin_documents_one_active_invoice_per_receipt_uq, another cash register
# (other receipt source) still issued, no number burnt (consecutive numbers), one audit event per issued invoice.
#
#   PSQL_CMD='psql "postgresql://USER:PASSWORD@HOST:5432/postgres"'  ./run.sh        (STAGING database only, fictitious merchant created by this script)
#   PSQL_CMD='docker exec -i some-container psql -U postgres -d app'  ./run.sh        (throwaway local database)
#
# Never point this at production. It creates one fictitious merchant ("zz-receipt-recette") and three draft invoices; the issued ones stay (issued documents are immutable).
set -u
: "${PSQL_CMD:?set PSQL_CMD to the psql command for the database under test (staging or throwaway, never production)}"
RUN_ID="${RUN_ID:-$(date +%s)}"
M=$(printf '00000000-0000-4000-8000-%012x' "$RUN_ID")        # a fictitious merchant per run
doc() { printf '00000000-0000-4000-8000-%08x%04x' "$RUN_ID" "$1"; }
D1=$(doc 1); D2=$(doc 2); D3=$(doc 3)
q() { $PSQL_CMD -At -v ON_ERROR_STOP=1 -q "$@"; }
call() { cat <<SQL
select fin_issue_document('$M','$1',1,'ISSUED','FA',4,'{prefix}-{year}-{seq}',2026,'{"n":"__PH__"}','__PH__',now(),'{"actor":{"type":"merchant"},"action":"APPROVE","detail":{}}'::jsonb)->>'number';
SQL
}
q <<SQL
insert into merchants (id,name,source_system,source_id) values ('$M','zz-receipt-recette','recette','$RUN_ID');
insert into fin_documents (id, merchant_id, doc_type, status, currency, issue_date, revenue_basis, version, body) values
 ('$D1','$M','invoice','DRAFT','EUR','2026-12-09','standalone_b2b',1,'{"receiptKey":"caisse1|r-1"}'),
 ('$D2','$M','invoice','DRAFT','EUR','2026-12-09','standalone_b2b',1,'{"receiptKey":"caisse1|r-1"}'),
 ('$D3','$M','invoice','DRAFT','EUR','2026-12-09','standalone_b2b',1,'{"receiptKey":"caisse2|r-1"}');
SQL
[ $? -eq 0 ] || { echo "SETUP FAILED"; exit 2; }
OUT=$(mktemp -d)
# connection A holds its transaction open for 4 s after issuing D1; C (other register) and B (the SAME receipt) start while it is open
{ echo "begin;"; call "$D1"; echo "select pg_sleep(4);"; echo "commit;"; } | $PSQL_CMD -At -q > "$OUT/A" 2>&1 &
PA=$!; sleep 1.2
call "$D3" | $PSQL_CMD -At -q > "$OUT/C" 2>&1 &
PC=$!; sleep 0.4
call "$D2" | $PSQL_CMD -At -q > "$OUT/B" 2>&1
wait $PA $PC
rc=0; fail() { echo "FAIL: $1"; rc=1; }
pass() { echo "PASS: $1"; }
grep -q "FA-2026-0001" "$OUT/A" && pass "A issued the first invoice (FA-2026-0001)" || fail "A: $(cat "$OUT/A")"
grep -q "fin_documents_one_active_invoice_per_receipt_uq" "$OUT/B" && pass "B (same receipt, same source) was refused by the unique index" || fail "B was not refused: $(cat "$OUT/B")"
grep -q "FA-2026-0002" "$OUT/C" && pass "C (same number, other cash register) was issued as FA-2026-0002: no number was burnt by B" || fail "C: $(cat "$OUT/C")"
STATE=$(q -c "select string_agg(right(id::text,4)||':'||status||':'||coalesce(number,'-'), ' ' order by id) from fin_documents where merchant_id='$M'")
echo "documents: $STATE"
case "$STATE" in *":ISSUED:FA-2026-0001"*) ;; *) fail "state: first invoice";; esac
echo "$STATE" | grep -q "0002:DRAFT:-" && pass "B stays a draft (nothing issued, nothing numbered)" || fail "state: B should stay DRAFT"
EV=$(q -c "select count(*) from fin_events where merchant_id='$M' and action='APPROVE'")
[ "$EV" = "2" ] && pass "exactly 2 issuance events (A and C)" || fail "issuance events = $EV"
ACTIVE=$(q -c "select count(*) from (select 1 from fin_documents where merchant_id='$M' and doc_type='invoice' and status in ('ISSUED','SENT','PARTIALLY_PAID','PAID') group by body->>'receiptKey' having count(*) > 1) x")
[ "$ACTIVE" = "0" ] && pass "no receipt has more than one active invoice" || fail "duplicates: $ACTIVE"
rm -rf "$OUT"
[ $rc -eq 0 ] && echo "RESULT: PASS" || echo "RESULT: FAIL"
exit $rc
