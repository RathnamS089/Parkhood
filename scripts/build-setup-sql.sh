#!/usr/bin/env bash
# Builds supabase/setup/dev-reset-and-setup.sql: a single file to paste into
# the Supabase SQL editor that wipes ParkFee's tables and recreates them from
# every migration. For development projects with no real data only.
set -euo pipefail
cd "$(dirname "$0")/.."
out=supabase/setup/dev-reset-and-setup.sql
mkdir -p supabase/setup
{
  cat supabase/setup/_reset.sql
  for f in supabase/migrations/*.sql; do
    printf '\n\n-- ============================================================\n-- %s\n-- ============================================================\n' "$(basename "$f")"
    cat "$f"
  done
  cat supabase/setup/_finish.sql
} > "$out"
echo "wrote $out ($(wc -c < "$out") bytes)"
