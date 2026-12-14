#!/bin/sh
# Dumps the database to $BACKUP_DIR (custom format, pg_restore-able), checks
# the archive, and deletes dumps older than $KEEP_DAYS days. Exits non-zero
# and leaves no file behind when anything fails. Run daily from cron:
#   15 3 * * * /opt/sklad/deploy/backup.sh >> /var/log/sklad-backup.log 2>&1
set -eu

cd "$(dirname "$0")"
BACKUP_DIR="${BACKUP_DIR:-/var/backups/sklad}"
KEEP_DAYS="${KEEP_DAYS:-14}"

mkdir -p "$BACKUP_DIR"
stamp="$(date +%Y%m%d-%H%M%S)"
final="$BACKUP_DIR/sklad-$stamp.dump"
tmp="$final.partial"
trap 'rm -f "$tmp"' EXIT

# Variables expand inside the container, hence single quotes.
# shellcheck disable=SC2016
docker compose exec -T postgres sh -c 'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Fc' > "$tmp"

if [ ! -s "$tmp" ]; then
  echo "$(date -Is) backup FAILED: empty dump" >&2
  exit 1
fi
# A truncated or corrupt archive fails to list.
docker compose exec -T postgres pg_restore --list < "$tmp" > /dev/null

mv "$tmp" "$final"
chmod 600 "$final"
find "$BACKUP_DIR" -name 'sklad-*.dump' -type f -mtime +"$KEEP_DAYS" -delete
echo "$(date -Is) backup OK: $final ($(du -h "$final" | cut -f1))"
