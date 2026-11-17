#!/usr/bin/env bash
set -euo pipefail

: "${DATABASE_URL:?DATABASE_URL wajib diisi}"
BACKUP_DIR="${BACKUP_DIR:-backups}"
RETENTION_DAYS="${RETENTION_DAYS:-14}"
STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
FILE="${BACKUP_DIR}/pos-${STAMP}.dump"

mkdir -p "$BACKUP_DIR"

pg_dump "$DATABASE_URL" \
  --format=custom \
  --no-owner \
  --no-privileges \
  --file="$FILE"

shasum -a 256 "$FILE" > "${FILE}.sha256"

find "$BACKUP_DIR" -type f -name 'pos-*.dump*' -mtime "+${RETENTION_DAYS}" -delete

printf 'Backup selesai: %s\n' "$FILE"
printf 'Checksum: %s.sha256\n' "$FILE"
