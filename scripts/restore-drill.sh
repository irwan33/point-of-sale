#!/usr/bin/env bash
set -euo pipefail

clean_pg_url() {
  printf '%s' "$1" | sed -E 's/([?&])schema=[^&]*&?/\1/g; s/[?&]$//'
}

: "${DATABASE_URL:?DATABASE_URL wajib diisi}"
BACKUP_DIR="${BACKUP_DIR:-backups}"
LOG_FILE="${LOG_FILE:-${BACKUP_DIR}/restore-drill.log}"
STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
DB_NAME="pos_restore_drill_$(printf '%s' "$STAMP" | tr 'A-Z' 'a-z' | tr -c 'a-z0-9' '_')"
LATEST="$(ls -t "${BACKUP_DIR}"/pos-*.dump 2>/dev/null | head -1 || true)"

mkdir -p "$BACKUP_DIR"

log() {
  printf '%s %s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$*" | tee -a "$LOG_FILE"
}

if [[ -z "$LATEST" ]]; then
  log "GAGAL: tidak ada file backup di ${BACKUP_DIR}."
  exit 1
fi

SOURCE="$(clean_pg_url "$DATABASE_URL")"
ADMIN_URL="$(node -e "const u=new URL(process.argv[1]); u.pathname='/postgres'; process.stdout.write(u.toString())" "$SOURCE")"
TARGET_URL="$(node -e "const u=new URL(process.argv[1]); u.pathname='/'+process.argv[2]; process.stdout.write(u.toString())" "$SOURCE" "$DB_NAME")"

cleanup() {
  psql "$ADMIN_URL" -v ON_ERROR_STOP=1 -c "DROP DATABASE IF EXISTS ${DB_NAME}" >/dev/null 2>&1 || true
}
trap cleanup EXIT

log "Mulai drill restore: ${LATEST} -> ${DB_NAME}"
psql "$ADMIN_URL" -v ON_ERROR_STOP=1 -c "CREATE DATABASE ${DB_NAME}" >/dev/null
TARGET_DATABASE_URL="$TARGET_URL" DATABASE_URL="$DATABASE_URL" ./scripts/restore-db.sh "$LATEST" "$DB_NAME" >>"$LOG_FILE" 2>&1
TENANTS="$(psql "$(clean_pg_url "$TARGET_URL")" -v ON_ERROR_STOP=1 -tAc 'select count(*) from tenants' | tr -d ' ')"
if [[ -z "$TENANTS" || "$TENANTS" -lt 1 ]]; then
  log "GAGAL: restore tidak menghasilkan tenant."
  exit 1
fi
log "SUKSES: restore drill ${DB_NAME}, tenants=${TENANTS}."
