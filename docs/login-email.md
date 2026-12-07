# Login dan Registrasi Email + Password dengan Kode Verifikasi

KEPUTUSAN (2026-12-07): login dan registrasi dengan Google dihapus. Pemilik dan manajer masuk dengan
email + password lalu kode verifikasi 6 digit yang dikirim ke email. Kasir dan dapur tetap memakai PIN
tanpa email. Dokumen ini menggantikan `docs/login-google.md`.

## Inventaris sebelum perubahan (butir 1)

### Kode Google (dihapus di butir 2)
- API lib: `lib/google-id-token.ts` (validasi ID token, jose), `lib/oauth-cookie.ts`, `lib/oauth-transactions.ts`.
- API modul: `auth/google.ts` (`/auth/google/start`, `/auth/google/health`), `auth/google-callback.ts` (`/auth/google/callback`),
  `auth/google-invitations.ts` (`/public/invitations/:token`, `/staff/:id/google-invitations`, `/staff/:id/google-identity`, `/auth/me/google`).
- API modul yang bukan Google tetapi bernama Google (diganti nama, tetap dipakai jalur password):
  `auth/google-handoff.ts` (`/auth/google/handoff`), `auth/google-tenant-picker.ts` (`/auth/google/tenants`, `/auth/google/select-tenant`,
  `/auth/google/switch`, `/auth/google/resume`, `loadOwnedTenantIds` dipakai billing dan dashboard), `auth/google-register.ts`
  (`/public/register/google`, `/public/register/password`, `/public/register/draft`, `/public/register/slug`, `/public/register/add-tenant`).
- API env: `GOOGLE_ISSUER`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REDIRECT_URI`, `GOOGLE_LOGIN_ENABLED`, `FAKE_OIDC_PROVIDER`,
  `isGoogleLoginEnabled`, `assertGoogleLoginConfiguration`; `plugins/tenant-context.ts` (rute pusat `/auth/google/*`); `lib/tenant-url.ts` (URL handoff).
- Tes API Google: `google-browser-callback`, `google-handoff`, `google-identity`, `google-invitations`, `google-oauth-callback`, `google-oauth-start`,
  `google-pin-rules`, `google-register`, `google-tenant-switch`, `test/oidc/*` (penyedia OIDC palsu + validator referensi), `vitest.oidc.config.ts`.
  Tes lain yang menyebut Google: `auth-guards`, `auth-log-hygiene`, `billing-subscription-bill`, `central-origin`, `dashboard-businesses`,
  `host-entry-points`, `owner-safety`, `password-auth`, `register-password`, `register-plan`, `self-signup-flag`, `tenant-context-fail-closed`, `tenant-url`.
- Web: `components/auth/google-button.tsx`, `components/staff/google-link-card.tsx`, `app/undangan/[token]` (undangan Google), `app/auth/error`
  (galat OAuth), `lib/auth-errors.ts`, tombol Google di `account-login`, `register-account`, `login-client`, `/login`; `switch-tenant-button` memakai
  `/auth/me/google` dan `/auth/google/switch`; `settings/page.tsx` memuat `GoogleLinkCard`. Landing: komentar di `navbar.tsx`.
- E2E: `e2e/google/google-flow.spec.ts` (17 tes), `e2e/google/stack/*`, `playwright.google.config.ts`, skrip `test:e2e:google`; `playwright.config.ts` mengabaikan `google/**`.
- Paket: `openid-client` 6.8.9 (hanya Google: dihapus); `jose` 6.2.15 TETAP (dipakai `lib/browser-auth.ts` dan `lib/admin-auth.ts` untuk JWT); `oauth4webapi` tidak dipasang langsung (dependensi transitif openid-client).
- Tabel Google: `oauth_transactions` (state/nonce OAuth), `staff_invitations` (undangan diterima lewat Google), kolom `google_identities.google_sub`,
  `registration_drafts.google_sub`, `registration_drafts.state_hash`. Tabel `google_identities` dan `staff_google_identities` juga menyimpan akun
  password, jadi tidak dihapus melainkan diganti nama (`account_identities`, `staff_identities`) agar akses akun yang ada tidak putus.
- Dokumen: `docs/login-google.md`, `docs/testing-oidc.md`, bagian Google di `docs/launch-checklist.md`, `.env.example`.

### Jalur password yang sudah ada (sebelum perubahan)
- Tabel: `google_identities` (email, username unik, `password_hash` bcrypt, `failed_password_attempts`, `password_locked_until`, `email_verified`),
  `staff_google_identities` (tautan identitas ke staf per tenant), `account_tokens` (token tautan lupa password 30 menit / verifikasi email 24 jam),
  `registration_drafts` (draf 24 jam, hash password di `data.account`), `handoff_codes`, `auth_events`, `consent_records`.
- Endpoint: `POST /auth/password/login` (username atau email terverifikasi -> pemilih usaha), `POST /auth/password/forgot`, `POST /auth/password/reset`,
  `POST /auth/email/verify`, `GET /auth/me/account`, `POST /auth/me/password`, `POST /auth/me/email/verify`, `POST /public/register/password`.
- Halaman: `/masuk` (`account-login`), `/daftar` (`register-account`), `/daftar/usaha` (`register-form`, Langkah 2-3 dari 3), `/lupa-password`,
  `/atur-ulang-password/[token]`, `/verifikasi-email/[token]`, `/pilih-tenant`, kartu `account-password-card` di Pengaturan.
- Jalur PIN: `POST /auth/staff/login` dan `/auth/owner/setup` di subdomain tenant (semua peran); tidak berubah.
- Pengirim email: `lib/email.ts` hanya pengirim palsu di memori (`FAKE_EMAIL_SENDER`); di produksi fitur email 503.
- Tenant pemakai (DB dev mesin ini): klaster PostgreSQL dev port 55432 tidak ada di mesin ini; klaster baru kosong dibuat untuk tes, jadi tidak ada
  tenant dev yang memakai Google atau password. Produksi belum diluncurkan (`docs/launch-checklist.md` masih terbuka): tidak ada data produksi.

## Alur (diagram)

```mermaid
flowchart TD
  subgraph Registrasi ["Registrasi /daftar (Langkah N dari 4)"]
    R1["1 Email + password<br/>POST /public/register/start"] -->|"draf 24 jam (hash argon2id)<br/>kode REGISTER + cookie auth_challenge<br/>email terdaftar: respons sama, email pemberitahuan"| R2
    R2["2 Kode 6 digit<br/>POST /public/register/verify"] -->|"draf.verifiedAt"| R3
    R3["3 Pilih paket (Basic | Expert, tanpa bawaan)"] --> R4
    R4["4 Data usaha: nama, Alamat URL, PIN, persetujuan, CAPTCHA<br/>POST /public/register"] -->|"satu transaksi createTenant:<br/>tenant + OWNER + akun email + tautan"| H
  end
  subgraph Login ["Masuk /masuk"]
    L1["Email + password<br/>POST /auth/login"] -->|"salah / tak dikenal: 401 umum, tanpa email"| L1
    L1 -->|"benar: kode LOGIN + cookie auth_challenge"| L2["Kode 6 digit<br/>POST /auth/login/verify"]
    L2 -->|"cookie tenant_picker"| P["/pilih-tenant: usaha -> peran -> PIN<br/>POST /auth/select-tenant"]
    U["Username akun lama<br/>POST /auth/password/login"] --> P
  end
  subgraph Reset ["Atur password /lupa-password"]
    F1["Email<br/>POST /auth/password/forgot"] -->|"respons sama; kode RESET hanya ke akun yang ada"| F2["Kode + password baru<br/>POST /auth/password/reset"]
    F2 -->|"session_version semua staf tertaut naik"| L1
  end
  P --> H["Kode serah-terima 60 detik -> GET /auth/handoff di subdomain tenant -> /app/home"]
```

## Aturan kode verifikasi
- 6 digit dari `crypto.randomInt`; disimpan HMAC-SHA256 dengan `VERIFICATION_CODE_KEY` (bukan teks biasa); berlaku 10 menit; maksimal 5 percobaan salah (percobaan ke-6 ditolak walau benar); sekali pakai (klaim atomik).
- Kode baru untuk email + tujuan yang sama membatalkan kode lama (penanda `used_at` saat terbit dan pemeriksaan "ada kode yang lebih baru").
- Terikat ke email (huruf kecil), tujuan (`REGISTER`, `LOGIN`, `RESET`, `VERIFY_EMAIL` untuk OWNER lama menambah email), dan cookie HttpOnly `auth_challenge` (acak 256-bit, hanya hash di tabel, baru untuk setiap pengiriman).
- Kirim ulang (`POST /auth/code/resend`): jeda 60 detik per email+tujuan, maksimal 5 kode per jam per email, 20 per jam per IP; semua dihitung dari tabel `verification_codes` (bertahan saat restart, dibagi antar-instance).
- Perbandingan `timingSafeEqual`; kode tidak pernah di log, `auth_events`, atau URL (semua lewat body POST). Isi email: kode, masa berlaku, "Jangan bagikan kode ini", tanpa tautan berisi kode.
- Anti-enumerasi: daftar dengan email terdaftar -> respons, status, dan cookie sama ("kode dikirim"), email berisi pemberitahuan "sudah terdaftar"; login dengan email tak dikenal -> 401 sama dengan password salah, hash palsu argon2id agar waktu mirip; lupa password -> respons sama, kode hanya ke akun yang ada (baris kode tetap dibuat agar jeda/batas sama).

## Aturan password
- 10-128 karakter, tanpa aturan komposisi; password umum ditolak di server (9.126 entri >= 10 karakter dari SecLists `100k-most-used-passwords-NCSC.txt`, lisensi MIT, Copyright (c) 2018 Daniel Miessler).
- Hash argon2id (`@node-rs/argon2` 2.2.2, m=19456 KiB, t=2, p=1). Hash bcrypt lama diterima lalu diganti argon2id saat login berhasil.
- Kunci login progresif di database: setelah 5 gagal 5, 10, 20, 40, lalu maksimal 60 menit; hanya pemegang password benar yang melihat pesan "terkunci". Batas laju per rute `AUTH_RATE_LIMIT_MAX`/menit (memori, lihat daftar periksa peluncuran).
- Mengganti atau mengatur ulang password menaikkan `session_version` semua staf tertaut (JWT dan refresh token lama ditolak).
- Email dinormalisasi (trim, huruf kecil) dan unik untuk semua identitas (`account_identities_email_key` + CHECK huruf kecil).

## Model data
- `account_identities` (sebelumnya `google_identities`): identitas email global (email unik, `password_hash`, `email_verified`, username lama opsional, penghitung kunci).
- `staff_identities` (sebelumnya `staff_google_identities`, RLS per tenant): satu identitas ke banyak staf di tenant berbeda.
- `verification_codes`: satu baris per pengiriman kode (lihat aturan). `registration_drafts`: draf 24 jam (hash password, `verifiedAt`). `handoff_codes`, `auth_events`, `consent_records` tetap.
- Dihapus: `oauth_transactions`, `staff_invitations`, `account_tokens`, kolom `google_sub`, `state_hash`.

## Peran
- OWNER: daftar mandiri atau dibuat admin (kolom "Email pemilik" opsional; pemilik mengatur password lewat kode di `/lupa-password`).
- MANAGER: dibuat OWNER di Pengaturan > Staf dengan "Email login manajer"; manajer mengatur password lewat kode, lalu masuk dengan alur yang sama.
- KASIR dan DAPUR: PIN di subdomain tenant, tanpa email.
- OWNER/MANAGER lama (PIN saja): Pengaturan > Akun > "Login email + password": verifikasi email lewat kode, lalu atur password (belum diwajibkan). Akun username lama tetap bisa masuk dengan username + password (tanpa kode) sampai diputuskan lain.

## Env
- `SMTP_HOST`, `SMTP_PORT` (587), `SMTP_SECURE`, `SMTP_USER`/`SMTP_PASS` (berdua), `SMTP_FROM`, `VERIFICATION_CODE_KEY` (>= 32, berbeda dari `JWT_SECRET`). Produksi menolak start tanpa SMTP_HOST/SMTP_FROM/kunci; kotak keluar palsu hanya di luar produksi (SMTP_HOST kosong atau `FAKE_EMAIL_SENDER=true`) dan dibaca lewat `GET /api/v1/dev/outbox` (rute dev).
