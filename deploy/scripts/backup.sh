#!/usr/bin/env bash
# Daily logical backup of every service database to S3 (EC2 IAM role, no keys).
# cron: 30 19 * * * /home/ubuntu/app/deploy/scripts/backup.sh >> /home/ubuntu/backup.log 2>&1
set -euo pipefail
cd "$(dirname "$0")/.."            # deploy/
set -a; . ./.env; set +a
: "${BACKUP_S3_BUCKET:?set BACKUP_S3_BUCKET in deploy/.env}"

stamp=$(date -u +%Y%m%dT%H%M%SZ)
mkdir -p backups
for db in core_db notification_db billing_db; do
  file="backups/${db}_${stamp}.dump"
  docker compose -f docker-compose.prod.yml exec -T postgres \
    pg_dump -U postgres --format=custom --no-owner "$db" > "$file"
  aws s3 cp --only-show-errors "$file" "s3://${BACKUP_S3_BUCKET}/postgres/${db}/"
done

# Keep 3 days locally; S3 lifecycle rule expires old objects there.
find backups -name '*.dump' -mtime +3 -delete
echo "$(date -u) backup ok: $stamp"
