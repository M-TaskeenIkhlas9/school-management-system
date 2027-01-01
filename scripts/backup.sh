#!/usr/bin/env bash
# Save the school's database to backups/edumanage-<date>.sql.gz while the system keeps running.
#   ./scripts/backup.sh
# Every night at 2:00 (crontab -e):
#   0 2 * * * /path/to/school-management-system/scripts/backup.sh >> /var/log/edumanage-backup.log 2>&1
# Settings: BACKUP_DIR (default backups/), KEEP_DAYS (default 30), DB_CONTAINER (default edumanage-db).
set -euo pipefail

DB_CONTAINER="${DB_CONTAINER:-edumanage-db}"
BACKUP_DIR="${BACKUP_DIR:-$(cd "$(dirname "$0")/.." && pwd)/backups}"
KEEP_DAYS="${KEEP_DAYS:-30}"

umask 077 # the file holds every student's and parent's details
mkdir -p "$BACKUP_DIR"
file="$BACKUP_DIR/edumanage-$(date +%F-%H%M%S).sql.gz"
trap 'rm -f "$file.part"' EXIT

docker exec "$DB_CONTAINER" sh -c \
  'MYSQL_PWD="$MYSQL_PASSWORD" exec mysqldump -u"$MYSQL_USER" --single-transaction --no-tablespaces --add-drop-database --databases "$MYSQL_DATABASE"' |
  gzip >"$file.part"

# A full dump ends with this line; anything else was cut off.
if ! gzip -dc "$file.part" | tail -n 1 | grep "Dump completed" >/dev/null; then
  echo "Backup failed: the file is not complete" >&2
  exit 1
fi
mv "$file.part" "$file"
find "$BACKUP_DIR" -maxdepth 1 -name 'edumanage-*.sql.gz' -mtime +"$KEEP_DAYS" -delete
echo "Saved $file ($(du -h "$file" | cut -f1))"
