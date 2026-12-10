# Backup dan Restore Database (MariaDB)

## Backup harian

```bash
set -a; source .env; set +a
./scripts/backup-db.sh
```

Hasil ada di `backups/pos-<UTC>.sql.gz` (dari `mysqldump --single-transaction`) dan checksum `.sha256`. Folder `backups/` diabaikan git.
Retensi default 14 hari; ubah dengan `RETENTION_DAYS=30`. Password diteruskan lewat `MYSQL_PWD`, tidak tampil di daftar proses.

Jadwal harian:

- Hosting cPanel: menu Cron Jobs, `15 2 * * * cd ~/pos && set -a; . ./.env; set +a; ./scripts/backup-db.sh`. Backup mingguan bawaan hosting tetap berjalan; skrip ini menambah backup harian.
- macOS/Linux: cron atau systemd timer.
- Simpan salinan di luar server (object storage dengan enkripsi) untuk produksi.

## Uji restore ke database kosong

Buat database kosong khusus uji di cPanel (mis. `akun_pos_restore`), beri user hak penuh, lalu:

```bash
set -a; source .env; set +a
TARGET_DATABASE_URL='mysql://akun_posuser:password@localhost:3306/akun_pos_restore' \
  ./scripts/restore-db.sh backups/pos-<UTC>.sql.gz
```

`restore-db.sh` menolak menulis ke database yang sama dengan `DATABASE_URL` kecuali `ALLOW_SAME_DB=1`.
Drill otomatis: `RESTORE_DRILL_DATABASE_URL=... ./scripts/restore-drill.sh` memulihkan backup terbaru ke database itu dan memeriksa jumlah tenant.

## Pemulihan darurat

1. Hentikan API dan worker agar tidak ada penulisan baru.
2. Restore dump terbaru ke database kosong, lalu jalankan `pnpm db:migrate`.
3. Arahkan `DATABASE_URL` (dan `APP_DATABASE_URL` bila dipakai) ke database hasil restore.
4. Nyalakan API, cek `/health`, login, laporan keuangan, dan audit biaya.
