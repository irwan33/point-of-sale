#!/usr/bin/env bash
set -euo pipefail
. "$(dirname "$0")/db-url.sh"

# Database tujuan drill dibuat sekali di cPanel (hosting tidak mengizinkan CREATE DATABASE lewat SQL);
# isinya ditimpa setiap drill.
: "${DATABASE_URL:?DATABASE_URL wajib diisi}"
: "${RESTORE_DRILL_DATABASE_URL:?RESTORE_DRILL_DATABASE_URL wajib diisi (database kosong khusus drill)}"
BACKUP_DIR="${BACKUP_DIR:-backups}"
LOG_FILE="${LOG_FILE:-${BACKUP_DIR}/restore-drill.log}"
LATEST="$(ls -t "${BACKUP_DIR}"/pos-*.sql.gz 2>/dev/null | head -1 || true)"

mkdir -p "$BACKUP_DIR"

log() {
  printf '%s %s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$*" | tee -a "$LOG_FILE"
}

if [[ -z "$LATEST" ]]; then
  log "GAGAL: tidak ada file backup di ${BACKUP_DIR}."
  exit 1
fi

log "Mulai drill restore: ${LATEST}"
TARGET_DATABASE_URL="$RESTORE_DRILL_DATABASE_URL" DATABASE_URL="$DATABASE_URL" "$(dirname "$0")/restore-db.sh" "$LATEST" >>"$LOG_FILE" 2>&1
parse_db_url "$RESTORE_DRILL_DATABASE_URL"
TENANTS="$(mysql --host="$DB_HOST" --port="$DB_PORT" --user="$DB_USER" -N -B -e 'SELECT COUNT(*) FROM tenants' "$DB_NAME")"
if [[ -z "$TENANTS" || "$TENANTS" -lt 1 ]]; then
  log "GAGAL: restore tidak menghasilkan tenant."
  exit 1
fi
log "SUKSES: restore drill ${DB_NAME}, tenants=${TENANTS}."
