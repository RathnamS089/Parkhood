#!/usr/bin/env bash
# Recreate a throwaway local Postgres+PostGIS database with the Supabase shim
# and every migration applied. Used by `npm run test:db`.
set -euo pipefail
DB="${TEST_DB_NAME:-parkfee_test}"
PSQL_ADMIN="${PSQL_ADMIN:-psql -U postgres -h localhost}"
cd "$(dirname "$0")/.."
$PSQL_ADMIN -d postgres -qc "drop database if exists $DB with (force)" -c "create database $DB"
cat supabase/tests/supabase_shim.sql supabase/migrations/*.sql | $PSQL_ADMIN -d "$DB" -q -v ON_ERROR_STOP=1 >/dev/null
echo "reset $DB"
