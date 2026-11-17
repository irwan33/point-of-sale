# Perbedaan Lingkungan Dev dan Produksi

- Database dev: PostgreSQL lokal (contoh port 55432), database `pos`, seed contoh/minimal boleh dijalankan ulang, data boleh direset.
- Database produksi: PostgreSQL terkelola dengan SSL, database terpisah, role aplikasi RLS (`pos_app`) dan role migrasi terpisah, tidak boleh memakai seed demo.
- Backup dev: dump lokal di `backups/`, retensi pendek, drill restore mingguan lokal.
- Backup produksi: harian otomatis, disimpan terenkripsi di luar server (S3/R2/GCS atau server backup), retensi + lifecycle, uji restore ke database kosong, dan PITR bila penyedia mendukung.
- Env dev: `.env` lokal, `NODE_ENV=development`, PIN seed boleh untuk staf demo.
- Env produksi: `NODE_ENV=production`, rahasia dari secret manager (bukan file repo), `COOKIE_SECURE=true`, `TRUST_PROXY` sesuai reverse proxy, dan `SEED_OWNER_PIN` unik wajib diisi saat setup pertama.
- Migrasi dev: `pnpm db:migrate:dev` boleh membuat migrasi baru.
- Migrasi produksi: hanya `pnpm db:migrate` (deploy) setelah backup dan review; jangan `migrate reset`.
