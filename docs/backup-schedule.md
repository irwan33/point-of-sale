# Jadwal Backup dan Drill Restore

## Cron

Repo menyediakan `deploy/cron/pos-maintenance`.

```cron
15 2 * * * cd /path/ke/POS && set -a; . ./.env; set +a; ./scripts/backup-db.sh >> backups/backup.log 2>&1
30 3 * * 0 cd /path/ke/POS && set -a; . ./.env; set +a; ./scripts/restore-drill.sh >> backups/restore-drill.log 2>&1
```

Ganti `/path/ke/POS`. Waktu mengikuti zona waktu host; untuk WIB tambahkan `CRON_TZ=Asia/Jakarta` (cron yang mendukung) atau set `TZ=Asia/Jakarta` pada crontab. Backup berjalan harian 02:15 WIB; drill restore berjalan mingguan Minggu 03:30 WIB. Nama file dump tetap memakai UTC agar unik.
Setiap drill membuat database sementara `pos_restore_drill_*`, restore dump terbaru, menghitung tenant, lalu menghapus database.
Keberhasilan dicatat di `backups/restore-drill.log` sebagai `SUKSES: restore drill ... tenants=N`.

## Systemd timer

Alternatif di Linux:

```ini
# /etc/systemd/system/pos-backup.service
[Service]
Type=oneshot
WorkingDirectory=/path/ke/POS
EnvironmentFile=/path/ke/POS/.env
ExecStart=/path/ke/POS/scripts/backup-db.sh
```

```ini
# /etc/systemd/system/pos-backup.timer
[Timer]
OnCalendar=*-*-* 02:15:00
Persistent=true
[Install]
WantedBy=timers.target
```

Buat unit serupa untuk `scripts/restore-drill.sh` dengan `OnCalendar=Sun *-*-* 03:30:00`; systemd memakai timezone host (`timedatectl set-timezone Asia/Jakarta` untuk WIB).
Aktifkan dengan `systemctl enable --now pos-backup.timer pos-restore-drill.timer`.
Simpan log ke `backups/`; untuk produksi unggah dump terenkripsi ke object storage dengan lifecycle policy.

## Salinan luar server

Tambahkan setelah backup harian:

```bash
age -r "$AGE_RECIPIENT" -o "backups/$(basename "$DUMP").age" "$DUMP"
rclone copy "backups/$(basename "$DUMP").age" remote:pos-backups/
```

Opsi:
- `age` + `rclone` ke S3/R2/GCS: butuh remote/service account dan kunci penerima `age`.
- `aws s3 cp --sse aes256` / `gcloud storage cp` / `rclone` dengan bucket versioning + lifecycle.
- Simpan kunci enkripsi di secret manager, bukan di server yang sama.
- Tanpa akun layanan, salin manual dump terenkripsi ke media offsite dan catat checksum di log.
