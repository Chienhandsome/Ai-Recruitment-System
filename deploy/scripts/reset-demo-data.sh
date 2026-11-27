#!/usr/bin/env bash
# Reset the demo data on the EC2 host so the system starts clean for a presentation.
#
#   bash deploy/scripts/reset-demo-data.sh --dry-run     # show what would be cleared, change nothing
#   bash deploy/scripts/reset-demo-data.sh --yes         # do it (asks to type RESET without --yes)
#
# CLEARED
#   core_db          every user-generated table (profiles, resumes, jobs, applications, interviews,
#                    offers, contracts, disputes, outbox ...) and every user except the ADMIN accounts
#   billing_db       orders, payments, entitlements, usage logs
#   notification_db  notifications
#   also             pending RabbitMQ messages, the Redis cache, interview-service data (SQLite and
#                    recordings) and the core local uploads
# KEPT
#   reference data (skills, skill categories/aliases, job categories, system policies, roles), the
#   package catalogue (service_packages), the ADMIN accounts and the migration history
# NOT TOUCHED (Supabase side, clean it in the dashboard if you want): Auth accounts, Storage files,
#   old online_interviews rows.
#
# Before clearing, a backup is uploaded to S3 (backup.sh). Use --no-backup to skip it.
#
# Options
#   --dry-run          print the plan and row counts, change nothing
#   --yes              do not ask for confirmation (needed when there is no terminal)
#   --no-backup        skip the S3 backup
#   --allow-no-admin   continue even if no ADMIN account exists (you could not log in as admin afterwards)
#   --steps a,b,c      run only some steps; default: backup,stop,purge,db,cache,volumes,start
#                      (used for testing; env CORE_DB / BILLING_DB / NOTIFICATION_DB point the "db"
#                      step at copies of the databases)
set -euo pipefail
cd "$(dirname "$0")/.."            # deploy/

DRY_RUN=0; ASSUME_YES=0; ALLOW_NO_ADMIN=0
STEPS="backup,stop,purge,db,cache,volumes,start"
while [ "$#" -gt 0 ]; do
  case "$1" in
    --dry-run) DRY_RUN=1 ;;
    --yes) ASSUME_YES=1 ;;
    --no-backup) STEPS=$(echo ",$STEPS," | sed 's/,backup,/,/; s/^,//; s/,$//') ;;
    --allow-no-admin) ALLOW_NO_ADMIN=1 ;;
    --steps) shift; STEPS="${1:?--steps needs a value}" ;;
    *) echo "unknown option: $1" >&2; exit 2 ;;
  esac
  shift
done
want() { case ",$STEPS," in *",$1,"*) return 0 ;; *) return 1 ;; esac; }

compose="docker compose ${COMPOSE_FILES:--f docker-compose.prod.yml}"
STOPPED=0; STARTED=0
restart_on_failure() {
  local rc=$?
  if [ "$STOPPED" -eq 1 ] && [ "$STARTED" -eq 0 ] && want start; then
    echo "!! The script stopped early (exit $rc). Starting the services again..." >&2
    $compose up -d </dev/null || echo "!! Could not restart. Run: $compose up -d" >&2
  fi
}
trap restart_on_failure EXIT
CORE_DB=${CORE_DB:-core_db}
BILLING_DB=${BILLING_DB:-billing_db}
NOTIFICATION_DB=${NOTIFICATION_DB:-notification_db}
APP_SERVICES="core-service billing-service notification-service ai-service interview-service"

# Tables that survive the reset (everything else in the public schema is cleared).
KEEP_CORE=" _prisma_migrations roles skills skill_categories skill_aliases job_categories system_policies users user_roles "
KEEP_BILLING=" _prisma_migrations service_packages "
KEEP_NOTIFICATION=" _prisma_migrations "

psql_db() { local db=$1; shift; $compose exec -T postgres psql -v ON_ERROR_STOP=1 -U postgres -d "$db" "$@" </dev/null; }
tables_to_clear() { # <db> <keep-list>
  local db=$1 keep=$2 t
  psql_db "$db" -Atc "select tablename from pg_tables where schemaname='public' order by 1" | while IFS= read -r t; do
    case "$keep" in *" $t "*) ;; *) echo "$t" ;; esac
  done
}
quote_list() { local out="" t; for t in "$@"; do out+="${out:+,}\"$t\""; done; printf '%s' "$out"; }
count_rows() { psql_db "$1" -Atc "select count(*) from \"$2\""; }
sum_rows() { local db=$1 total=0 t n; shift; for t in "$@"; do n=$(count_rows "$db" "$t"); total=$((total + n)); done; echo "$total"; }

# ---------------------------------------------------------------- plan
mapfile -t CORE_CLEAR < <(tables_to_clear "$CORE_DB" "$KEEP_CORE")
mapfile -t BILLING_CLEAR < <(tables_to_clear "$BILLING_DB" "$KEEP_BILLING")
mapfile -t NOTIF_CLEAR < <(tables_to_clear "$NOTIFICATION_DB" "$KEEP_NOTIFICATION")
if [ "${#CORE_CLEAR[@]}" -eq 0 ] || [ "${#BILLING_CLEAR[@]}" -eq 0 ] || [ "${#NOTIF_CLEAR[@]}" -eq 0 ]; then
  echo "Refusing to continue: could not list the tables of one of the databases." >&2
  exit 1
fi

mapfile -t ADMIN_IDS < <(psql_db "$CORE_DB" -Atc "select distinct ur.user_id from user_roles ur join roles r on r.id = ur.role_id where r.code = 'ADMIN'")
for id in "${ADMIN_IDS[@]:-}"; do
  [ -z "$id" ] && continue
  [[ "$id" =~ ^[0-9a-fA-F-]{36}$ ]] || { echo "Unexpected admin id format, aborting." >&2; exit 1; }
done
ADMIN_COUNT=0; for id in "${ADMIN_IDS[@]:-}"; do [ -n "$id" ] && ADMIN_COUNT=$((ADMIN_COUNT + 1)); done
ADMIN_SQL=""; for id in "${ADMIN_IDS[@]:-}"; do [ -n "$id" ] && ADMIN_SQL+="${ADMIN_SQL:+,}'$id'"; done

TOTAL_USERS=$(count_rows "$CORE_DB" users)
echo "=== Reset plan ($(date -u +%Y-%m-%dT%H:%M:%SZ)) ==="
echo "Steps: $STEPS"
echo "core DB '$CORE_DB': clear ${#CORE_CLEAR[@]} tables ($(sum_rows "$CORE_DB" "${CORE_CLEAR[@]}") rows), keep reference tables:"
echo "   kept:$KEEP_CORE" | sed 's/  */ /g'
echo "   users: keep $ADMIN_COUNT ADMIN account(s), delete $((TOTAL_USERS - ADMIN_COUNT)) of $TOTAL_USERS"
echo "billing DB '$BILLING_DB': clear ${#BILLING_CLEAR[@]} tables ($(sum_rows "$BILLING_DB" "${BILLING_CLEAR[@]}") rows), keep service_packages ($(count_rows "$BILLING_DB" service_packages) packages)"
echo "notification DB '$NOTIFICATION_DB': clear ${#NOTIF_CLEAR[@]} table ($(sum_rows "$NOTIFICATION_DB" "${NOTIF_CLEAR[@]}") rows)"

if [ "$ADMIN_COUNT" -eq 0 ] && [ "$ALLOW_NO_ADMIN" -ne 1 ]; then
  echo "Refusing to continue: no ADMIN account found. You would not be able to log in as admin afterwards." >&2
  echo "Use --allow-no-admin only if you know how to create one again." >&2
  exit 1
fi

if [ "$DRY_RUN" -eq 1 ]; then
  echo "Dry run: nothing was changed."
  exit 0
fi

if [ "$ASSUME_YES" -ne 1 ]; then
  if [ ! -t 0 ]; then echo "No terminal: pass --yes to confirm." >&2; exit 2; fi
  read -r -p "Type RESET to clear this data: " answer
  [ "$answer" = "RESET" ] || { echo "Cancelled."; exit 1; }
fi

# ---------------------------------------------------------------- steps
if want backup; then
  echo "--> backing up to S3 first"
  bash scripts/backup.sh
fi

if want stop; then
  echo "--> stopping the application services (gateway keeps answering 502 meanwhile)"
  $compose stop $APP_SERVICES </dev/null
  STOPPED=1
fi

if want purge; then
  echo "--> purging pending RabbitMQ messages"
  for q in $($compose exec -T rabbitmq rabbitmqctl list_queues -q --no-table-headers name </dev/null | awk '{print $1}'); do
    $compose exec -T rabbitmq rabbitmqctl purge_queue "$q" </dev/null >/dev/null
  done
fi

if want db; then
  echo "--> clearing the databases"
  psql_db "$CORE_DB" -q -c "BEGIN;
TRUNCATE TABLE $(quote_list "${CORE_CLEAR[@]}");
DELETE FROM user_roles WHERE user_id NOT IN (${ADMIN_SQL:-NULL});
DELETE FROM users WHERE id NOT IN (${ADMIN_SQL:-NULL});
COMMIT;"
  psql_db "$BILLING_DB" -q -c "TRUNCATE TABLE $(quote_list "${BILLING_CLEAR[@]}");"
  psql_db "$NOTIFICATION_DB" -q -c "TRUNCATE TABLE $(quote_list "${NOTIF_CLEAR[@]}");"
fi

if want cache; then
  echo "--> flushing the Redis cache"
  $compose exec -T redis redis-cli flushall </dev/null
fi

if want volumes; then
  echo "--> clearing interview-service data and core local uploads"
  $compose run --rm -T --no-deps --entrypoint sh interview-service -c 'rm -rf /app/data/* /app/private-media/* /app/uploads/*' </dev/null
  $compose run --rm -T --no-deps --entrypoint sh core-service -c 'rm -rf /app/uploads/*' </dev/null
fi

if want start; then
  echo "--> starting the services"
  $compose up -d </dev/null
  STARTED=1
  for _ in $(seq 1 40); do
    pending=$($compose ps --format '{{.Service}}={{.Health}}' </dev/null | grep -cE '=(starting|unhealthy)$' || true)
    [ "$pending" = "0" ] && break
    sleep 5
  done
  $compose ps --format 'table {{.Service}}\t{{.Status}}' </dev/null
fi

# ---------------------------------------------------------------- result
if want db; then
  echo "=== Result ==="
  echo "core:         users=$(count_rows "$CORE_DB" users) skills=$(count_rows "$CORE_DB" skills) job_categories=$(count_rows "$CORE_DB" job_categories) applications=$(count_rows "$CORE_DB" applications) resumes=$(count_rows "$CORE_DB" resumes)"
  echo "billing:      packages=$(count_rows "$BILLING_DB" service_packages) orders=$(count_rows "$BILLING_DB" package_orders) entitlements=$(count_rows "$BILLING_DB" package_entitlements)"
  echo "notification: notifications=$(count_rows "$NOTIFICATION_DB" notifications)"
fi
echo "Done. Supabase Auth accounts and Storage files were NOT touched; remove old test accounts/files in the Supabase dashboard if you want."
