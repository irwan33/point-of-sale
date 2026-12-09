#!/usr/bin/env bash
set -euo pipefail
. "$(dirname "$0")/db-url.sh"

: "${DATABASE_URL:?DATABASE_URL wajib diisi}"
BACKUP_DIR="${BACKUP_DIR:-backups}"
RETENTION_DAYS="${RETENTION_DAYS:-14}"
STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
FILE="${BACKUP_DIR}/pos-${STAMP}.sql.gz"

mkdir -p "$BACKUP_DIR"
parse_db_url "$DATABASE_URL"

mysqldump --host="$DB_HOST" --port="$DB_PORT" --user="$DB_USER" \
  --single-transaction --routines --no-tablespaces --default-character-set=utf8mb4 \
  "$DB_NAME" | gzip > "$FILE"

shasum -a 256 "$FILE" > "${FILE}.sha256"

find "$BACKUP_DIR" -type f -name 'pos-*.sql.gz*' -mtime "+${RETENTION_DAYS}" -delete

printf 'Backup selesai: %s\n' "$FILE"
printf 'Checksum: %s.sha256\n' "$FILE"
