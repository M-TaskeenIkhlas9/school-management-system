#!/usr/bin/env bash
# Put a backup back. Everything entered since that backup is replaced, so the current data is
# backed up first and the system is stopped meanwhile.
#   ./scripts/restore.sh backups/edumanage-2027-01-01-020000.sql.gz
# --yes skips the question. Settings: DB_CONTAINER, APP_CONTAINER (default edumanage-db, edumanage-app).
set -euo pipefail

DB_CONTAINER="${DB_CONTAINER:-edumanage-db}"
APP_CONTAINER="${APP_CONTAINER:-edumanage-app}"
file="${1:-}"

if [[ ! -f "$file" ]]; then
  echo "Usage: $0 <backup.sql.gz> [--yes]" >&2
  exit 1
fi
if ! gzip -dc "$file" 2>/dev/null | tail -n 1 | grep "Dump completed" >/dev/null; then
  echo "$file is not a complete backup; nothing was changed" >&2
  exit 1
fi
if [[ "${2:-}" != "--yes" ]]; then
  read -r -p "Replace the school's data with $(basename "$file")? Type 'restore' to go on: " answer
  [[ "$answer" == "restore" ]] || { echo "Nothing was changed"; exit 1; }
fi

echo "Backing up the current data first…"
"$(dirname "$0")/backup.sh"

docker stop "$APP_CONTAINER" >/dev/null
# Start the system again even if the restore fails.
trap 'docker start "$APP_CONTAINER" >/dev/null && echo "The system is starting again"' EXIT
gzip -dc "$file" | docker exec -i "$DB_CONTAINER" sh -c 'MYSQL_PWD="$MYSQL_PASSWORD" exec mysql -u"$MYSQL_USER"'
echo "Restored $(basename "$file")"
