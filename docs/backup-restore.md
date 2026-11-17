# Backup dan Restore Database

## Backup harian

```bash
set -a; source .env; set +a
./scripts/backup-db.sh
```

Hasil ada di `backups/pos-<UTC>.dump` dan checksum `.sha256`. Folder `backups/` diabaikan git.
Retensi default 14 hari; ubah dengan `RETENTION_DAYS=30`.

Jadwal harian:
- macOS: `launchd` atau cron `15 2 * * * cd /path/POS && set -a; . ./.env; set +a; ./scripts/backup-db.sh`.
- Linux: systemd timer atau cron.
- Produksi dengan Docker: jalankan `pg_dump` di dalam container/volume, lalu unggah hasil ke object storage (S3/R2/GCS) dengan lifecycle + enkripsi.
- Infrastruktur terjadwal di luar repo (cron host, managed backup cloud, atau pgBackRest) disarankan untuk produksi; skrip ini hanya pembuat dump.

## Uji restore ke database kosong

```bash
set -a; source .env; set +a
createdb -h localhost -p 55432 -U pos pos_restore_test
TARGET_DATABASE_URL='postgresql://pos:pos@localhost:55432/pos_restore_test?schema=public' \
  DATABASE_URL="$DATABASE_URL" \
  ./scripts/restore-db.sh backups/pos-<UTC>.dump pos_restore_test
psql "$TARGET_DATABASE_URL" -c 'select count(*) from tenants;'
dropdb -h localhost -p 55432 -U pos pos_restore_test
```

`restore-db.sh` menolak menulis ke database yang sama dengan `DATABASE_URL` kecuali `ALLOW_SAME_DB=1`.

## Pemulihan darurat

1. Hentikan API dan worker agar tidak ada penulisan baru.
2. Buat database kosong baru, restore dump terbaru, lalu jalankan `pnpm db:migrate`.
3. Jalankan `pnpm db:rls:setup` bila role RLS belum ada di instance tujuan.
4. Arahkan `DATABASE_URL`/`APP_DATABASE_URL` ke database hasil restore.
5. Nyalakan API, cek `/health`, login, laporan keuangan, dan audit biaya.
