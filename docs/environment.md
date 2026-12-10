# Perbedaan Lingkungan Dev dan Produksi

- Database dev: MariaDB (>= 10.6), database `pos`, seed contoh/minimal boleh dijalankan ulang, data boleh direset.
- Database produksi: MariaDB di hosting (cPanel), database terpisah, tidak boleh memakai seed demo. Isolasi tenant ada di client Prisma (`apps/api/src/lib/prisma.ts`), bukan RLS; user aplikasi terpisah (`APP_DATABASE_URL`, hak DML saja) opsional.
- Backup dev: dump lokal di `backups/`, retensi pendek, drill restore mingguan lokal.
- Backup produksi: harian otomatis, disimpan terenkripsi di luar server (S3/R2/GCS atau server backup), retensi + lifecycle, uji restore ke database kosong, dan PITR bila penyedia mendukung.
- Env dev: `.env` lokal, `NODE_ENV=development`, PIN seed boleh untuk staf demo.
- Env produksi: `NODE_ENV=production`, rahasia dari secret manager (bukan file repo), `COOKIE_SECURE=true`, `TRUST_PROXY` sesuai reverse proxy, dan `SEED_OWNER_PIN` unik wajib diisi saat setup pertama.
- Migrasi dev: `pnpm db:migrate:dev` boleh membuat migrasi baru.
- Migrasi produksi: hanya `pnpm db:migrate` (deploy) setelah backup dan review; jangan `migrate reset`.

## Subdomain tenant dinamis

- DNS: buat wildcard `*.domainanda.com` ke load balancer/reverse proxy yang sama dengan aplikasi POS; jangan membuat record per tenant secara manual.
- Sertifikat: gunakan wildcard TLS `*.domainanda.com` (dan sertifikat apex terpisah bila dibutuhkan).
- Reverse proxy/hosting: teruskan Host asli (`proxy_set_header Host $host;` / `x-forwarded-host`) dan sertakan `TRUST_PROXY=true` di API produksi.
- Aplikasi memetakan host `<slug>.<BASE_DOMAIN>` ke tenant dari database pada setiap request; tidak ada daftar tenant yang dimuat saat startup, jadi tenant baru langsung dikenali setelah transaksi pembuatan selesai.
- Status `SUSPENDED`/`TERMINATED` ditolak dengan pesan tenant tidak aktif; tenant `TRIAL`, `ACTIVE`, dan `OVERDUE` tetap dapat membuka halaman sesuai entitlement.
- Admin menampilkan URL subdomain dan status OWNER setelah tenant dibuat; tautan setup PIN OWNER dapat dibuat ulang dari detail tenant.

## Landing apex

- Di dev, `http://localhost:3000/` boleh melakukan `307` ke `http://localhost:3300/` karena landing berjalan sebagai proses terpisah; IP literal ditolak `parseHost()` (D5).
- Di produksi, reverse proxy harus mengarahkan host apex langsung ke upstream landing dan meneruskan `Host` asli; jangan mengarahkan pengunjung ke `localhost` atau port internal.
- Konfigurasi Caddy produksi: host apex `{$BASE_DOMAIN}` diarahkan ke service landing (misalnya `landing:3300`), sedangkan subdomain tenant tetap ke `web:3000` dan subdomain admin ke `admin-web:3200`.
- Jika root `apps/web` terbuka di produksi tanpa rewrite apex, halaman mengembalikan `404`; `307` ke port lokal hanya diizinkan saat `PUBLIC_APP_URL` ber-host localhost/127.0.0.1.
