#!/usr/bin/env bash
# Called only by the isolated PostgreSQL CI workflow, using its baseline dump.
set -euo pipefail
cid="${1:?disposable PostgreSQL container required}"
for db in farmi_fiscal_v2_source farmi_fiscal_v2_target; do
  docker exec "$cid" createdb -U postgres "$db"
  docker exec "$cid" pg_restore -U postgres --exit-on-error --single-transaction -d "$db" /tmp/farmi-test.dump
done
# Commit the existing synthetic fixture only in the disposable source.
# The ordinary security test continues to roll back all fixture records.
fixture=supabase/tests/staged_fiscal_shared_candidate.sql
test "$(grep -c '^rollback to savepoint fiscal_shared_candidate_fixture;$' "$fixture")" = 1
sed '/^rollback to savepoint fiscal_shared_candidate_fixture;$/d' "$fixture" | docker exec -i "$cid" psql -U postgres -v ON_ERROR_STOP=1 --single-transaction -d farmi_fiscal_v2_source -f -
# COPY through the client, not server-side file access. No real data,
# secrets or CI artifacts are exported or printed.
docker exec "$cid" psql -U postgres -v ON_ERROR_STOP=1 -d farmi_fiscal_v2_source -c "\\copy (select payload,checksum from private.farmi_backups where payload->>'format'='farmi-logical-backup-v2' order by created_at desc limit 1) to '/tmp/farmi-fiscal-v2-fixture.csv' with (format csv)"
docker exec -i "$cid" psql -U postgres -v ON_ERROR_STOP=1 --single-transaction -d farmi_fiscal_v2_target -f - < supabase/tests/staged_fiscal_backup_restore.sql
docker exec "$cid" rm -f /tmp/farmi-fiscal-v2-fixture.csv
