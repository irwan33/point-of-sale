#!/usr/bin/env bash
set -euo pipefail
. "$(dirname "$0")/db-url.sh"

if [[ $# -lt 1 ]]; then
  printf 'Usage: TARGET_DATABASE_URL=... %s <backup.sql.gz>\n' "$0" >&2
  exit 1
fi

BACKUP_FILE="$1"

: "${TARGET_DATABASE_URL:?TARGET_DATABASE_URL wajib diisi}"
: "${DATABASE_URL:?DATABASE_URL sumber wajib diisi untuk pengaman}"

if [[ "${ALLOW_SAME_DB:-0}" != "1" && "$TARGET_DATABASE_URL" == "$DATABASE_URL" ]]; then
  printf 'Menolak restore: TARGET_DATABASE_URL sama dengan DATABASE_URL. Set ALLOW_SAME_DB=1 hanya bila benar-benar disengaja.\n' >&2
  exit 1
fi

if [[ ! -f "$BACKUP_FILE" ]]; then
  printf 'File backup tidak ditemukan: %s\n' "$BACKUP_FILE" >&2
  exit 1
fi

if [[ -f "${BACKUP_FILE}.sha256" ]]; then
  shasum -a 256 -c "${BACKUP_FILE}.sha256"
fi

parse_db_url "$TARGET_DATABASE_URL"
printf 'Memulihkan %s ke database %s ...\n' "$BACKUP_FILE" "$DB_NAME"
# mysqldump menulis DROP TABLE IF EXISTS sebelum tiap tabel, jadi isi lama di database tujuan diganti.
gunzip -c "$BACKUP_FILE" | mysql --host="$DB_HOST" --port="$DB_PORT" --user="$DB_USER" --default-character-set=utf8mb4 "$DB_NAME"

printf 'Restore selesai ke %s\n' "$DB_NAME"
