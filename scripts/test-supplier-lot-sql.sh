#!/usr/bin/env bash
# Never connect to a supplied database. All migrations and tests run in a fresh
# unpublished PostgreSQL container with no external network and no persisted volume.
set -euo pipefail
cd "$(dirname "$0")/.."
name="farmi-exact-lot-synthetic-${RANDOM}-$$"
trap 'docker rm -f "$name" >/dev/null 2>&1 || true' EXIT
docker run --name "$name" --rm --detach --network none --env POSTGRES_PASSWORD=disposable-test-only postgres:17 >/dev/null
for i in {1..45}; do
  if docker exec "$name" pg_isready -h 127.0.0.1 -U postgres >/dev/null 2>&1; then break; fi
  sleep 1
done
docker exec "$name" pg_isready -h 127.0.0.1 -U postgres >/dev/null
sql() {
  printf 'Applying %s\n' "$1"
  docker exec -i "$name" psql -U postgres -d postgres -v ON_ERROR_STOP=1 --single-transaction -f - < "$1"
}
sql supabase/tests/bootstrap_test_database.sql
for file in \
  supabase/migrations/202610170001_erp_state.sql \
  supabase/migrations/202611020001_erp_state_role_write_guard.sql \
  supabase/migrations/20261201000100_erp_state_fail_closed.sql \
  supabase/migrations/20261201000200_admin_management_lock.sql \
  supabase/migrations/20261201000300_account_workspaces.sql \
  supabase/migrations/20261201000400_global_invoice_registry.sql \
  supabase/migrations/20261201000500_shared_inventory.sql \
  supabase/migrations/20261201000600_shared_pos_defaults.sql \
  supabase/migrations/20261201000700_company_invoice_numbers.sql \
  supabase/migrations/20261201000800_invoice_operation_integrity.sql \
  supabase/migrations/20261201000900_return_integrity.sql \
  supabase/migrations/20261201001000_refund_financial_integrity.sql \
  supabase/migrations/20261201001100_settlement_integrity.sql \
  supabase/migrations/20261201001200_purchase_integrity.sql \
  supabase/migrations/20261201001300_supplier_return_integrity.sql \
  supabase/migrations/20261201001400_fefo_integrity.sql \
  supabase/migrations/20261203171601_allow_short_expiry_in_new_purchases.sql \
  supabase/operations/testing_product_lot_entries.sql; do
  sql "$file"
done
docker exec "$name" psql -U postgres -d postgres -v ON_ERROR_STOP=1 -c "insert into private.farmi_shared_inventory(singleton,state) values(true,'{}'::jsonb);"
sql supabase/operations/activate_shared_inventory.sql
sql supabase/migrations/20270102185000_supplier_return_exact_lot.sql
sql supabase/tests/supplier_return_exact_lot.sql
sql supabase/tests/supplier_return_capability.sql
# Assert the migration did not remove the two Testing-specific purchase/lot rules.
docker exec "$name" psql -U postgres -d postgres -v ON_ERROR_STOP=1 -c '
do $$ begin
 if position('"'"'Manual lot requires inventory authorization and audited entry'"'"' in pg_get_functiondef('"'"'private.farmi_validate_fefo(jsonb,jsonb,jsonb)'"'"'::regprocedure))=0 or
 position('"'"'coalesce(p_patch->'"'"''"'"'purchaseLogistics'"'"''"'"''"'"' in pg_get_functiondef('"'"'private.farmi_validate_fefo(jsonb,jsonb,jsonb)'"'"'::regprocedure))=0 then raise exception '"'"'Existing FEFO rules must survive the migration'"'"'; end if; end $$;'
