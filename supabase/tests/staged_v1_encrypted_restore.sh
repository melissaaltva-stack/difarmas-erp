#!/usr/bin/env bash
# CI only: restore an actual generated V1 logical backup to a second disposable DB.
set -euo pipefail
cid="${1:?disposable PostgreSQL container required}"
for db in farmi_v1_encrypted_source farmi_v1_encrypted_target; do
  docker exec "$cid" createdb -U postgres "$db"
  docker exec "$cid" pg_restore -U postgres --exit-on-error --single-transaction -d "$db" /tmp/farmi-v1-baseline.dump
done
fixture=supabase/tests/sale_pricing_integrity.sql
test "$(grep -cF "execute 'reset role';raise exception using errcode='P7786',message='Rollback pricing fixtures';" "$fixture")" = 1
sed "s/execute 'reset role';raise exception using errcode='P7786',message='Rollback pricing fixtures';/execute 'reset role';/" "$fixture" |
  docker exec -i "$cid" psql -U postgres -v ON_ERROR_STOP=1 --single-transaction -d farmi_v1_encrypted_source -f -
# Persist the existing cross-account settlement fixture only in this synthetic
# database. The usual collection tests still roll back in their own execution.
collection_fixture=supabase/tests/company_collections.sql
test "$(grep -cF "raise exception using errcode='P7796',message='Rollback cross-account fixtures';" "$collection_fixture")" = 1
sed "/raise exception using errcode='P7796',message='Rollback cross-account fixtures';/d" "$collection_fixture" |
  docker exec -i "$cid" psql -U postgres -v ON_ERROR_STOP=1 --single-transaction -d farmi_v1_encrypted_source -f -
docker exec -i "$cid" psql -U postgres -v ON_ERROR_STOP=1 --single-transaction -d farmi_v1_encrypted_source -f - < supabase/tests/staged_v1_workspace_hr_source.sql
# V1 generator is the original pre-fiscal backup function.
docker exec "$cid" psql -U postgres -qAt -v ON_ERROR_STOP=1 -d farmi_v1_encrypted_source -c "select private.farmi_make_backup('automatic',null)" >/dev/null
read -r checksum count < <(docker exec "$cid" psql -U postgres -At -F ' ' -v ON_ERROR_STOP=1 -d farmi_v1_encrypted_source -c "select checksum,jsonb_array_length(payload->'invoice_registry') from private.farmi_backups where payload->>'format'='farmi-logical-backup-v1' order by created_at desc limit 1")
[[ "$checksum" =~ ^[a-f0-9]{64}$ && "$count" =~ ^[0-9]+$ ]]
docker exec "$cid" psql -U postgres -At -v ON_ERROR_STOP=1 -d farmi_v1_encrypted_source -c "select jsonb_build_object('format','farmi-verified-export-v1','checksum',checksum,'payloadText',payload::text,'payloadFormat',payload->>'format') from private.farmi_backups where payload->>'format'='farmi-logical-backup-v1' order by created_at desc limit 1" |
  python3 supabase/tests/encrypted_restore_fixture.py --recover-v1 "$checksum" "$count" |
  docker exec -i "$cid" sh -c 'umask 077; cat > /tmp/farmi-v1-encrypted-fixture.csv'
docker exec -i "$cid" psql -U postgres -v ON_ERROR_STOP=1 --single-transaction -d farmi_v1_encrypted_target -f - < supabase/tests/staged_v1_encrypted_restore.sql
docker exec "$cid" rm -f /tmp/farmi-v1-encrypted-fixture.csv
echo "Synthetic V1 encrypted recovery passed"
