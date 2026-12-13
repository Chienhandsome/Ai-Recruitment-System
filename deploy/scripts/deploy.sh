#!/usr/bin/env bash
# Rebuild and restart the stack on the EC2 host:
#   bash deploy/scripts/deploy.sh [branch]
#
# - In a git checkout it first pulls the branch (needs repository access).
# - The repository is private, so on the host the code is normally uploaded as a tarball
#   (git archive ... | scp) and there is no .git: the files are built as they are.
set -euo pipefail
cd "$(dirname "$0")/.."            # deploy/

if git rev-parse --is-inside-work-tree >/dev/null 2>&1; then
  branch="${1:-$(git rev-parse --abbrev-ref HEAD)}"
  git fetch --prune origin
  git checkout "$branch"
  git pull --ff-only origin "$branch"
else
  echo "Not a git checkout: building the uploaded files as they are."
fi

# Build one image at a time to stay within RAM, then roll everything.
for svc in core-service notification-service billing-service ai-service interview-service; do
  echo "==> building $svc"
  docker compose -f docker-compose.prod.yml build "$svc"
done
# Demo SmartCA mock: built only when COMPOSE_PROFILES in deploy/.env includes smartca-mock.
if docker compose -f docker-compose.prod.yml config --services </dev/null | grep -qx smartca-mock; then
  echo "==> building smartca-mock"
  docker compose -f docker-compose.prod.yml build smartca-mock
fi
docker compose -f docker-compose.prod.yml up -d --remove-orphans
docker image prune -f >/dev/null
docker compose -f docker-compose.prod.yml ps
