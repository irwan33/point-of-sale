# Daftar Periksa Peluncuran

## Sebelum pengguna pertama
Sudah selesai di kode (tugas penutup 2026-12-01), tinggal diverifikasi di lingkungan produksi:
- Butir 1: tenant dari `/daftar/usaha` dan dari admin dibuat lewat satu fungsi `createTenant` dan selalu punya subscription (pendaftaran mandiri: paket pilihan Langkah 3 dari 3, Basic atau Expert, TRIAL 14 hari, keputusan D12; admin: paket pilihan, bawaan Expert); audit log tenant mencatat paket; `POST /staff` di tenant hasil pendaftaran berhasil.
- Butir 1b: alur daftar = Langkah 1 Akun (Google atau email+password) -> Langkah 2 Data usaha -> Langkah 3 Pilih paket; periksa di build rilis bahwa kartu Basic/Expert menampilkan harga dari konfigurasi dan tombol Buat usaha nonaktif sebelum memilih.
- Butir 1c: migrasi `20261204100000_feature_codes_for_basic`, `20261204110000_plan_basic`, `20261204120000_manual_hpp_and_raw_material_expense`, `20261204130000_feature_full_export` harus berjalan sebelum API baru; sesudahnya `SELECT code FROM plans` memuat BASIC dan setiap paket lama punya semua kode fitur baru (lihat `docs/plans.md`).
- Butir 2: tenant lama tanpa subscription membalas 402 `subscription_required`, bukan 500. Sebelum peluncuran, periksa data produksi: `SELECT id, slug FROM tenants t WHERE NOT EXISTS (SELECT 1 FROM subscriptions s WHERE s.tenant_id = t.id)` harus kosong, atau buat subscription lewat admin.
- Butir 3: E2E `pnpm test:e2e:google` (14 tes) tanpa penautan lewat SQL; jalankan ulang terhadap build rilis.
- Butir 4: OWNER/MANAGER yang login dengan PIN dapat menautkan Google di Pengaturan > Akun saya; minta OWNER tenant lama menautkan Google sebelum PIN dianggap cadangan.
- Butir 5: produksi dengan `GOOGLE_LOGIN_ENABLED=true` menolak start tanpa `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REDIRECT_URI`, `AUTH_CENTRAL_URL`, `BASE_DOMAIN`, dan verifier CAPTCHA sungguhan; penyedia/pengirim palsu ditolak; `SELF_SIGNUP_ENABLED` default `false`.
- Butir 6: endpoint pusat yang mengubah data menolak Origin asing dan `Origin: null`; `AUTH_CENTRAL_URL` produksi harus sama persis dengan origin yang dilihat browser (skema + host, tanpa garis miring).
- Butir 7: lihat "Syarat peluncuran: state yang hanya di memori proses API" di bawah; jalankan satu instance API atau pindahkan batas laju ke penyimpanan bersama.

Yang harus pemilik lakukan:
- Cloudflare Turnstile sudah terpasang di kode: buat widget untuk domain pusat di dasbor Cloudflare, lalu isi `TURNSTILE_SITE_KEY`, `CAPTCHA_SECRET`, `FAKE_CAPTCHA=false`, `CAPTCHA_ACTION=register` di produksi.
- Google Cloud: buat project khusus LOKA, pisahkan kredensial dev dan produksi, tetapkan pemilik akun dan siapa yang boleh mengubah kredensial.
- Layar persetujuan OAuth: tipe External, nama aplikasi, logo, email dukungan, homepage, URL kebijakan privasi dan syarat layanan; scope hanya `openid`, `email`, `profile`.
- Domain: verifikasi domain pusat di Google Search Console dan daftarkan sebagai authorized domain; subdomain tenant tidak perlu didaftarkan.
- Redirect URI: dev `http://localhost:<port>/api/v1/auth/google/callback`; produksi `https://auth.<BASE_DOMAIN>/api/v1/auth/google/callback`; tanpa wildcard.
- DNS: rekam A/AAAA untuk apex, `auth.`, `admin.`, dan wildcard `*.<BASE_DOMAIN>` ke reverse proxy; sertifikat TLS wildcard (DNS-01) untuk subdomain tenant.
- Variabel lingkungan produksi lewat secret manager: `GOOGLE_LOGIN_ENABLED=true`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REDIRECT_URI`, `AUTH_CENTRAL_URL`, `BASE_DOMAIN`, `NEXT_PUBLIC_BASE_DOMAIN` (build web/admin/landing gagal bila kosong), `JWT_SECRET`, `ADMIN_JWT_SECRET`, `CAPTCHA_SECRET`, `FAKE_CAPTCHA=false`, `FAKE_OIDC_PROVIDER=false`, `FAKE_EMAIL_SENDER=false`.
- `SELF_SIGNUP_ENABLED`: biarkan `false` sampai kunci Turnstile produksi terisi dan pemilik menyetujui pendaftaran mandiri.
- Teks kebijakan privasi dan syarat layanan final (UU PDP: retensi `auth_events` 180 hari, log email 30 hari, draf registrasi 24 jam) dan nomor versinya untuk `consent_records` (`apps/web/lib/legal.ts`).
- Konten landing masih berisi placeholder (`ISI SENDIRI`, `EMAIL_ANDA`, `NOMOR_TELEPON`); `LANDING_STRICT=1` gagal sampai diisi.
- Uji login sungguhan di localhost: isi `GOOGLE_CLIENT_ID` dan `GOOGLE_CLIENT_SECRET` dev di `.env` lokal (tidak di-commit), tambahkan akun sebagai test user selama status Testing, jalankan `pnpm dev` + `pnpm dev:proxy`, buka `http://localhost:3000/api/v1/auth/google/start?mode=REGISTER`, pastikan callback valid dan handoff ke `http://<tenant>.localhost:3000`.
- Jadwalkan `pnpm --filter @pos/api cleanup:auth` (lihat `docs/auth-cleanup.md`) dan cadangan database (`docs/backup-restore.md`).
- Putuskan advisory dependensi dari audit Fase A (jspdf, xlsx, zod, postcss, glob, Prisma tooling).
- Setelah semua butir di atas: publish aplikasi OAuth ke Production dan selesaikan verifikasi branding bila diminta Google.

## Ditunda sebelum peluncuran umum
- Tautan email (Tugas 9a): tabel `email_login_tokens`, antarmuka pengirim email, login lewat tautan email, perubahan email staf (D4), dan pengiriman undangan lewat email belum dibuat; undangan saat ini disalin manual (D1). Butuh penyedia email transaksional (Amazon SES atau Resend) dengan SPF/DKIM/DMARC.
- 2FA admin (Tugas 9b): `admin_mfa_credentials` belum dibuat; tindakan admin sensitif belum dilindungi step-up.
- Pemulihan OWNER dengan dua admin (Tugas 9c): belum ada alur pemulihan bila OWNER kehilangan semua metode login.
- PIN step-up: tutup periode dan kas fisik belum meminta PIN (hanya buka ulang periode); dokumen §5 mewajibkannya.
- Keluar dari semua perangkat: endpoint belum ada; D3 menyebut kenaikan `session_version` untuk ini.

## Syarat peluncuran: state yang hanya di memori proses API
Semua di bawah hilang saat API di-restart dan tidak dibagi antar instance; dengan N instance, batas efektif menjadi N kali lipat dan restart mereset hitungan. Sebelum menjalankan lebih dari satu instance (atau bila restart sering), pindahkan ke penyimpanan bersama (mis. Redis untuk `@fastify/rate-limit`, atau tabel Postgres) atau jalankan satu instance saja.
- Batas laju global `@fastify/rate-limit` (`plugins/security.ts`, `RATE_LIMIT_MAX` per `RATE_LIMIT_WINDOW`) tanpa `redis`/store bersama.
- Batas laju per rute dengan plugin yang sama: `POST /auth/staff/login`, `POST /auth/owner/setup`, `POST /admin/auth/login` (`AUTH_RATE_LIMIT_MAX` per menit).
- Batas PIN per IP `ipAttempts` (`lib/pin-lockout.ts`, `PIN_IP_MAX_ATTEMPTS` per 15 menit); penguncian per akun (`failedPinAttempts`, `lockedUntil`) sudah di database.
- Batas mulai OAuth Google per IP `startAttempts` (`modules/auth/google.ts`).
- Batas registrasi Google per IP dan per email `ipAttempts`/`emailAttempts`, serta cek slug `slugAttempts` (`modules/auth/google-register.ts`, 5 per 15 menit).
- Batas newsletter per IP `attempts` (`modules/public/newsletter.ts`, 5 per 15 menit).
- Cache entitlements 30 detik (`lib/entitlements.ts`); `clearEntitlementsCache` hanya membersihkan instance yang menjalankan perubahan, instance lain bisa memakai paket/status lama hingga 30 detik.
- Job billing `setInterval` dengan penanda `running` di memori (`modules/billing/jobs.ts`); setiap instance dengan `BILLING_JOB_ENABLED=true` menjalankan siklusnya sendiri, jadi aktifkan hanya di satu instance.
- Jalankan satu instance server sampai state itu dipindahkan ke database.
- Bukan state: cache env (`getEnv`) dibaca ulang saat start. State OAuth (`oauth_transactions`), kode handoff, draf registrasi, undangan, token CAPTCHA terpakai (`captcha_redemptions`), refresh token, dan `session_version` sudah di database.
