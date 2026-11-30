# Daftar Periksa Peluncuran

## Ditunda sebelum peluncuran umum (wajib selesai, dengan alasan)
- Alur browser login/registrasi Google (Tugas 11): callback dan registrasi masih membalas JSON; belum ada halaman formulir usaha, pemilih tenant, dan penerimaan undangan, sehingga pengguna belum bisa mendaftar lewat browser.
- Callback Google masih ditolak di produksi (`assertTemporaryCallbackAllowed`) sampai alur browser dan uji E2E Tugas 11 lulus.
- Uji E2E Playwright dengan penyedia OIDC palsu (state/nonce salah, email_verified false, handoff dipakai dua kali, tujuan asing, cookie SameSite=Lax di browser sungguhan) belum ada; tanpa itu perilaku redirect lintas situs belum terbukti.
- Tautan email (Tugas 9a): tabel `email_login_tokens`, antarmuka pengirim email, dan pengiriman undangan lewat email belum dibuat; saat ini undangan hanya disalin manual (D1).
- 2FA admin (Tugas 9b) dan pemulihan OWNER dua admin (Tugas 9c) belum dibuat; tindakan admin sensitif belum dilindungi step-up.
- Penyedia CAPTCHA nyata (Cloudflare Turnstile) belum dipasang; produksi menolak start tanpa `CAPTCHA_SECRET` dan menolak CAPTCHA palsu.
- Pemetaan alasan galat API ke halaman `/auth/error` belum disambungkan; halaman dan pesan sudah ada.
- Tutup periode dan kas fisik belum meminta PIN (hanya buka ulang periode); dokumen §5 mewajibkannya.
- Endpoint "keluar dari semua perangkat" belum ada (D3 menyebutnya).
- Advisory dependensi dari audit Fase A (jspdf, xlsx, zod, postcss, glob, Prisma tooling) belum diputuskan.
- Konten landing masih berisi placeholder (`ISI SENDIRI`, `EMAIL_ANDA`, `NOMOR_TELEPON`); `LANDING_STRICT=1` gagal sampai diisi.

## Yang harus pemilik lakukan sebelum pengguna pertama
- Google Cloud: buat project khusus LOKA, pisahkan kredensial dev dan produksi, tetapkan pemilik akun dan siapa yang boleh mengubah kredensial.
- Layar persetujuan OAuth: tipe External, nama aplikasi, logo, email dukungan, homepage, URL kebijakan privasi dan syarat layanan; scope hanya `openid`, `email`, `profile`.
- Domain: verifikasi domain pusat di Google Search Console dan daftarkan sebagai authorized domain; subdomain tenant tidak perlu didaftarkan.
- Redirect URI: dev `http://localhost:<port>/api/v1/auth/google/callback`; produksi `https://auth.<BASE_DOMAIN>/api/v1/auth/google/callback`; tanpa wildcard.
- DNS: rekam A/AAAA untuk apex, `auth.`, `admin.`, dan wildcard `*.<BASE_DOMAIN>` ke reverse proxy; sertifikat TLS wildcard (DNS-01) untuk subdomain tenant.
- Variabel lingkungan produksi lewat secret manager: `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REDIRECT_URI`, `AUTH_CENTRAL_URL`, `BASE_DOMAIN`, `NEXT_PUBLIC_BASE_DOMAIN` (build web/admin/landing gagal bila kosong), `JWT_SECRET`, `ADMIN_JWT_SECRET`, `CAPTCHA_SECRET`, `FAKE_CAPTCHA=false`, `FAKE_OIDC_PROVIDER=false`, `FAKE_EMAIL_SENDER=false`.
- Teks kebijakan privasi dan syarat layanan final (UU PDP: retensi `auth_events` 180 hari, log email 30 hari, draf registrasi 24 jam) dan nomor versinya untuk `consent_records`.
- Penyedia email transaksional (Amazon SES atau Resend): alamat pengirim, SPF/DKIM/DMARC, batas laju; diperlukan untuk Tugas 9a.
- Uji login sungguhan di localhost: isi `GOOGLE_CLIENT_ID` dan `GOOGLE_CLIENT_SECRET` dev di `.env` lokal (tidak di-commit), tambahkan akun sebagai test user selama status Testing, jalankan `pnpm dev` + `pnpm dev:proxy`, buka `http://localhost:3000/api/v1/auth/google/start?mode=REGISTER`, pastikan callback valid dan handoff ke `http://<tenant>.localhost:3000`.
- Setelah semua butir "ditunda" selesai: publish aplikasi OAuth ke Production dan selesaikan verifikasi branding bila diminta Google.
- Jadwalkan `pnpm --filter @pos/api cleanup:auth` (lihat `docs/auth-cleanup.md`) dan cadangan database (`docs/backup-restore.md`).
