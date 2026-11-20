# Pembersihan Data Autentikasi

- Jalankan manual: `pnpm --filter @pos/api cleanup:auth`.
- `oauth_transactions` kedaluwarsa dihapus setelah TTL 10 menit.
- `auth_events` disimpan 180 hari lalu dihapus.
- `registration_drafts` kedaluwarsa dihapus paling lama 24 jam.
- Cron produksi contoh: `15 3 * * * cd /srv/pos && pnpm --filter @pos/api cleanup:auth >> /var/log/loka-auth-cleanup.log 2>&1`.
- Jalankan setelah backup harian dan pantau keluaran jumlah baris yang dihapus.
