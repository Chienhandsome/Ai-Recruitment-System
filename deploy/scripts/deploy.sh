#!/usr/bin/env bash
# Pull the latest code and rebuild/restart changed services. Run on the EC2 host:
#   bash deploy/scripts/deploy.sh [branch]
set -euo pipefail
cd "$(dirname "$0")/.."            # deploy/
branch="${1:-$(git rev-parse --abbrev-ref HEAD)}"

git fetch --prune origin
git checkout "$branch"
git pull --ff-only origin "$branch"

# Build one image at a time to stay within RAM, then roll everything.
for svc in core-service notification-service billing-service ai-service interview-service; do
  docker compose -f docker-compose.prod.yml build "$svc"
done
docker compose -f docker-compose.prod.yml up -d --remove-orphans
docker image prune -f >/dev/null
docker compose -f docker-compose.prod.yml ps
