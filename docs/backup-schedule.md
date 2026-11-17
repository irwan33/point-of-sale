# Jadwal Backup dan Drill Restore

## Cron

Repo menyediakan `deploy/cron/pos-maintenance`.

```cron
15 2 * * * cd /path/ke/POS && set -a; . ./.env; set +a; ./scripts/backup-db.sh >> backups/backup.log 2>&1
30 3 * * 0 cd /path/ke/POS && set -a; . ./.env; set +a; ./scripts/restore-drill.sh >> backups/restore-drill.log 2>&1
```

Ganti `/path/ke/POS`. Backup berjalan harian 02:15; drill restore berjalan mingguan Minggu 03:30.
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

Buat unit serupa untuk `scripts/restore-drill.sh` dengan `OnCalendar=Sun *-*-* 03:30:00`.
Aktifkan dengan `systemctl enable --now pos-backup.timer pos-restore-drill.timer`.
Simpan log ke `backups/`; untuk produksi unggah dump terenkripsi ke object storage dengan lifecycle policy.
