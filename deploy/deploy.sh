#!/bin/sh
# Deploys one image tag: pull, back up, migrate, restart the API (waits for
# /api/health), then the web app and Caddy. The tag is saved in .env so a
# reboot keeps the same version.
#   ./deploy.sh sha-1a2b3c4      # a release tag from the Release workflow
#   ./deploy.sh sha-<previous>   # roll back (only if no migration since: docs)
set -eu

TAG="${1:?usage: ./deploy.sh <image tag, e.g. sha-1a2b3c4>}"
export TAG
cd "$(dirname "$0")"

[ -f .env ] || { echo ".env not found: copy .env.example and fill it in" >&2; exit 1; }

echo "==> Pulling $TAG"
docker compose pull api web

if [ -n "$(docker compose ps --status running -q postgres)" ]; then
  echo "==> Backing up the database"
  ./backup.sh
fi

echo "==> Starting Postgres and Redis"
docker compose up -d --wait postgres redis

echo "==> Applying migrations"
docker compose run --rm migrate

echo "==> Starting the API"
docker compose up -d --wait api

echo "==> Starting the web app and Caddy"
docker compose up -d --wait web caddy

if grep -q '^TAG=' .env; then
  sed -i "s/^TAG=.*/TAG=$TAG/" .env
else
  echo "TAG=$TAG" >> .env
fi

docker compose ps
echo "==> Deployed $TAG"
