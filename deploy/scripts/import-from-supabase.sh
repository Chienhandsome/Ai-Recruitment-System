#!/usr/bin/env bash
# One-time data move: Supabase Postgres -> the per-service databases on this host.
#
#   SUPABASE_DB_URL='postgresql://postgres.<ref>:<pw>@aws-0-<region>.pooler.supabase.com:5432/postgres' \
#     bash deploy/scripts/import-from-supabase.sh
#
# Use the *session* pooler (port 5432) or the direct URL, not the transaction
# pooler (6543). Supabase is only read. Schemas come from each service's own
# migrations (prisma migrate deploy on start); this script copies data only, and
# only for tables that exist in the target database.
#
# WARNING: empties the target tables first. Run it once, before going live.
set -euo pipefail
cd "$(dirname "$0")/.."            # deploy/
: "${SUPABASE_DB_URL:?set SUPABASE_DB_URL}"
compose="docker compose -f docker-compose.prod.yml"
PG_IMAGE=postgres:17-alpine

psql_db() { # psql_db <db> [psql args...]
  local db="$1"; shift
  $compose exec -T postgres psql -v ON_ERROR_STOP=1 -U postgres -d "$db" "$@"
}

target_tables() { # tables the service's migrations created (minus migration history)
  psql_db "$1" -Atc "select tablename from pg_tables where schemaname='public' and tablename <> '_prisma_migrations' order by 1"
}

load() { # load <db> [only these tables...]
  local db="$1"; shift
  local tables
  if [ "$#" -gt 0 ]; then tables=("$@"); else mapfile -t tables < <(target_tables "$db"); fi
  local args=() list=()
  for t in "${tables[@]}"; do args+=(--table="public.\"$t\""); list+=("public.\"$t\""); done
  local file="backups/import/${db}.sql"

  echo "   dump ${#tables[@]} tables from Supabase"
  docker run --rm -e PGCONNECT_TIMEOUT=20 "$PG_IMAGE" \
    pg_dump "$SUPABASE_DB_URL" --data-only --no-owner --no-privileges "${args[@]}" > "$file"

  echo "   load into $db"
  { echo "SET session_replication_role = replica;"
    echo "TRUNCATE $(IFS=,; echo "${list[*]}") CASCADE;"
    grep -v -E '^SET transaction_timeout' "$file"
  } | psql_db "$db" -q -f - >/dev/null
}

mkdir -p backups/import

echo "1/4 Start infra and let every service run its migrations"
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
for db in core_db billing_db notification_db; do
  psql_db "$db" -Atc "select '$db users/rows sample: ' || coalesce((select count(*) from pg_stat_user_tables where n_live_tup > 0),0) || ' non-empty tables'"
done
echo "Import done. Dumps kept in deploy/backups/import (delete after verifying)."
