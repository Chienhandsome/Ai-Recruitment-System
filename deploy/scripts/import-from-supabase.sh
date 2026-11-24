#!/usr/bin/env bash
# One-time data move: Supabase Postgres -> the per-service databases on this host.
#
#   SUPABASE_DB_URL='postgresql://postgres.<ref>:<pw>@aws-0-<region>.pooler.supabase.com:5432/postgres' \
#     bash deploy/scripts/import-from-supabase.sh
#
# Use the *session* pooler (port 5432) or the direct URL, not the transaction
# pooler (6543). Supabase is only read. Schemas come from each service's own
# migrations / bootstrap; this script copies data only:
#   - only tables that exist in the target database,
#   - only columns that exist on both sides (Supabase has drifted from
#     schema.prisma, e.g. the orphan job_postings.quantity column),
#   - timestamps are read in UTC, so timestamptz -> timestamp keeps the instant.
#
# WARNING: empties the target tables first. Run it before going live.
# Extra compose files (e.g. the local-test override) can be passed via COMPOSE_FILES.
set -euo pipefail
cd "$(dirname "$0")/.."            # deploy/
: "${SUPABASE_DB_URL:?set SUPABASE_DB_URL}"
compose="docker compose ${COMPOSE_FILES:--f docker-compose.prod.yml}"
PG_IMAGE=postgres:17-alpine

target() { # target <db> [psql args...]  -> psql on the local service database
  local db="$1"; shift
  $compose exec -T postgres psql -v ON_ERROR_STOP=1 -U postgres -d "$db" "$@"
}
source_psql() { # psql on Supabase, UTC session
  docker run --rm -i -e PGTZ=UTC -e PGCONNECT_TIMEOUT=20 "$PG_IMAGE" \
    psql "$SUPABASE_DB_URL" -v ON_ERROR_STOP=1 "$@"
}
columns() { # columns <side: target db | source> <table> -> sorted column names
  local q="select column_name from information_schema.columns where table_schema='public' and table_name='$2' order by 1"
  { if [ "$1" = source ]; then source_psql -Atc "$q"; else target "$1" -Atc "$q"; fi; } | tr -d '\r' | LC_ALL=C sort
}

load() { # load <db> [only these tables...]
  local db="$1"; shift
  local tables
  if [ "$#" -gt 0 ]; then
    tables=("$@")
  else
    mapfile -t tables < <(target "$db" -Atc "select tablename from pg_tables where schemaname='public' and tablename <> '_prisma_migrations' order by 1" | tr -d '\r')
  fi

  local quoted=(); for t in "${tables[@]}"; do quoted+=("public.\"$t\""); done
  target "$db" -qc "TRUNCATE $(IFS=,; echo "${quoted[*]}") CASCADE" >/dev/null

  for t in "${tables[@]}"; do
    local cols skipped
    cols=$(LC_ALL=C comm -12 <(columns "$db" "$t") <(columns source "$t") | sed 's/.*/"&"/' | paste -sd, -)
    skipped=$(LC_ALL=C comm -13 <(columns "$db" "$t") <(columns source "$t") | paste -sd, -)
    if [ -z "$cols" ]; then echo "   $t: not in Supabase, skipped"; continue; fi
    source_psql -c "\\copy (select $cols from public.\"$t\") to stdout" \
      | target "$db" -q -c "SET session_replication_role = replica" \
                        -c "\\copy public.\"$t\" ($cols) from pstdin"
    local n; n=$(target "$db" -Atc "select count(*) from public.\"$t\"")
    echo "   $t: $n rows${skipped:+ (ignored source-only columns: $skipped)}"
  done
}

echo "1/4 Start infra and let every service create its schema"
$compose up -d postgres rabbitmq redis
$compose up -d core-service notification-service billing-service
for svc in core-service notification-service billing-service; do
  status=""
  for _ in $(seq 1 60); do
    status=$($compose ps --format '{{.Health}}' "$svc" 2>/dev/null || true)
    [ "$status" = "healthy" ] && break
    sleep 5
  done
  echo "   $svc: ${status:-unknown}"
  [ "$status" = "healthy" ] || { echo "   $svc did not become healthy; see: $compose logs $svc"; exit 1; }
done

echo "2/4 Stop services so nothing writes during the copy"
$compose stop core-service notification-service billing-service

echo "3/4 Copy data"
echo " - core_db"
load core_db
echo " - billing_db"
load billing_db service_packages package_orders payment_transactions package_entitlements package_usage_logs
echo " - notification_db"
load notification_db notifications

echo "4/4 Start everything"
$compose up -d
echo "Import done."
