#!/usr/bin/env bash
set -euo pipefail

clean_pg_url() {
  printf '%s' "$1" | sed -E 's/([?&])schema=[^&]*&?/\1/g; s/[?&]$//'
}

if [[ $# -lt 2 ]]; then
  printf 'Usage: TARGET_DATABASE_URL=... %s <backup.dump> <database-baru>\n' "$0" >&2
  exit 1
fi

BACKUP_FILE="$1"
TARGET_DB="$2"

: "${TARGET_DATABASE_URL:?TARGET_DATABASE_URL wajib diisi}"
: "${DATABASE_URL:?DATABASE_URL sumber wajib diisi untuk pengaman}"

if [[ "${ALLOW_SAME_DB:-0}" != "1" && "$(clean_pg_url "$TARGET_DATABASE_URL")" == "$(clean_pg_url "$DATABASE_URL")" ]]; then
  printf 'Menolak restore: TARGET_DATABASE_URL sama dengan DATABASE_URL. Set ALLOW_SAME_DB=1 hanya bila benar-benar disengaja.\n' >&2
  exit 1
fi

if [[ ! -f "$BACKUP_FILE" ]]; then
  printf 'File backup tidak ditemukan: %s\n' "$BACKUP_FILE" >&2
  exit 1
fi

if [[ -f "${BACKUP_FILE}.sha256" ]]; then
  (cd "$(dirname "$BACKUP_FILE")" && shasum -a 256 -c "$(basename "${BACKUP_FILE}.sha256")")
fi

printf 'Memulihkan %s ke database %s ...\n' "$BACKUP_FILE" "$TARGET_DB"
pg_restore \
  --dbname="$(clean_pg_url "$TARGET_DATABASE_URL")" \
  --clean \
  --if-exists \
  --no-owner \
  --no-privileges \
  "$BACKUP_FILE"

printf 'Restore selesai ke %s\n' "$TARGET_DB"
