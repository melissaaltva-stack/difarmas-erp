#!/usr/bin/env bash
# Run exclusively in the GitHub Actions disposable PostgreSQL container.
set -euo pipefail
[[ "${GITHUB_ACTIONS:-}" == "true" ]] || { echo "CI-only test"; exit 1; }
cid="${1:?disposable PostgreSQL container ID required}"
db=farmi_race
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
admin=11111111-1111-4111-8111-111111111111
seller=22222222-2222-4222-8222-222222222222
sql(){ docker exec -i "$cid" psql -X -U postgres -v ON_ERROR_STOP=1 -At -d "$db" "$@"; }
if [[ "${2:-}" == unified ]]; then
 db=farmi_unified
 docker exec "$cid" createdb -U postgres -T postgres "$db"
 sql --single-transaction -f - < supabase/operations/testing_unified_invoice_sequence.sql
else
 docker exec "$cid" createdb -U postgres "$db"
 docker exec "$cid" pg_restore -U postgres --exit-on-error --single-transaction -d "$db" /tmp/farmi-test.dump
fi
sql < supabase/tests/concurrent_operations_fixture.sql

# Hold the winning transaction open. The losing connection must demonstrably wait on a lock.
run_race(){
 local name="$1" first="$2" second="$3" expected="$4"
 local a b observed=0 s1 s2
 sql < "$first" > "$tmp/$name-a.log" 2>&1 & a=$!
 for i in {1..100}; do
   if grep -q '^WINNER_HOLDING_LOCK$' "$tmp/$name-a.log"; then break; fi
   if ! kill -0 "$a" 2>/dev/null; then cat "$tmp/$name-a.log"; return 1; fi
   sleep 0.1
 done
 if ! grep -q '^WINNER_HOLDING_LOCK$' "$tmp/$name-a.log"; then cat "$tmp/$name-a.log"; wait "$a" || true; return 1; fi
 sql < "$second" > "$tmp/$name-b.log" 2>&1 & b=$!
 for i in {1..60}; do
   if [[ "$(sql -c "select count(*) from pg_stat_activity where datname='$db' and application_name='farmi-race-loser' and wait_event_type='Lock'")" == "1" ]]; then observed=1; break; fi
   if ! kill -0 "$b" 2>/dev/null; then break; fi
   sleep 0.1
 done
 s1=0;s2=0; wait "$a" || s1=$?; wait "$b" || s2=$?
 if [[ "$observed" != 1 || "$s1" != 0 ]]; then cat "$tmp/$name-a.log" "$tmp/$name-b.log"; echo "Race did not demonstrably overlap or winner failed"; return 1; fi
 if [[ "$expected" == "success" ]]; then
   if [[ "$s2" != 0 ]]; then cat "$tmp/$name-b.log"; return 1; fi
 else
   if [[ "$s2" == 0 ]] || ! grep -q "$expected" "$tmp/$name-b.log"; then cat "$tmp/$name-b.log"; echo "Loser did not report expected SQLSTATE"; return 1; fi
 fi
 echo "$name: concurrent lock wait observed; expected outcomes confirmed"
}

write_sale(){
 local target="$1" actor="$2" name="$3" hold="$4"
 cat > "$target" <<SQL
\\set VERBOSITY verbose
set application_name='$name';
select inventory_revision,personal_revision,patch from public.audit_race_sale_inputs where actor='$actor' \\gset
begin;
set local statement_timeout='30s';
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"$actor"}',true);
select public.farmi_shared_inventory_commit(:'inventory_revision'::uuid,:'personal_revision'::timestamptz,:'patch'::jsonb) is not null;
$hold
commit;
SQL
}
hold=$'\\echo WINNER_HOLDING_LOCK\nselect pg_sleep(10);'
write_sale "$tmp/sale-a.sql" "$admin" farmi-race-winner "$hold"
write_sale "$tmp/sale-b.sql" "$seller" farmi-race-loser ""
run_race last-unit "$tmp/sale-a.sql" "$tmp/sale-b.sql" 40001
sql <<'SQL'
do $$ begin
 if (select count(*) from public.erp_state w cross join lateral jsonb_array_elements(coalesce(w.state->'sales','[]')) s where s->'id' in ('99501101'::jsonb,'99501102'::jsonb))<>1 then raise exception 'Expected exactly one confirmed sale';end if;
 if (select (p->>'stock')::int from private.farmi_shared_inventory i cross join lateral jsonb_array_elements(i.state->'products') p where p->'id'='99501003'::jsonb) is distinct from 0 then raise exception 'Expected zero remaining units';end if;
 if (select count(*) from private.farmi_shared_inventory i cross join lateral jsonb_array_elements(i.state->'inventoryMovements') m where m->'productId'='99501003'::jsonb and m->>'type'='Venta')<>1 then raise exception 'Expected one inventory movement';end if;
end $$;
SQL

if [[ "$db" == farmi_unified ]]; then
 sql <<'SQL'
do $check$
declare k text;
begin
 if (select count(*) from private.farmi_invoice_registry where invoice_number='qa-race-00000017')<>1 then
  raise exception 'Expected one issued number';
 end if;
 execute 'set local role authenticated';
 perform set_config('request.jwt.claims','{"sub":"22222222-2222-4222-8222-222222222222"}',true);
 foreach k in array array['pos','standard'] loop
  if public.farmi_next_invoice_number(k)->>'number' is distinct from 'QA-RACE-00000018' then
   raise exception 'Both modules must see the winner and advance exactly once';
  end if;
 end loop;
end $check$;
SQL
 echo "POS and standard race: one issued number, next candidate shared"
 exit 0
fi

# Two distinct bank collections compete for a 100 HNL debt, 70 HNL each.
rev=$(sql -c "select updated_at from public.erp_state where user_id='$seller'")
write_bank(){
 local target="$1" request="$2" ref="$3" name="$4" hold="$5"
 cat > "$target" <<SQL
\\set VERBOSITY verbose
set application_name='$name';
begin;
set local statement_timeout='30s';
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"$admin"}',true);
select public.farmi_company_collect('$request','$seller',99501001,'AUDIT-RACE-BANK','$rev',70,'$ref');
$hold
commit;
SQL
}
write_bank "$tmp/bank-a.sql" 99501000-0000-4000-8000-000000000001 AUDIT-RACE-BANK-1 farmi-race-winner "$hold"
write_bank "$tmp/bank-b.sql" 99501000-0000-4000-8000-000000000002 AUDIT-RACE-BANK-2 farmi-race-loser ""
run_race bank-overpayment "$tmp/bank-a.sql" "$tmp/bank-b.sql" 40001
sql <<'SQL'
do $$ begin
 if (select (d->>'paid')::numeric from public.erp_state w cross join lateral jsonb_array_elements(w.state->'receivables') d where w.user_id='22222222-2222-4222-8222-222222222222' and d->'id'='99501001'::jsonb) is distinct from 70::numeric then raise exception 'Bank debt did not settle exactly once';end if;
 if (select count(*) from private.farmi_company_collection_receipts where kind='collection' and account_id=99501001)<>1 then raise exception 'Bank receipt duplicated';end if;
 if (select count(*) from public.erp_state w cross join lateral jsonb_array_elements(coalesce(w.state->'paymentTransactions','[]')) t where t->'accountId'='99501001'::jsonb and t->>'type'='Cobro')<>1 then raise exception 'Bank ledger duplicated';end if;
end $$;
SQL

# Identical concurrent retries of a cash collection must return the original result, not a second payment.
rev=$(sql -c "select updated_at from public.erp_state where user_id='$seller'")
cash_rev=$(sql -c "select updated_at from public.erp_state where user_id='$admin'")
write_cash(){
 local target="$1" name="$2" hold="$3"
 cat > "$target" <<SQL
\\set VERBOSITY verbose
set application_name='$name';
begin;
set local statement_timeout='30s';
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"$admin"}',true);
select public.farmi_company_collect_cash('99501000-0000-4000-8000-000000000003','$seller',99501002,'AUDIT-RACE-CASH','$rev','$cash_rev',70,'AUDIT-RACE-CASH-1');
$hold
commit;
SQL
}
write_cash "$tmp/cash-a.sql" farmi-race-winner "$hold"
write_cash "$tmp/cash-b.sql" farmi-race-loser ""
run_race cash-identical-retry "$tmp/cash-a.sql" "$tmp/cash-b.sql" success
grep '^{' "$tmp/cash-identical-retry-a.log" > "$tmp/cash-result-a"
grep '^{' "$tmp/cash-identical-retry-b.log" > "$tmp/cash-result-b"
cmp "$tmp/cash-result-a" "$tmp/cash-result-b"
sql <<'SQL'
do $$ declare receipt jsonb;
begin
 if (select (d->>'paid')::numeric from public.erp_state w cross join lateral jsonb_array_elements(w.state->'receivables') d where w.user_id='22222222-2222-4222-8222-222222222222' and d->'id'='99501002'::jsonb) is distinct from 70::numeric then raise exception 'Cash debt did not settle exactly once';end if;
 if (select count(*) from private.farmi_company_collection_receipts where kind='cash_collection' and account_id=99501002)<>1 then raise exception 'Cash receipt duplicated';end if;
 select result into receipt from private.farmi_company_collection_receipts where kind='cash_collection' and account_id=99501002;
 if (select count(*) from public.erp_state w cross join lateral jsonb_array_elements(coalesce(w.state->'paymentTransactions','[]')) t where w.user_id='22222222-2222-4222-8222-222222222222' and t->'id'=receipt->'transactionId' and t->>'cashCollectorId'='11111111-1111-4111-8111-111111111111' and t->'amount'='70'::jsonb)<>1 then raise exception 'Cash origin ledger mismatch';end if;
 if (select count(*) from public.erp_state w cross join lateral jsonb_array_elements(coalesce(w.state->'cashMovements','[]')) m where m->>'companyCashRequestId'='99501000-0000-4000-8000-000000000003')<>1 then raise exception 'Receiving movement duplicated';end if;
 if (select count(*) from public.erp_state w cross join lateral jsonb_array_elements(coalesce(w.state->'cashMovements','[]')) m where w.user_id='11111111-1111-4111-8111-111111111111' and m->'id'=receipt->'cashMovementId' and m->'amount'='70'::jsonb and m->>'type'='Entrada')<>1 then raise exception 'Receiving cash missing';end if;
end $$;
SQL
# Apply the existing short-expiry rule and load the experimental RPC used by the preview.
sql < supabase/migrations/20261203171601_allow_short_expiry_in_new_purchases.sql
sed -n '/^CREATE FUNCTION public\.farmi_candidate_purchase_incremental(/,/^GRANT EXECUTE ON FUNCTION public\.farmi_candidate_purchase_incremental.* TO authenticated;$/p' \
  supabase/experimental/activate_testing_history_optimization.sql | sql
sql < supabase/tests/concurrent_purchase_fixture.sql

write_purchase(){
 local target="$1" actor="$2" name="$3" hold="$4"
 cat > "$target" <<SQL
\\set VERBOSITY verbose
set application_name='$name';
select inventory_revision,personal_revision,changed_products,patch,additions
  from public.audit_race_purchase_inputs where actor='$actor' \\gset
begin;
set local statement_timeout='30s';
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"$actor"}',true);
select public.farmi_candidate_purchase_incremental(:'inventory_revision'::uuid,:'personal_revision'::timestamptz,
  :'changed_products'::jsonb,:'patch'::jsonb,:'additions'::jsonb) is not null;
$hold
commit;
SQL
}
write_purchase "$tmp/purchase-a.sql" "$admin" farmi-race-winner "$hold"
write_purchase "$tmp/purchase-b.sql" "$seller" farmi-race-loser ""
run_race purchase-fefo-credit "$tmp/purchase-a.sql" "$tmp/purchase-b.sql" 40001
sql <<'SQL'
do $$
declare inv jsonb; winner jsonb; receipt_ids constant jsonb := '[99501301,99501302]';
begin
 select state into strict inv from private.farmi_shared_inventory where singleton;
 select state into strict winner from public.erp_state where user_id='11111111-1111-4111-8111-111111111111';
 if (select (p->>'stock')::int from jsonb_array_elements(inv->'products') p where p->'id'='99501004'::jsonb) is distinct from 3
    or (select sum((l->>'quantityRemaining')::int) from jsonb_array_elements(inv->'inventoryLots') l where l->'productId'='99501004'::jsonb) is distinct from 3 then
   raise exception 'FEFO inventory does not reconcile';
 end if;
 if (select count(*) from jsonb_array_elements(inv->'inventoryLots') l where l->>'sourceReference'='AUDIT-RACE-FEFO')<>1
    or (select count(*) from jsonb_array_elements(inv->'lotKardex') m where m->>'reference'='AUDIT-RACE-FEFO' and m->>'lotId'='race-fefo-99501301')<>1
    or (select count(*) from jsonb_array_elements(inv->'lotKardex') m where m->>'reference'='AUDIT-RACE-FEFO')<>1
    or (select count(*) from jsonb_array_elements(inv->'inventoryMovements') m where receipt_ids @> jsonb_build_array(m->'referenceId'))<>1 then
   raise exception 'Purchase created duplicate or missing lot or movement';
 end if;
 if (select count(*) from public.erp_state w cross join lateral jsonb_array_elements(coalesce(w.state->'purchases','[]')) p where p->>'invoiceNumber'='AUDIT-RACE-FEFO')<>1
    or (select count(*) from public.erp_state w cross join lateral jsonb_array_elements(coalesce(w.state->'payables','[]')) d where receipt_ids @> jsonb_build_array(d->'purchaseId'))<>1
    or (select count(*) from public.erp_state w cross join lateral jsonb_array_elements(coalesce(w.state->'purchaseCostHistory','[]')) c where receipt_ids @> jsonb_build_array(c->'purchaseId'))<>1
    or not coalesce(winner->'payables' @> '[{"purchaseId":99501301,"total":20,"paid":0}]',false) then
   raise exception 'Purchase, payable or cost history did not post exactly once';
 end if;
end $$;
SQL
docker exec "$cid" dropdb -U postgres "$db"
echo "Four concurrent-session scenarios passed in disposable PostgreSQL"
