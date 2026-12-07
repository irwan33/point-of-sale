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
