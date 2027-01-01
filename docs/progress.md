# Progres Upgrade dan Login Google

## A1 — Mitigasi image optimizer Next 14
- Commit: `88c532f`.
- Perubahan: `apps/web` dan `apps/admin-web` menambahkan `images: { unoptimized: true }`; `apps/landing` sudah memakai opsi yang sama.
- Bukti sebelum: web `200`, admin `400`, landing `404` pada `/_next/image?url=%2Flanding%2Fpos.webp&w=64&q=75`.
- Bukti sesudah: web `404`, admin `404`, landing `404`; endpoint tidak memproses gambar.
- Tes: suite penuh 279 lulus; lint dan typecheck lulus; `next build` tiga app lulus.
- Penyimpangan: `pnpm --filter @pos/landing build` tetap gagal di guard konten karena placeholder lama `ISI SENDIRI`, `EMAIL_ANDA`, `NOMOR_TELEPON`; `next build` landing lulus.
- Menunggu tindakan: isi teks/harga/telepon landing atau setujui guard konten sebelum build produksi landing.

## A2 — Upgrade Next 15.5.29
- Commit: `a21c6c2`.
- Breaking change relevan: React 18 masih memenuhi peer `^18.2.0`; `params` dynamic route menjadi Promise dan sudah diperbaiki; `cookies`/`headers` tidak dipakai; `next lint` masih berjalan tetapi deprecated; cache default tidak memerlukan perubahan.
- Perubahan: `next` 15.5.29 persis di web/admin/landing; `app/m/[token]/page.tsx` memakai `await params`.
- Bukti build: web, admin, landing `next build` lulus.
- Tes: suite penuh 279 lulus; lint/typecheck lulus.
- Penyimpangan: `pnpm --filter @pos/landing build` tetap gagal karena guard placeholder landing; kompilasi Next lulus.

## A3 — Verifikasi Next 15 dan routing
- Commit: `e1f63bd`.
- `curl -sI` image optimizer sesudah: web 404, admin 404, landing 404.
- Routing: domain utama 307 -> `http://127.0.0.1:3300/` lalu 200; tenant `kopisore.localhost` 307 ke `/login` lalu 200; tenant unknown 404; `bakmi-aceng.localhost` SUSPENDED 403; `/setup-owner?token=x` 200.
- Perubahan: middleware web memeriksa `/api/v1/public/store` untuk root tenant dan mengembalikan 404/403 sebelum redirect login.
- Playwright landing: 13 lulus, 1 dilewati.
- Build tiga app: lulus (`next build`), suite penuh 279 lulus.
- Catatan: `next build` landing lulus, guard konten landing tetap gagal karena placeholder lama.

## A4 — Audit setelah Next 15
- `pnpm audit` root: 0 info, 8 low, 29 moderate, 18 high, 5 critical; exit 1.
- High/critical tersisa: `jspdf`, `xlsx`, `playwright`, `postcss`, `glob`, `vitest`, `tinypool`, `vite`, `zod`, `deepmerge-ts`, `effect`.
- `postcss` dan `glob` belum teratasi; kandidat override dipertahankan, tidak dihapus.

## A5 — Koreksi catatan audit
- `jspdf` di `apps/web/lib/financial-export.ts` memakai `new jsPDF`, `setFontSize`, `text`, `splitTextToSize`, `addPage`, dan `save`; tidak memakai `html`, `addImage`, `addJS`, `addMetadata`, `loadFile`, `output`, atau `createAnnotation`.
- `xlsx` hanya memakai `book_new`, `aoa_to_sheet`, `book_append_sheet`, `writeFile`; tidak membaca file pengguna.
- Advisory `zod` menyangkut array tanpa batas panjang; codebase memakai sejumlah `z.array` tanpa `max`, sehingga jalur validasi runtime relevan dan belum di-upgrade.

## A6 — Validator selisih jam
- Tes: `menolak token tanpa sub atau email, azp salah, dan iat terlalu jauh di masa depan`; memeriksa `iat` lebih dari 60 detik di masa depan.

## Status penghentian sesi
- Fase A selesai sampai A6; Fase B dan Fase C belum dimulai karena batas konteks sesi.
- Branch: `deps/next-15` berisi seluruh hasil Fase A; `feat/login-google` dibuat dari hasil Fase A dan belum memiliki perubahan Fase B.
- Tindakan berikutnya: lanjutkan dari `feat/login-google` untuk Tugas 1 Fase B, lalu buat `deps/wave-2` dari hasil Fase B.
- Menunggu tindakan pemilik: kredensial Google Cloud, teks privasi/terms final, penyedia email, serta keputusan zod, xlsx, dan Prisma/deepmerge-ts.

## Penutup A-a — Audit setelah Next 15
- Critical 5: `jspdf` `GHSA-f8cm-6447-x5h2` web runtime; `jspdf` `GHSA-wfv2-pwc8-crg5` web runtime; `vitest` `GHSA-5xrq-8626-4rwp` dev-only; `tinypool` `GHSA-5gmw-xhrv-c9v3` dev-only; `tinypool` `GHSA-85c8-ppgw-ccpr` dev-only.
- High 18: `jspdf` `GHSA-w532-jxjh-hjhj`, `GHSA-8mvj-3j78-4qmw`, `GHSA-pqxr-3g65-p328`, `GHSA-95fx-jjr5-f39c`, `GHSA-9vjf-qc39-jprp`, `GHSA-67pg-wm7f-q7fj`, `GHSA-p5xg-68wr-hm3m`, `GHSA-7x6v-j9x4-qf24` (web runtime); `xlsx` `GHSA-4r6h-8v6p-xvw6`, `GHSA-5pgg-2g8v-p4x9` (web runtime); `playwright` `GHSA-7mvr-c777-76hp` (dev); `glob` `GHSA-5j98-mcp5-4vw2` (dev); `postcss` `GHSA-6g55-p6wh-862q`, `GHSA-r28c-9q8g-f849` (build); `zod` `GHSA-mrhx-c7xc-m3w5` (runtime); `deepmerge-ts` `GHSA-ggr8-5vv4-36mx`, `effect` `GHSA-7589-6fvf-x4pw` (Prisma tooling); `vite` `GHSA-587h-7wmj-h5pm` (dev).

## Penutup A-b — Guard konten landing
- Commit: `2a1a809`; `LANDING_STRICT=1` mengaktifkan pemeriksaan; tanpa flag exit 0; dengan flag exit 1 selama placeholder ada.
- Tes: `node scripts/check-content.mjs` exit 0; `LANDING_STRICT=1 node scripts/check-content.mjs` exit 1.

## Penutup A-c — Redirect apex
- Commit: `c17d321`; 307 ke `127.0.0.1:3300` hanya saat `PUBLIC_APP_URL` localhost/127.0.0.1; produksi memakai reverse proxy apex ke upstream landing dan root web 404 jika tidak di-rewrite.
- Dokumentasi: `docs/environment.md` bagian Landing apex.
- Bukti: `curl -H 'Host: localhost:3000' http://127.0.0.1:3000/` = `307 http://127.0.0.1:3300/`.

## Penutup A-d — Routing otomatis
- Commit: `7192d24`; perintah `pnpm test:routing`.
- Hasil: image web/admin/landing 404; main 307; location landing 200; tenant 307; login 200; unknown 404; suspended 403; setup-owner 200.

## Penutup A-e — Batas input
- Commit: `670d030`; semua `z.array` klien diberi `.max()`; `JSON_BODY_LIMIT_BYTES` default 2500000.
- Tes: `apps/api/test/input-limits.test.ts` 2 lulus; suite penuh API 177, Shared 80, Web 14, Admin 5, UI 5, total 281.
- `pnpm build` root lulus.

## Penutup A-f — Toleransi jam OIDC
- Commit: `2582bcb`; konstanta `CLOCK_SKEW_SECONDS=60`; tes `menolak token tanpa sub atau email, azp salah, dan iat terlalu jauh di masa depan`.
- Tes OIDC: 10 lulus.

## Penutup A-g — Peer dependency
- Peringatan `pnpm install`: `unmet peer @playwright/test@^1.51.1: found 1.49.1` dari Next 15.5.29.
- Tidak ada peringatan peer React 18 dari Next 15.5.29.
- Fase A ditutup; commit laporan ini menjadi hash butir g.

## B1 — Baseline migrasi dan RLS
- Bukti: `apps/api/test/rls-baseline.test.ts` 2 lulus; tenant context hanya membaca staf tenant aktif dan tenant acak tidak melihat staf tenant lain.
- Guard: lint/typecheck lulus; suite penuh API 179, Shared 80, Web 14, Admin 5, UI 5; total 283.
- Keputusan: baseline memakai test RLS yang ada tanpa membuat tabel fitur baru.

## B2 — OAuth start dan transaksi
- Migrasi baru: `oauth_transactions` dan `auth_events`.
- Endpoint: `GET /api/v1/auth/google/start` membuat state, nonce, PKCE, cookie HttpOnly, transaksi hash, dan redirect authorization.
- Tes: `apps/api/test/google-oauth-start.test.ts` 3 lulus (redirect/PKCE/cookie, state salah/kedaluwarsa/pakai ulang, rate limit).
- Guard: lint/typecheck/build root lulus; suite API 182, Shared 80, Web 14, Admin 5, UI 5; total 286.

## B3 — Validator dan callback OIDC
- Endpoint: `GET /api/v1/auth/google/callback` menukar code, memvalidasi signature/JWKS, `iss`, `aud`, `exp`, `nonce`, `email_verified`, `sub`, `email`, `azp`, dan `iat`.
- Tes endpoint: `apps/api/test/google-oauth-callback.test.ts` 4 lulus; mencakup signature salah, kid asing, alg none, alg confusion, nonce/aud/iss/exp/email/sub/email/azp/iat salah, state salah, code dipakai dua kali, dan transaksi kedaluwarsa.
- Guard: lint/typecheck/build root lulus; suite API 186, Shared 80, Web 14, Admin 5, UI 5; total 290.
- Penyimpangan: callback saat ini hanya mengembalikan `{ validated, sub }`; penautan identitas dan sesi tenant tetap menjadi Tugas 4.

## Status Fase B
- Tugas B1, B2, B3 selesai; dihentikan setelah tiga tugas sesuai instruksi sesi.
- Fase C belum dimulai; branch `deps/wave-2` belum dibuat.
- Menunggu: Tugas 4 (identitas/tautan/pemilih tenant), Tugas 5 handoff, registrasi, tautan email, 2FA admin, pemulihan, brand, dan E2E.

## Penutup B2/B3 — matriks kasus negatif
- state salah -> `menolak state salah` -> endpoint callback.
- state beda browser -> `menolak state dari browser lain` -> endpoint callback.
- transaksi kedaluwarsa -> `menolak transaksi kedaluwarsa` -> endpoint callback.
- kode dipakai ulang -> `menolak authorization code yang dipakai dua kali` -> endpoint callback.
- iss salah -> `menolak iss salah` -> endpoint callback.
- aud salah -> `menolak aud salah` -> endpoint callback.
- exp lampau -> `menolak token kedaluwarsa` -> endpoint callback.
- nonce hilang -> `menolak nonce hilang` -> endpoint callback.
- nonce salah -> `menolak nonce salah` -> endpoint callback.
- email_verified false -> `menolak email_verified false` -> endpoint callback.
- tanda tangan salah -> `menolak tanda tangan salah` -> endpoint callback.
- alg none -> `menolak alg none` -> endpoint callback.
- sub hilang -> `menolak sub hilang` -> endpoint callback.
- email hilang -> `menolak email hilang` -> endpoint callback.
- azp salah -> `menolak azp salah saat aud berupa array` -> endpoint callback.
- iat masa depan -> `menolak iat di masa depan` -> endpoint callback.
- selisih jam >60 detik -> `menolak selisih jam lebih dari 60 detik` -> endpoint callback.
- kid tidak dikenal -> `menolak kid tidak dikenal` -> endpoint callback.
- alg confusion -> `menolak alg confusion HS256 dengan kunci publik` -> endpoint callback.
- Cookie OAuth: `Path=/api/v1/auth/google/callback`, HttpOnly, SameSite=Lax, Max-Age=600, host-only, Secure di produksi; tes header `membuat cookie Secure di produksi` dan pemeriksaan Set-Cookie endpoint start.
- Klien HTTP tes tidak menegakkan SameSite; E2E browser Tugas 11 wajib menguji alur redirect lintas situs.
- Pembersihan: `apps/api/test/auth-cleanup.test.ts` 1 lulus; cron didokumentasikan di `docs/auth-cleanup.md`.
- Guard produksi: callback sementara menolak `NODE_ENV=production`; tidak ada log kode/token/sub di modul OAuth.
- Batas body publik 16 KB untuk start/callback/newsletter; tes newsletter >16 KB menghasilkan 413.
- Penyedia palsu OIDC/email ditolak oleh `assertNoFakeProviders` saat produksi; tes 3 lulus.

## B4 — Callback pusat, identitas, pemilih tenant
- Migrasi baru: `google_identities`, `staff_google_identities` dengan RLS tenant pada tabel tautan.
- Callback kini membuat/memperbarui identitas, mencatat auth event, dan mengembalikan `REGISTRATION`, `UNLINKED`, atau `TENANTS`; tidak membuat sesi sebelum pemilihan tenant.
- Tes: `apps/api/test/google-identity.test.ts` 4 lulus (belum tertaut, multi-tenant, CASHIER ditolak, tenant SUSPENDED ditolak).
- Guard: lint/typecheck/build root lulus; suite API 212, Shared 80, Web 14, Admin 5, UI 5; total 316.
- Penyimpangan: pemilih tenant masih berupa data JSON; halaman/browser picker masuk Tugas 11.

## B5 — Handoff subdomain tenant
- Migrasi baru: `handoff_codes`.
- Callback satu tenant membuat kode 60 detik ber-hash; endpoint `POST /api/v1/auth/google/handoff` menukar kode menjadi sesi tenant.
- Tes: `apps/api/test/google-handoff.test.ts` 3 lulus (kode dipakai dua kali, tenant mismatch, kedaluwarsa, SUSPENDED 403).
- Penyimpangan: respons callback masih JSON berisi `code`; redirect/browser handoff masuk Tugas 11.

## B6 — Registrasi tenant
- Migrasi baru: `registration_drafts.token_hash` dan `consent_records` dengan RLS tenant.
- Endpoint: `POST /api/v1/public/register/google` membuat tenant TRIAL, OWNER, PIN, tautan Google, consent, dan handoff dalam transaksi.
- Tes: `apps/api/test/google-register.test.ts` 2 lulus (happy path; slug duplikat, consent kosong, draft ulang, body >16 KB).
- Guard: lint/typecheck/build root lulus; suite API 217, Shared 80, Web 14, Admin 5, UI 5; total 321.
- B5 dan B6 di-commit bersama karena perubahan callback/routes/schema saling bergantung; ini penyimpangan dari satu commit per tugas.

## Status akhir sesi
- Fase A penutup dan B1-B6 selesai; Tugas 7-11 serta Fase C belum dikerjakan.
- Hentikan setelah tiga tugas B terakhir sesuai instruksi; branch aktif `feat/login-google`.

## Sesi pemulihan A (2026-11-30)
- Lingkungan: Postgres tes 55432 dibuat ulang di scratchpad sesi (klaster `/tmp/loka-pg-55432` rusak, tidak dihapus); Node 22.23.1; pnpm 9.9.0 via corepack.
- Penyebab tes tidak berjalan: Node 20.17 (nvm) gagal `require()` ESM `content-disposition@3` dari `@fastify/static@10.1.10`, hasil `10 failed | 44 passed | 205 skipped (259)`; di Node 22 semuanya berjalan. CI memakai `node-version: 20` (20.x terbaru mendukung require ESM).
- A.1 hitungan per berkas (vitest JSON, dijalankan di worktree): 13c842d API 217 lulus; HEAD 545e11e API 259 lulus. Berubah: google-handoff 3->12, google-identity 4->15, google-register 2->16, tenant-url 0->8 (berkas baru). Tidak ada berkas yang berkurang; tidak ada tes hilang.
- Angka 259 = jumlah tes API di 545e11e (217 + 42 tes baru). Angka 177 sama dengan hitungan API di 670d030 (Penutup A-e) dan tidak dapat direproduksi di HEAD.
- Sesudah sesi ini API 289 (+30): handoff +15, start +7, callback +2, register +2, auth-guards +1, auth-log-hygiene +1 (baru), tenant-context-fail-closed +2 (baru).
- Perubahan kerja yang belum di-commit (`iat +61 -> +120`) diganti: jam dibekukan (`vi.useFakeTimers({ toFake: ['Date'] })`), +61 ditolak, +60 diterima, +3600 ditolak sebagai tes iat masa depan terpisah.

### Perbaikan kode
- Handoff menolak query selain `code` (`.strict()`): `return_url`, `redirect_uri`, `next` -> 400, kode tidak terpakai.
- Handoff menolak Host berakhiran titik (`kopisore.localhost.`); sebelumnya menerbitkan sesi. Routing global (`resolveHost`) tetap menerima titik akhir sesuai tes shared `domain.test.ts`.
- Logger Fastify mencatat URL lengkap termasuk `?code=` dan `state=`; serializer `req` kini membuang query string (`?[redacted]`) di semua mode logger. `buildApp({ logStream })` hanya untuk tes.
- Error verifier CAPTCHA kini gagal-tertutup (400) dan bukan 500.

### Matriks A.3
- open redirect Host evil.com/kopisore.evil.com/kopisore.localhost.evil.com/user@evil.com/KOPISORE.EVIL.COM/kopisore.localhost./evil.com. | `menolak handoff pada Host %s tanpa sesi dan tanpa redirect` | endpoint handoff
- open redirect evil.com/https://evil.com/https://tenant.evil.com///evil.com/https://user@evil.com/HTTPS://EVIL.COM/https://kopisore.localhost./app/javascript:alert(1) via return_url, redirect_uri, next | `menolak tujuan %s pada endpoint handoff tanpa sesi dan tanpa redirect` | endpoint handoff
- tenant tujuan evil.com/tenant.evil.com///evil.com/user@evil.com/KOPISORE/kopisore./javascript: | `menolak tujuan tenant %s pada endpoint mulai tanpa transaksi atau cookie` | endpoint start
- return_url pada callback | `menolak open redirect %s pada callback` | endpoint callback
- slug di URL handoff | `menolak slug ...` (tenant-url.test.ts) | unit
- tanpa auto-link | `tidak menautkan otomatis identitas ke staf lama dengan email yang sama` (email = `stores.email` OWNER; tanpa baris tautan, handoff, cookie, Location, refresh token) | endpoint callback
- balapan slug | `menangani balapan slug dengan satu pemenang dan satu konflik` ([302,409], 1 tenant, 1 handoff) | endpoint registrasi
- CAPTCHA hilang | `menolak CAPTCHA yang hilang tanpa efek samping` | endpoint registrasi
- CAPTCHA salah | `menolak CAPTCHA yang gagal diverifikasi tanpa efek samping` | endpoint registrasi
- CAPTCHA verifier error | `menolak CAPTCHA ketika verifier error tanpa efek samping` | endpoint registrasi
- CAPTCHA palsu/secret kosong/FAKE_CAPTCHA tidak diisi di produksi | `menolak start aplikasi produksi dengan CAPTCHA palsu atau secret kosong` (lewat `getEnv()`) | unit startup
- kebersihan log | `tidak menulis authorization code, ID token, kode handoff, draft, atau PIN ke log dan auth_events` (registrasi + handoff + login Google + handoff + login PIN, logger level trace) | endpoint alur penuh

### Mutasi A.4 (seluruh suite API per mutasi, sumber dipulihkan dan diverifikasi `cmp`)
- iss -> `menolak iss salah` -> (kosong)
- aud -> `menolak aud salah` -> (kosong)
- exp -> `menolak token kedaluwarsa` -> (kosong)
- nonce hilang -> `menolak nonce hilang` -> (kosong)
- nonce salah -> `menolak nonce salah` -> (kosong)
- email_verified -> `menolak email_verified false` -> (kosong)
- tanda tangan -> `menolak tanda tangan salah` -> (kosong)
- alg -> `menolak alg none`, `menolak alg confusion HS256 dengan kunci publik` -> (kosong)
- azp -> `menolak azp salah saat aud berupa array` -> (kosong)
- iat masa depan (guard dihapus) -> `menolak iat di masa depan`, `menolak selisih jam lebih dari 60 detik` (keduanya tes iat masa depan pada guard yang sama) -> (kosong)
- iat hilang -> `menolak iat hilang` -> (kosong)
- selisih jam 60->0 -> `menerima iat tepat 60 detik di masa depan sebagai batas toleransi` -> (kosong)
- selisih jam 60->61 -> `menolak selisih jam lebih dari 60 detik` -> (kosong)
- sub -> `menolak sub hilang` -> (kosong)
- email -> `menolak email hilang` -> (kosong)
- state -> `menolak state salah` -> (kosong)
- binding browser -> `menolak binding browser yang berbeda` -> (kosong)
- tujuan handoff tenant kode vs Host -> `menolak kode valid yang dikirim ke tenant lain tanpa sesi` -> (kosong)
- tujuan handoff Host titik akhir -> `menolak handoff pada Host kopisore.localhost. ...` -> (kosong)
- tujuan handoff parameter redirect -> 8 kasus `menolak tujuan %s pada endpoint handoff ...` -> (kosong)

### A.5 getTenantContext gagal-tertutup
- Tes `menolak semua rute bertenant pada host localhost` dan `localhost:3000`: 13 rute -> 4xx dengan pesan tenant, tanpa cookie/Location, snapshot tidak berubah (pesanan, sesi meja, service request, refresh token, failedPinAttempts/lockedUntil, usedAt handoff, status pesanan).
- Rute: GET handoff, POST staff/login, GET public/staff, public/store, public/table-context/:token, public/menu, POST public/sessions, POST/GET public/orders, GET orders/:orderNo, POST cancel, POST pay, POST service-requests.
- `reset-pin` dan `verify-pin` tidak ada di kode; PIN diverifikasi di staff/login, owner/setup (token setup), change-pin (sesi staf), dan period-close (sesi staf).
- Boleh tanpa tenant: start/callback (domain pusat, tenant hanya dari state/relasi tervalidasi), register/google (tenant belum ada), google/health, public/newsletter, owner/setup (tenant dari token setup), staff/refresh, auth/me, change-pin, logout (tenant dari token/sesi staf).

### A.6 Migrasi `20261124120000_registration_draft_consumption`
- Semua kolom baru nullable: `oauth_transactions.browser_hash`, `registration_drafts.state_hash`, `consumed_at`, `tenant_id`; tidak ada NOT NULL tanpa default, tidak perlu migrasi perbaikan.
- Uji: DB `pos_migcheck_test` dimigrasi sampai 20261120150000, diisi 2 draf + 1 transaksi, migrasi diterapkan -> `MIGRATION_OK`; hasil `2|0|0|0` dan `1|0`; DB dihapus.

### A.7 Hash commit
- Tidak ada squash atau rebase: `git merge-base --is-ancestor` benar untuk 33a6b88, 976fa7e, 13c842d terhadap HEAD; reflog linear (commit, commit, ...); 545e11e adalah commit baru di atas 13c842d.

### Pagar root
- `pnpm lint` 7/7, `pnpm typecheck` 7/7, `pnpm build` 6/6 (landing tanpa `LANDING_STRICT`), `pnpm test` 7/7.
- Tes: API 289 (sebelumnya 259 di HEAD, 217 di 13c842d), Shared 80, Web 14, Admin 5, UI 5; total 393.

### Menunggu pemilik
- Putuskan apakah Host berakhiran titik ditolak global di `resolveHost` (saat ini hanya ditolak di handoff).
- Staf tidak memiliki kolom email; tautan email (Tugas 9a) memerlukan kolom email terverifikasi staf.
- `staff/refresh` tidak mencocokkan tenant Host dengan staf (cookie host-only membatasi; belum diubah).

### Status B (Tugas 7, 8, 9a)
- Belum dimulai; dihentikan setelah bagian A karena sisa konteks sesi dan keputusan produk berikut tidak ada di dokumen.
- Tugas 7: cara undangan sampai ke staf sebelum penyedia email (Tugas 9a) ada; token ditampilkan ke OWNER untuk dibagikan manual, atau Tugas 7 menunggu 9a.
- Tugas 7: apakah PIN dihitung sebagai "metode login lain yang aktif" saat melepas tautan Google.
- Tugas 7: pencabutan sesi LOKA saat tautan diputus hanya mencabut refresh token kecuali ditambah versi sesi pada staf; access JWT tetap berlaku hingga `JWT_EXPIRES_IN` (12h). Butuh keputusan: kolom versi sesi staf (migrasi baru) atau umur access token lebih pendek.
- Tugas 9a: tabel staf tidak memiliki kolom email terverifikasi.

## Tugas 7 — Penautan dan undangan (2026-11-30)
- Keputusan D1-D5 dicatat di `docs/login-google.md` bagian "Keputusan pemilik produk 2026-11-30".
- Migrasi baru `20261201100000_staff_invitations_sessions`: `staff.session_version` (NOT NULL DEFAULT 1), `staff.email`, `staff.email_verified_at` (nullable, CHECK huruf kecil, unik `(tenant_id, lower(email))` bila tidak kosong), `oauth_transactions.invitation_hash`, unik `staff_google_identities.staff_id` (satu identitas utama per staf), tabel `staff_invitations` dengan RLS tenant.
- Uji migrasi di atas data: DB `pos_migcheck_test` dengan 9 staf dari 2 tenant -> `MIGRATION_OK`, hasil `9|1|1|0|0` (session_version 1, email kosong); email ganda dalam satu tenant -> `duplicate key ... staff_tenant_id_email_key`; huruf besar -> `violates check constraint staff_email_lowercase_check`; email sama lintas tenant diterima; DB dihapus.
- Endpoint: `POST /api/v1/staff/:id/google-invitations` (OWNER/MANAGER, MANAGER tidak boleh mengundang OWNER, hanya target OWNER/MANAGER aktif, tautan ditampilkan sekali dengan nama staf dan tenant, token 32 byte, hash SHA-256, TTL 72 jam, tautan baru membatalkan yang lama); `GET /auth/google/start?mode=INVITE&invitation=...`; callback INVITE memvalidasi undangan, email persis, staf/peran/tenant, lalu menautkan, mengisi `email_verified_at`, membuat handoff; `DELETE /api/v1/staff/:id/google-identity`.
- D3: klaim `sv` di semua JWT staf (login PIN, refresh, handoff); `authenticate` menolak 401 bila `sv` hilang atau berbeda; `revokeStaffSessions()` menaikkan versi, mencabut refresh token, dan membatalkan handoff.
- Penolakan undangan tidak membuat baris `google_identities` (upsert identitas dipindah ke dalam transaksi undangan), tercatat di `auth_events` (reason) dan `audit_logs` (`GOOGLE_INVITATION_REJECTED`).
- Tes `apps/api/test/google-invitations.test.ts` 12 lulus: kontrol positif MANAGER, email tidak cocok, kedaluwarsa, dipakai dua kali, dibatalkan tautan baru, pembuatan untuk staf tenant lain, staf tujuan di tenant lain, MANAGER mengundang OWNER, CASHIER, melepas tautan terakhir ditolak walau PIN ada, melepas dengan email terverifikasi + JWT lama 401 segera, JWT tanpa `sv` 401.
- Fixture tes lama yang menandatangani JWT manual diberi `sv: 1` (11 berkas) karena D3 menolak JWT tanpa `sv`; tidak ada asersi yang dilonggarkan.
- Pagar root: lint 7/7, typecheck 7/7, build 6/6, test 7/7; API 301 (sebelumnya 289), Shared 80, Web 14, Admin 5, UI 5.
- Penyimpangan: penautan dari sesi login memakai endpoint undangan yang sama untuk staf itu sendiri (login Google ulang sebagai konfirmasi identitas, nama tenant/staf ditampilkan di respons pembuatan); belum ada halaman konfirmasi terpisah. Pelepasan menghapus baris tautan (bukan menandai tidak aktif); jejaknya ada di `auth_events` dan `audit_logs`.

## Tugas 8 — Aturan Google versus PIN, pencabutan sesi, Host (2026-11-30)
- D3: `session_version` naik dan refresh token STAFF dicabut saat staf dinonaktifkan (`PATCH /staff/:id` dan `/staff/:id/status`), peran berubah (`PATCH /staff/:id`), dan PIN direset (`POST /staff/:id/pin`); penghapusan tenant oleh job billing juga menaikkan versi.
- Tes `apps/api/test/google-pin-rules.test.ts` 8 lulus: JWT lama 401 setelah penonaktifan, perubahan peran, reset PIN (dengan token staf lain tetap 200 dan refresh token tercabut); perubahan nama tidak mencabut sesi (kontrol positif); sesi Google (handoff) tanpa PIN -> 400 dan PIN salah -> 401 pada buka ulang periode, periode tetap tertutup, `failedPinAttempts` 1; PIN benar -> 200; login Google tidak mereset `failedPinAttempts=5`/`lockedUntil` dan login PIN tetap 401.
- Peran CASHIER/KITCHEN ditolak dari Google: tes yang ada `menolak identitas yang hanya tertaut ke %s tanpa sesi` dan `menolak handoff setelah staf diturunkan menjadi CASHIER`; undangan untuk CASHIER ditolak (Tugas 7).
- D5: `parseHost()` di `packages/shared/src/config/domain.ts` dipakai `resolveHost` (web, admin, API, proxy), middleware landing baru, endpoint handoff, dan `buildTenantHandoffUrl`.
- Host tidak valid kini 404 (sebelumnya 400) di middleware web/admin, landing, dan konteks tenant API; rute pusat (start, callback, health Google, register, newsletter) juga memeriksa `parseHost`; `/health` dan `/docs` dikecualikan.
- Tes: `apps/web/lib/entry-hosts.test.ts` 27 lulus (8 varian x web/admin/landing + 3 kontrol positif); `apps/api/test/host-entry-points.test.ts` 10 lulus (9 varian x 9 titik masuk API, tanpa perubahan `oauth_transactions`, `auth_events`, `newsletter_subscribers`; kontrol positif); `parseHost` 18 kasus di shared.
- Ekspektasi tes lama diubah sesuai keputusan D5: `domain.test.ts` `kopisore.localhost.` dari tenant menjadi invalid; `host-routing.test.ts` Host tidak valid dari 400 `VALIDATION_ERROR` menjadi 404 `NOT_FOUND`.
- Pagar root: lint 7/7, typecheck 7/7, build 6/6, test 7/7; API 319, Shared 103, Web 41, Admin 5, UI 5.
- Penyimpangan: D5 dimasukkan ke commit Tugas 8. Middleware landing hanya aktif bila `NEXT_PUBLIC_BASE_DOMAIN` diisi (pola sama dengan web/admin) agar dev `127.0.0.1:3300` tetap bisa diakses; `pnpm test:routing` tidak dijalankan karena butuh server dev. Tutup periode sendiri belum meminta PIN (hanya buka ulang); dokumen §5 menyebut tutup periode dan kas fisik memakai PIN.
- Belum ada endpoint "keluar dari semua perangkat"; D3 menyebutnya tetapi fitur belum ada, tidak ditambahkan.

## Mutasi pemeriksaan baru (2026-11-30)
- Pemeriksaan `typeof payload.sv !== 'number'` dihapus karena redundan dengan `payload.sv !== staff.sessionVersion` (mutasi atasnya tidak mungkin merah); perilaku sama, JWT tanpa `sv` tetap 401.
- Cara: tiap mutasi dijalankan pada suite API penuh, ditambah suite shared dan web untuk `parseHost` (shared dibangun ulang per mutasi); sumber dipulihkan dan diverifikasi `cmp`.
- kecocokan email undangan -> `menolak undangan dengan email Google yang tidak cocok` -> (kosong)
- sv -> `menolak JWT tanpa klaim sv`, `melepas tautan bila email terverifikasi tersisa dan menolak JWT lama segera`, `menolak JWT lama segera setelah peran berubah`, `menolak JWT lama segera setelah PIN direset` -> (kosong); tes penonaktifan tetap hijau karena `isActive` juga menolak.
- parseHost titik akhir -> shared `parseHost menolak kopisore.example.com.` dan `.:443`, web/landing 4 varian, API 5 varian -> (kosong); web/admin tetap 404 karena pemeriksaan sufiks `resolveHost`.
- parseHost label kosong -> shared `menolak kopisore..example.com`, landing `kopisore..localhost`, API `kopisore..localhost` -> (kosong)
- parseHost userinfo -> shared `resolveHost resolves user@kopisore.localhost`, `parseHost menolak user@...`, `user:pass@...`, web dan landing `user@kopisore.localhost`, API `user@localhost` -> (kosong)
- parseHost IP literal -> shared `menolak 127.0.0.1` dan `127.0.0.1:3000`, landing `127.0.0.1:3000`, API `127.0.0.1:3000` -> (kosong)

## Status akhir sesi 2026-11-30
- Tugas 7 `fc3763e`, Tugas 8 + D5 `b854e60`; Tugas 9a belum dimulai karena konteks sesi hampir habis.
- Pagar root terakhir: lint 7/7, typecheck 7/7, build 6/6, test 7/7; API 319, Shared 103, Web 41, Admin 5, UI 5; total 473.
- Tugas 9a berikutnya: `email_login_tokens`, antarmuka pengirim email + versi palsu, permintaan/penukaran tautan email (anti-enumerasi, sekali pakai, TTL 15 menit, OWNER/MANAGER terverifikasi, batas laju IP dan email), perubahan email staf (D4), dan pengiriman undangan lewat pengirim.
- Menunggu pemilik: apakah tutup periode dan kas fisik juga wajib PIN (dokumen §5) karena saat ini hanya buka ulang periode yang meminta PIN; apakah endpoint "keluar dari semua perangkat" perlu dibuat; apakah aturan D2 "OWNER aktif yang bisa login" diterapkan juga pada penonaktifan/penurunan OWNER (saat ini hanya pada pelepasan tautan, karena OWNER lama belum punya metode Google/email); apakah middleware landing tetap dilewati bila `NEXT_PUBLIC_BASE_DOMAIN` kosong.

## Penutup 1 — Uji routing dengan server dev (2026-11-30)
- Server: API 4000, web 3100, admin 3200, landing 3300, proxy 3000 (DB dev dimigrasi dan di-seed ulang di klaster 55432).
- Temuan: `landing direct` 404 karena `parseHost()` menolak IP literal `127.0.0.1:3300`; redirect dev root kini ke `http://localhost:3300/` (`apps/web/app/page.tsx`), skrip memakai Host `localhost:3300`.
- Proxy dev (`scripts/dev-proxy.mjs`) kini 404 untuk Host tidak valid (sebelumnya 400), sama dengan D5.
- Cek baru: `landing IP literal` 404, `landing trailing dot` 404, `tenant trailing dot` 404, `admin trailing dot` 404.
- Hasil `pnpm test:routing`: 15 PASS, 0 FAIL.
- Pagar root: lint 7/7, typecheck 7/7, build 6/6, test 7/7; API 319, Shared 103, Web 41, Admin 5, UI 5.

## Penutup 2 — Tes sv bolak-balik (2026-11-30)
- Tes baru: `tetap menolak JWT lama setelah staf dinonaktifkan lalu diaktifkan lagi`, `tetap menolak JWT lama setelah peran diturunkan lalu dinaikkan lagi` (JWT baru dengan sv terkini 200 sebagai kontrol positif).
- Mutasi (tidak di-commit, sumber dipulihkan, `git diff` kosong): hapus kenaikan sv di `/staff/:id/status` -> `tetap menolak JWT lama setelah staf dinonaktifkan lalu diaktifkan lagi` -> (kosong); hapus kenaikan sv di `PATCH /staff/:id` -> `menolak JWT lama segera setelah peran berubah`, `tetap menolak JWT lama setelah peran diturunkan lalu dinaikkan lagi` -> (kosong).
- Pagar root: lint 7/7, typecheck 7/7, build 6/6, test 7/7; API 321.

## Penutup 3 — Minimal satu OWNER aktif per tenant (2026-11-30)
- `assertOwnerSafety` kini berjalan di dalam `withTenantLimitLock` (baris tenant `FOR UPDATE`, serializable) dan menghitung OWNER aktif per tenant, bukan per store; sebelumnya pemeriksaan di luar transaksi sehingga dua permintaan bersamaan dapat lolos.
- Tes `apps/api/test/owner-safety.test.ts` 6 lulus: tolak turun peran OWNER terakhir (409, sv tetap 1), tolak nonaktifkan OWNER terakhir (409), tolak lepas tautan Google terakhir OWNER terakhir (409), kontrol positif turunkan satu dari dua OWNER (200), balapan turun peran dan balapan nonaktifkan (5 putaran, tepat satu 200, OWNER aktif = 1).
- Bukti tes balapan: dengan `staff/routes.ts` versi sebelumnya kedua tes balapan merah (`2 failed | 4 passed`), sumber dipulihkan.
- Pagar root: lint 7/7, typecheck 7/7, build 6/6, test 7/7; API 327.

## Penutup 4 — NEXT_PUBLIC_BASE_DOMAIN kosong (2026-11-30)
- `scripts/assert-base-domain.mjs` dipanggil dari `next.config.mjs` web, admin-web, landing: `NODE_ENV=production` tanpa nilai -> galat `[app] NEXT_PUBLIC_BASE_DOMAIN wajib diisi untuk build produksi; pemeriksaan Host hanya boleh dilewati di dev.`
- Landing kini memuat `.env` root lewat `process.loadEnvFile` (sama seperti web/admin dengan dotenv) agar build root tetap mendapat nilai dev.
- Middleware web/admin/landing: tanpa base domain di produksi -> 404; di dev dilewati.
- Tes `apps/web/lib/base-domain-build.test.ts` 15 lulus: impor `next.config.mjs` sungguhan tiap app di proses terpisah (produksi kosong gagal dengan galat, produksi terisi lolos, dev kosong lolos) dan middleware produksi 404 / dev diteruskan.
- Pagar root: lint 7/7, typecheck 7/7, build 6/6, test 7/7; Web 56.

## Penutup 5 — Tugas 10 pesan galat dan tombol Google (2026-11-30)
- `apps/web/lib/auth-errors.ts`: kode `ACCOUNT_NOT_REGISTERED`, `EMAIL_NOT_VERIFIED`, `LOGIN_CANCELLED`, `SESSION_EXPIRED`, `LINK_INVALID`, selain itu pesan umum; input tidak dipantulkan.
- Halaman `apps/web/app/auth/error/page.tsx` (`/auth/error?code=...`, `referrer: no-referrer`) dan komponen `apps/web/components/auth/google-button.tsx` (latar #FFFFFF, garis #747775, teks #1F1F1F, Roboto 500 14px, tinggi 40px, sudut 4px, logo G empat warna resmi).
- Tes `apps/web/app/auth/error/page.test.tsx` 9 lulus: lima pesan, tiga kode tak dikenal (termasuk `<script>`) -> pesan umum tanpa pantulan, atribut tombol dan warna logo.
- Pagar root: lint 7/7, typecheck 7/7, build 6/6, test 7/7; Web 65.
- Penyimpangan: API callback/handoff belum mengarahkan ke `/auth/error`; pemetaan alasan API ke kode halaman bagian dari alur browser Tugas 11.

## Penutup 6 — Tugas 11 E2E (belum dikerjakan)
- Tidak dikerjakan: alur browser Google belum ada (callback/registrasi membalas JSON; belum ada halaman formulir usaha, pemilih tenant, penerimaan undangan), sehingga E2E Playwright memerlukan pembangunan UI tersebut lebih dulu; sesi dihentikan karena konteks hampir habis.

## Penutup 7 — Daftar periksa peluncuran
- `docs/launch-checklist.md`: daftar "ditunda sebelum peluncuran umum" dengan alasan, lalu langkah pemilik (Google Cloud, layar persetujuan, domain dan DNS wildcard, variabel lingkungan, teks privasi/syarat, penyedia email, uji login sungguhan di localhost).
- Penyimpangan: butir 7 dikerjakan sebelum butir 6 selesai karena butir 6 tertunda.

## Penutup 8 — Pagar root terakhir
- Hasil gerbang setelah butir 5 (butir 7 hanya dokumen): lint 7/7, typecheck 7/7, build 6/6, test 7/7; API 327, Shared 103, Web 65, Admin 5, UI 5; total 505.
- Catatan proses: skrip gerbang sesi sempat tidak menghentikan commit saat typecheck gagal di butir 4; galat diperbaiki dan commit butir 4 di-amend sebelum dilanjutkan, skrip diperbaiki agar keluar non-nol.

## Alur browser 0 — Konfirmasi dan alasan JSON (2026-11-30)
- `pnpm test` root (Node 22.23.1, Postgres 55432): `@pos/api:test: Tests 327 passed (327)`; Shared 103, Web 65, Admin 5, UI 5; total 505.
- Mengapa callback dan registrasi membalas JSON sementara handoff 302: callback (Tugas 4) dan registrasi (Tugas 5) dibangun sebagai kontrak API yang diuji lewat `app.inject` sebelum ada halaman browser; tujuan redirect (`/daftar/usaha`, `/pilih-tenant`, `/auth/error`) belum ada sehingga 302 ke sana akan berakhir 404, dan JSON (`status: REGISTRATION | TENANTS | UNLINKED`, galat 4xx) membuat hasil tiap cabang bisa diperiksa tanpa UI.
- Handoff sejak awal 302 karena ia langkah terakhir di subdomain tenant: menukar kode sekali pakai, memasang cookie sesi host-only, lalu harus meninggalkan URL bersih (`/app/home`) agar kode tidak tertinggal di riwayat/Referer; balasan JSON di titik itu akan membiarkan kode tetap di bilah alamat.
- Catatan: registrasi sukses sudah 302 ke handoff; hanya galatnya yang JSON. Alur browser butir 2–3 menambahkan 302 lewat negosiasi `Accept` dan mempertahankan JSON untuk klien API/tes.

## Alur browser 1 — Flag SELF_SIGNUP_ENABLED (2026-11-30)
- API `SELF_SIGNUP_ENABLED` (default `false`): `GET /auth/google/start?mode=REGISTER` dan `POST /public/register/google` -> 404 bila mati; env tes API menyalakannya (`vitest.config.ts`), `.env.example` dan `turbo.json` diperbarui.
- Web `/daftar` (server, `force-dynamic`) memanggil `notFound()` bila flag bukan tepat `true`; landing menampilkan tombol `Daftar dengan Google` (`data-testid=signup-button`) hanya bila flag `true`, beranda landing kini dirender per request.
- `apps/landing/scripts/check-content.mjs` memeriksa `.next/server/app/page.js` (beranda tidak lagi diprerender); `LANDING_STRICT=1` tetap gagal pada placeholder (ISI SENDIRI, EMAIL_ANDA, NOMOR_TELEPON).
- Tes: `self-signup-flag.test.ts` 3 (REGISTER 404 tanpa transaksi/cookie, registrasi 404, LOGIN 302 kontrol positif); `app/daftar/page.test.tsx` 5 (undefined/false/TRUE/1 -> 404, true -> tombol).
- Mutasi: cek flag di `google.ts` dimatikan -> merah `menolak mulai OAuth mode REGISTER...`; di `google-register.ts` -> merah `menolak endpoint registrasi...`; tes lain kosong; sumber dikembalikan.
- Pagar root: lint 7/7, typecheck 7/7, build 6/6, test 7/7; API 330, Shared 103, Web 70, Admin 5, UI 5.

## Alur browser 2 — Callback 302 untuk navigasi browser (2026-11-30)
- Negosiasi: `Accept` memuat `text/html` -> redirect 302; selain itu JSON seperti sebelumnya (tes lama tidak diubah). Modul `apps/api/src/lib/browser-auth.ts`.
- Tujuan: REGISTER, atau LOGIN identitas belum tertaut dengan `SELF_SIGNUP_ENABLED` dan tanpa tenant -> `/daftar/usaha` (draf di cookie `registration_draft` HttpOnly, SameSite=Lax, Path=/, host-only, 24 jam); identitas bertenant -> `/pilih-tenant` (cookie `tenant_picker` JWT HS256 `purpose=tenant_picker`, 10 menit); login dari halaman tenant yang tertaut -> handoff langsung; belum tertaut -> `/auth/error?alasan=akun_belum_terdaftar`; galat -> `/auth/error?alasan=<kode>`.
- Kode alasan: `akun_belum_terdaftar`, `email_belum_terverifikasi`, `login_dibatalkan` (`?error=access_denied`), `sesi_kedaluwarsa` (state/cookie/pemilih), `tautan_tidak_valid` (undangan, kode handoff), `terlalu_banyak_percobaan` (batas laju start), lainnya `login_gagal`. URL tidak pernah memuat token, kode, state, atau sub.
- Endpoint baru: `GET /auth/google/tenants` (daftar tenant + peran dari cookie pemilih), `POST /auth/google/select-tenant` (form urlencoded; parser hanya di lingkup plugin ini; cek Origin = `AUTH_CENTRAL_URL`; 302 ke handoff; cookie pemilih dihapus). Handoff dan start memakai halaman galat untuk browser. Registrasi membaca draf dari cookie bila `draftToken` tidak dikirim, galat membawa `details.field(s)`, dan `Accept: application/json` -> `{ redirectUrl }`.
- `/auth/error` kini membaca `?alasan=` dengan enam kode + `login_gagal`; tes halaman 11.
- Tes `google-browser-callback.test.ts` 20 lulus (nama tes di file; termasuk state salah, nonce salah, email_verified false, pembatalan, return_url asing, handoff dua kali, batas laju, Origin asing, tenant asing, cookie pemilih palsu/purpose salah/rahasia lain).
- Mutasi (pemeriksaan -> tes merah -> tes lain): wantsHtml selalu false -> 18 tes browser; purpose -> `cookie berrahasia benar tanpa purpose`; Origin -> `Origin asing`; kelayakan tenant -> `tenant asing`; alasan email -> `email_verified false`; pemilih tanpa tenantSlug -> `langsung handoff...`, `kode handoff dipakai dua kali`; signup hanya bila flag -> `...pendaftaran mandiri mati`, `...dari halaman tenant...`; galat handoff html -> `kode handoff dipakai dua kali`. Kolom ketiga kosong untuk semua; sumber dikembalikan (cmp).
- Pagar root: lint 7/7, typecheck 7/7, build 6/6, test 7/7; API 350, Shared 103, Web 72, Admin 5, UI 5.

## Alur browser 3 — Halaman pusat dan login tenant (2026-11-30)
- App: `apps/web` melayani domain pusat (`AUTH_CENTRAL_URL`; dev `localhost:3000` lewat proxy, produksi `auth.<BASE_DOMAIN>`). Middleware: `/daftar`, `/pilih-tenant`, `/undangan` hanya di host pusat (selain itu 404) dengan `Referrer-Policy: no-referrer`, `Cache-Control: no-store`; `/undangan/*` juga CSP `script-src 'self' 'unsafe-inline'` tanpa host pihak ketiga.
- `/daftar/usaha`: nama usaha, slug (cek `GET /public/register/slug` -> taken/reserved/invalid/available, pola label DNS di klien), PIN + konfirmasi (`ownerPinSchema`), persetujuan Syarat/Privasi versi `2026-11-30` (`lib/legal.ts`, dikirim sebagai `consentVersion`), widget CAPTCHA palsu bila `FAKE_CAPTCHA=true` (token `captcha-test`), galat per kolom dari klien dan `details.field(s)` server; sukses -> `redirectUrl` handoff. Draf dari `GET /public/register/draft` (cookie).
- `/pilih-tenant`: `GET /auth/google/tenants` -> nama + peran (Pemilik/Manajer), tiap tenant form POST ke `select-tenant` -> 302 handoff.
- `/undangan/<token>`: `GET /public/invitations/:token` (tidak mengonsumsi; 404 bila tidak dikenal/kedaluwarsa/dipakai/dicabut/staf nonaktif) -> tenant, staf, email Google yang akan ditautkan, tombol Konfirmasi (start INVITE); galat -> "Tautan tidak valid". Tautan undangan API kini `AUTH_CENTRAL_URL/undangan/<token>`.
- `/auth/error`: enam pesan (butir 2). Login tenant: `app/login/page.tsx` (server) + `components/auth/login-client.tsx`; tombol "Masuk dengan Google" (`start?mode=LOGIN&tenant=<slug>` di domain pusat); CASHIER/KITCHEN terpilih -> pesan PIN tanpa tombol.
- Konteks tenant API melewati endpoint pusat baru (`/public/register/`, `/public/invitations/`, `/auth/google/tenants`, `/auth/google/select-tenant`), diuji di host `auth.localhost`.
- Tes: API `central-pages-api.test.ts` 21; Web `central-pages.test.ts` 10, `undangan/[token]/page.test.tsx` 5, `pilih-tenant/page.test.tsx` 2, `daftar/usaha/page.test.tsx` 3, `login-client.test.tsx` 5, `register-form.test.tsx` 10. `google-invitations.test.ts` disesuaikan ke URL `/undangan/<token>` (bentuk URL kini ditegaskan, asersi lain tetap).
- Pagar root: lint 7/7, typecheck 7/7, build 6/6, test 7/7; API 371, Shared 103, Web 107, Admin 5, UI 5.

## Alur browser 4 — E2E Playwright Google (2026-11-30)
- `pnpm test:e2e:google` (`playwright.google.config.ts`, `e2e/google/google-flow.spec.ts`): penyedia OIDC palsu (`apps/api/test/oidc/serve.ts`, port 3940, kontrol 3941), API dengan `FAKE_CAPTCHA`/`FAKE_EMAIL_SENDER`/`FAKE_OIDC_PROVIDER=true` di database `pos_e2e_test` yang direset (`e2e/google/stack/api.mts`), web dan landing `next start` dengan `SELF_SIGNUP_ENABLED=true` plus instance kedua dengan flag mati, proxy dev 3900. Prasyarat: `pnpm build` dan PostgreSQL dari `.env`. `playwright.config.ts` lama mengabaikan `e2e/google/**`.
- Hasil: 13 lulus, 0 gagal (15,6 s): daftar dengan Google -> tenant terbentuk -> handoff -> subdomain tenant -> PIN bekerja -> login lagi dengan Google; dua tenant -> pemilih tenant; undangan: email cocok berhasil / email tidak cocok / kedaluwarsa / dipakai dua kali; negatif: state salah / nonce salah / email_verified false / login dibatalkan di Google / kode handoff dipakai dua kali / tujuan redirect asing; flag dimatikan: /daftar 404 dan tombol tidak ada di landing.
- Pemeriksaan lewat elemen halaman dan `context.cookies()`: `google_oauth` host-only `localhost`, Path callback, HttpOnly, SameSite=Lax; `registration_draft` dan `tenant_picker` host-only Lax; `tenant_session` host-only `<slug>.localhost`, Lax; tidak ada cookie berdomain `.localhost`; URL akhir `/app/...` tanpa query, tanpa kode/state/sub; halaman undangan `Referrer-Policy: no-referrer`, `Cache-Control` memuat `no-store`, CSP tanpa host luar, tidak ada `<script src>` lintas origin.
- Temuan yang diperbaiki: `/pilih-tenant` dengan `no-referrer` membuat Chrome mengirim `Origin: null` pada POST form sehingga cek Origin menolak pilihan sah; halaman pusat selain `/undangan` kini `Referrer-Policy: same-origin` (tes middleware diperbarui).
- Temuan yang MENUNGGU KEPUTUSAN PEMILIK: tenant hasil pendaftaran mandiri dibuat TRIAL tanpa baris `subscriptions`, sehingga `POST /staff` di tenant itu 500 (`Subscription tenant ... belum tersedia.`). Paket/periode trial untuk pendaftaran mandiri tidak ada di dokumen, jadi tidak ditebak; E2E undangan memakai tenant seed `kopisore` (punya subscription) dengan identitas OWNER E2E ditautkan lewat SQL.
- Penyedia palsu (khusus tes) mendapat opsi `port` dan `setAuthorizeOverrides({ state, error, extraParams })`; tes penyedia 10 tetap lulus.
- Pagar root: lint 7/7, typecheck 7/7, build 6/6, test 7/7; API 371, Shared 103, Web 107, Admin 5, UI 5.

## Alur browser 5 — Pagar root, routing, penjaga produksi (2026-11-30)
- Root (kode final butir 4): lint 7/7, typecheck 7/7, build 6/6, test 7/7; API 371, Shared 103, Web 107, Admin 5, UI 5; total 591 (sebelumnya 505: API +44, Web +42).
- `pnpm test:routing` dengan `pnpm dev` + `pnpm dev:proxy`: 15 PASS, 0 FAIL (tenant redirect 307, tenant tidak dikenal 404, suspended 403, IP literal dan titik akhir 404).
- Catatan dev: start pertama `pnpm dev` sempat membuat API gagal `ERR_MODULE_NOT_FOUND @pos/shared/dist` karena watcher shared membersihkan dist saat API memuat; start ulang setelah dist ada -> normal. Tidak diubah (di luar daftar).
- Penjaga produksi tetap hijau: `auth-guards.test.ts` (`menolak penyedia OIDC atau pengirim email palsu di produksi`, `menolak start aplikasi produksi dengan CAPTCHA palsu atau secret kosong`, `menolak callback sementara di produksi`) dan `oidc/production-import.test.ts` (modul palsu tidak diimpor `src`).
- E2E Google: 13 lulus (butir 4).

## Tugas penutup (2026-12-01)
- Lingkungan: Postgres tes 55432 dibuat ulang di scratchpad sesi (klaster lama tidak berjalan); pnpm 9.9.0 via corepack.

### Butir 1 — Satu fungsi pembuat tenant
- `createTenant(tx, ...)` di `apps/api/src/lib/tenant-provisioning.ts` membuat tenant TRIAL, subscription, toko, pengaturan awal, dan OWNER dalam transaksi pemanggil; dipakai `POST /admin/tenants` dan `POST /public/register/google` (Starter via `SELF_SIGNUP_PLAN_CODE`, `TRIAL_DAYS=14`); `tenant.create`/`subscription.create` ganda di kedua rute dihapus. Keputusan D6 dicatat di `docs/login-google.md`.
- Tes: `tenant hasil pendaftaran punya subscription Starter TRIAL 14 hari dan POST /staff berhasil` (google-register), asersi subscription di `membuat slug, store, OWNER...` (admin), `membatalkan seluruh pembuatan tenant bila langkah subscription gagal` (planId tidak ada -> tenant dan toko tidak ada); `owner-safety.test.ts` kini memakai `createTenant`.
- Mutasi: hapus `subscription.create` -> 4 merah (tiga di atas + `slug maksimal 63 karakter`), sumber dipulihkan.
- Perbaikan tes bertanggal: `assets.test.ts` `akrual bunga pinjaman...` merah juga di HEAD pada 1 Desember karena `from = to` (akrual periode = accrued(to) - accrued(from) = 0); periode tes kini mulai awal bulan lalu, asersi tidak diubah.
- Penyimpangan: `scripts/provision-tenant.ts` (perbaikan tenant lama tanpa toko/OWNER) tetap memakai `provisionTenant` karena tidak membuat tenant; banner dashboard menampilkan tanggal akhir trial, bukan jumlah sisa hari (tidak diubah).
- Pagar root: lint 7/7, typecheck 7/7, build 6/6, test 7/7; API 373, Shared 103, Web 107, Admin 5, UI 5.

### Butir 2 — Tenant tanpa subscription -> 402
- `getEntitlements` dan `assertUsageLimitTx` (`apps/api/src/lib/entitlements.ts`) kini melempar `subscriptionRequired()` -> 402 `{ code: "subscription_required" }` (sebelumnya `internalError` 500); kode ditambahkan ke `API_ERROR_CODES` shared. Kode huruf kecil sesuai permintaan (kode lain huruf besar).
- Audit endpoint yang memeriksa entitlement (semuanya kini 402 untuk tenant tanpa subscription):
- Staf (`assertUsageLimitTx`): `POST /staff`, `PATCH /staff/:id` (reaktivasi), `PATCH /staff/:id/status` (reaktivasi).
- Produk: `GET /products`, `GET /products/:id`, `GET /products/:id/hpp`, `GET /products/:id/capacity`, `POST /products` (+ `assertUsageLimitTx`), `PATCH /products/:id` (reaktivasi, `assertUsageLimitTx`), `PUT /products/:id/recipe`.
- Meja (hook `getEntitlements` + fitur `qr` di `src/routes.ts`): semua rute `tableRoutes`.
- Publik: `GET /public/table-context/:token`, `GET /public/menu`, `POST /public/sessions`, `POST /public/orders`, `POST /public/orders/:orderNo/cancel`, `POST /public/orders/:orderNo/pay`, `POST /public/service-requests`.
- Lain: `GET /entitlements`, `GET /billing/overview`, admin `GET /admin/tenants/:id`, `PATCH /admin/tenants/:id/plan`, `GET /admin/tenants/:id/entitlements`.
- Tidak ada endpoint `/reports/*` yang memeriksa entitlement; "endpoint laporan" diuji dengan laporan HPP `GET /products/:id/hpp`.
- Tes `apps/api/test/subscription-required.test.ts` 2 lulus: `POST /staff membalas 402 subscription_required, bukan 500` (jumlah staf tetap 1), `laporan HPP produk membalas 402 subscription_required, bukan 500`.
- Pagar root: lint 7/7, typecheck 7/7, build 6/6, test 7/7; API 375, Shared 103, Web 107, Admin 5, UI 5.

### Butir 3 — E2E undangan tanpa jalan pintas SQL
- `INSERT INTO staff_google_identities` dihapus dari `e2e/google/google-flow.spec.ts` (satu-satunya penautan lewat SQL di E2E); nama tenant tidak lagi dibaca lewat SQL.
- Undangan kini di tenant hasil `/daftar/usaha` (`SLUG_A`, `SLUG_B`, Starter: OWNER + 1 staf); OWNER login dengan Google dari halaman tenant.
- Tes baru `undangan: tenant baru -> tambah staf -> undangan -> terima dengan Google lain -> staf login dengan Google`: POST /staff 200, undangan 200, terima dengan identitas lain, lalu konteks baru login Google -> `/app/...` dan `GET /auth/me` peran `MANAGER`.
- Tes negatif undangan memakai satu staf cadangan di `SLUG_B` (batas Starter); undangan ulang memakai email yang sama karena email undangan pertama tersimpan sebagai email staf (409 bila berbeda).
- Sisa SQL di E2E: `SELECT status FROM tenants` (baca) dan `UPDATE staff_invitations SET expires_at` (memundurkan waktu untuk tes kedaluwarsa); keduanya bukan penautan.
- `pnpm test:e2e:google`: 13 lulus, 0 gagal (15,6 s).
- Pagar root: lint 7/7, typecheck 7/7, build 6/6, test 7/7; API 375, Shared 103, Web 107, Admin 5, UI 5.

### Butir 4 — Tombol "Tautkan akun Google" di pengaturan akun
- Tombol belum ada sebelumnya (tidak ada mode LINK maupun tab akun); dibuat: tab `Akun saya` di `apps/web/app/app/settings/page.tsx`, komponen `apps/web/components/staff/google-link-card.tsx` (hanya OWNER/MANAGER).
- Penautan memakai sesi login yang sedang berjalan (PIN atau Google) untuk membuat undangan bagi diri sendiri (`POST /staff/<id-sendiri>/google-invitations`, aturan D1 tetap: email Google harus sama), lalu browser diarahkan ke `/undangan/<token>` -> Konfirmasi -> Google -> handoff. Cookie sesi tenant host-only tidak terbaca di domain pusat, jadi token undangan dipakai sebagai jembatan; tidak ada mode OAuth baru.
- Status: `GET /auth/me/google` -> `{ linked, googleEmail, staffEmail }` (no-store); kartu menampilkan "Tertaut" + email Google atau "Belum tertaut" + isian email. Pelepasan tautan tetap lewat `DELETE /staff/:id/google-identity`.
- Tes API `MANAGER menautkan Google ke dirinya sendiri dan GET /auth/me/google menampilkan status` (google-invitations, 13 lulus).
- E2E `akun: OWNER seed login PIN -> tautkan Google lewat tombol -> keluar -> login dengan Google`: PIN seed dari `.env`, status awal "Belum tertaut", setelah konfirmasi "Tertaut" + email, Keluar -> `/login`, konteks baru login Google -> `/app/...`, `/auth/me` OWNER "Pemilik". `pnpm test:e2e:google` 14 lulus (16,7 s).
- Pagar root: lint 7/7, typecheck 7/7, build 6/6, test 7/7; API 376, Shared 103, Web 107, Admin 5, UI 5.

### Butir 5 — Validasi konfigurasi Google saat start
- `assertTemporaryCallbackAllowed` dihapus. Flag baru `GOOGLE_LOGIN_ENABLED` (default `false`, `.env.example`, `turbo.json`); `isGoogleLoginEnabled(env)` = bukan produksi atau flag true; start dan callback Google 404 bila mati di produksi.
- `assertGoogleLoginConfiguration` dipanggil di `getEnv()` (start): produksi + flag true menolak start bila `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REDIRECT_URI`, `AUTH_CENTRAL_URL`, atau `BASE_DOMAIN` kosong (nilai default dev tidak dihitung), lalu memanggil `createCaptchaVerifier` sehingga CAPTCHA palsu, `CAPTCHA_SECRET` kosong, atau verifier sungguhan yang belum ada menolak start. Penyedia OIDC/pengirim email palsu tetap ditolak (`assertNoFakeProviders`); `SELF_SIGNUP_ENABLED` tetap default false.
- Tes `auth-guards.test.ts` (16 lulus), satu kasus satu tes: `start produksi dengan login Google mati tetap jalan...`, `menolak start produksi dengan Google aktif tanpa {GOOGLE_CLIENT_ID|GOOGLE_CLIENT_SECRET|GOOGLE_REDIRECT_URI|AUTH_CENTRAL_URL|BASE_DOMAIN}`, `...dan CAPTCHA palsu`, `...tanpa CAPTCHA_SECRET`, `...selama verifier CAPTCHA sungguhan belum dipasang`, `...penyedia OIDC palsu`, `...pengirim email palsu`, `SELF_SIGNUP_ENABLED default false`, `login Google selalu aktif di dev dan tes tanpa flag`.
- Mutasi: panggilan `assertGoogleLoginConfiguration` dihapus -> 6 merah (lima variabel + verifier), sumber dipulihkan.
- MENUNGGU PEMILIK: verifier Cloudflare Turnstile belum dipasang (`createCaptchaVerifier` produksi selalu melempar), jadi produksi dengan `GOOGLE_LOGIN_ENABLED=true` menolak start sampai Turnstile dipasang dan disetujui.
- Pagar root: lint 7/7, typecheck 7/7, build 6/6, test 7/7; API 388, Shared 103, Web 107, Admin 5, UI 5.

### Butir 6 — Pemeriksaan Origin di app pusat
- Cara kerja: `hasForeignOrigin(request, AUTH_CENTRAL_URL)` di `apps/api/src/lib/browser-auth.ts` membandingkan header `Origin` persis dengan origin `AUTH_CENTRAL_URL`; tidak ada Origin (klien non-browser, navigasi GET biasa) diterima, nilai lain termasuk string `null` ditolak 403 (browser di `/pilih-tenant` diarahkan ke `/auth/error?alasan=login_gagal`). Pemeriksaan berjalan sebelum membaca cookie atau menulis apa pun. CORS (`plugins/security.ts`) tetap terpisah: hanya mengatur header respons, bukan penolakan permintaan.
- Endpoint pusat yang mengubah data dan kini memeriksa Origin: `POST /public/register/google` (`/daftar/usaha`, baru), `POST /auth/google/select-tenant` (`/pilih-tenant`, sudah ada, kini memakai helper), `GET /auth/google/start` semua mode termasuk `INVITE` (tombol Konfirmasi `/undangan` adalah tautan GET ke start; baru). Callback tidak diperiksa karena datang dari redirect Google tanpa Origin.
- Tes `apps/api/test/central-origin.test.ts` 11 lulus: `menolak Origin: null pada {register, select-tenant, start INVITE, start LOGIN, start REGISTER} tanpa efek samping` (403, tanpa Set-Cookie, jumlah `oauth_transactions` tetap), kontrol `Origin pusat lolos pemeriksaan Origin` untuk kelimanya, `browser dengan Origin: null di /pilih-tenant diarahkan ke halaman galat`.
- Mutasi: `hasForeignOrigin` selalu false -> 6 merah, sumber dipulihkan.
- `pnpm test:e2e:google` 14 lulus.
- Pagar root: lint 7/7, typecheck 7/7, build 6/6, test 7/7; API 399, Shared 103, Web 107, Admin 5, UI 5.

### Butir 7 — Kalimat terpotong dan state di memori
- Kalimat lengkap di "Alur browser 5": "start pertama `pnpm dev` sempat membuat API gagal `ERR_MODULE_NOT_FOUND @pos/shared/dist` karena watcher shared membersihkan dist saat API memuat; start ulang setelah dist ada -> normal. Perilaku ini tidak saya ubah."
- Perilaku yang dimaksud: balapan khusus dev antara build watch `@pos/shared` (membersihkan `dist` sebelum menulis ulang) dan API dev yang mengimpor `@pos/shared/dist` pada saat yang sama; hanya terjadi di `pnpm dev` pertama tanpa `dist`, tidak memengaruhi build produksi, dan tidak terkait batas laju atau state. Tetap tidak diubah (di luar daftar).
- State yang hanya di memori (hilang saat restart, tidak dibagi antar instance) didaftar lengkap di `docs/launch-checklist.md` bagian "Syarat peluncuran: state yang hanya di memori proses API": rate-limit global dan per rute (`@fastify/rate-limit` tanpa store), PIN per IP, start OAuth per IP, registrasi per IP/email/slug, newsletter per IP, cache entitlements 30 detik, job billing per instance.
- Hanya dokumen; kode sama dengan `5f713c6` (pagar root terakhir hijau, API 399).

### Butir 8 — Daftar periksa peluncuran
- `docs/launch-checklist.md` ditulis ulang: "Sebelum pengguna pertama" (status butir 1–7 + langkah pemilik, termasuk pemasangan Turnstile yang kini memblokir start produksi dengan Google aktif dan kueri pemeriksaan tenant tanpa subscription), "Ditunda sebelum peluncuran umum" (tautan email, 2FA admin, pemulihan dua admin, PIN step-up, keluar dari semua perangkat), dan bagian state di memori dari butir 7.
- Butir lama "paket trial" dan "callback ditolak di produksi (`assertTemporaryCallbackAllowed`)" dihapus karena selesai di butir 1 dan 5.
- Hanya dokumen; kode sama dengan `5f713c6`.

### Butir 9 — Pagar akhir
- Root: lint 7/7, typecheck 7/7, build 6/6, test 7/7; API 399 (dari 371, +28), Shared 103, Web 107, Admin 5, UI 5; total 619 (dari 591, +28).
- `pnpm test:routing` dengan `pnpm dev` + `pnpm dev:proxy` (DB dev dimigrasi dan di-seed di klaster baru): 15 PASS, 0 FAIL. `pnpm dev` pertama kembali gagal `ERR_MODULE_NOT_FOUND @pos/shared/dist` (balapan butir 7); start ulang normal.
- `pnpm test:e2e:google`: 14 lulus, 0 gagal (17,0 s). Penyimpangan: tidak bisa berjalan bersamaan dengan `pnpm dev` karena `next dev` menimpa `.next` yang dipakai `next start` E2E (galat "Could not find a production build"); server dev dihentikan, `pnpm build` ulang, lalu E2E dijalankan.
- Hash per butir: 1 `32a9db7`, 2 `d8ce14f`, 3 `258665f`, 4 `e2a2224`, 5 `dd39ea4`, 6 `5f713c6`, 7 `77cb298`, 8 `67632b6`.
- Menunggu pemilik: pemasangan Cloudflare Turnstile (memblokir start produksi dengan `GOOGLE_LOGIN_ENABLED=true`); banner dashboard menampilkan tanggal akhir trial, bukan jumlah sisa hari (D6 menyebut sisa hari, tidak diubah).

## Tugas penutup 2 — Turnstile, akrual bunga, predev, state memori, batas trial

### Butir 1 — Verifier Cloudflare Turnstile
- `TurnstileVerifier` di `apps/api/src/lib/captcha.ts` di belakang antarmuka `CaptchaVerifier`: POST form ke `CAPTCHA_SITEVERIFY_URL` (default `https://challenges.cloudflare.com/turnstile/v0/siteverify`) dengan `secret` dari `CAPTCHA_SECRET`, `response`, `remoteip`; timeout `CAPTCHA_TIMEOUT_MS` (5000). Gagal-tertutup: HTTP bukan 2xx, timeout, galat jaringan, JSON rusak, `success` bukan `true`, `hostname` beda dari `CAPTCHA_HOSTNAME` (kosong = host `AUTH_CENTRAL_URL`), atau `action` beda dari `CAPTCHA_ACTION` (default `register`) -> ditolak.
- Sekali pakai: siteverify Cloudflare hanya "eventually consistent" untuk token ganda, jadi hash SHA-256 token yang lolos ditulis ke tabel baru `captcha_redemptions` (migrasi `20261202090000_captcha_redemptions`, PK hash, kedaluwarsa 300 detik sesuai umur token, dibersihkan `cleanupAuthData`); pemakaian kedua ditolak lintas instance.
- Produksi: `CAPTCHA_ACTION` kosong menolak start; `FAKE_CAPTCHA=true` dan `CAPTCHA_SECRET` kosong tetap menolak start (tes lama hijau). Batas panjang `captchaToken` dinaikkan 200 -> 2048 (batas token Turnstile menurut dokumentasi).
- Widget eksplisit (`api.js?render=explicit`, `action: 'register'`) di `/daftar/usaha` bila `TURNSTILE_SITE_KEY` terisi dan `FAKE_CAPTCHA` bukan `true`; widget di-reset setelah respons galat karena token sudah terpakai. CSP `/daftar/usaha` baru: `script-src 'self' 'unsafe-inline' https://challenges.cloudflare.com; frame-src https://challenges.cloudflare.com; connect-src 'self'`. `/undangan` tetap tanpa domain pihak ketiga.
- Env dev (`.env.example`): kunci uji resmi dari https://developers.cloudflare.com/turnstile/troubleshooting/testing/ (sitekey `1x00000000000000000000AA`, secret `1x0000000000000000000000000000000AA`, keduanya selalu lolos). Kunci uji selalu membalas hostname `example.com` tanpa action, jadi dev memakai `CAPTCHA_HOSTNAME=example.com` dan `CAPTCHA_ACTION=` kosong (hanya boleh di luar produksi). E2E tetap `FAKE_CAPTCHA=true`.
- Tes `apps/api/test/turnstile-verifier.test.ts` 8 lulus dengan server siteverify palsu lokal: `token benar diterima dan secret serta IP dikirim ke siteverify`, `token salah (success false) ditolak`, `hostname salah ditolak`, `action salah ditolak`, `timeout ditolak`, `respons rusak ditolak`, `galat jaringan ditolak`, `token yang sama ditolak pada pemakaian kedua`. `auth-guards.test.ts`: tes "menolak ... selama verifier belum dipasang" diganti `start produksi dengan Google aktif dan konfigurasi lengkap memakai verifier Turnstile`, ditambah `menolak start produksi dengan CAPTCHA_ACTION kosong`. Web: `hanya /daftar/usaha yang mengizinkan Cloudflare Turnstile di CSP`, `Turnstile: memuat skrip Cloudflare, merender widget dengan action register, ...`.
- Mutasi: cek hostname, cek action, dan klaim sekali pakai dihapus -> 3 merah, sumber dipulihkan.
- Pagar root: lint 7/7, typecheck 7/7, build 6/6, test 7/7; API 408, Shared 103, Web 109, Admin 5, UI 5.
- Menunggu pemilik: buat widget Turnstile di dasbor Cloudflare untuk domain pusat, isi `TURNSTILE_SITE_KEY`, `CAPTCHA_SECRET`, `FAKE_CAPTCHA=false` di produksi.

### Butir 2 — Akrual bunga periode satu hari
- Jawaban: angkanya SALAH. `apps/api/src/modules/reports/financial.ts` menghitung beban bunga akrual sebagai `akrual(dueDate <= to) - akrual(dueDate <= from)`, sehingga angsuran yang jatuh tempo tepat di `from` dikurangkan lagi: periode satu hari (from = to, misalnya "bulan ini" di tanggal 1) selalu 0, dan angsuran yang jatuh tempo tanggal 1 tidak pernah masuk laporan bulanan mana pun (bulan sebelumnya berakhir sebelum tanggal itu). Kueri lain di laporan memakai periode inklusif `[from, to]`.
- Perbaikan: beban bunga akrual periode = bunga angsuran SCHEDULED pinjaman `accrueInterest` dengan `from <= dueDate <= to`. Bunga terutang neraca (`dueDate <= asOf`) tidak berubah.
- Tes `assets.test.ts` kembali ke tanggal tetap (jam uji 2025-04-01, pinjaman cair 2025-01-01): `akrual bunga pinjaman menambah bunga terutang pada laporan` (periode 2025-03-01..2025-04-01) dan tes baru `periode satu hari (from = to) menghitung angsuran yang jatuh tempo hari itu` (selisih = bunga angsuran 2025-04-01). Dengan kode lama tes baru merah: "expected +0 to be close to 8000".
- Jam uji: `apps/api/test/clock.ts` (`useTestClock` memalsukan hanya `Date`, tetap berjalan; `TEST_NOW` menimpa titik awal). Dipakai di `equity`, `expenses`, `cash-counts`, `audit` (tanggal bisnis dari "hari ini") dengan jam 2025-06-15T05:00Z; kelimanya juga lulus dengan `TEST_NOW=2025-06-30T18:00:00Z` (tanggal 1 dini hari WIB).
- Pencarian tes bergantung tanggal: suite API dijalankan dengan jam palsu di lima tanggal batas. Tidak dapat dipaku tanpa mengubah kode produksi: `assets` (selain akrual), `purchases`, `financial`, `period-close`, `period-close-pending`, `timezone-refund`, `phase5-scenario`; semuanya membandingkan "hari ini" dengan stempel waktu yang dibuat database (`now()`/default Prisma) sehingga jam palsu di proses tes justru membuatnya merah. Dengan jam asli keduanya sama sumber; hari ini (tanggal 1) semua lulus.
- Pagar root: lint 7/7, typecheck 7/7, build 6/6, test 7/7; API 409, Shared 103, Web 109, Admin 5, UI 5.

### Butir 3 — Skrip predev
- `package.json` root: `"predev": "pnpm --filter @pos/shared --filter @pos/db run build"`; pnpm 9.9 menjalankan `predev` otomatis sebelum `turbo run dev`, jadi `dist` kedua paket sudah ada sebelum watcher dan API dev mulai.
- Bukti: `packages/shared/dist` dan `packages/db/dist` dihapus, `pnpm dev` -> log diawali `> pos@0.1.0 predev`, lalu `Server listening at http://127.0.0.1:4000`, 0 baris `ERR_MODULE_NOT_FOUND`. Tanpa predev (dist shared dihapus) balapan tidak muncul pada percobaan itu karena turbo memulihkan `@pos/shared:build` dari cache; balapan hanya terjadi tanpa cache.
- Pagar root: lint 7/7, typecheck 7/7, build 6/6, test 7/7; API 409, Shared 103, Web 109, Admin 5, UI 5.

### Butir 4 — Satu instance
- `docs/launch-checklist.md` bagian "Syarat peluncuran: state yang hanya di memori proses API": ditambah baris "Jalankan satu instance server sampai state itu dipindahkan ke database." setelah delapan butir state; baris "Bukan state" kini juga menyebut `captcha_redemptions` (butir 1).
- Hanya dokumen; kode sama dengan `dab309f` (pagar root terakhir hijau, API 409).

### Butir 5 — Batas trial setara Growth dan sisa hari
- Keputusan pemilik (dijawab di sesi 2026-12-01): batas setara Growth selama 14 hari. Paket langganan tetap Starter (harga dan fitur Starter); kolom baru `subscriptions.trial_plan_id` (migrasi `20261202100000_subscription_trial_plan`) diisi Growth oleh pendaftaran mandiri (`SELF_SIGNUP_TRIAL_PLAN_CODE`). Tenant buatan admin tidak berubah (`trial_plan_id` null).
- `limitPlanFor` di `apps/api/src/lib/entitlements.ts` dipakai `getEntitlements` (limits) dan pemeriksaan batas saat membuat/mengaktifkan: batas `trial_plan_id` berlaku hanya bila status TRIAL dan `trialEndsAt` belum lewat; selain itu batas paket langganan.
- Banner dashboard (`staff-shell.tsx`): "Masa trial · sisa N hari (berakhir <tanggal>). Paket Starter." dengan `trialDaysLeft` (dibulatkan ke atas, minimal 0).
- Tes: `google-register.test.ts` `tenant trial memakai batas staf Growth: menambah dan mengundang staf sampai batas, lalu ditolak` (OWNER + 5 MANAGER dibuat dan masing-masing diundang Google 200; staf ke-7 403 PLAN_LIMIT limit 6; setelah `trialEndsAt` lewat limit 2); `format.test.ts` `sisa hari trial dibulatkan ke atas dan tidak negatif`.
- Mutasi: `limitPlanFor` selalu paket langganan -> merah; trial selalu aktif -> merah (bagian setelah trial); sumber dipulihkan.
- Pagar root: lint 7/7, typecheck 7/7, build 6/6, test 7/7; API 410, Shared 103, Web 110, Admin 5, UI 5.

### Butir 6 — Pagar akhir
- Root: lint 7/7, typecheck 7/7, build 6/6, test 7/7; API 410 (dari 399, +11), Shared 103, Web 110 (dari 107, +3), Admin 5, UI 5; total 633 (dari 619, +14).
- `pnpm test:e2e:google` (build segar, tanpa server dev): 14 lulus, 0 gagal (16,8 s), nama tes sama dengan tugas sebelumnya.
- `pnpm test:routing` dengan `pnpm dev` + `pnpm dev:proxy`: 15 PASS, 0 FAIL; `pnpm dev` pertama kini 0 `ERR_MODULE_NOT_FOUND` (predev). `curl -D -` di server dev: `/daftar/usaha` CSP `script-src 'self' 'unsafe-inline' 'unsafe-eval' https://challenges.cloudflare.com` (status 404 karena `SELF_SIGNUP_ENABLED` mati di `.env` dev), `/undangan/abc` 200 tanpa domain pihak ketiga dan `frame-src 'none'`.
- Hash per butir: 1 `90b1d8c`, 2 `01392c2`, 3 `dab309f`, 4 `f779e52`, 5 `697d502`.
- Menunggu pemilik: kunci Turnstile produksi (widget di dasbor Cloudflare untuk domain pusat, `TURNSTILE_SITE_KEY`, `CAPTCHA_SECRET`, `FAKE_CAPTCHA=false`, `CAPTCHA_ACTION=register`).

## Login multi-tenant pemilik/manajer (2026-12-02)
- Alur: landing "Masuk" -> `/masuk` (langkah Google) -> Google -> `/pilih-tenant` (Usaha -> Peran -> PIN, indikator tahapan) -> dashboard. Staf kasir/dapur tetap subdomain -> pilih nama -> PIN. Keputusan lengkap: D7 di `docs/login-google.md`.
- API: `loadTenantMemberships` (usaha, logo toko, jumlah outlet aktif, peran per staf tertaut); `GET /auth/google/tenants` kini `{email, tenants[{slug,name,logoUrl,outlets,roles[{staffId,role}]}]}`; `POST /auth/google/select-tenant` JSON `{tenant, staffId, pin}` (Origin pusat, batas laju auth, `verifyPinWithLockout` sumber `GOOGLE_PIN`, auth_event tanpa PIN); callback LOGIN selalu ke pemilih (`?usaha=` bila dimulai dari subdomain), klien JSON menerima `PIN_REQUIRED`; `POST /auth/google/switch` + `GET /auth/google/resume`; handoff hanya menerima `purpose = TENANT_LOGIN`. Migrasi `20261202110000_handoff_code_purpose`.
- Web: `PinPad` (diekstrak dari login staf, dipakai ulang), `LoginSteps`, `TenantPicker`, halaman `/masuk` (sesi pemilih aktif -> langsung `/pilih-tenant`), tombol "Ganti usaha" di header dashboard (hanya OWNER/MANAGER bertaut Google), tombol "Masuk" landing ke `/masuk`. Teks hardcode "PIN awal semua akun demo adalah 1234" di login staf dihapus (tidak benar dan membocorkan PIN default).
- Tes API baru/diubah: `google-browser-callback` (PIN salah -> 401 + percobaan tercatat + bisa coba lagi; PIN bukan 4 digit; peran tidak tertaut walau PIN benar -> 403; staf dinonaktifkan setelah pemilih dibuka -> 403; login dari subdomain tetap lewat pemilih; klien JSON `PIN_REQUIRED`), `google-identity` (peran OWNER/MANAGER berbeda per usaha), `google-handoff` (kode TENANT_SWITCH ditolak di handoff), `google-tenant-switch` 7 tes, `auth-log-hygiene` (PIN benar dan salah lewat pemilih tidak masuk log/auth_events). 20 tes lama yang menguji handoff langsung tanpa PIN disesuaikan ke alur baru tanpa melonggarkan asersi.
- Mutasi: verifikasi PIN dilewati -> 2 merah; cek peran tertaut dihapus -> 1 merah; sumber dipulihkan.
- Pagar root: lint 7/7, typecheck 7/7, build 6/6, test 7/7; API 424 (dari 410, +14), Shared 103, Web 121 (dari 110, +11), Admin 5, UI 5; total 658.
- `pnpm test:e2e:google`: 15 lulus (21,5 s), termasuk tes baru `landing -> Masuk -> Google -> pilih usaha -> PIN salah lalu benar -> dashboard -> ganti usaha -> PIN -> usaha lain`.
- Penyimpangan dari permintaan: satu PIN global per pengguna tidak dibuat (arsitektur PIN per staf; butuh keputusan pemilik dan migrasi); "Lupa PIN" berupa petunjuk (reset oleh pemilik/admin yang sudah ada), bukan alur reset mandiri baru.

## Login username/email + password (2026-12-02)
- Halaman `/masuk`: "Lanjutkan dengan Google" (logo resmi, latar putih), pemisah "Atau lanjutkan dengan username/email", "Username atau alamat email", "Password" dengan tombol tampilkan/sembunyikan, "Lupa password?", tombol utama "Masuk" (status memuat dan galat). Halaman baru `/lupa-password`, `/atur-ulang-password/[token]`, `/verifikasi-email/[token]` (token di path: no-referrer, CSP tanpa pihak ketiga). Kartu "Login username/email + password" di Pengaturan > Akun saya. Keputusan: D8 di `docs/login-google.md`.
- API: `POST /auth/password/login`, `/auth/password/forgot`, `/auth/password/reset`, `/auth/email/verify` (domain pusat, cek Origin, batas laju auth); `GET /auth/me/account`, `POST /auth/me/password`, `POST /auth/me/email/verify` (sesi tenant, OWNER/MANAGER). Migrasi `20261202120000_identity_password` (kolom username/password di identitas, indeks unik username dan email-berpassword, tabel `account_tokens`). Pengirim email: antarmuka `EmailSender`, pengirim palsu dev/tes (`FAKE_EMAIL_SENDER`), rute dev `GET /dev/outbox`; tanpa penyedia, fitur email membalas 503 `EMAIL_UNAVAILABLE`.
- Tes: `password-auth.test.ts` 18 (akun baru tertaut + verifikasi, login username/email, email belum terverifikasi ditolak, pesan sama untuk akun tidak dikenal, kunci setelah 5 gagal, Origin/subdomain ditolak, pengguna Google menambah password tanpa identitas baru, ganti password butuh password saat ini, 3 kebijakan password, username dipakai, kasir ditolak, lupa password sekali pakai + mengakhiri sesi, tautan kedaluwarsa, tautan lama batal, 503 tanpa penyedia); `google-invitations` +1 (akun password menerima undangan Google -> identitas sama). Web +18 (halaman masuk, halaman akun, kartu akun, CSP halaman token). E2E baru: `password: atur di Akun saya -> keluar -> masuk dengan username -> usaha -> PIN -> lupa password -> atur ulang -> masuk dengan email`. E2E kini menyalakan rute dev untuk membaca kotak keluar email palsu.
- Mutasi: cek kunci akun dihapus -> 1 merah; cek password saat ini dihapus -> 1 merah; klaim token tanpa cek dipakai/kedaluwarsa -> 3 merah.
- Pagar root: lint 7/7, typecheck 7/7, build 6/6, test 7/7; API 443, Shared 103, Web 139, Admin 5, UI 5; total 695. `pnpm test:e2e:google`: 16 lulus (23,8 s).
- MENUNGGU PEMILIK: penyedia email sungguhan (lupa password dan verifikasi email di produksi membalas 503 sampai dipasang); gambar referensi desain halaman masuk tidak terlampir di permintaan, tata letak mengikuti urutan dan gaya yang dijelaskan.
- Penyimpangan: label memakai bahasa Indonesia agar konsisten dengan aplikasi (padanan label di PRD); satu PIN global tetap tidak dibuat (D7).

## Daftar usaha dengan username/email + password (2026-12-01)

- Alur: `/daftar` (Google ATAU username + email + password + konfirmasi) -> `/daftar/usaha` (nama, slug, PIN, persetujuan, Turnstile; sama dengan Google) -> tenant TRIAL + OWNER -> handoff ke subdomain. Setelahnya masuk di `/masuk` dengan username (email setelah diverifikasi). Keputusan D9 di `docs/login-google.md`.
- API: `POST /public/register/password` di `google-register.ts`; identitas berpassword dibuat di transaksi pembuatan usaha, draf hanya menyimpan hash bcrypt lalu diganti `{identityId}`. Skema `registerAccountSchema` di shared. Landing: tombol "Daftar sekarang".
- Tes: `register-password.test.ts` 4 (alur penuh + login username + klik ganda tanpa duplikat; username/email terpakai termasuk email akun Google; bentrok di antara langkah 1-2 -> 409 tanpa tenant; password lemah, Origin asing, batas laju 6/IP -> 429). Web: `register-account.test.tsx` 4, `daftar/page.test.tsx` diperbarui.
- Mutasi: cek email terpakai dimatikan -> 1 merah; hash tidak dihapus dari draf -> 1 merah.
- Pagar root: lint 7/7, typecheck 7/7, build 6/6, test 7/7; API 447, Shared 103, Web 143, Admin 5, UI 5; total 703. `pnpm test:e2e:google`: 16 lulus.
- Bukti dev (curl): `POST /public/register/password` -> 200 `/daftar/usaha`; `POST /public/register/google` -> 200 handoff `smoke-usaha.localhost:3000`; `POST /auth/password/login` username -> 200 `/pilih-tenant` (data uji dihapus).
- Penyimpangan: 409 per kolom membocorkan apakah email sudah terdaftar (dibatasi laju 5/15 menit per IP); dipilih agar pengguna diarahkan ke masuk/lupa password.
- MENUNGGU PEMILIK: penyedia email sungguhan (verifikasi email); kunci Turnstile produksi.
- Perbaikan (laporan uji manual "tidak pindah ke data usaha"): pindahnya sudah terjadi (log: `register/password` 200 lalu `register/draft` 200), tetapi `/daftar/usaha` masih HTML polos tanpa gaya dan bertuliskan "Akun Google" untuk akun email. Halaman kini memakai kartu dan komponen `Input`/`Button` yang sama dengan `/daftar`, label "Langkah 1/2 dari 2", teks "Akun <email>". Pagar: API 447, Web 143, Shared 103, Admin 5, UI 5; E2E Google 16 lulus. Catatan: `FAKE_EMAIL_SENDER=true` di `.env` lokal membuat `auth-guards.test.ts` merah (guard produksi), jadi tidak dipasang di `.env` dev.
- Label "Alamat usaha (slug)" -> "Alamat URL" (permintaan pemilik). Pagar: API 447, Web 143, Shared 103, Admin 5, UI 5; E2E Google 16 lulus.
- Tambah usaha (D10): tombol "+ Tambah usaha" di `/pilih-tenant` -> `POST /public/register/add-tenant` (sesi pemilih) -> `/daftar/usaha` -> usaha baru tertaut ke akun yang sama. Tes: `register-password.test.ts` +2 (usaha kedua tertaut ke identitas yang sama, pemilih menampilkan 2 usaha, akun tetap 1; tanpa sesi/sesi palsu 401, Origin asing 403), `tenant-picker.test.tsx` +2. Pagar: API 449, Web 145, Shared 103, Admin 5, UI 5; E2E Google 16 lulus. Bukti browser dev: daftar password -> usaha A -> masuk -> Tambah usaha -> usaha B -> pemilih menampilkan A dan B (data uji dihapus). MENUNGGU PEMILIK: aturan trial untuk usaha tambahan (sementara trial 14 hari per usaha).

## Harga per usaha, trial tanpa batas, omset semua usaha (2026-12-01)

- Keputusan D11 di `docs/login-google.md`: paket `USAHA` "Per Usaha" Rp50.000/bulan (migrasi `20261202130000_plan_per_business`, katalog shared, seed-minimal) untuk setiap usaha dari pendaftaran mandiri/Tambah usaha; trial 14 hari dengan paket yang sama: semua fitur, staf/produk tanpa batas, outlet 100. Landing menampilkan kartu "Per Usaha Rp50.000 /bulan per usaha". Beranda pemilik: kartu "Omset semua usaha" (`GET /dashboard/businesses`, hanya OWNER, usaha milik akun yang sama) dengan total hari ini/bulan ini dan baris per usaha.
- Tes: `dashboard-businesses.test.ts` 2 (hanya usaha milik sendiri, bukan usaha tempat ia manajer atau milik orang lain; pesanan batal tidak dihitung; manajer 403; tanpa tautan akun hanya usaha sendiri), `google-register.test.ts` tes batas Growth diganti tes paket Per Usaha (semua fitur, staf/produk null sebelum dan sesudah trial, 8 staf diterima), `businesses-overview.test.tsx` 2. E2E landing `hero.spec.ts` kini menghitung kartu dari katalog.
- Pagar root: lint 7/7, typecheck 7/7, build 6/6, test 7/7; API 451, Web 147, Shared 103, Admin 5, UI 5; total 711. `pnpm test:e2e:google`: 16 lulus.
- Bukti dev: landing memuat `data-plan-code="USAHA"` dan "Rp50.000"; browser: daftar -> usaha A -> masuk -> Tambah usaha -> usaha B -> beranda B menampilkan "Omset semua usaha" dengan 2 usaha; DB: kedua tenant `USAHA` 50000.00 TRIAL (data uji dihapus).
- Penyimpangan: `apps/landing` `pnpm test:e2e` tidak dapat berjalan (webServer `next start` dengan `output: standalone` timeout 60 s), sudah ada sebelum tugas ini, tidak diperbaiki.
- MENUNGGU PEMILIK: penafsiran "paket Rp50.000 sesudah trial juga semua fitur tanpa batas" perlu dikonfirmasi; nasib paket Starter/Growth/Pro di landing (masih tampil bersama Per Usaha).

## Perbaikan: batas laju global membalas 500 (2026-12-01)

- Gejala: melebihi batas laju global/per rute (`@fastify/rate-limit`) membalas 500 INTERNAL_ERROR dan log "Unhandled request error" berisi RATE_LIMITED; ditemukan saat membuat contoh penjualan kopibudi lewat API.
- Akar: `errorResponseBuilder` di `apps/api/src/plugins/security.ts` mengembalikan objek biasa; plugin melemparnya dan error handler tidak mengenalinya (tanpa statusCode). Kini mengembalikan `rateLimited(...)` (AppError 429, kode RATE_LIMITED, header Retry-After tetap dari plugin).
- Tes: `global-rate-limit.test.ts` 1 (RATE_LIMIT_MAX=2: dua 200, ketiga 429 RATE_LIMITED + Retry-After, IP lain tetap 200); merah 500 sebelum perbaikan, hijau sesudahnya.
- Pagar root: lint 7/7, typecheck 7/7, build 6/6, test 7/7; API 452, Web 147, Shared 103, Admin 5, UI 5; total 712. `pnpm test:e2e:google`: 16 lulus.

## Perbaikan: nomor pesanan bentrok antar-usaha (2026-12-01)

- Gejala: usaha baru kedua (kopibudi-bandung) gagal membuat pesanan pertama: `POST /orders` 409 CONFLICT (P2002 orders.order_no). Penghitung nomor per outlet+kanal mulai dari 1 untuk setiap usaha baru, tetapi `orders.order_no` unik global, jadi POS-1 usaha kedua selalu bentrok dan penghitungnya ikut di-rollback: kasir usaha itu macet permanen.
- Perbaikan: migrasi `20261202140000_order_no_per_store` (drop `orders_order_no_key`, unique `(store_id, order_no)`), skema `@@unique([storeId, orderNo])`; pencarian berdasarkan nomor kini berlingkup outlet: `getOrderByNo` (semua rute /orders/:orderNo) dan 3 rute publik (lacak/bayar/batal pesanan pelanggan).
- Tes: `order-number-per-store.test.ts` 1 (dua usaha baru sama-sama POS-1, pesanan berikutnya juga berhasil, GET /orders/POS-1 membuka pesanan usaha masing-masing); merah 409 sebelum perbaikan, hijau sesudahnya.
- Pagar root: lint 7/7, typecheck 7/7, build 6/6, test 7/7; API 453, Web 147, Shared 103, Admin 5, UI 5; total 713. `pnpm test:e2e:google`: 16 lulus.
- Data dev: usaha `kopibudi-bandung` (akun budi, paket Per Usaha) dengan menu/bahan/modifier/meja sama seperti kopibudi, staf Sinta Kasir 6173 dan Dedi Dapur 7284, PIN pemilik 3816; 172 pesanan 14 hari (165 selesai Rp8.756.600, 7 batal), berbeda dari kopibudi. `GET /dashboard/businesses` untuk budi: 2 usaha, hari ini Rp1.410.900.

## Tagihan langganan per usaha di Tagihan & Langganan (2026-12-01)

- Aturan pemilik: total tagihan = jumlah per usaha; usaha yang masih trial (status TRIAL dan `trialEndsAt` belum lewat) Rp0, selain itu harga paket usaha itu (Per Usaha = Rp50.000). `GET /billing/overview` kini berisi `subscriptionBill { total, businesses[] }` untuk semua usaha milik pemilik (akun yang sama, OWNER aktif); kartu "Tagihan langganan per bulan" di `/app/billing` menampilkan baris per usaha (paket, trial hingga, nominal) dan total. Halaman tagihan tetap khusus pemilik (`view_billing`). Logika "usaha milik pemilik" disatukan di `loadOwnedTenantIds` (dipakai beranda dan tagihan).
- Penafsiran: nominal memakai harga paket tiap usaha (Rp50.000 untuk Per Usaha); usaha lama di paket Starter/Growth/Pro memakai harga paketnya, sesuai tagihan yang benar-benar diterbitkan.
- Tes: `billing-subscription-bill.test.ts` 2 (trial Rp0, aktif dan trial habis Rp50.000, usaha tempat ia manajer tidak dihitung, total Rp100.000; manajer 403).
- Pagar root: lint 7/7, typecheck 7/7, build 6/6, test 7/7; API 455, Web 147, Shared 103, Admin 5, UI 5; total 715. `pnpm test:e2e:google`: 16 lulus. Bukti browser dev: budi di kopibudi-bandung (PIN 3816) -> Tagihan: 2 usaha trial, total Rp0.
- Nama staf pemilik usaha baru (pendaftaran Google dan Tambah usaha) kini nama akun (`google_identities.name`: nama Google atau username), bukan email; maks 60 karakter; pendaftaran password tetap username. Tes: `google-register.test.ts` (nama pemilik = nama akun), `register-password.test.ts` (kedua usaha: nama pemilik = username). Data dev: pemilik kopibudi-bandung diganti dari email ke "budi". Pagar: API 455, Web 147, Shared 103, Admin 5, UI 5; E2E Google 16 lulus.

## Landing hanya menjual paket Per Usaha (2026-12-02)

- Starter/Growth/Pro disembunyikan dari landing (`pricingContent.publicPlanCodes = ['USAHA']`); paket itu tetap ada untuk tenant buatan admin. Judul "Satu harga untuk setiap usaha.", lencana "Trial 14 hari gratis", tombol kartu ke `/daftar` (bila pendaftaran mandiri mati: "Minta demo"), tabel perbandingan hanya tampil bila lebih dari satu paket.
- E2E landing `hero.spec.ts` diselaraskan: judul/lencana dari konten, tidak ada kartu Starter/Growth/Pro, fitur Per Usaha tampil di kartu; tautan Masuk navbar `/masuk` (spesifikasi lama masih `/login` sejak alur login baru). Dijalankan terhadap server dev (config sementara, baseURL localhost:3300; config bawaan masih gagal karena `next start` + standalone): 13 lulus, 1 dilewati (khusus build flag newsletter mati).
- Pagar root: lint 7/7, typecheck 7/7, build 6/6, test 7/7; API 455, Web 147, Shared 103, Admin 5, UI 5; total 715. `pnpm test:e2e:google`: 16 lulus.
- Tombol "Daftar" di navbar landing (desktop dan menu mobile) ke `/daftar`, hanya bila pendaftaran mandiri aktif; Daftar jadi tombol utama, "Minta demo" sekunder. E2E `google-flow.spec.ts` (flag nyala: href `/daftar`; flag mati: tidak ada) 16 lulus; E2E landing terhadap server dev 13 lulus, 1 dilewati. Bukti tangkapan layar 1280/1024/360 px. Pagar: API 455, Web 147, Shared 103, Admin 5, UI 5.

## Paket BASIC/EXPERT dan langkah 3 pilih paket (2026-12-04): BERHENTI, menunggu keputusan pemilik

Spesifikasi belum dikerjakan; tidak ada perubahan kode. Sesuai AGENTS.md (keputusan produk tidak terdokumentasi, dampak ke tenant lama).
- Kondisi repo berbeda dari asumsi spesifikasi: `docs/plans.md` belum ada; kode BASIC/EXPERT tidak ada di mana pun (paket kini USAHA, STARTER, GROWTH, PRO); "biaya operasional ada di BASIC (sudah)" belum ada; baseline tes root 715, bukan 619.
- K1 Hubungan EXPERT dengan USAHA: EXPERT = USAHA diganti nama (memigrasi kopibudi dan tenant USAHA lain), atau paket baru di samping USAHA (tenant lama tetap USAHA)?
- K2 Gerbang fitur baru: Inventori, modifier, dan Neraca kini tidak dikunci kode fitur mana pun (kode fitur hanya hpp, qr, kds, web, crm, exp). Menguncinya butuh kode fitur baru; Starter/Growth/Pro yang kini memakai inventori dan modifier akan kehilangan akses kecuali kode baru ikut ditambahkan ke paket itu. Itu mengubah tenant lama: perlu persetujuan.
- K3 HPP tanpa Inventori: HPP sekarang = resep dari bahan (fitur `hpp` mengunci resep, bahan ada di Inventori). BASIC "HPP tanpa Inventori" berarti HPP manual per produk (belum ada) atau bahan tetap boleh tanpa halaman stok? Perlu keputusan.
- K4 Isi BASIC lainnya: KDS, CRM, Pembelian/supplier, Pinjaman, Aset tetap, Modal, Arus Kas, Laba Rugi, Tutup periode, Hitung kas: masuk BASIC atau tidak? Spesifikasi hanya menyebut yang tidak ada (Inventori, Meja dan QR, Website, Neraca, modifier).
- K5 Langkah 1 "Masuk dengan Google": kini langkah 1 bisa Google atau username/email+password (keputusan sebelumnya). Wizard 3 langkah tetap menerima jalur password (Langkah 1 menampilkan email akun), atau jalur password dihapus?
- K6 Batas staf BASIC OWNER+3 dicatat sebagai usulan (belum final) sesuai spesifikasi; tidak ditegakkan sampai final?
- K7 Landing: kartu harga kini hanya Per Usaha; diganti dua kartu BASIC/EXPERT? (di luar daftar, belum disentuh).
- Jawaban butir 5 (ganti paket): halaman Tagihan belum punya ganti paket oleh OWNER. Yang ada hanya ganti paket oleh admin (`apps/api/src/modules/admin/tenants/routes.ts`), dengan `assertPlanDowngradeAllowed` yang menolak turun paket bila pemakaian melebihi batas.

## Paket Basic dan Expert, Langkah 3 pilih paket (2026-12-04)

Menjawab K1-K7 (catatan 07b423c); keputusan lengkap dan daftar endpoint terbatas di `docs/plans.md`.
- Butir 1 `cfaaca4`: tes snapshot paket lama (`plan-snapshot.test.ts`) direkam SEBELUM perubahan (4 lulus: harga, batas, fitur lama, dan akses 16 endpoint modul; hanya `/tables` Starter ditolak) lalu lulus identik SESUDAH; kode fitur baru `inv, mod, bal, cash, close, buy, asset, loan, equity, audit, multi` (migrasi `20261204100000`) diberikan ke semua paket lama; seed membaca `FEATURE_CATALOG`/`PLAN_CATALOG`.
- Butir 2 `cfeb1a9`: paket `BASIC` (migrasi `20261204110000`, Rp50.000, 1 outlet, fitur `kds`), `displayName` Expert untuk `USAHA`, `PLAN_PRICE_BASIC`/`PLAN_PRICE_USAHA` terpisah, konstanta K6; `plan-catalog.test.ts` (5) membuktikan database = konfigurasi.
- Butir 3 `63f65d0`: `products.cost_price` + `BELANJA_BAHAN` (migrasi `20261204120000`); HPP snapshot saat konfirmasi; paket tanpa Inventori tidak memesan stok/resep; Laba Rugi tanpa BELANJA_BAHAN, Arus Kas dengan baris belanja bahan; tanpa `bal`: `balance: null`, saldo kas awal/akhir null. `basic-plan-finance.test.ts` 4.
- Butir 4 `b13ad56`: `lib/feature-routes.ts` + hook onRoute (sesudah autentikasi); galat fitur kini 402 `fitur_tidak_tersedia` (sebelumnya 403 FEATURE_NOT_IN_PLAN; tes lama diselaraskan); produk Basic tanpa resep/bahan/modifier, HPP = cost_price; pesanan dengan modifier 402. `basic-plan-gates.test.ts` 7 (termasuk Beranda Basic).
- Butir 5 `c2c7988`: menu/halaman/tombol disembunyikan per fitur untuk semua peran, halaman terkunci menunggu entitlements (tanpa panggilan endpoint); Keuangan Basic tanpa Neraca, sub-modul lanjutan, dan saldo kas; Produk HPP manual; Kasir tanpa pemilih modifier; Beranda: produk belum punya HPP dan kartu onboarding per paket. Ekspor lengkap butuh kode baru `backup` (migrasi `20261204130000`, semua paket kecuali Basic). `basic-plan-ui.test.tsx` 5.
- Butir 6 `cf40640`: wizard "Langkah N dari 3" (`aria-current="step"`), Langkah 3 radio Basic/Expert tanpa bawaan; server mewajibkan `plan` (BASIC|USAHA), salah/hilang 400 tanpa efek samping; `createTenant` menulis audit "Usaha dibuat dengan paket X" (`metadata.planCode`) untuk semua jalur; admin bawaan Expert; `POST /billing/plan` + tombol di Tagihan; galat batas kini 402 `batas_paket_tercapai`. Tes: `register-plan.test.ts` 5, `plan-change.test.ts` 2, admin BASIC di `tenant-provisioning.test.ts`, wizard di `register-form.test.tsx` (+4), `register-form-price.test.tsx` 1, `plan-switch.test.tsx` 2.
- Butir 7 (commit ini): landing dua kartu Basic/Expert dari `signupPlanCards()` (fungsi yang sama dengan wizard; `plans.test.ts` 2 membuktikan ubah harga -> teks kartu berubah); `docs/plans.md` baru, alur di `docs/login-google.md` (D12) dan `docs/launch-checklist.md`.
- Jawaban butir 5 (ganti paket): sebelumnya Tagihan tidak punya ganti paket (hanya admin, dengan penolakan turun paket bila melebihi batas). Kini dibuat minimal: OWNER Basic <-> Expert, segera, tanpa prorata, tanpa hapus data, audit; Starter/Growth/Pro tetap lewat admin.
- Pagar root: lint 7/7, typecheck 7/7, build 6/6, test 7/7; API 484, Web 159, Shared 105, Admin 5, UI 5; total 758 (baseline 715, +43).
- `pnpm test:e2e:google`: 17 lulus, termasuk baru `daftar dengan password -> wizard -> Basic -> kasir tanpa respons 402 dan tanpa endpoint stok`; alur Google memakai wizard yang sama (`fillRegistration`: indikator 1-2-3, Buat usaha nonaktif tanpa pilihan, PIN tidak di URL).
- `pnpm test:routing`: 15 PASS, 0 FAIL. E2E landing terhadap server dev (config sementara; config bawaan masih rusak sejak sebelumnya): 13 lulus, 1 dilewati.
- Data dev: tidak ada tenant dipindah; kopibudi dan kopibudi-bandung tetap USAHA dengan `inv, mod, bal, qr, buy, multi` (kueri psql), jadi Inventori, modifier, Neraca, Meja dan QR tetap ada.
- Penyimpangan: Neraca tidak punya endpoint sendiri; gerbang 402 berlaku untuk `?asOf=` dan Basic menerima `balance: null`. Laporan belum punya ekspor CSV penjualan (K4 menyebutnya; tidak dibuat karena di luar daftar). `BELANJA_BAHAN` ikut laba ditahan Neraca (bila tenant naik ke Expert) agar Neraca tetap seimbang. HPP cadangan cost_price di Expert hanya lewat API (belum ada kolom di form produk Expert). Kartu Basic memakai `maxOutlets` 1 (tidak disebut di keputusan).
- Menunggu pemilik: batas staf/produk/bahan Basic (K6, kini tanpa batas); `maxOutlets` Basic 1; status PPN "ISI SENDIRI"; ekspor CSV di Laporan untuk Basic; penyedia email sungguhan dan kunci Turnstile produksi (tetap).

## Login email + password + kode 6 digit, Google dihapus (2026-12-07)

- Baseline (sebelum butir 1, `turbo run test --force`): API 484, Web 159, Shared 105, Admin 5, UI 5; total 758 lulus.
- Lingkungan: `pnpm` tidak ada di PATH (dipakai lewat `corepack pnpm` 9.9.0); klaster PostgreSQL dev port 55432 tidak ada di mesin ini, jadi klaster lokal baru (kosong, role `pos`/`pos_app` dari `.env`) dibuat di luar repo untuk tes.
- Butir 1 (inventaris, tanpa kode): daftar lengkap kode, halaman, tes, E2E, env, paket, tabel, dan dokumen Google serta jalur password yang ada di `docs/login-email.md` bagian "Inventaris". Ringkas: 6 file API Google + 3 modul bernama Google yang dipakai jalur password (handoff, pemilih usaha, registrasi); 9 file tes Google + `test/oidc`; E2E `e2e/google` 17 tes; paket `openid-client` hanya Google, `jose` tetap (JWT sesi dan admin); tabel Google murni `oauth_transactions`, `staff_invitations`, kolom `google_sub`/`state_hash`; `google_identities` dan `staff_google_identities` juga menyimpan akun password sehingga diganti nama, tidak dihapus. Tidak ada data produksi (belum diluncurkan); DB dev di mesin ini kosong.
- Butir 2 (hapus Google): dihapus `lib/google-id-token.ts`, `lib/oauth-cookie.ts`, `lib/oauth-transactions.ts`, `auth/google.ts`, `auth/google-callback.ts`, `auth/google-invitations.ts` (undangan Google, `/auth/me/google`, lepas tautan), 9 tes `google-*`, `test/oidc`, `vitest.oidc.config.ts`, `auth-log-hygiene.test.ts` (seluruhnya alur Google; ditulis ulang untuk kode di butir 7), web `google-button`, `google-link-card`, `/undangan`, E2E `google-flow.spec.ts`, `docs/login-google.md`, `docs/testing-oidc.md`, env `GOOGLE_*`/`FAKE_OIDC_PROVIDER`/`GOOGLE_LOGIN_ENABLED`, paket `openid-client` (beserta `oauth4webapi` transitif). `jose` tetap. Diganti nama tanpa ubah perilaku: `handoff.ts` (`/auth/handoff`), `tenant-picker.ts` (`/auth/tenants`, `/auth/select-tenant`, `/auth/switch`, `/auth/resume`), `register.ts` (`/public/register`), event `HANDOFF`/`TENANT_SELECT`/`TENANT_SWITCH`; E2E stack ke `e2e/auth`, skrip `test:e2e:auth`.
- Migrasi baru `20261207100000_remove_google`: drop `oauth_transactions`, `staff_invitations`, kolom `google_sub` (identitas dan draf) dan `state_hash`; `google_identities` -> `account_identities`, `staff_google_identities` -> `staff_identities` (indeks/constraint ikut diganti nama, RLS tetap). Identitas Google tanpa password tetap ada dan masuk lagi lewat "Lupa password" (kode email, butir 6). Tidak ada data produksi.
- Pagar root: lint 7/7, typecheck 7/7, build 6/6, test 7/7; API 294, Web 151, Shared 105, Admin 5, UI 5; total 560 (baseline 758: 190 tes API Google dan 8 tes web Google/undangan dihapus).
- `pnpm audit` root: 72 kerentanan (9 low, 35 moderate, 22 high, 6 critical); critical: jspdf, vitest, tinypool, cross-spawn; high: jspdf, xlsx, playwright, glob, postcss, deepmerge-ts, vite, zod, effect, ws, dompurify, cross-spawn. Semuanya paket lama (butir ini hanya menghapus paket); keputusan advisory tetap menunggu pemilik (daftar periksa peluncuran).
- Butir 3 (layanan kode + pengirim email): migrasi `20261207110000_verification_codes` (satu baris per pengiriman: email lowercase, tujuan REGISTER/LOGIN/RESET/VERIFY_EMAIL, `code_hmac`, `challenge_hash` unik, ip, attempts, expires_at, used_at). `lib/verification-codes.ts`: kode `crypto.randomInt` 6 digit, HMAC-SHA256 dengan `VERIFICATION_CODE_KEY` (dev/tes: turunan JWT_SECRET), TTL 10 menit, maksimal 5 percobaan, sekali pakai (klaim atomik), kode baru membatalkan kode lama email+tujuan, challenge baru per pengiriman (cookie HttpOnly `auth_challenge`), jeda 60 detik, 5/jam/email, 20/jam/IP, semua dihitung dari tabel; perbandingan `timingSafeEqual`. `lib/email.ts`: antarmuka `EmailSender`, `SmtpEmailSender` (nodemailer), kotak keluar palsu hanya di luar produksi (flag atau SMTP_HOST kosong); produksi wajib `SMTP_HOST`, `SMTP_FROM`, `SMTP_USER`+`SMTP_PASS` berdua, `VERIFICATION_CODE_KEY` >= 32 (divalidasi saat start). Isi email: kode, "berlaku 10 menit", "Jangan bagikan kode ini", tanpa tautan. `auth-cleanup` menghapus baris kode > 24 jam.
- Paket: `nodemailer` 10.6.1 (rilis 2026-11-20T09:28:43Z, 17 hari; 10.6.4 terbaru 2026-12-06 terlalu baru), `@types/nodemailer` 8.0.2 (rilis 2026-09-15T20:36:24Z), dari `npm view <paket> time --json`, versi persis.
- Tes: `verification-codes.test.ts` 1 (kode 6 digit tanpa tautan, hanya HMAC disimpan, sekali pakai); `auth-guards.test.ts` +5 (produksi tanpa SMTP_HOST/SMTP_FROM, USER tanpa PASS, kunci HMAC pendek ditolak; produksi memakai SMTP). Dihapus: tes 503 "penyedia email belum dipasang" (dev kini selalu punya kotak keluar palsu). Matriks endpoint kode di butir 7.
- Pagar root: lint 7/7, typecheck 7/7, build 6/6, test 7/7; API 299, Web 151, Shared 105, Admin 5, UI 5; total 565.
- Butir 4 (akun dan password): `@node-rs/argon2` 2.2.2 (rilis 2026-10-06T10:12:35Z, 62 hari; prebuilt terpasang tanpa kompilasi, jadi tidak perlu cadangan scrypt), argon2id m=19456 KiB, t=2, p=1 (minimum OWASP); hash bcrypt lama tetap diterima saat login lalu diganti argon2id. Aturan password 10-128 karakter tanpa komposisi (skema bersama) + tolak password umum di server: 9.126 entri (>= 10 karakter, huruf kecil) dari SecLists `Passwords/Common-Credentials/100k-most-used-passwords-NCSC.txt`, lisensi MIT (Copyright (c) 2018 Daniel Miessler), diunduh 2026-12-07, disimpan sebagai modul `lib/common-passwords.data.ts` karena tsup membundel API. Migrasi `20261207120000_account_email_unique`: email identitas dinormalisasi (lower+trim), unik untuk semua identitas, CHECK huruf kecil.
- Identitas email global (`account_identities`) tertaut ke staf per tenant (`staff_identities`). Endpoint akun dipindah ke `modules/auth/account.ts`: `GET /auth/me/account`, `POST /auth/me/email/code` + `POST /auth/me/email/confirm` (OWNER/MANAGER lama menambah email terverifikasi lewat kode VERIFY_EMAIL; identitas dengan email sama ditautkan, bukan digandakan; belum diwajibkan), `POST /auth/me/password` (wajib email terverifikasi atau username lama; ganti password wajib password saat ini; menaikkan `session_version` semua staf tertaut). Dihapus: verifikasi email lewat tautan (`/auth/email/verify`, `/auth/me/email/verify`, halaman `/verifikasi-email/[token]`), pembuatan akun username+email belum terverifikasi dari Pengaturan. Jalur login username lama (`/auth/password/login`) tetap.
- Tes: `password-auth.test.ts` ditulis ulang 17 (email lewat kode: kode salah tidak membuat identitas, kode tidak tersimpan; argon2id + session_version naik + JWT lama 401; bcrypt lama login lalu argon2id; password pendek/>128/umum ditolak; password tanpa angka diterima; kasir 403; login username/email, pesan sama, kunci 5x, Origin); `register-password.test.ts` diselaraskan (argon2id); web `account-password-card.test.tsx` 2 (kode sebelum password; ganti password minta password lama).
- Pagar root: lint 7/7, typecheck 7/7, build 6/6, test 7/7; API 300, Web 150, Shared 105, Admin 5, UI 5; total 565.
- Butir 5 (registrasi 4 langkah): `POST /public/register/start` (email + password: tolak pendek/umum per kolom; argon2id; draf 24 jam hanya hash; kode REGISTER; email terdaftar -> respons, status, dan nama cookie sama, isi email "sudah terdaftar" tanpa kode), `POST /public/register/verify` (kode + cookie challenge + email draf -> `verifiedAt` di draf), `POST /auth/code/resend` (challenge harus cocok email+tujuan; RESET tanpa akun tidak mengirim apa pun; REGISTER terdaftar mendapat pemberitahuan lagi), `GET /public/register/draft` dan `POST /public/register` hanya untuk draf terverifikasi atau Tambah usaha. Akun dibuat hanya di `POST /public/register` dalam transaksi `createTenant` (emailVerified true). Dihapus `POST /public/register/password` (username). Web: `/daftar` Langkah 1 (email, password, konfirmasi) dan 2 (komponen `CodeStep`: kode 6 digit, kirim ulang aktif setelah 60 detik), `/daftar/usaha` Langkah 3 (kartu paket dari `signupPlanCards()`, tanpa bawaan, "✓ Dipilih", Lanjut nonaktif sebelum memilih) lalu 4 (nama, Alamat URL, PIN, persetujuan, CAPTCHA, Buat usaha), indikator "Langkah N dari 4" dengan `aria-current`.
- Form admin: kolom opsional "Email pemilik" (`ownerEmail` di `createTenantSchema`): identitas email (belum berpassword) ditautkan ke OWNER lewat `lib/account-links.ts` dan email pemberitahuan berisi tautan `/lupa-password` tanpa kode; pilihan paket admin tetap.
- Tes: `register-email.test.ts` (pengganti `register-password.test.ts`) 11: alur penuh (akun 0 sebelum langkah akhir, argon2id, OWNER tertaut, hash dihapus dari draf), email terdaftar (respons/cookie sama, pemberitahuan tanpa kode, kode ditolak), password pendek/umum (tanpa draf, tanpa email), draf belum diverifikasi (draft 404, buat usaha 400), draf kedaluwarsa, email direbut (409 tanpa tenant, rollback), kode salah tidak menandai draf, origin/batas laju, tambah usaha 2; `register-plan.test.ts` memakai alur kode; `central-pages-api` +1 (draf belum diverifikasi 404); `tenant-provisioning` +1 (email pemilik admin). Web: `register-account.test.tsx` 5, `register-form.test.tsx` diurutkan ulang (Langkah 3 lalu 4), `register-form-price.test.tsx`.
- Pagar root: lint 7/7, typecheck 7/7, build 6/6, test 7/7; API 307, Web 151, Shared 105, Admin 5, UI 5; total 573.
- Butir 6 (login, atur password, pemilih usaha, MANAGER): `POST /auth/login` (email + password; salah atau email tak dikenal -> 401 "Email atau password salah." identik, hash palsu argon2 untuk akun tak dikenal, tanpa email dan tanpa cookie; kunci progresif di DB; benar -> kode LOGIN + cookie challenge), `POST /auth/login/verify` (kode -> cookie pemilih usaha, challenge dihapus), `POST /auth/password/forgot` (respons dan cookie sama untuk email terdaftar atau tidak; kode RESET hanya ke akun yang ada; baris kode tetap dibuat agar jeda/batas sama), `POST /auth/password/reset` (email + kode + password baru; tolak umum; emailVerified true; buka kunci; `session_version` semua staf tertaut naik). Pemilih usaha, PIN, dan serah-terima (`/auth/tenants`, `/auth/select-tenant`, `/auth/handoff`) tetap. Jalur lama: `POST /auth/password/login` kini hanya username (identifier ber-"@" ditolak dengan pesan umum). Migrasi `20261207130000_drop_account_tokens` (token tautan lama). `POST /staff` menerima `email` opsional hanya untuk MANAGER dan hanya oleh OWNER (MANAGER 403, KASIR 400): identitas email ditautkan dan email pemberitahuan (tautan `/lupa-password`, tanpa kode) dikirim.
- Web: `/masuk` (email + password -> `CodeStep` -> `/pilih-tenant`; isian tanpa "@" memakai jalur username lama), `/lupa-password` jadi "Atur password" (email -> kode + password baru + konfirmasi), halaman `/atur-ulang-password/[token]` dihapus, form Tambah staf menampilkan "Email login manajer" hanya untuk OWNER + peran MANAGER.
- Tes: `login-email.test.ts` 10 (alur penuh sampai handoff; password salah tanpa email/cookie; email tak dikenal identik + median waktu > 50% password salah; dua usaha di pemilih; lupa password respons sama; atur password: umum ditolak, password lama 401, session_version naik, JWT lama 401; kunci 5x tanpa email; subdomain/Origin; MANAGER oleh OWNER sampai pemilih usaha; MANAGER/KASIR ditolak); `password-auth.test.ts` 14 (akun + jalur username; email lewat jalur username ditolak). Web: `account-login.test.tsx` (email -> kode -> pemilih; username lama tanpa kode; gagal), `account-pages.test.tsx` 3 (atur password lewat kode).
- Pagar root: lint 7/7, typecheck 7/7, build 6/6, test 7/7; API 314, Web 151, Shared 105, Admin 5, UI 5; total 580.
- Butir 7 (tes): `verification-code-matrix.test.ts` 12, `auth-log-hygiene.test.ts` 1 (ditulis ulang untuk kode), `register-email.test.ts` +1 balapan slug (3x berturut lulus). Pemeriksaan baru di `verifyCode`: kode ditolak bila ada kode lebih baru untuk email+tujuan yang sama (agar "kode baru membatalkan yang lama" tidak bergantung pada `used_at`). Asersi duplikat kode salah dihapus dari tes lain agar setiap mutasi hanya memerahkan satu tes.
- Matriks (kasus | nama tes | tingkat), semua endpoint: kode salah | kode salah ditolak | endpoint; kedaluwarsa | kode kedaluwarsa (lebih dari 10 menit) ditolak | endpoint; percobaan ke-6 | percobaan ke-6 ditolak walau kodenya benar | endpoint; dipakai dua kali | kode yang sudah dipakai ditolak saat dipakai kedua kali | endpoint; kode lama setelah baru | kode lama ditolak setelah kode baru diterbitkan | endpoint; tujuan berbeda | kode REGISTER ditolak di LOGIN (tujuan berbeda) | endpoint; cookie berbeda | cookie challenge berbeda ditolak walau kode dan email benar | endpoint; email berbeda | email berbeda ditolak walau kode dan cookie benar | endpoint; jeda kirim ulang | kirim ulang sebelum 60 detik ditolak 429 | endpoint; batas per jam | maksimal 5 kode per jam per email; ke-6 ditolak 429 | endpoint; batas per IP | batas per IP: 20 kode per jam per IP, berikutnya 429 | endpoint; restart | penghitung bertahan setelah API restart (disimpan di database) | endpoint; email terdaftar | email sudah terdaftar: respons dan cookie sama, email berisi pemberitahuan tanpa kode | endpoint; password lemah/umum | password pendek / umum ditolak 400 per kolom tanpa draf dan tanpa email | endpoint; draf kedaluwarsa | draf kedaluwarsa (24 jam): pembuatan usaha 400 tanpa tenant dan tanpa akun | endpoint; paket tidak valid/hilang | plan tidak valid (PRO) / hilang / harga dari klien -> 400 tanpa tenant, identitas, atau draf terpakai | endpoint; balapan slug | balapan slug: dua pendaftar bersamaan ... satu 200, satu 409 | endpoint; rollback atomik | email direbut akun lain sebelum usaha dibuat: 409, tanpa tenant (rollback atomik) | endpoint; akun hanya di langkah akhir | alur penuh: akun dibuat hanya di langkah akhir ... | endpoint; password salah | password salah: pesan umum, tidak ada email, tidak ada cookie | endpoint; email tak dikenal | email tidak dikenal: respons identik dengan password salah dan waktu mirip (hash palsu) | endpoint; pemilih usaha | pemilih usaha: akun dengan dua usaha melihat keduanya | endpoint; JWT lama setelah ganti password | atur password dengan kode: ... session_version naik, JWT lama ditolak | endpoint; kebersihan log | daftar, login, atur password: tidak ada kode, password, atau hash di log dan auth_events | endpoint (log level trace).
- Mutasi (tidak di-commit; skrip di scratchpad, 7 file tes auth, 54 tes): HMAC -> kode salah ditolak -> (kosong); TTL -> kode kedaluwarsa ditolak -> (kosong); batas percobaan -> percobaan ke-6 ditolak -> (kosong); sekali pakai -> kode yang sudah dipakai ditolak saat dipakai kedua kali -> (kosong); binding cookie -> cookie challenge berbeda ditolak -> (kosong); tujuan -> kode REGISTER ditolak di LOGIN -> (kosong); kode baru membatalkan lama -> kode lama ditolak setelah kode baru diterbitkan -> (kosong); anti-enumerasi daftar (409 untuk email terdaftar) -> email sudah terdaftar: respons dan cookie sama -> (kosong); anti-enumerasi login (pesan "Email tidak terdaftar") -> email tidak dikenal: respons identik -> (kosong). Putaran pertama sebelum perapian: HMAC ikut memerahkan 4 tes lain, sekali pakai 2 tes lain, anti-enumerasi login 1 tes lain (rute username lama memakai fungsi bersama).
- Playwright `pnpm test:e2e:auth` (kotak keluar palsu lewat `GET /api/v1/dev/outbox`, pemeriksaan lewat elemen halaman): 7 lulus: daftar 4 langkah sampai dashboard; login dengan kode -> pemilih usaha -> PIN -> dashboard; kode salah menampilkan galat dan tetap di langkah kode; kirim ulang (tombol aktif setelah 60 detik, kode lama ditolak, kode baru masuk); lupa password (password lama ditolak, baru masuk); dua tenant (Tambah usaha, pemilih menampilkan dua usaha, PIN ke usaha kedua); flag SELF_SIGNUP_ENABLED mati: /daftar 404.
- `pnpm test:routing` (stack dev: DB `pos` dimigrasi + seed di klaster lokal baru): 15 PASS, 0 FAIL. Bukti curl lewat proxy :3000: `POST /api/v1/auth/login` email tak dikenal -> 401 `{"message":"Email atau password salah."}`; `POST /api/v1/public/register/start` password `password123` -> 400 `{"message":"Password ini terlalu umum dan mudah ditebak. Pilih password lain.","details":{"field":"password"}}`.
- Pagar root: lint 7/7, typecheck 7/7, build 6/6, test 7/7; API 327, Web 151, Shared 105, Admin 5, UI 5; total 593.
- Butir 8 (dokumen): `docs/login-email.md` ditambah diagram alur (mermaid: registrasi 4 langkah, login + kode + pemilih usaha, atur password, serah-terima), aturan kode, aturan password, model data, peran, env. `docs/launch-checklist.md`: bagian Google Cloud sudah dihapus di butir 2; ditambah penyedia email, domain pengirim, SPF, DKIM, DMARC, kunci HMAC, konfigurasi SMTP, uji email sungguhan, migrasi baru, batas kode di database.
- Jalur login lama yang tersisa: `POST /auth/password/login` (username + password tanpa kode, untuk akun username lama) dan PIN di subdomain tenant (`/auth/staff/login`, `/auth/owner/setup`) untuk semua peran.
- Penyimpangan: (1) pemilih usaha tetap meminta PIN staf setelah kode (perilaku lama), dan selalu tampil walau hanya satu usaha (usaha langsung terpilih, langsung ke PIN); (2) form admin ditafsirkan sebagai kolom "Email pemilik" opsional; (3) tujuan kode ke-4 `VERIFY_EMAIL` untuk OWNER lama menambah email; (4) mengganti password dari Pengaturan juga mengakhiri sesi yang sedang dipakai (session_version naik), halaman membuka /login; (5) nama staf OWNER pendaftaran baru = bagian lokal email (dulu username); (6) DB dev 55432 tidak ada di mesin ini: klaster lokal baru dibuat dan di-seed untuk tes dan routing; (7) batas laju per rute (`AUTH_RATE_LIMIT_MAX`) dan batas registrasi per IP masih di memori (sudah tercatat di daftar periksa).
- MENUNGGU PEMILIK: penyedia email sungguhan, domain pengirim asli (SPF/DKIM/DMARC), `VERIFICATION_CODE_KEY` produksi (sementara E2E dan dev memakai kotak keluar palsu); keputusan kapan mewajibkan email untuk OWNER/MANAGER lama dan menghapus login username; keputusan advisory `pnpm audit` (72, tidak bertambah); kunci Turnstile produksi (tetap).

## Hapus paket Starter, Growth, Pro (2026-12-07)

- Keputusan pemilik: semua tenant Starter/Growth/Pro pindah ke Expert (USAHA), lalu paket dihapus. Migrasi `20261207140000_remove_legacy_plans`: langganan (`plan_id`, `trial_plan_id`) dan `plan_id` invoice lama ke Expert (snapshot `plan_name` dan nominal invoice tetap), hapus `scheduled_plan_changes` yang merujuk paket lama, hapus paket (fitur paket ikut terhapus). `PLAN_CODES`/`PLAN_CATALOG` kini hanya BASIC dan USAHA; seed dan seed-minimal memakai USAHA; `apps/web/content/landing.ts` dan `landing.module.css` (tidak diimpor di mana pun, berisi kartu Starter/Growth/Pro) dihapus; `docs/plans.md` diperbarui.
- Tes: `remove-legacy-plans.test.ts` 1 (paket STARTER + tenant + invoice -> migrasi -> langganan dan invoice di Expert, `plan_name` "Starter" dan nominal 99.000 tetap, paket lama 0, katalog DB = BASIC, USAHA); `plan-snapshot` hanya Expert; `plan-change` tanpa kasus Starter; owner-safety, subscription-required, phase5, tenant-provisioning memakai USAHA/BASIC; web: tes "paket lama tidak menampilkan ganti paket" dihapus, mock memakai BASIC. E2E lama `e2e/api.spec.ts`: TC-036, 037, 042, 043, 046, 071 dilewati (batas staf/produk Starter/Growth tidak ada lagi), TC-040/069 kini Expert -> Basic, TC-044 QR pada Basic, bawaan fixture USAHA (suite ini tidak dijalankan).
- Bukti dev: `pnpm db:migrate` -> paket BASIC 1 tenant, USAHA 11 tenant; `GET /api/v1/admin/plans` lewat proxy -> `["BASIC","USAHA"]`.
- Pagar root: lint 7/7, typecheck 7/7, build 6/6, test 7/7; API 322, Web 150, Shared 105, Admin 5, UI 5; total 587.
- Penyimpangan: tagihan berikutnya tenant lama memakai harga Expert (Rp50.000); invoice lama tetap. Tenant Pro (maks 3 outlet) kini maks 100 outlet.

## Tampilan halaman masuk/daftar dan dialog kode (2026-12-07)

- Mengikuti tata letak referensi pemilik (`UIreference/majooregis1.jpg`, `majooregis2.jpg`) dengan merek dan teks LOKA sendiri (tanpa logo, gambar, atau teks pihak lain): `components/auth/auth-shell.tsx` (panel promo bergradasi hijau di kiri pada layar >= lg dengan 3 keunggulan, kartu formulir di kanan, tautan Kebijakan Privasi/Syarat Layanan), dipakai `/daftar` ("Daftar Akun", tombol Daftar nonaktif sampai semua kolom terisi), `/masuk` ("Masuk") dan `/lupa-password` ("Atur password"). `CodeStep` kini dialog "Verifikasi Email" (`Modal` dari `@pos/ui`): email disamarkan (`u******3@example.com`), kolom "Masukkan kode" berspasi, kirim ulang setelah 60 detik, tombol Kembali (menutup dialog) dan Verifikasi (nonaktif sebelum 6 digit).
- Bukti: tangkapan layar Playwright 1440x900 (`/daftar`, dialog kode, `/masuk`) dan 390x844 (`/daftar`, tanpa panel promo).
- Pagar root: lint 7/7, typecheck 7/7, build 6/6, test 7/7; API 322, Web 150, Shared 105, Admin 5, UI 5; total 587. `pnpm test:e2e:auth`: 7 lulus.
- Logo diganti "Uby kasir" (berkas pemilik `UIreference/Logo Uby.png`, PNG 1006x498 transparan) di `apps/web/public/brand/uby-kasir.png` untuk panel hijau, dan varian `uby-kasir-light-bg.png` untuk kartu putih ("Uby" asli berwarna putih gading sehingga tak terlihat di putih; piksel terang diwarnai #2f9a7a lewat sharp, "kasir" tetap). Memakai `<img>` biasa: `/_next/image` sengaja 404 lewat proxy (`test:routing`) dan `next/image` gagal di tes web yang memalsukan `window.location`. Warna aksen tombol/kolom kode diberi `!important` karena `cn` di `@pos/ui` tidak memakai tailwind-merge (sesudah build ulang tombol sempat hitam). Pagar root: lint 7/7, typecheck 7/7, build 6/6, test 7/7; API 322, Web 150, Shared 105, Admin 5, UI 5.
- Penyimpangan: teks hak cipta di bawah kartu masih "© LOKA" dan nama produk di tempat lain belum diganti (hanya logo yang diminta).
- Logo landing: navbar `apps/landing/components/navbar.tsx` kini memakai `public/brand/uby-kasir-light-bg.png` (menggantikan lingkaran "LOKA" dan teks nama; catatan "POS & manajemen kafe" tetap), `<img>` dengan pengecualian lint per baris karena `/_next/image` sengaja 404 lewat proxy. Bukti: tangkapan layar navbar 1440 px dan 390 px. Pagar root: lint 7/7, typecheck 7/7, build 6/6, test 7/7 (API 322, Web 150, Shared 105, Admin 5, UI 5); `pnpm test:routing` 15 PASS, 0 FAIL. Judul tab dan teks lain di landing masih "LOKA".
- Nama produk "LOKA" diganti "UbyKasir" di semua kode dan konten (33 kemunculan di 16 file: subjek/isi email kode dan pemberitahuan akun, konten dan halaman legal landing, mailto Trial/Demo, judul tab, hak cipta halaman auth, pesan pemilih usaha, `apps/landing/DESIGN.md`, tes yang memeriksa subjek email); catatan riwayat di file ini tidak diubah; domain contoh `loka.example` (bukan teks tampilan) tetap. Bukti: `<title>UbyKasir — POS dan manajemen kafe</title>`, 0 "LOKA" di HTML landing. Pagar root: lint 7/7, typecheck 7/7, build 6/6, test 7/7 (API 322, Web 150, Shared 105, Admin 5, UI 5).

## Landing gaya gelap (2026-12-07)

- Mengikuti referensi pemilik: latar gelap terbelah, panel kaca hijau zaitun, tombol gradasi kuning-hijau, bola gradasi oranye, judul sans tebal besar, bingkai lingkaran, baris statistik. Token tema gelap di `apps/landing/app/globals.css` (`--ink` tetap gelap; teks memakai `--text`), hero ditulis ulang (`app/page.tsx`, `hero.module.css`), navbar kaca gelap dengan logo `public/brand/uby-kasir-dark-bg.png`, bagian Masalah dan Harga memakai panel kaca zaitun, kartu paket di tengah. Statistik dihitung dari `@pos/shared` (TRIAL_DAYS 14, harga termurah Rp50rb, 2 paket, maxOutlets Expert 100). Gambar hero baru `public/landing/pos-menu.webp` (tangkapan kasir kopisore dengan data seed; `pos.webp` lama berisi kasir kosong dan dihapus). `DESIGN.md`: arah visual aktif ditambahkan, gaya neo-brutalis menjadi riwayat.
- `scripts/check-contrast.mjs` memeriksa pasangan tema gelap (text/paper, text/paper-split, text/card, muted/paper, acid/paper, footer-text/ink, ink/acid, placeholder/ink) dengan ambang tetap 4,5:1; warna terlarang diambil dari token, bukan heks tema lama.
- Bukti: tangkapan layar Playwright halaman penuh 1440 px dan 390 px; kartu paket simetris (kiri 326 px, lebar 384 px, sisa 326 px di kanan pada 1440 px). Pagar root: lint 7/7, typecheck 7/7, build 6/6, test 7/7 (API 322, Web 150, Shared 105, Admin 5, UI 5); `pnpm test:routing` 15 PASS, 0 FAIL.
- Penyimpangan: E2E landing `apps/landing/e2e/hero.spec.ts` belum diselaraskan dengan hero baru dan tidak dijalankan (konfigurasinya sudah rusak sebelum tugas ini); beberapa judul kartu Masalah masih huruf kapital; dua gambar produk seed (Brown Sugar Latte, Mocha) rusak di aplikasi dan sengaja tidak ikut dipotret.
- Lanjutan (2026-12-08): judul kartu Masalah (`.largeTitle`, `.smallTitle` di `app/masalah.module.css`) kini sans tebal huruf biasa seperti judul seksi. E2E landing dijalankan terhadap server dev `http://localhost:3300` (config bawaan memakai `127.0.0.1:3300`, yang menjawab 404 di mesin ini): 12 lulus, 1 dilewati (flag newsletter aktif), 1 gagal. Dua tes diselaraskan dengan gaya gelap: "judul huruf biasa" (`text-transform: none`) dan hover kartu `matrix(1, 0, 0, 1, 0, -4)` (angkat 4px, menggantikan bayangan offset neo-brutalis).
- Masih gagal: "tekstur kartu besar terlihat di kuadran kanan atas" (simpangan baku luminans 0,85, ambang 3). SVG tekstur, opasitas 0,45, dan lapisan gelap tidak diubah di branch ini, dan menaikkan opasitas ke 0,8 hanya memberi 0,91, jadi kemungkinan besar ini kegagalan bawaan; tes tidak dilonggarkan. Perlu keputusan pemilik: tekstur dibuat lebih terang atau tes ini dihapus.
- Pagar root: lint 7/7, typecheck 7/7, build 6/6, test 7/7 (API 322, Web 150, Shared 105, Admin 5, UI 5; total 587). Catatan: suite API gagal 10 tes bila Node 20 (nvm) didahulukan di PATH (`require()` ESM `content-disposition@3`); dengan Node 22 bawaan semuanya lulus.

## Permintaan pindah PostgreSQL -> MariaDB (2026-12-09) — BERHENTI, menunggu keputusan pemilik

- Alasan permintaan: hosting pemilik adalah shared hosting Rumahweb (cPanel, MariaDB saja, Node.js lewat cPanel).
- Dihentikan sesuai AGENTS.md (keraguan keamanan + bertentangan dengan aturan migrasi):
  - Isolasi tenant memakai PostgreSQL Row Level Security: `set_config('app.tenant_id', ...)` di `apps/api/src/lib/prisma.ts` (2 tempat) dan `packages/db/src/tenant.ts`; 12 file migrasi berisi POLICY/RLS; tes `apps/api/test/rls-baseline.test.ts`. MariaDB tidak punya RLS, jadi lapisan pengaman ini hilang dan isolasi hanya bergantung pada filter `tenantId` di kode.
  - Provider Prisma berganti berarti riwayat 41 migrasi tidak bisa dipakai; perlu baseline migrasi baru (melanggar "migrasi lama tidak boleh diubah", kecuali pemilik menyetujui riwayat baru).
  - Skema memakai 567 atribut tipe khusus (`@db.*`, Uuid, Decimal) dan 20 pemanggilan SQL mentah di 7 file yang harus ditulis ulang untuk MariaDB.
  - Walau DB pindah, API + web + admin + landing + job tagihan tetap 4 proses Node yang dibatasi RAM/proses di cPanel.
- Menunggu pemilik: (a) setuju kehilangan RLS dan riwayat migrasi baru, atau (b) aplikasi di VPS/PostgreSQL terkelola dan landing di shared hosting.

## Pindah PostgreSQL -> MariaDB (2026-12-10)

- Keputusan pemilik (2026-12-09): tetap pindah ke MariaDB walau RLS hilang dan riwayat migrasi diganti; hosting shared Rumahweb (cPanel, MariaDB saja).
- Branch `feat/mariadb`: cc875d6 (kode), 0b1608d + 586aff0 (dokumen), 83d799a + 23bd7cc (CI), 2c55822 + c6c8a8c (tes).
- Skema: provider `mysql`; 217 `@db.Uuid` -> `@db.Char(36)`, 159 `@db.Timestamptz(3)` -> `@db.DateTime(3)`; collation utf8mb4_unicode_ci (tidak peka huruf besar/kecil, jadi `mode: 'insensitive'` dihapus dari 20 query).
- Migrasi: 41 migrasi PostgreSQL dipindah utuh ke `packages/db/prisma/migrations-postgres/` (tidak diubah); baseline baru `20261209100000_mariadb_baseline` dari `prisma migrate diff` + tambahan manual: 6 CHECK (perbandingan BINARY karena collation ci; regex `(?-i)`), kolom terbentuk `staff.email_key` + unik `(tenant_id, email_key)` menggantikan indeks parsial, data bawaan dari keadaan akhir migrasi lama (12 fitur, paket BASIC dan USAHA, tenant awal kopisore).
- Pengganti RLS: `apps/api/src/lib/prisma.ts` menambah syarat `tenant_id = konteks` (atau `id` untuk `tenants`) ke semua operasi baca/ubah/hapus pada 52 tabel yang dulu punya kebijakan RLS, juga di dalam `$transaction`, dan menolak penulisan dengan `tenantId`/`tenant.connect` tenant lain (termasuk nested). Batas: `$queryRaw` dan relasi lewat `include` tidak difilter.
- Transaksi bawaan READ COMMITTED (sama dengan PostgreSQL; InnoDB bawaannya REPEATABLE READ). Advisory lock job tagihan -> `GET_LOCK`/`RELEASE_LOCK` (shortcut: bila transaksi timeout, kunci tertinggal di koneksi pool dan job dilewati sampai koneksi itu dipakai lagi). SQL mentah `FOR UPDATE` tanpa tanda kutip/`::uuid`.
- Tes: global-setup mengosongkan database `_test` lewat `prisma db execute` (tanpa CREATE DATABASE, karena cPanel melarang); `rls-baseline` -> `tenant-isolation.test.ts` (+4 kasus: findUnique id tenant lain, update/delete tenant lain, tulis tenantId lain termasuk nested dan dalam transaksi, baca dalam transaksi); `remove-legacy-plans` -> `plan-catalog-baseline.test.ts`; helper `deleteTenants` (InnoDB memeriksa FK RESTRICT baris per baris saat cascade); satu tes memilih produk QR yang bisa dipesan secara deterministik (urutan baris InnoDB berbeda dari PostgreSQL).
- Skrip `backup-db.sh`/`restore-db.sh`/`restore-drill.sh` -> mysqldump/mysql (password via `MYSQL_PWD`); `setup-rls.ts` dan `db:rls:setup` dihapus; `docker-compose.yml` memakai `mariadb:11.4`; `.env.example`, README, `docs/test-database.md`, `docs/backup-restore.md`, `docs/environment.md` diperbarui.
- Bukti: GitHub Actions run 48468734196 (MariaDB 10.6, Node 22) sukses: install, prisma generate, lint, build, typecheck, test semua `success`. Jumlah tes per area tidak tercatat: log Actions butuh login GitHub dan `gh` tidak terpasang di mesin ini.
- Penyimpangan/proses: MariaDB lokal tidak bisa dipasang (Mac Intel, Homebrew membangun ~50 paket dari sumber; dihentikan); remote DB Rumahweb menunggu whitelist DDNS `ubykasir.ddns.net`. CI `.github/workflows/ci.yml` dipindah dari PostgreSQL ke MariaDB 10.6 dan Node 22, plus langkah `prisma generate`.
- Menunggu pemilik: (1) `.env` dev lokal masih PostgreSQL, jadi server dev lokal tidak jalan sampai ada MariaDB; (2) versi MariaDB di Rumahweb (phpMyAdmin) untuk memastikan >= 10.6; (3) merge `feat/mariadb` ke `main`.

## Persiapan deploy Rumahweb (2026-12-10) - MENUNGGU PEMILIK
- Push: `main` = `6bd55df` di origin.
- DB tes Rumahweb (MariaDB 10.11.20, host 202.10.43.27) terjangkau setelah whitelist DDNS `ubykasir.ddns.net`; suite API: 294 lulus, 9 gagal, 23 dilewati (326). 8 gagal karena timeout 5 s/10 s, 1 tes waktu login-email, semua akibat latensi jaringan; di CI (MariaDB 10.6) semua lulus. Batas waktu tes tidak dilonggarkan.
- Dev lokal: MariaDB 11.4 via Docker (`docker compose up -d db`), migrasi baseline + seed sukses; landing, admin, dan `kopisore.localhost:3000/login` membalas 200.
- SSH: key deploy `~/.ssh/ubykasir_rumahweb` diotorisasi di cPanel; login port 2223 diterima tetapi "Shell access is not enabled on your account".
- Keputusan pemilik: satu toko dulu (`kopisore.ubykasir.com`, tanpa wildcard).
- Menunggu pemilik: Rumahweb mengaktifkan shell dan menjawab soal wildcard subdomain + SSL; akun SMTP (mis. `no-reply@ubykasir.com`); widget Cloudflare Turnstile; database produksi terpisah dari `ubyp7293_pos_test`. API produksi menolak start tanpa SMTP dan `CAPTCHA_SECRET`.
- Gateway produksi (2026-12-10): `scripts/prod-gateway.mjs` (spawn API/web/admin/landing di 127.0.0.1:47100-47103, routing host/path) + `scripts/proxy-core.mjs` (proxy bersama, dipakai juga `dev-proxy.mjs`) + `scripts/build-deploy.sh` -> `deploy/pos-deploy.tgz` (50 MB). Panduan: `docs/deploy-cpanel.md`.
- Bukti lokal (gateway port 3999): `localhost/` 200 (landing), `admin.localhost/login` 200, `kopisore.localhost/login` 200, `kopisore.localhost/` 307 -> `http://kopisore.localhost:3999/login`.
- Perbaikan: `apps/web/middleware.ts` redirect tenant memakai host publik; sebelumnya standalone mengarah ke `localhost:47101` (port internal).
- Prisma `binaryTargets = ["native", "rhel-openssl-3.0.x"]`: deteksi otomatis di server menghasilkan `debian-openssl-1.1.x` (salah). Tanpa migrasi.
- Server: paket diekstrak ke `~/ubykasir-app`, `pnpm install` (filter api+db) 47 s dengan `PNPM_WORKERS=71` (tanpa itu `ERR_WORKER_INIT_FAILED`), `prisma generate` menghasilkan mesin rhel-openssl-3.0.x, argon2 hash berjalan.
- Gate: lint 0, typecheck 0, tes shared 105, ui 5, admin-web 5, web 150, api 326 (MariaDB lokal `pos_test`) semua lulus.
- Belum: aplikasi Node belum didaftarkan di cPanel (API produksi akan menolak start tanpa SMTP dan Turnstile); dukungan satu aplikasi untuk beberapa subdomain di Passenger belum diuji.
- DB produksi `ubyp7293_pos` (rename dari `ubyp7293_ubyp7293_pos`, user `ubyp7293_ubypos`): migrasi baseline diterapkan; query runtime di server: plans 2, features 12. Kendala server: CageFS tanpa `/etc/os-release` (Prisma memilih mesin debian, dipaksa `rhel-openssl-3.0.x`) dan tokio 72 thread macet (`TOKIO_WORKER_THREADS=2`).
- `.env` produksi di server (600): rahasia JWT/kode verifikasi dibuat acak di server; menunggu pemilik mengisi SMTP_PASS, Turnstile, ADMIN_BOOTSTRAP_EMAIL/PASSWORD, SEED_OWNER_PIN.
- Keputusan pemilik (2026-12-10): produksi boleh berisi data demo -> seed lengkap `prisma/seed.ts` (toko contoh kopisore).
- Batas akun Rumahweb (2026-12-10): fork gagal di ~38 thread; LiteSpeed menyalakan satu salinan aplikasi per domain, dan `lsnode` mengabaikan `listen()` kedua dst. Salinan gateway per subdomain menghabiskan thread akun (SSH ikut putus) -> dikembalikan.
- Keputusan pemilik: tidak menaikkan paket; admin, masuk, daftar memakai path di domain utama; POS tetap subdomain toko. Risiko diterima: admin satu origin dengan landing/masuk (mitigasi token admin di `sessionStorage`).
- Rancangan baru: gateway + API satu proses, landing HTML statis, `/admin` (basePath via `ADMIN_BASE_PATH`), `AUTH_CENTRAL_URL=https://ubykasir.com`; subdomain toko = `scripts/tenant-proxy.mjs` (app `~/ubykasir-tenant`) ke port internal gateway, membangunkan gateway bila tidur.
- Bukti produksi (curl): `https://ubykasir.com/` 200, `/masuk` 200, `/admin/login` 200, `/api/v1/public/plans` 404 JSON dari API; `https://kopisore.ubykasir.com/` 307 -> `/login`, `/login` 200, `/api/v1/public/store` 200; cold start kopisore 200 dalam 4,3 s, hangat 0,07 s; SSL valid (ssl_verify 0). Thread: gateway+API 11, web 7, admin 7, penerus 5.
- Gate: lint 0, typecheck 0, tes shared 105, ui 5, admin-web 5, web 150, api 326 lulus.
- Menunggu pemilik: ganti password admin dan PIN owner (sempat tertulis di chat); subdomain `auth.`/`admin.` tidak dipakai lagi (boleh dihapus di cPanel); tes login sungguhan di browser.

## Multi-tenant wildcard satu proses (2026-12-10) - branch `feat/wildcard-tenants`
- Langkah 0 (temuan): API sudah satu proses untuk semua toko (1 listen, 2 PrismaClient global, 1 setInterval billing, tanpa worker/child per tenant); toko dari host di `plugins/tenant-context.ts`; isolasi lewat Prisma extension (52 tabel, 54 index tenantId); handoff sekali pakai untuk login lintas subdomain (cookie host-only, tidak diubah). Thread per toko berasal dari vhost cPanel per subdomain -> solusi wildcard `*.<domain>`.
- L1 `7d12545`: cache tenant per slug (TTL 30 s, maks 1000, hanya tenant yang ada); tulis ke `tenants` lewat prismaAdmin mengosongkan cache. Tes `tenant-cache.test.ts` (3).
- L2 `5a9958c`, `436e269`, `6c12faa`: slug 3-30 (API, shared, web), slug otomatis dari nama (+angka bila bentrok, awalan `toko-` bila cadangan), slug cadangan + subdomain layanan cPanel. Tes `slug-rules.test.ts` (17), `register-form.test.tsx` diperbarui (+1), `tenant-provisioning.test.ts` 63->30.
- L3: tanpa perubahan; bukti tes yang ada: `host-routing.test.ts` (token tenant lain -> 403), `tenant-isolation.test.ts` (6), tes "tenant lain tidak dapat membaca" di assets/equity/expenses/purchases.
- L4 `54e1977`: `DB_CONNECTION_LIMIT` (default 3) per Prisma client via `withConnectionLimit`; suite penuh lulus dengan batas 3. Tes `connection-limit.test.ts` (2). Thread env didokumentasikan di `.env.example`/README.
- L5 `1dd8ab7`, `c37f323`: `POST /internal/run-billing` (header `x-token`, `timingSafeEqual` atas digest SHA-256, `BILLING_CRON_TOKEN` >= 32, kosong = 404); gateway/dev-proxy meneruskan `/internal/` ke API. Tes `billing-cron.test.ts` (4, siklus di-mock + idempotensi `generateInvoice`).
- Penyimpangan: batch tidak diubah ke 10-20 (tiap tahap sudah dibatasi 50-500 dan berbasis status); scheduler internal tidak dihapus (dimatikan lewat `BILLING_JOB_ENABLED=false`, Docker tetap memakainya).
- Gate: lint 0, typecheck 0, build 0; tes shared 105, ui 5, admin-web 5, web 151, api 352.
- Menunggu pemilik: wildcard `*.ubykasir.com` di cPanel + DNS, SSL wildcard (AutoSSL atau Cloudflare), pindah app `ubykasir-tenant` ke wildcard dan hapus subdomain `kopisore`, `.env` server (`BILLING_JOB_ENABLED=false`, `BILLING_CRON_TOKEN`), Cron Job, deploy ulang paket.

## Landing: hapus tabel perbandingan fitur (2026-12-10, belum di-commit)

- Permintaan pemilik: bagian "Perbandingan fitur" di rate card dihapus; kartu Basic/Expert dan catatan PPN/periode penagihan tetap.
- Diubah: `apps/landing/app/page.tsx` (tabel + impor FEATURE_CODES/FEATURE_LABELS), `hero.module.css` (gaya tabel), `content/pricing.ts` (comparisonTitle/Note), `e2e/hero.spec.ts` (kini memastikan tidak ada tabel), `DESIGN.md`.
- Bukti: typecheck dan lint landing 0; build landing lulus; curl `Host: localhost:3300` -> `<table` 0, "Perbandingan fitur" 0, "Status PPN" ada, kartu BASIC dan USAHA ada.
- Penyimpangan: `test:e2e` landing tidak bisa jalan lokal (sudah begitu sebelum perubahan): `pnpm start` tidak cocok dengan `output: standalone`, dan baseURL `127.0.0.1` ditolak middleware karena `.env` root mengisi NEXT_PUBLIC_BASE_DOMAIN. Landing e2e tidak ada di CI.
- Lanjutan: ditambah banner ajakan setelah rate card (judul, teks trial dari TRIAL_DAYS, tombol "Coba gratis 14 hari" ke pendaftaran, tautan Minta demo, gambar kasir) mengikuti tata letak referensi pemilik tanpa aset/merek pihak lain. Typecheck dan lint 0; screenshot 1280 dan 390 px tanpa scroll horizontal.
- Lanjutan: kartu Expert diberi harga coret Rp75.000 -> Rp50.000, label "Hemat 33%", dan bingkai garis kuning (referensi pemilik). Harga coret hanya tampilan di `content/pricing.ts` (`normalPrice.USAHA`); harga tagihan tetap PLAN_PRICE_USAHA. Typecheck dan lint 0; screenshot 1280 dan 390 px tanpa scroll horizontal.
- Lanjutan: catatan "Status PPN: ISI SENDIRI. Periode penagihan: bulanan." dihapus (permintaan pemilik); halaman lokal: "Status PPN" 0.
- Catatan: Basic juga Rp50.000 (PLAN_PRICE_BASIC), sama dengan harga diskon Expert; menunggu keputusan pemilik.
- Commit ad37fb8 (branch feat/wildcard-tenants) dan dideploy 2026-12-10: gate lint 7/7, typecheck 7/7, tes shared 105, web 151, ui 5, admin-web 5, api 352; build-deploy lulus. Produksi: / 200 (Hemat 33% dan banner ada, Perbandingan fitur/Status PPN 0), /legal/privacy 200, /masuk 200, /admin/login 200, kopisore /login 200, /api/v1/public/store 200. Deploy ini ikut membawa commit wildcard (cache tenant, aturan slug, batas pool 3, rute cron yang mati selama BILLING_CRON_TOKEN kosong); tanpa migrasi atau dependensi baru.

## Landing: halaman Kebijakan Privasi (2026-12-10, belum di-commit)

- `/legal/privacy` kini berisi kebijakan lengkap (12 bagian) dari `apps/landing/content/privacy.ts`; struktur mengikuti referensi pemilik, teks ditulis ulang sesuai data yang benar-benar diproses UbyKasir (skema DB, Turnstile/Cloudflare, cookie httpOnly, tanpa pelacak iklan) dan mengacu UU 27/2022 (PDP). Versi 2026-11 = consentVersion pendaftaran.
- Bukti: typecheck dan lint 0; screenshot 1280 dan 390 px, status 200, 12 judul bagian, tanpa scroll horizontal.
- Lanjutan: bagian "Hubungi kami" disembunyikan atas permintaan pemilik (11 bagian).
- Lanjutan: bagian "Hak Anda" dihapus dan "Hukum yang berlaku" diganti "Ketentuan lain" (teks pemilik, PN Jakarta Selatan); kini 10 bagian.
- Menunggu pemilik: isi NAMA_BADAN_USAHA; sebaiknya ditinjau ahli hukum. `check-content.mjs` (LANDING_STRICT=1) kini menolak build bila placeholder ini masih ada di halaman privasi.

## Landing: desain ulang tema terang (2026-12-10, belum di-commit)

- Permintaan pemilik: desain ulang penuh mengikuti referensi situs SaaS (hero bergradasi miring, grid fitur, pita gelap, statistik, CTA penutup), warna dan konten UbyKasir sendiri.
- Bagian: navbar berkaca, hero + ilustrasi peramban, pita "Cocok untuk", #fitur 6 kartu (ilustrasi HTML/SVG, `components/mockups.tsx`), #masalah pita gelap, statistik dari `@pos/shared`, 3 langkah, #harga (diskon Expert tetap), #faq, banner ajakan, footer terang #kontak.
- Dihapus: `hero.module.css`, `masalah.module.css`, komponen/konten masalah lama, font Dela Gothic, tekstur masalah. Footer "Masuk" kini memakai URL /masuk asli (sebelumnya domain LOKA lama).
- `check-contrast.mjs` diganti untuk tema terang (15 pasangan >= 4,5:1; aksen kuning-hijau dilarang jadi teks di latar terang): lulus.
- E2E landing kini bisa jalan lokal: `playwright.config.ts` memakai `localhost:3300` (host diterima middleware) dan `pnpm dev`. Hasil: 13 lulus, 1 dilewati (tes newsletter aktif). Tes masalah lama (ukuran grid gelap) diganti tes fitur, masalah, statistik, diskon Expert, FAQ, dan anchor Kontak.
- Bukti: typecheck dan lint landing 0; screenshot 1280 dan 390 px tanpa scroll horizontal.
- Commit 9c052a3 (branch feat/landing-redesign), dideploy 2026-12-10. Gate: lint 7/7, typecheck 7/7, tes shared 105, web 151, ui 5, admin-web 5, api 352; check-contrast lulus di build. Produksi: / 200 (fitur, FAQ, Hemat 33% ada; CSS dan gambar 200; tanpa scroll horizontal di 1280 px), /legal/privacy, /masuk, /admin/login, kopisore /login, /api/v1/public/store semua 200.
- Catatan: produksi memakai SELF_SIGNUP_ENABLED=false (server .env, tidak ada di .env.production), jadi tombol Daftar tersembunyi dan "Coba trial"/"Minta demo" masih ke mailto/wa.me placeholder. Menunggu keputusan pemilik.

## Wildcard aktif lewat Cloudflare dan cron tagihan (2026-12-10)

- Nameserver registry: joyce/titan.ns.cloudflare.com (whois sebelumnya masih Rumahweb karena perubahan belum tersimpan; pemilik menyimpan ulang). `@`, `*`, `www` Proxied; mail, cpanel, webmail, dll. DNS only; MX mail.ubykasir.com.
- Aplikasi penerus `ubykasir-tenant` dipindah ke `*.ubykasir.com` (`cloudlinux-selector set --new-domain`), subdomain kopisore dihapus pemilik di cPanel. Cadangan .htaccess kopisore/wildcard di home server.
- Bukti (lewat IP Cloudflare): kopisore `/` 307, `/login` 200, `/api/v1/public/store` 200 (Kopi Sore), ssl_verify 0; `tes-acak` API 404 "Tenant tes-acak tidak ditemukan"; ubykasir.com `/`, `/masuk`, `/admin/login` 200.
- `.env` server: BILLING_JOB_ENABLED=false, BILLING_CRON_TOKEN 64 karakter (dibuat di server, tidak ditampilkan; cadangan .env di home, 600). Crontab */15 membaca token dari .env. Bukti: POST tanpa token/token salah 401; perintah cron dijalankan sekali -> HTTP 200 `{"skipped":false,"invoicesGenerated":0,...}`.
- Penyimpangan: `crontab -` pertama gagal (fork, akun di ~33 thread); dipasang ulang dengan `crontab <file>`, yang MENGGANTI seluruh crontab akun. Isi crontab sebelumnya tidak sempat terbaca; menurut catatan deploy tidak ada cron lain.
- Menunggu pemilik: hapus subdomain auth/admin di cPanel (opsional); isi NAMA_BADAN_USAHA; kontak WA/email; keputusan SELF_SIGNUP_ENABLED.
- Pendaftaran mandiri dibuka (keputusan pemilik 2026-12-10): SELF_SIGNUP_ENABLED=true di `.env` server dan `.env.production` (landing dibakukan ulang, paket dideploy). Bukti: /daftar 200, landing memuat 5 tautan https://ubykasir.com/daftar, POST /api/v1/public/register/start body kosong -> 400 (sebelumnya 404 "tidak tersedia"), /masuk, /admin/login, kopisore /login 200. Pendaftaran nyata (email kode, Turnstile) belum diuji ujung-ke-ujung.
- Tes pendaftaran mandiri (email pemilik): register/start pertama timeout (LiteSpeed 500 "Request Timeout") karena resolver utama server (103.247.8.83) menyimpan CNAME lama mail.ubykasir.com -> ubykasir.com (Cloudflare, tanpa port SMTP) dengan TTL ~3,9 jam. Perbaikan: SMTP_HOST server = sindoro.iixcp.rumahweb.net (nama host server email yang sama, sertifikat 465 valid; cadangan ~/env.bak.smtp). Ulang: HTTP 200 `{"sent":true}` 0,25 s, pemilik mengonfirmasi email kode masuk. Bisa dikembalikan ke mail.ubykasir.com setelah cache habis.
- Saran tertunda: nodemailer tanpa connectionTimeout membuat request menggantung sampai timeout server bila SMTP bermasalah.

## Kasir: tampilan POS gaya aplikasi ponsel (2026-12-11, belum di-commit)

- Referensi pemilik: header ringkas, chip kategori, kartu menu baris, tombol "Order Detail" hitam, lembar Order detail dari bawah.
- `StaffShell` untuk peran CASHIER: header (inisial toko, nama, "Nama · Kasir", paket, Buka/Tutup, tombol keluar ikon) dan navigasi bawah berikon (Kasir, Pesanan, Dapur, Meja & QR, mengikuti STAFF_ROLE_TABS + fitur paket). Peran lain tidak berubah.
- Revisi pemilik: tampilan baru HANYA di ponsel (< 768 px, `lib/use-phone.ts` via matchMedia); tablet dan desktop kembali ke tata letak lama (grid + panel Order detail), termasuk header/nav lama untuk kasir.
- `app/app/pos/page.tsx`: tampilan ponsel untuk semua peran yang membuka Kasir; logika keranjang, modifier, diskon, pembayaran, dan entitlement tidak diubah. Lembar order memakai `Modal` dengan `placement="bottom"` (prop baru di `@pos/ui`). Pembayaran menutup lembar; "Kembali" membukanya lagi.
- Penyimpangan dari referensi: "Shift Pagi · Aktif" diganti nama staf dan peran karena tidak ada konsep shift di sistem. Pita status langganan kini tidak tampil saat ACTIVE (sebelumnya pita kosong).
- Tes: 4 tes pos-entitlements lama kembali (desktop) + 2 tes ponsel (matchMedia tiruan: lembar order, tambah menu, jumlah, total). Screenshot login Rina sungguhan di lokal: 390 px tampilan baru, 820 px dan 1366 px tampilan lama. Web 152, ui 5, admin-web 5, shared 105; lint dan typecheck 7/7. Screenshot 390 px dan 1280 px dengan API tiruan (Playwright).

## Tambah usaha dipindah ke Pengaturan, khusus pemilik (2026-12-11, belum di-commit)

- Pengaturan > Akun saya: kartu "Usaha" dengan tombol "+ Tambah usaha" (`components/staff/add-business-card.tsx`), hanya untuk OWNER. Klik -> `POST /auth/switch` (kode ganti usaha yang sudah ada) -> `/auth/resume?code=...&next=tambah` di domain pusat -> cookie pemilih + draf tambah usaha -> `/daftar/usaha`.
- API: `addTenantDraftCookie` diekstrak dari `/public/register/add-tenant` (perilaku sama) dan dipakai `/auth/resume` saat `next=tambah` dan SELF_SIGNUP_ENABLED; nilai next lain ditolak skema (alur error kode tidak valid). Tanpa next perilaku Ganti usaha tidak berubah.
- Pemilih usaha: tombol "+ Tambah usaha" kini hanya untuk akun yang belum punya usaha (agar tidak buntu).
- Tes: web add-business-card 3 (hanya pemilik; klik -> next=tambah; pesan akun belum tertaut), tenant-picker 9 (disesuaikan); api register-email +1 (resume tanpa next -> /pilih-tenant, next=tambah -> /daftar/usaha lalu usaha kedua terbuat, next lain bukan /daftar/usaha). Lint dan typecheck 7/7; web 156, ui 5, admin-web 5, shared 105, api 352/353.
- Penyimpangan: `test/assets.test.ts` "identitas aset = kewajiban + ekuitas pada beberapa tanggal posisi" GAGAL, juga tanpa perubahan ini (diuji dengan git stash); lulus pada 2026-12-10, diduga bergantung tanggal. Belum diperbaiki, menunggu tugas terpisah.
- /daftar/usaha: kolom terisi otomatis oleh Chrome (email tersimpan ke "Nama usaha", password tersimpan ke PIN). Nilai awal state memang kosong; perbaikan atribut: Nama usaha `autocomplete=organization`, Alamat URL `off`, PIN dan Konfirmasi PIN `new-password` (Chrome mengabaikan `off` pada type=password). Tes baru register-form: keempat kolom kosong dan atributnya benar; register-form + daftar 25 lulus.
- Kasir desktop/tablet, layar pendek: panel Order detail tidak bisa digulir sehingga tombol "Lanjut ke pembayaran" terpotong (laporan pemilik, warkop-ujo 1280 px). Perbaikan awal (panel bergulir + tombol sticky) diganti atas permintaan pemilik: panel TIDAK bergulir; bagian tetap diringkas (Kosongkan pindah ke header panel, baris Layanan/Pajak hanya bila tarif > 0, Catatan + Diskon satu baris, pemberitahuan QR versi ringkas `FeatureNotice compact`), hanya daftar item yang menyesuaikan sisa tinggi. Bukti Playwright 1280x620 dan 1280x760 dengan 3 item: aside scrollHeight = clientHeight (470/470, 610/610), tombol bayar berakhir di y=584 dan 724. Tes web POS + staff 20 lulus.
- Masa trial dipindah dari pita di bawah header ke lencana header sebelum "Nama · Peran" (layar sm ke atas; tanggal akhir di tooltip). Di ponsel tetap sebagai pita. Status SUSPENDED/OVERDUE/TERMINATED tetap pita. Tes baru `staff-shell.test.tsx` (lencana sebelum lencana staf, pita `sm:hidden`); screenshot header 1280 px.
- Bug zona waktu (lama, bukan dari perubahan ini): `assets.test.ts` "identitas aset" gagal antara 00.00-07.00 WIB. Entri ekuitas SETORAN_PERSEDIAAN_AWAL bertanggal UTC (2026-12-10, dibuat 00.53 WIB 11 Des) sedangkan persediaan dihitung per tanggal lokal, sehingga neraca per kemarin selisih 317.950. Juga berdampak di produksi untuk setoran yang dibuat dini hari. Menunggu tugas terpisah.
- Commit 1334ec7, 2454a24, fa84762, fe6e270 (branch feat/pos-mobile-settings), dideploy 2026-12-11 00.5x WIB tanpa migrasi/dependensi baru. Gate: lint 7/7, typecheck 7/7, tes shared 105, ui 5, admin-web 5, web 158, api 352/353 (gagal hanya assets "identitas aset", bug zona waktu lama di atas). Produksi: /, /masuk, /daftar, /admin/login, kopisore /login dan /api/v1/public/store 200; /auth/resume kode palsu -> /auth/error?alasan=tautan_tidak_valid.

## Kasir desktop/tablet dan header mengikuti referensi pemilik (2026-12-13, belum di-commit)

- Header staf (semua peran di tablet/desktop; kasir ponsel tidak berubah): avatar 44 px, nama usaha + pil "Buka · Tutup HH:MM", baris "Nama · Peran" (nama ganda dirapatkan) + " · Mode Kasir Aktif" di /app/pos; kanan: satu pil "Paket · Trial N hari" (`data-testid="plan-badge"`, menggantikan lencana trial dan lencana staf), tombol pil "Ganti Usaha" berikon, "Keluar" berikon. Navigasi tab berbentuk pil, aktif hitam. Latar /app/pos memakai `bg-canvas`.
- Kasir >= 768 px: chip kategori pil + "Menampilkan N menu", pencarian berikon + tombol Tersedia, kartu menu (gambar 4:3, nama, "Kategori · N tersedia", harga mono, tombol + bulat), panel Order detail kartu putih (keadaan kosong berikon tas, ringkasan, Diskon + Diskon %, Catatan, tombol bayar pil hitam). Panel tetap tanpa gulir; logika keranjang/pembayaran tidak diubah.
- Penyimpangan: placeholder "Cari menu..." (bukan "atau kode produk") karena produk belum punya kode; pencarian tetap nama + deskripsi.
- Tes: staff-shell diperbarui (pil "Basic · Trial 1x hari", "Pemilik · Mode Kasir Aktif", pita ponsel sm:hidden). Web 158 lulus, typecheck web lulus, lint web tanpa error. Playwright lokal kopisore 1420x1140 dan 1024x768: aside scrollHeight = clientHeight (526/526), tanpa overflow horizontal.

## Beranda mengikuti referensi pemilik (2026-12-13, belum di-commit)

- Urutan baru: salam besar + ringkasan, pemilih tampilan (pil, tetap 4 tampilan), kartu hitam "Omzet hari ini" (perubahan % dari kemarin dari seri harian; bilah kemajuan terhadap omzet tertinggi 14 hari), kartu putih KPI (transaksi lunas, pesanan aktif + perlu konfirmasi, produk tidak siap/belum HPP) + tombol Mulai transaksi/Tambah stok, grafik omset satu kartu dengan pilihan 7H/14H/6B (menggantikan dua kartu harian/bulanan), lalu Omset semua usaha (multi), Perlu tindakan (baris abu-abu berikon, hitungan merah) dan 10 produk terlaris. Latar /app/home `bg-canvas`.
- Penyimpangan: "Target harian" pada referensi diganti "Tertinggi 14 hari" karena sistem belum punya target omzet; kotak di kanan kartu hitam terpotong di gambar, diisi KPI + aksi cepat yang sebelumnya ada di tampilan Fokus.
- Header ponsel: tombol Ganti Usaha/Keluar hanya ikon (aria-label) dan pil status Buka disembunyikan di bawah sm agar nama usaha tidak tertimpa.
- Tes: web 158 lulus, typecheck dan lint web bersih. Playwright lokal kopisore 1280 px dan 390 px: tanpa overflow horizontal.
- Revisi "sama dengan gambar": urutan salam -> kartu omzet -> grafik -> Perlu tindakan; pemilih tampilan dan Omset semua usaha dipindah ke bawah. Nominal omzet sans (bukan mono), pil "+N% kemarin", batang grafik membulat penuh, tombol aksi Perlu tindakan berupa pil putih ("Isi stok", "Perbaiki"; Konfirmasi pil hitam), teks stok "Stok X menipis / Tersisa N · Batas aman M". Subjudul header selalu "Nama · Mode Kasir Aktif" seperti referensi.
- Revisi 2 dengan gambar referensi lengkap: tombol "Lihat Pesanan (n)" dan "Mulai Transaksi" di kanan salam; baris 3 kartu (Omzet hari ini hitam, Transaksi lunas + rata-rata + chip metode bayar, Produk belum punya HPP/tidak siap + "Atur HPP →"); baris 2 grafik (Omset harian batang 7H/14H, Omset bulanan garis halus SVG 6 bulan + "Bulan ini"); Perlu tindakan ("N tugas"; produk bermasalah digabung satu baris; pesanan menunggu digabung, tombol "Cek Pesanan" ke /app/orders; stok "Isi Stok") dan "Produk terlaris hari ini" (gambar bulat, bilah, jumlah terjual, omzet, "Lihat Laporan").
- API (tambahan, tanpa migrasi): `/dashboard` kpis.paymentMethods [{method,label,count}] dari pesanan lunas hari ini; `/reports/top-products` kini juga mengirim `revenue` (jumlah lineTotal) dan `imageUrl`. Tes baru dashboard-businesses "metode bayar hari ini dan produk terlaris membawa omzet + gambar".
- Penyimpangan: "Target harian" belum ada di sistem, tetap "Tertinggi 14 hari"; Konfirmasi pesanan langsung dari Beranda (Fokus) diganti tombol Cek Pesanan sesuai gambar (Konfirmasi tetap di Pesanan dan tampilan Papan).
- Catatan lingkungan: `TEST_DATABASE_URL` di `.env` lokal menunjuk ke database tes di server Rumahweb (port 3306 tidak terjangkau, P1001); tes API dijalankan dengan TEST_DATABASE_URL ke MariaDB lokal `pos_test`.
- Bukti: api 354/354 (56 file), web 158, typecheck web+api bersih, lint tanpa error. Playwright kopisore 1100 px (3 kartu sebaris, tanpa overflow) dan 390 px (tanpa overflow setelah min-w-0 pada kartu grid).

## Halaman Pesanan baru + Tambah Pesanan (open order dine-in) (2026-12-13, belum di-commit)

- UI Pesanan mengikuti referensi pemilik: judul + "Muat ulang", baris filter (cari no. pesanan/nama di sisi klien, kanal, status, pembayaran, jumlah), daftar kartu (no. mono, kanal, "Open Order", status singkat berwarna, "Meja · Nama", "Pukul HH:MM · N menu · pembayaran", total), panel detail kanan (Rincian Item dengan label "Pesanan Awal/Tambahan · HH:MM", "+ Tambah Pesanan", catatan, status pembayaran, total, Cetak Struk, Bayar & Tutup). Ponsel: detail di lembar bawah. Batal/refund/riwayat tetap lewat modal detail lama ("Aksi lain").
- Open order = DINE_IN + UNPAID + status aktif. "+ Tambah Pesanan" hanya untuk open order -> `/app/pos?tambah=NO`: Kasir menampilkan pita "Menambah pesanan #NO · Meja", menyembunyikan tipe/meja/diskon/catatan, tombol "Tambah ke pesanan" -> `POST /orders/:orderNo/items` -> kembali ke `/app/orders?order=NO`.
- API baru `POST /orders/:orderNo/items` (manage_orders, `addOrderItemsSchema`): tolak 409 bila bukan DINE_IN, sudah selesai/batal, atau tidak UNPAID. Pesanan terkonfirmasi: stok langsung dikonsumsi (CONSUMPTION), orderIngredient di-upsert, HPP bertambah (resep + HPP manual sama seperti konfirmasi). Belum terkonfirmasi: reservasi. Total dihitung ulang dengan diskon pesanan dan tarif toko saat ini; status READY kembali PREPARING agar dapur melihat tambahan; riwayat "Tambahan: ..."; audit. Rute tercakup penjaga tutup buku (`/orders`). `items[].createdAt` dan `lineCount` ditambahkan ke serialisasi.
- Bayar & Tutup: pilih Tunai/QRIS/Kartu -> `/payments`; bila status READY langsung COMPLETED, selain itu tetap di alur dapur (transisi status tidak dilonggarkan).
- Penyimpangan/shortcut: tambah item tanpa kunci idempoten (tombol dikunci saat proses); "N menu" = jumlah baris item.
- Tes: api order-add-items 2 (stok -20 g, HPP +20.000, subtotal 150.000, consumed 30; tolak takeaway dan lunas 409); web orders-page 2; mock useRouter di pos-entitlements dan basic-plan-ui. Gerbang: turbo lint+typecheck 14/14, web 160, api 356/356 (57 file, MariaDB lokal pos_test). Playwright lokal: POS-1026 (Meja 01, 2x Mocha, bayar nanti) -> Tambah Pesanan -> Americano -> kembali, total Rp60.000 -> Rp82.000, item "Tambahan · 13:43".
- Revisi kasus pemilik ("meja 3 pesan Cappuccino, sudah diantar, lalu pesan lagi Orange Espresso Tonic"): pesanan dine-in yang sudah Selesai (diantar) tetapi belum dibayar tetap open order dan bisa ditambah. Tambahan ke pesanan Siap/Selesai membuka lagi status ke Dikonfirmasi ("Baru" di Dapur); `pendingItemSummary` (item dibuat setelah riwayat Siap/Selesai terakhir) ditampilkan di Dapur sebagai "Tambahan: ..." agar item lama tidak dibuat ulang (2026-12-21: baris "Semua item meja" dihapus atas permintaan pemilik; kartu Dapur hanya menampilkan item tambahan). Pil status "Diantar" untuk open order yang Selesai. Bayar & Tutup pada pesanan Selesai cukup mencatat pembayaran.
- Tes: api order-add-items +1 (PREPARING -> READY -> COMPLETED -> tambah -> CONFIRMED, total 100.000, pendingItemSummary hanya item baru); web orders-page +1 (pesanan Selesai belum bayar tetap bisa ditambah). Gerbang: lint+typecheck 14/14, web 161, api 357/357. Playwright: POS-1026 Selesai -> tambah Café Latte -> Dapur kolom Baru "Tambahan: 1× Café Latte".

## Meja & QR mengikuti referensi pemilik (2026-12-13, belum di-commit)

- Judul + "Cetak Semua QR" dan "+ Tambah Meja" (pil), filter area Semua/Indoor/Outdoor, ringkasan "N terisi · N kosong · N nonaktif", kartu meja 4 kolom (mulai 1180 px): nama, pil status (Terisi hijau, Kosong abu, Nonaktif merah; status butuh perhatian seperti Minta bill/Panggil pelayan/Menunggu bayar memakai label API berwarna kuning), "Area · N pesanan · Rp total" / "Siap digunakan" / "Meja ditutup", tombol "Kelola QR" + "Pesanan" (meja terisi) atau ikon mata untuk nonaktif/aktifkan (meja kosong/nonaktif). Kartu nonaktif berlatar abu. Latar halaman bg-canvas.
- Aksi yang tidak ada di gambar dipindah, tidak dihapus: Pratinjau menu dan Nonaktifkan/Aktifkan di modal Kelola QR (Ganti QR tetap di footer modal); Lunasi dan Tutup sesi di footer modal Pesanan meja; permintaan layanan tampil sebagai pil + "Layani" di kartu.
- API: TableDto `currentOrderCount` dan `currentTotal` = pesanan sesi terbuka atau belum dibayar (open order kasir tidak membuat sesi); `orderCount` lama (semua riwayat) tidak diubah. "Terisi" di UI = aktif dan (ada sesi atau currentOrderCount > 0).
- Tes: api order-add-items +1 (orderCount 3, currentOrderCount 2, currentTotal 250.000). Gerbang: lint+typecheck 14/14, web 161, api 358/358. Playwright kopisore 1224 px (4 kolom, Meja 01 Terisi "1 pesanan · Rp190.000", Meja 08 Nonaktif) dan 390 px tanpa overflow.
- Commit 2ca1de2 (header + Beranda), c2e313e (Pesanan + tambah item + Kasir desktop + Dapur), c529b2f (Meja & QR) di branch feat/pos-mobile-settings; dideploy 2026-12-13 14.3x WIB tanpa migrasi/dependensi baru. Gate: lint+typecheck 14/14, web 161, api 358/358. Produksi: /, /masuk, /daftar, /admin/login 200; kopisore /login 522 sekali saat aplikasi memanas lalu 200 (3x); kopisore /api/v1/public/store, /app/orders, /app/tables 200; POST /api/v1/orders/X/items tanpa isi -> 400 (rute terpasang, validasi jalan).

## Laporan = Closing Harian Penjualan (2026-12-15, belum di-commit)

- Menu Laporan kini membuka "Closing Harian Penjualan" mengikuti referensi pemilik: breadcrumb Beranda / Closing Harian, pemilih tanggal, Cetak Rekap (window.print), Simpan Closing Harian, kartu hitam Total Penjualan + kartu per metode (nominal, %, item, transaksi), tabel Penjualan per Item (QRIS/Tunai/Kartu: nominal + pcs, Total Qty, Subtotal, baris Total Closing) dengan filter Semua/per metode, dan bagian laci (modal awal, penjualan tunai masuk, tunai diharapkan, hitung tunai aktual, pil Sesuai/Lebih/Kurang). Laporan lama (ringkasan, kanal, terlaris, waste, pemakaian bahan, rekonsiliasi) tetap ada di tombol "Laporan periode" di bawah (`reports/period-reports.tsx`).
- API baru `GET /reports/daily-closing?date=` (view_reports, `dailyClosingQuerySchema`): pesanan lunas tidak batal yang dibuat pada tanggal lokal toko (definisi sama dengan omzet Beranda), dikelompokkan per nama item dan `order.paymentMethod`; `adjustment` = total pesanan - jumlah baris (diskon pesanan) dan tampil sebagai baris "Diskon & penyesuaian pesanan" bila tidak nol.
- Penyimpangan: tidak ada metode Transfer di sistem (enum CASH/QRIS/CARD), jadi kolom ketiga = Kartu. Pesanan lunas tanpa metode tercatat (data lama) dihitung Tunai. Modal awal laci belum punya penyimpanan, diisi manual tiap closing. Simpan Closing Harian membuat Pencocokan Kas (LACI_KASIR, jumlah = hitung aktual, catatan modal awal + tunai diharapkan); selisih di halaman Pencocokan Kas tetap dihitung dari saldo kas sistem (semua pembayaran dan arus kas), bisa berbeda dari selisih laci di halaman ini.
- Tes: api dashboard-businesses (assert daily-closing: QRIS 60.000/4 item/2 transaksi, Kopi Uji 6 pcs 90.000, tanggal 2020-01-01 kosong); web reports-page 1 (modal 300.000 + tunai 30.000 = 330.000, hitung 325.000 -> "Kurang Rp5.000", filter Tunai, POST /cash-counts LACI_KASIR 325.000). Gerbang: turbo lint+typecheck 14/14, web 162 (27 file), api 358/358 (57 file, MariaDB lokal pos_test). Lokal: GET /api/v1/reports/daily-closing tanpa token 401, /app/reports 200.
- Menunggu pemilik: perlu metode Transfer sungguhan (migrasi enum) dan modal awal laci yang tersimpan per hari?

## Admin tenant: Info (nama, email, alamat) dan Hapus tenant (2026-12-15, belum di-commit)

- Daftar /admin/tenants: tiap baris punya tombol Info, Buka, Hapus. Info membuka modal berisi Nama (nama usaha), Email, Alamat. Hapus membuka modal konfirmasi; tombol "Hapus permanen" baru aktif setelah slug tenant diketik persis.
- API: `GET /admin/tenants/:id` menambah `contact { email, address }`. Email diambil dari akun login pemilik (AccountIdentity lewat StaffIdentity), lalu email staf OWNER, lalu email toko. Alamat dari toko pertama. Isian contoh bawaan profil toko (`DEFAULT_STORE_PROFILE`) dianggap kosong ("-").
- API baru `DELETE /admin/tenants/:id` (hanya peran ADMIN, body `deleteTenantSchema { confirmSlug }`): slug tidak cocok -> 400, tenant tidak ada -> 404. Penghapusan memakai urutan yang dulu hanya ada di helper tes (pesanan, resep, efek modifier, mutasi stok, pembelian, produk, lalu tenant, karena FK RESTRICT diperiksa per baris di InnoDB), dipindah ke `src/lib/delete-tenant.ts` dan dibungkus satu transaksi: gagal di tengah = tidak ada yang terhapus. Helper tes kini mengekspor ulang fungsi ini. Audit admin "Menghapus tenant ..." ditulis tanpa tenantId supaya tetap ada setelah tenant hilang.
- Keputusan: hapus = permanen langsung, tidak menunggu status Berhenti/retensi 60 hari. Akun login global pemilik (AccountIdentity) tidak ikut dihapus; tautannya ke tenant terhapus lewat cascade.
- Tes: api tenant-provisioning +1 (contact email + alamat, slug salah 400 dan tenant masih ada, slug benar 200, tenant/store/staf 0, audit 1, hapus ulang 404); admin-web tenants-page 2 (Info tampil email + alamat; tombol terkunci sampai slug cocok lalu DELETE dengan slug). Config vitest admin-web kini mencakup `app/**/*.test.tsx` dan JSX otomatis. Gerbang: turbo lint+typecheck 14/14, admin-web 7, web 162, api 359/359. Lokal: DELETE tanpa token 401, /tenants 200.

## Cetak Rekap = struk "Laporan Tutup Kasir" (2026-12-15, belum di-commit)

- Mengikuti contoh cetak pemilik (Ayam Geprek Sambel Cenghar, kertas thermal). Tombol Cetak Rekap di Closing Harian membuka pratinjau struk lalu tombol Cetak. Isi struk:
  - kepala toko (nama, alamat, kota, telepon dari `/store`);
  - bagian TRANSAKSI PENJUALAN: Kasir, Waktu Buka, Waktu Tutup, Modal Awal, penerimaan per metode, Total Penerimaan, Saldo Akhir (modal + penerimaan), Transaksi Selesai, Transaksi Belum Terbayar, Total Tunai Sistem (modal + tunai), Total Tunai Aktual, Selisih (minus dalam kurung);
  - bagian PENJUALAN MENU: Produk Terjual (nama A-Z, qty) dan Total Item.
- Cetak memakai `window.print()`: salinan struk di-portal ke body dengan kelas `print-receipt` (lebar 58mm). Saat struk itu ada, CSS print menyembunyikan sisa halaman (selektor `body:has(.print-receipt)`). Halaman lain tidak terpengaruh.
- API daily-closing menambah `unpaidCount` (pesanan tidak batal belum dibayar pada tanggal itu) dan `firstOrderAt` (dipakai sebagai Waktu Buka). Waktu Tutup = saat Cetak Rekap ditekan; Kasir = staf yang login.
- Penyimpangan: belum ada shift kasir, jadi Waktu Buka = pesanan pertama hari itu. Modifier/varian (mis. "+ BBQ sauce") belum dirinci per baris karena laporan dikelompokkan per nama item. Cetak lewat dialog print browser, belum ESC/POS langsung ke printer Bluetooth.
- Tes: api dashboard-businesses (unpaidCount 0, firstOrderAt string; tanggal kosong -> null); web reports-page +1 (struk memuat Total Penerimaan 90.000, Belum Terbayar 1, Tunai Sistem 30.000, Selisih (10.000), Kopi Susu Ujo 6). Gerbang: turbo lint+typecheck 14/14, web 163, admin-web 7, api 359/359. Playwright lokal: pratinjau modal dan PDF 58 mm dari emulasi print berisi struk saja. Percobaan pertama kosong karena spesifisitas CSS, sudah diperbaiki.

## Menu Laporan untuk role Kasir (2026-12-15, belum di-commit)

- `STAFF_ROLE_TABS.CASHIER` kini `pos, orders, kds, tables, rep`; tab Laporan tampil untuk kasir dan halaman /app/reports terbuka.
- Izin baru `view_daily_closing` (OWNER, MANAGER, CASHIER; tidak untuk KITCHEN). Dipakai `GET /reports/daily-closing` menggantikan `view_reports`, sehingga `view_reports` (laporan keuangan, HPP, pencocokan kas) tetap hanya OWNER/MANAGER.
- Kasir di Laporan: Closing Harian dan Cetak Rekap tersedia; Simpan Closing Harian tersembunyi (butuh `manage_cash_counts`); tombol Laporan periode (HPP, kanal, waste, stok) tersembunyi (butuh `view_reports`).
- Catatan: endpoint laporan periode lama (`/reports/summary`, `sales-by-channel`, `top-products`, `waste`, `ingredient-usage`, `stock-reconciliation`) sejak awal hanya `authenticate`, tidak diubah di tugas ini.
- Tes: shared roles +2 (view_daily_closing per role; kasir punya tab rep, dapur tidak); api dashboard-businesses (kasir 200, dapur 403 di daily-closing); web reports-page +1 (kasir: Cetak Rekap ada, Simpan dan Laporan periode tidak ada). Gerbang: turbo lint+typecheck 14/14, shared 110, web 164, api 359/359.

## Closing Harian: tabel per item per metode bayar (2026-12-15, belum di-commit)

- Tabel "Penjualan per Item" mengikuti referensi baru pemilik: satu baris per item per metode bayar (urut item terlaris, lalu QRIS/Tunai/Kartu; metode tanpa penjualan tidak tampil). Kolom: Menu/Produk (foto, nama, harga), Kategori, Total Qty, Pembayaran (pil ikon; Tunai hijau), Subtotal. Footer: Total Closing, total pcs, "N entri", total rupiah (termasuk baris diskon/penyesuaian saat Semua).
- Filter diganti dari metode bayar ke kategori produk (Semua + kategori yang terjual hari itu).
- API daily-closing: tiap baris membawa `category` (kategori produk; item tanpa produk tertaut = "Lainnya").
- Tes: api dashboard-businesses (category Lainnya); web reports-page diperbarui (2 baris Kopi Susu Ujo untuk QRIS dan Tunai, "2 entri", "6 pcs", filter Makanan -> 0 entri, Kopi -> 2 baris). Gerbang: turbo lint+typecheck 14/14, web 164, api 359/359. Playwright lokal 13 Des 2026: 8 entri, filter Non-coffee/Coffee/Desserts, 390 px tanpa overflow.

## Cetak Rekap: Produk Terjual per kategori (2026-12-15, belum di-commit)

- Bagian PENJUALAN MENU di struk Laporan Tutup Kasir kini dikelompokkan per kategori: judul `[KATEGORI]` tebal dengan total qty kategori, lalu item A-Z di bawahnya; kategori urut A-Z. Pengelompokan memakai Map, bukan `Object.groupBy`, agar jalan di browser kasir lama.
- Tes: web reports-page (struk memuat "[KOPI]6" dan "Kopi Susu Ujo6"). Gerbang: turbo lint+typecheck 14/14, web 164. API tidak berubah. Playwright lokal 13 Des 2026: PDF 58 mm berisi [COFFEE] 4, [DESSERTS] 2, [NON-COFFEE] 3, Total Item 9.

## Kasir: tipe pesanan Online Food + platform (2026-12-15, belum di-commit)

- Order detail Kasir (panel desktop dan lembar ponsel): tipe pesanan bertambah "Online Food". Saat dipilih, kotak "Tanpa meja" diganti dropdown platform GoFood/GrabFood/ShopeeFood (bawaan GoFood). Subjudul jadi "Online Food · GrabFood".
- Data: migrasi baru `20261215100000_online_food_orders` (dibuat dengan `prisma migrate diff` dari schema HEAD): `orders.type` enum + `ONLINE`, kolom baru `orders.online_platform ENUM('GOFOOD','GRABFOOD','SHOPEEFOOD') NULL`. Migrasi lama tidak diubah. Diterapkan ke DB lokal dan pos_test.
- Shared: `ORDER_TYPES` + `ONLINE` (label "Online Food"), `ONLINE_PLATFORMS`/`ONLINE_PLATFORM_LABELS`. `createOrderSchema.onlinePlatform`: wajib untuk ONLINE, hanya dari kanal POS, dan ditolak untuk tipe lain.
- API: `createOrder` menyimpan platform (hanya bila ONLINE). Serialisasi order dan ringkasan membawa `onlinePlatform`, dan `typeLabel` pesanan online = nama platform (GoFood/GrabFood/ShopeeFood), sehingga Pesanan, Dapur, dan struk langsung menampilkannya tanpa ubahan UI lain.
- Penyimpangan / belum dikerjakan: metode bayar tetap pilihan kasir biasa (Tunai/QRIS/Kartu/Bayar nanti). Belum ada metode "dibayar platform" atau potongan komisi, jadi di Closing Harian pesanan online masuk ke metode yang dipilih kasir. Belum ada kolom nomor order platform atau nama driver.
- Tes: api order-add-items +1 (ONLINE + GRABFOOD -> 200, typeLabel "GrabFood", tanpa meja; ONLINE tanpa platform 400; TAKEAWAY dengan platform 400); web pos-entitlements +1 (pilih Online Food -> dropdown platform muncul, ShopeeFood, subjudul, POST /orders membawa type ONLINE + onlinePlatform SHOPEEFOOD). Gerbang: turbo lint+typecheck 14/14, shared 110, web 165, api 360/360. Playwright lokal 1420 px: Order detail "Online Food · GrabFood" dengan dua dropdown.
- Deploy: butuh `prisma migrate deploy` di server sebelum aplikasi baru jalan (lihat docs/deploy-cpanel.md).

## Kasir: ringkasan, diskon, catatan pindah ke popup pembayaran (2026-12-15, belum di-commit)

- Atas permintaan pemilik, blok ringkasan (Total item, Subtotal, Diskon, layanan/pajak/pembulatan bila ada, Total pembayaran), input Diskon + "Diskon %", dan Catatan pesanan dipindah dari panel Order detail ke popup "Lanjut ke pembayaran", di atas pilihan metode pembayaran. Kotak total lama di popup dihapus karena sudah ada di ringkasan.
- Berlaku untuk panel desktop dan lembar ponsel; Order detail kini hanya berisi tipe/meja, daftar item, dan tombol "Lanjut ke pembayaran Rp...". Mode tambah pesanan tidak berubah (langsung menambah tanpa popup). Helper `SheetRow` yang tak terpakai dihapus.
- Tes: web pos-entitlements (ponsel) disesuaikan: lembar order tidak lagi memuat "Total pembayaran"; setelah Takeaway lalu Lanjut ke pembayaran, popup memuat Total pembayaran Rp28.000, Diskon persen, dan Catatan pesanan. Gerbang: turbo lint+typecheck 14/14, web 165. Playwright lokal 1420 px: panel berisi item + tombol, popup berisi ringkasan, diskon, catatan, dan metode.

## Kasir: metode pembayaran Komplimen (2026-12-17, belum di-commit)

- Keputusan pemilik (ditanyakan langsung, belum ada di dokumen): omzet Rp0 tetapi HPP tetap dihitung; stok/bahan tetap terpotong; semua kasir boleh memilih asal mengisi alasan; bisa dinyalakan/dimatikan di Pengaturan > Metode pembayaran kasir, bawaan mati.
- Data: migrasi baru `20261217100000_compliment_payment` menambah `COMPLIMENT` ke enum `orders.payment_method` dan `payments.method`. Migrasi lama tidak diubah. Diterapkan ke DB lokal dan pos_test. Default kolom JSON `store_settings.payment_methods` tidak diubah; kunci `COMPLIMENT` yang tidak ada dibaca sebagai mati (`paymentMethodsValue`).
- Shared: `PAYMENT_METHODS` + `COMPLIMENT` (label "Komplimen"), `DEFAULT_STORE_SETTINGS.paymentMethods.COMPLIMENT=false`, `storeSettingsSchema.paymentMethods.COMPLIMENT` default false. `createOrderSchema.complimentReason` (maks 160 karakter): wajib bila COMPLIMENT, dan COMPLIMENT hanya dari kanal POS.
- API `createOrder`: COMPLIMENT ditolak 400 bila tidak aktif di pengaturan toko (dicek di server, bukan hanya UI). Omzet nol dengan diskon 100% (dipakai `computeOrderTotals` yang sama, jadi layanan/pajak ikut nol). Pesanan langsung PAID dengan baris payment Rp0 metode COMPLIMENT. Stok dan HPP mengikuti alur konfirmasi biasa. Alasan masuk riwayat status ("Pesanan dibuat sebagai komplimen: ...") dan audit (`metadata.complimentReason`).
- Laporan: Closing Harian menambah metode Komplimen (kartu, kolom per item, baris struk). Nilai item komplimen tampil di kolomnya, sedangkan selisihnya ke total masuk "penyesuaian" seperti diskon. Kas sistem tidak berubah karena nominal payment Rp0. Kartu ringkasan Laporan jadi 5 kolom di layar lebar.
- Kasir: tombol Komplimen tampil hanya bila aktif. Saat dipilih, ringkasan menampilkan "Komplimen (100%)" dan Total Rp0, kolom "Alasan komplimen" muncul, dan Konfirmasi order nonaktif sampai alasan diisi. Toggle Pengaturan muncul otomatis dari `PAYMENT_METHODS`.
- Penyimpangan / batas: Komplimen hanya saat membuat pesanan di kasir. Pesanan "Bayar nanti" yang sudah ada tidak bisa diubah jadi komplimen (`recordPaymentSchema` tetap CASH/QRIS/CARD), begitu juga pembayaran QR publik.
- Tes: api compliment-payment +3 (nonaktif -> 400 "komplimen tidak aktif"; tanpa alasan -> 400; dengan alasan -> 200, subtotal 50.000, total 0, PAID, label Komplimen, hppAmount 10.000, stok -10, audit metadata, daily-closing COMPLIMENT amount 0 transaksi 1 dan CASH 0); api dashboard-businesses diperbarui untuk kolom COMPLIMENT 0 (perubahan bentuk laporan yang disengaja); web pos-entitlements +1 (tersembunyi saat mati; aktif -> "Komplimen (100%)", Total Rp0, Konfirmasi nonaktif tanpa alasan, POST membawa paymentMethod COMPLIMENT + complimentReason).
- Gerbang: turbo lint+typecheck 7/7 + 7/7, build root 6/6, shared 110, ui 5, admin-web 7, web 166, api 363/363. Percobaan pertama: 1 tes api gagal karena kolom baru di laporan, dan tes web baru gagal karena tipe DINE_IN tanpa meja; keduanya diperbaiki sekali.
- Tes dijalankan ke MariaDB lokal `pos_test` (kontainer pos-db) dengan TEST_DATABASE_URL di-override saat run. `TEST_DATABASE_URL` di `.env` menunjuk ke server remote yang tidak terjangkau (P1001).
- Menunggu pemilik: deploy butuh `prisma migrate deploy` sebelum aplikasi baru jalan; Komplimen perlu dinyalakan per toko di Pengaturan.

## Perbaikan: toggle metode pembayaran di Pengaturan gagal "Validasi input gagal" (2026-12-17, belum di-commit)

- Laporan pemilik: mengaktifkan Komplimen di Pengaturan menampilkan "Validasi input gagal". Log API: PATCH /api/v1/store/settings -> 400.
- Akar masalah (bug lama, bukan dari tugas Komplimen): `settingsMutation` di halaman Pengaturan menyusun body per field dan tidak pernah menyertakan `paymentMethods`, sehingga body `{}` ditolak oleh refine "Tidak ada perubahan". Semua toggle metode bayar (QRIS, Kartu, Bayar nanti, Komplimen) terdampak sejak awal.
- Perbaikan: satu baris spread `paymentMethods` di body PATCH. API tidak diubah.
- Bukti: curl PATCH /api/v1/store/settings `{"paymentMethods":{...,"COMPLIMENT":true}}` lewat proxy kopisore.localhost:3000 -> `{"success":true,...,"paymentMethods":{"CASH":true,"QRIS":true,"CARD":true,"UNPAID":true,"COMPLIMENT":true}}`. Catatan: request ini sekaligus menyalakan Komplimen untuk toko kopisore di DB lokal.
- Tes: web settings-payment-methods +1 (klik toggle "Metode Komplimen" -> PATCH /store/settings dengan body `{ paymentMethods: {..., COMPLIMENT: true} }`). Gerbang: turbo lint+typecheck 7/7 + 7/7, build root 6/6, shared 110, ui 5, admin-web 7, web 167, api 363/363 (tes ke pos_test lokal). Tes baru gagal sekali karena fixture kurang `operatingStatus`, lalu diperbaiki.

## Pesanan: ubah dan hapus item lewat popup Rincian Item (2026-12-17, belum di-commit)

- Keputusan pemilik: berlaku untuk pesanan belum dibayar dan lunas (dengan refund); stok item yang dikurangi/dihapus selalu dikembalikan; yang bisa diubah jumlah + catatan item; staf pesanan boleh, alasan wajib.
- Keputusan desain (turunan, dicatat agar bisa ditinjau): pesanan lunas hanya bisa dikurangi/dihapus, tidak ditambah (tidak ada alur tagih ulang). Refund sebagian tetap butuh izin lama `refund_order` (pemilik/manajer); kasir mendapat 403 dan popup menjelaskannya. Izin refund tidak diperluas. Item terakhir tidak bisa dihapus (pakai batal/refund pesanan). Ubah modifier = hapus lalu tambah item.
- API: `PATCH /orders/:orderNo/items/:itemId` body `{ quantity (0 = hapus), note, reason }`, izin `manage_orders`. Rute di bawah `/orders` otomatis ikut penjaga tutup periode (`ORDER_MUTATION_PATHS`). Audit: "Item pesanan X diubah" / "Item dihapus dari pesanan X" dengan metadata itemId, quantity, reason, refundAmount. Riwayat status: "Ubah item Kopi 3× → 1×: alasan", "Hapus item 2× Kopi: alasan", "Ubah catatan Kopi: alasan".
- Service `updateOrderItem`: total dihitung ulang dengan `computeOrderTotals` (diskon pesanan tetap; komplimen tetap Rp0). Tambah jumlah memakai `prepareLines` + `checkAndLockStock` dan helper baru `takeOrderStock` (diekstrak dari `addOrderItems`, perilaku sama). Kurangi/hapus: kebutuhan bahan dari resep + efek modifier saat ini, dibatasi jumlah yang tercatat di `order_ingredients`; terkonfirmasi -> REVERSAL ke `currentStock` dan HPP turun, belum -> RELEASE reservasi. Lunas: selisih total jadi baris payment `REFUNDED` ke metode bayar asal, sama dengan refund penuh, jadi kas sistem dan omzet Closing Harian ikut turun.
- Web: baris Rincian Item jadi tombol ("Ubah item X") selama pesanan belum batal dan berstatus belum dibayar/lunas. Popup: stepper jumlah (+ terkunci untuk pesanan lunas), catatan item, alasan wajib, Hapus item, Simpan; info stok kembali / refund ke metode asal; toast menyebut nominal refund.
- Penyimpangan / batas: pengembalian stok memakai resep produk saat ini (komentar `shortcut:` di kode). Bila resep berubah sejak pesanan dibuat, jumlah dibatasi bahan yang tercatat di pesanan. Tarif layanan/pajak dihitung ulang dengan pengaturan saat ini, sama seperti Tambah Pesanan.
- Tes: api order-item-edit +4 (belum dibayar 3->1: total 50.000, HPP 10.000, stok +20, lalu 1->2 + catatan: total 100.000, HPP 20.000, riwayat "Ubah item Kopi E2E 3× → 1×: Salah input"; hapus item tanpa alasan 400, dengan alasan stok +20, item terakhir ditolak; lunas: tambah ditolak "hanya dapat dikurangi", kasir 403, pemilik 2->1 -> refund CASH 50.000, tetap PAID, stok +10; kasir boleh mengubah pesanan belum dibayar). Web orders-page +3 (popup + PATCH body; Hapus item nonaktif untuk item terakhir; lunas: + terkunci, info refund QRIS, tanpa izin refund Simpan nonaktif) dan mock `useAuth` ditambahkan ke tes lama.
- Bukti curl: `PATCH /api/v1/orders/XXX/items/<uuid>` tanpa reason lewat kopisore.localhost:3000 -> `VALIDATION_ERROR` di `/reason` (rute aktif).
- Gerbang: turbo lint+typecheck 7/7 + 7/7, build root 6/6, shared 110, ui 5, admin-web 7, web 170, api 367/367 (pos_test lokal). Percobaan pertama: 1 tes api baru gagal karena urutan item dengan createdAt sama tidak pasti (kesalahan tes); diperbaiki sekali dengan memilih item menurut jumlah.

## Kasir boleh refund (2026-12-17, belum di-commit)

- Keputusan pemilik: kasir boleh refund, baik refund penuh (tombol Refund di detail pesanan) maupun refund sebagian lewat ubah/hapus item pesanan lunas. Ini menggantikan keputusan turunan di entri sebelumnya ("refund tetap pemilik/manajer").
- Perubahan: `STAFF_PERMISSIONS.CASHIER` + `refund_order`. Dapur tetap tanpa izin refund. Alasan tetap wajib dan tercatat di audit/riwayat. Pesan 403 dan popup tidak lagi menyebut "pemilik/manajer".
- Risiko yang perlu diketahui pemilik: kasir kini bisa mencatat refund tunai tanpa persetujuan atasan; pantau lewat audit log dan baris refund di Closing Harian.
- Tes: shared roles +4 (refund_order per role: OWNER/MANAGER/CASHIER true, KITCHEN false); api order-item-edit diperbarui (kasir mengurangi item pesanan lunas 2->1 -> 200, refund CASH 50.000). Gerbang: turbo lint+typecheck 7/7 + 7/7, build root 6/6, shared 114, ui 5, admin-web 7, web 170, api 367/367 (pos_test lokal).

## Laporan: tombol Buka/Tutup Outlet (2026-12-18, belum di-commit)

- Keputusan pemilik: tombol on/off manual yang menghentikan semua pemesanan (kasir, QR meja, website) dan mengalahkan jam operasional; tanpa modal awal atau shift. Boleh ditekan pemilik, manajer, kasir (bukan dapur).
- Data: migrasi baru `20261217110000_outlet_closed` menambah `store_settings.outlet_closed BOOLEAN NOT NULL DEFAULT false`. Migrasi lama tidak diubah. Diterapkan ke DB lokal dan pos_test.
- Shared: izin baru `toggle_outlet` (OWNER, MANAGER, CASHIER); `outletStatusSchema { open }`; `StoreSettingsValue.outletClosed` (default false).
- API: `PATCH /store/outlet { open }` (izin `toggle_outlet`, audit "Outlet dibuka"/"Outlet ditutup") mengembalikan store. `getOperatingStatus`/`storeIsOpen` menganggap toko tutup saat `outletClosed`, sehingga badge "Tutup" di header staf ikut berubah. `assertOutletOpen` (403 `STORE_CLOSED`, "Outlet sedang tutup...") dipanggil di `assertStoreOpen` (semua rute publik QR/website), `createOrder`, `addOrderItems`, dan `updateOrderItem` saat jumlah bertambah. Pembayaran, status dapur, batal/refund pesanan yang sudah ada tetap jalan.
- Web /app/reports: tombol "Tutup Outlet" (konfirmasi modal) / "Buka Outlet" di samping Cetak Rekap untuk staf dengan `toggle_outlet`, plus banner merah saat outlet tutup. Data `/store` kini selalu dimuat di halaman ini (sebelumnya hanya saat Cetak Rekap).
- Tes: api outlet-status +2 (kasir tutup -> 200, outletClosed true, isOpen false; POST /orders 403 STORE_CLOSED; tambah item 403; GET /public/menu 403 STORE_CLOSED; pesanan lama tetap bisa dibayar 200; audit "Outlet ditutup"; buka lagi -> POST /orders 200; dapur 403). Shared roles +4 (toggle_outlet per role). Web reports-page +2 (Tutup Outlet -> konfirmasi -> PATCH `{open:false}` -> tombol Buka Outlet + banner; tanpa izin tombol tidak tampil). Fixture `/store` di tes lama reports-page disamakan dengan bentuk API asli (ada `settings`), karena halaman kini membaca `settings.outletClosed`. Ini perbaikan 1/2 dan tidak melonggarkan assertion.
- Gerbang: turbo lint+typecheck 7/7 + 7/7, build root 6/6, shared 118, ui 5, admin-web 7, web 172. API 368/369: GAGAL 1 tes lama `assets.test.ts > identitas aset = kewajiban + ekuitas pada beberapa tanggal posisi` (isBalanced false), diulang terpisah tetap gagal; dengan TZ=UTC gagal 3 tes di file yang sama.
- Analisis kegagalan: suite dijalankan 00:02 WIB 18 Des (UTC masih 17 Des). Tes memakai tenant bersama kopisore dan tanggal lokal "kemarin/hari ini", sedangkan perhitungan kas/neraca memakai batas hari tanggal UTC; jendela 00:00–07:00 WIB membuat neraca tidak seimbang. Tidak ada file keuangan/aset/pinjaman/kas yang berubah di tugas ini (`git diff --name-only` tanpa kecocokan), dan tes yang sama lulus di 4 suite penuh sebelumnya pada siang hari 17 Des. Tidak diperbaiki karena di luar tugas, dan tes tidak dilonggarkan.
- Menunggu pemilik: jalankan ulang suite API setelah 07:00 WIB untuk konfirmasi, dan putuskan apakah bug batas hari (WIB vs UTC) di laporan keuangan dijadikan tugas tersendiri. Deploy butuh `prisma migrate deploy`.

## Perbaikan: batas hari WIB vs UTC di keuangan (2026-12-20, belum di-commit)

- Akar masalah 1 (penyebab tes `assets.test.ts > identitas aset` gagal pukul 00:02 WIB 18 Des): seed membuat entri modal `SETORAN_PERSEDIAAN_AWAL` dengan `date: new Date()` di kolom DATE, sehingga Prisma menyimpan tanggal UTC. Antara 00:00–07:00 WIB tanggal itu jatuh ke "kemarin", sedangkan mutasi stok `OPENING_BALANCE` (timestamp) jatuh ke "hari ini" WIB. Neraca per kemarin jadi berisi modal 317.950 tanpa persediaannya. Hasilnya `isBalanced` false. Global setup menjalankan seed ulang, jadi tes tetap gagal saat diulang terpisah.
- Akar masalah 2 (bug produk): `computeSystemCash` (kas sistem di Pencocokan Kas) memotong pembayaran di tengah malam UTC. Pembayaran 00:00–07:00 WIB terhitung ke hari sebelumnya, sehingga selisih kas tidak cocok dengan kas di Neraca. Laporan keuangan sendiri sudah memakai batas hari lokal toko (`endOfLocalDateExclusive`).
- Perbaikan: seed memakai tanggal hari ini di Asia/Jakarta untuk entri modal itu. `computeSystemCash` menerima `timezone` dan memotong pembayaran dengan `endOfLocalDateExclusive(date, timezone)`. Satu-satunya pemanggilnya, rute POST /cash-counts, mengirim zona waktu toko. Kolom DATE lain (beban, pembelian, modal, aset, pinjaman) sudah diisi tanggal lokal dari klien, jadi tidak diubah.
- Reproduksi: identitas neraca diuji dengan jam palsu 00:02 WIB lalu lulus, karena Prisma memakai waktu asli. Kegagalan dilacak dari data seed: probe neraca 16–20 Des di pos_test menunjukkan persediaan awal 317.950 = modal 317.950. Ekspresi tanggal seed dicek: pada 2026-12-17T17:02Z tanggal UTC 2026-12-17, tanggal seed 2026-12-18.
- Tes: api cash-counts +1 "kas sistem memotong pembayaran di akhir hari WIB, bukan tengah malam UTC" (pembayaran 2025-06-15T18:00Z = 16 Juni 01:00 WIB; pencocokan kas 15 Juni dengan nominal = kas Neraca -> selisih 0). Tanpa perbaikan tes ini gagal "expected -12345 to be close to +0", dengan perbaikan lulus 11/11.
- Gerbang: turbo lint+typecheck 14/14, build root 6/6, shared 118, ui 5, admin-web 7, web 172, api 370/370 (pos_test lokal, dijalankan 18:3x WIB).
- Batas: tes `identitas aset` hanya terbukti lulus di luar jendela tengah malam. Bukti untuk jendela 00:00–07:00 WIB berupa analisis dan cek ekspresi, bukan run nyata pada jam itu.
- Menunggu pemilik: jalankan suite API sekali di antara 00:00–07:00 WIB untuk konfirmasi. Data seed yang sudah ada di server tidak diubah (seed hanya membuat entri bila belum ada).

## Kasir: tampilan popup "Lanjut ke pembayaran" mengikuti desain (2026-12-20, belum di-commit)

- Perubahan tampilan saja di `apps/web/app/app/pos/page.tsx`; logika, API, dan data tidak berubah.
- Judul diberi badge konteks pesanan, mis. "Dine-in · Meja 05", memakai label yang sama dengan panel Order detail (diekstrak ke `orderContextLabel`, duplikat dihapus).
- Kartu ringkasan rounded-2xl: "Total item" ditulis "N item", total pembayaran 22px bold.
- Input Diskon dan Catatan diberi ikon. Ada judul "Metode pembayaran" dan "Dipilih: X" di kanan.
- Tombol metode: ikon SVG per metode (pola sama dengan halaman Laporan). Metode terpilih hitam dengan ikon centang. Komplimen lebar penuh dengan latar merah muda dan pill "Gratis · 100%" (aria-hidden, supaya nama tombol tetap "Komplimen").
- Footer: tombol Kembali dan Konfirmasi order berbentuk pil; Konfirmasi order diberi ikon centang.
- Tes: tidak ada tes baru (perubahan tampilan). pos-entitlements sempat gagal 1 kali karena nama tombol aksesibel menjadi "Komplimen Gratis · 100%"; diperbaiki dengan aria-hidden pada pill (perbaikan 1/2, assertion tidak diubah).
- Gerbang: turbo lint+typecheck 14/14, build root 6/6, shared 118, ui 5, admin-web 7, web 172, api 370/370.
- Belum dicek di browser.

## Produk & HPP: QTY jual per produk, tombol Edit dan Hapus (2026-12-20, belum di-commit)

- Keputusan pemilik: QTY adalah stok nyata (berkurang saat terjual, ditolak saat kurang, kembali saat batal/item dikurangi) dan hanya berlaku untuk paket tanpa Inventori (Basic). QTY wajib saat membuat produk; produk lama yang kosong dianggap habis. Hapus = nonaktifkan dan sembunyikan (API DELETE lama).
- Data: migrasi baru `20261220100000_product_stock_qty` menambah `products.stock_qty INT NULL`. Migrasi lama tidak diubah. Diterapkan ke DB dev lokal (`pnpm db:migrate`) dan pos_test.
- Shared: `stockQtySchema` (int 0..1.000.000, nullable) di create/update produk.
- API: POST /products di paket Basic tanpa `stockQty` -> 400 "QTY produk wajib diisi.". PATCH meneruskan `stockQty`. Produk Basic: `capacity` = QTY, `stockStatus` dari QTY (kosong/0 = OUT, <=3 = LOW). Menu publik QR/website memakai aturan yang sama (`serializeProductPublic` kini menerima fitur paket).
- Order: `takeProductQty` (updateMany atomik `stockQty >= qty`, gagal -> 409 "Stok X tidak mencukupi.") dipanggil di createOrder, addOrderItems, dan updateOrderItem saat jumlah bertambah. `returnProductQty` dipanggil saat item dikurangi/dihapus, dan saat batal bila pesanan belum dikonfirmasi atau `returnStock` true (sama dengan aturan bahan). Refund penuh tidak mengembalikan QTY (sama dengan stok bahan).
- Web: QTY di popup Produk baru (Basic, wajib, tombol Buat produk nonaktif sampai diisi). Kolom QTY di daftar. Tombol HPP diganti Edit: popup lengkap nama, harga, kategori, deskripsi, URL gambar, HPP, QTY lewat PATCH. Form dipakai bersama lewat komponen `ProductFields`. Tombol Hapus untuk semua paket, dengan konfirmasi, memanggil DELETE. Produk nonaktif disembunyikan dari daftar.
- Tes: api product-stock-qty +4 (QTY wajib 400/200, PATCH 2 -> LOW, list capacity 2; jual 2 dari 3 -> 1, pesan 2 -> 409 "Stok Teh tidak mencukupi" dan QTY tetap 1, batal -> 3, jual 3 -> 0 dan OUT; ubah item 2->5 -> QTY 5, hapus item -> 10; produk QTY null -> OUT dan pesanan 409). Web products-qty-edit +3 (QTY wajib + body stockQty 12 + kolom QTY; Edit terisi QTY 7 -> PATCH stockQty 20; Hapus konfirmasi -> DELETE, produk nonaktif tidak tampil).
- Perubahan tes lama karena spesifikasi baru, assertion tidak dilonggarkan: fixture produk Basic di basic-plan-finance (3) dan basic-plan-gates (3) diberi `stockQty: 100`, dan ekspektasi `capacity: null` jadi `capacity: 100` (perbaikan 1/2 api). basic-plan-ui: tombol "HPP" kini diharapkan tidak ada, diganti tombol "Edit ..." (perbaikan 1/2 web).
- Gerbang: turbo lint+typecheck 14/14, build root 6/6, shared 118, ui 5, admin-web 7, web 175, api 374/374.
- Bukti curl: GET /api/v1/products?limit=1 (kopisore, paket dengan Inventori) -> success true, `stockQty: null`, stockStatus AVAILABLE (QTY diabaikan di paket dengan resep).
- Batas: komentar `shortcut:` di cancelOrder. Paket dibaca saat batal, bukan saat pesanan dibuat, jadi pesanan yang melintasi ganti paket bisa salah mengembalikan QTY. Edit/Hapus belum dicek di browser.
- Menunggu pemilik: RISIKO DEPLOY. Semua produk tenant Basic yang sudah ada akan berstatus Habis dan tidak bisa dijual sampai QTY-nya diisi lewat Edit. Ini sesuai keputusan "kosong = stok habis"; beri tahu tenant Basic sebelum deploy. Deploy butuh `prisma migrate deploy`.

## Deploy 2026-12-20: Closing Harian, Komplimen, edit item, Buka/Tutup Outlet, QTY Basic

- Commit 16fee18 di branch `feat/closing-komplimen-qty` (di-push ke origin; belum di-merge ke main). CHANGELOG.md baru.
- Gerbang sebelum commit: turbo lint+typecheck 14/14, build root 6/6, shared 118, ui 5, admin-web 7, web 175, api 374/374. `scripts/build-deploy.sh .env.production` lulus (paket 35 MB, tanpa file .env).
- Backup DB produksi sebelum migrasi: `~/backups-pos/pos-20261220T123723Z-pre-deploy.sql.gz` (67 CREATE TABLE).
- Insiden (sekitar 19.40–19.46 WIB, ±6 menit): urutan deploy mengekstrak paket dan me-restart aplikasi sebelum migrasi berhasil. `prisma generate` lalu `migrate deploy` gagal (panik thread, kemudian `spawn EAGAIN`: kuota proses akun habis selama aplikasi jalan). Kode baru jalan di skema lama: /masuk 502, /api/v1/public/store 500. Generate diulang dengan batas thread dan berhasil. Schema engine tetap EAGAIN, jadi 4 migrasi (`online_food_orders`, `compliment_payment`, `outlet_closed`, `product_stock_qty`) dijalankan lewat klien mysql dan dicatat di `_prisma_migrations` dengan checksum sha256 file. Kolom `products.stock_qty`, `store_settings.outlet_closed`, dan `orders.online_platform` terverifikasi ada. Panduan `docs/deploy-cpanel.md` ditambah catatan urutan dan cara ini.
- Produksi setelah restart: /, /masuk, /daftar, /admin/login, kopisore /login, /api/v1/public/store, /app/reports, /app/products semua 200. PATCH /api/v1/store/outlet tanpa body -> 400 (rute terpasang).
- Menunggu pemilik: produk tenant Basic yang sudah ada kini Habis sampai QTY diisi lewat Edit. Komplimen perlu dinyalakan per toko. Merge `feat/closing-komplimen-qty` ke main bila disetujui.

## 2026-12-21 — Kasir: seluruh card produk bisa di-tap

- Perubahan: `apps/web/app/app/pos/page.tsx`, kedua tata letak (list mobile dan grid desktop). Card diberi `relative`, dan tombol `+` diberi `after:absolute after:inset-0` sehingga area tap tombol menutupi seluruh card.
- Keputusan desain: pola stretched link. Tetap satu tombol dengan aria-label `Tambah {nama}` (tidak ada tombol bersarang atau handler ganda). Produk Habis tetap tidak bisa di-tap karena tombolnya disabled.
- Gerbang: lint dan typecheck lulus, build root 6/6, web 175, api 374, shared 118, ui 5, admin-web 7.
- Belum dicek: perilaku di perangkat sentuh sungguhan (hanya diverifikasi lewat build dan tes).

## 2026-12-21 — Batal pesanan lunas: refund otomatis

- Temuan (uji di pos_test): pesanan lunas yang dibatalkan tetap berstatus bayar Lunas dengan pembayaran PAID. Laporan penjualan mengabaikan pesanan batal, sementara kas sistem tetap menghitung uangnya, sehingga kas dan penjualan tidak cocok. Refund harus diingat sebagai langkah kedua.
- Keputusan pemilik: batal + refund otomatis.
- Perubahan: `recordFullRefund` di `apps/api/src/lib/order-service.ts` dipakai oleh `refundOrder` dan `cancelOrder`. Pesanan PAID dengan total > 0 yang dibatalkan mencatat Payment REFUNDED sebesar total (total sudah dikurangi refund sebagian dari ubah item), paymentStatus REFUNDED, riwayat "alasan · refund Rp X", dan audit "(refund otomatis)". Komplimen (Rp0) dilewati. Batal ulang tidak membuat refund ganda.
- UI `order-detail-modal.tsx`: untuk pesanan lunas, tombol menjadi "Batalkan & refund Rp X" disertai peringatan untuk mengembalikan uang ke pelanggan.
- Izin (keputusan pemilik): `cancel_order` kini untuk Pemilik, Manajer, dan Kasir (sebelumnya hanya Pemilik dan Manajer; tombol Batalkan sudah tampil untuk kasir tapi API menolak 403). Dapur tetap ditolak. Ketiga peran juga punya `refund_order`.
- Tes baru: `apps/api/test/cancel-paid-order.test.ts` (5: kasir boleh batal dan dapur 403, refund penuh dan tanpa refund ganda, sisa bayar setelah refund sebagian = 0, belum bayar tanpa refund, komplimen tanpa baris refund); `apps/web/components/staff/order-detail-cancel.test.tsx` (2); `roles.test.ts` +4 kasus cancel_order.
- Gerbang: lint dan typecheck 7/7, build root 6/6, api 379, web 177, shared 122, ui 5, admin-web 7.
- Tidak diubah: QTY Basic atau stok bahan tetap hanya kembali bila "Bahan belum terpakai, kembalikan stok" dinyalakan (default mati). Pesanan yang sudah batal tapi masih Lunas sebelum perubahan ini tidak diperbaiki otomatis; bisa direfund manual dari detail pesanan.

## 2026-12-21 — Pesanan: badge Dibatalkan lebih jelas

- Keputusan pemilik: badge Dibatalkan dibuat lebih jelas (bukan tombol batal langsung atau tab filter).
- Perubahan `apps/web/app/app/orders/page.tsx`: badge Dibatalkan merah pekat (`bg-out text-white`), dibedakan dari Menunggu yang merah muda. Di daftar, judul dan total pesanan batal dicoret dan diabukan. Panel detail memakai badge yang sama. Modal detail sudah merah (`orderStatusTone` = out).
- Tanpa tes baru (hanya kelas tampilan). Gerbang: lint dan typecheck 7/7, build root 6/6, api 379, web 177, shared 122, ui 5, admin-web 7.

## 2026-12-21 — Add-on Meja & QR untuk tenant (toggle admin)

- Keputusan pemilik: Meja & QR bisa dipakai paket Basic lewat toggle di Dashboard Tenant (admin-web), per tenant.
- Migrasi baru `20261221100000_tenant_qr_addon`: kolom `tenants.qr_addon BOOLEAN NOT NULL DEFAULT false`.
- `getEntitlements`: fitur `qr` aktif bila paket berisi `qr` atau `tenant.qrAddon`. Semua gerbang yang ada mengikuti otomatis: `/tables` (API), Dine-in dan meja di Kasir, QR meja publik, dan menu Meja & QR.
- API `PATCH /admin/tenants/:id/features` `{ qr: boolean }`, hanya admin peran ADMIN. Mencatat audit admin sebelum/sesudah dan membersihkan cache entitlements. `GET /admin/tenants/:id` menambah `addons: { qr }`.
- Admin-web detail tenant: kartu "Meja & QR" dengan switch di bawah Fitur aktif. Untuk paket yang sudah berisi `qr` (Expert), switch menyala, terkunci, dan berlabel "Sudah termasuk paket ini."
- Tes: `apps/api/test/tenant-qr-addon.test.ts` (2: Basic 402 di /tables, aktifkan lalu entitlements qr true dan buat meja 200, matikan lalu 402 lagi; body tanpa qr 400); `tenants-page.test.tsx` +2 (PATCH dikirim; terkunci untuk paket berisi qr). Perbaikan 1/2: ekspektasi tes saya 403, padahal gerbang fitur API memang 402.
- Gerbang: lint dan typecheck 7/7, build root 6/6, api 381, web 177, shared 122, ui 5, admin-web 9.
- Catatan: tidak ada tagihan tambahan untuk add-on (tidak diminta). Mematikan add-on tidak menghapus meja yang sudah dibuat; meja hanya tersembunyi sampai diaktifkan lagi. Perlu migrasi di produksi saat deploy (migrasi dulu, baru restart).

## 2026-12-21 — Satu open order per meja dari kasir

- Laporan pemilik: Meja 01 sudah punya open order, lalu kasir memilih Dine-in Meja 01 lagi dan terbentuk pesanan kedua dengan nomor berbeda. Penyebab: Kasir selalu memanggil `POST /orders`, dan `createOrder` tidak memeriksa open order meja.
- API `createOrder`: untuk kanal POS + DINE_IN + tableId, bila meja punya pesanan DINE_IN UNPAID yang tidak dibatalkan, ditolak 409 "Meja ini masih punya open order #X; tambahkan item ke pesanan itu." dengan details `{ orderNo }`. Ini juga mencegah duplikat dari tampilan basi atau dua kasir bersamaan. QR dan web tidak diubah.
- Kasir (`pos/page.tsx`): saat Dine-in + meja dipilih, open order meja dicari (`/orders?tableId=…&paymentStatus=UNPAID`). Bila ada, muncul pemberitahuan "Meja ini masih open order #X", tombol menjadi "Tambah Pesanan" (revisi pemilik, tanpa nomor), dan item dikirim ke `POST /orders/X/items` (alur tambah pesanan yang sudah ada). Bila server menolak 409, data dimuat ulang dan dialog bayar ditutup agar tombol beralih.
- Tes: `table-single-open-order.test.ts` (1: pesanan kedua UNPAID dan CASH ditolak 409 dengan orderNo, takeaway tetap boleh, tambah item tetap di nomor yang sama, setelah lunas meja boleh pesanan baru; memakai Basic + add-on QR); `pos-entitlements.test.tsx` +2.
- Penyesuaian fixture (perbaikan 1/2, karena spesifikasi berubah, bukan pelonggaran): `order-add-items` dan `order-item-edit` membuat meja baru untuk tiap pesanan dine-in. Tes kartu meja kini menyusun skenarionya sendiri (1 lunas + 1 open order ditambah item -> orderCount 2, currentOrderCount 1). Stok awal fixture `order-add-items` dinaikkan 100 -> 1000 g karena tes itu kini membuat pesanan sendiri; asersi stok memakai selisih.
- Gerbang: lint dan typecheck 7/7, build root 6/6, api 382, web 179, shared 122, ui 5, admin-web 9.
- Catatan: pesanan ganda yang sudah terbentuk sebelum perbaikan tidak digabung otomatis; batalkan salah satunya. Diskon dan catatan pesanan di panel kasir tidak ikut terkirim saat menambah ke open order (perilaku alur tambah pesanan yang sudah ada).

## 2026-12-21 — Deploy produksi (commit 9f24dae)

- Branch `feat/cancel-refund-qr-addon` (dari main 3f35ade), commit `9f24dae`, sudah di-push. Belum di-merge ke main. CHANGELOG.md menambah entri 2026-12-21.
- Paket `scripts/build-deploy.sh .env.production`: 34 MB, 0 file .env, memuat migrasi `20261221100000_tenant_qr_addon`.
- Urutan sesuai panduan: backup, lalu migrasi, baru ekstrak dan restart. Backup `~/backups-pos/pos-20261221T030824Z-pre-deploy.sql.gz` (67 CREATE TABLE). Migrasi dijalankan lewat klien mysql (kredensial dibaca dari `.env` server ke file sementara 600 yang langsung dihapus) dan dicatat di `_prisma_migrations` dengan checksum sha256. Kolom `tenants.qr_addon` terverifikasi (1). Tanpa downtime: kolom ber-default aman untuk kode lama.
- Setelah restart: /, /masuk, /daftar, /admin/login, kopisore /login, /app/pos, /app/orders, /app/kds, /api/v1/public/store semua 200. `PATCH /api/v1/admin/tenants/:id/features` tanpa body -> 400 VALIDATION_ERROR, sama dengan route `/status` yang lama; path yang tidak ada -> 404 (route terpasang).
- Belum dicek: alur yang butuh login (batal + refund, toggle admin, tambah pesanan meja) belum dicoba manual di produksi.
- Menunggu pemilik: merge `feat/cancel-refund-qr-addon` ke main bila disetujui.

## 2026-12-21 — Tampilan mengikuti Design System v2.0 (lavender/ungu)

- Permintaan pemilik: ubah tampilan memakai gambar design system tanpa mengubah alur atau fungsi. Hanya class/CSS yang berubah; tidak ada logika, teks, atau struktur komponen yang diubah.
- Token (`apps/web` dan `apps/admin-web` `globals.css`): canvas `#f3f1fb` dengan gradasi lavender halus, soft `#f7f6fd`, line `#e8e4f4`, text `#24213a`, muted `#6c6884`, action ungu `#7464d8` (hover `#6352c8`), token baru `--accent` `#ece9fc`, out `#c2455a`, ok `#2c8a5e`. Tailwind: warna `accent`, bayangan `shadow-soft` dan `shadow-lift`.
- `@pos/ui`: Button pill (primary gradasi ungu + bayangan, secondary putih berteks ungu, soft lavender, disabled lavender pucat), Input `rounded-xl` dengan fokus ring ungu, Card/Kpi `rounded-2xl` + bayangan halus, Badge pill pastel (ok hijau, low kuning, out merah muda, muted lavender), Tabs pill di wadah putih dengan tab aktif gradasi ungu, chips lavender, Modal `rounded-[24px]` dengan backdrop ungu tua blur, Toast pill, garis tabel dan empty state memakai token.
- Abu-abu netral yang ditulis langsung di 20 file halaman (`#ececea`, `#f0f0ee`, `#e0e0dd`, `#e6e6e3`, `#c9c9c6`, `#eee`, `#d4d4d1`) dipetakan ke token lavender. Kartu `rounded-2xl bg-surface` tanpa bayangan diberi `shadow-soft` (pos, orders, auth). Warna semantik (merah/kuning/hijau status) dan struk cetak (hitam) tidak diubah. Landing page tidak diubah (punya brand sendiri).
- Gerbang: lint dan typecheck 7/7, build root 6/6, api 382, web 179, shared 122, ui 5, admin-web 9 (tidak ada tes yang diubah).
- Bukti visual: screenshot Chrome headless halaman login lokal (lavender, avatar ungu, kartu bulat). Halaman staf yang butuh login belum diperiksa visual.

## 2026-12-21 — Tampilan disamakan dengan referensi UI (Lavender OS, tablet dan mobile)

- Sumber: `SWIFTProject/UIreference/{tablet,Mobile}`, 10 PNG (Beranda, Kasir, Popup Pembayaran, Pesanan, Dapur). Syarat pemilik: alur dan fungsi tidak berubah. Hanya class/warna yang diubah; tidak ada teks, data, query, atau handler yang diubah.
- Shell staf: avatar kotak bergradasi ungu, navigasi atas dalam wadah pill lavender dengan tab aktif bergradasi, tombol Ganti Usaha/Keluar pill bergaris lavender berteks ungu, badge paket lavender, latar lavender untuk semua halaman. Navigasi bawah kasir di ponsel: item aktif berupa blok ungu bergradasi.
- Kasir: chip kategori aktif bergradasi, harga ungu mono, tombol + lavender berikon ungu, kartu produk bergaris tipis, baris keranjang dan keadaan kosong lavender, metode bayar terpilih bergradasi.
- Pesanan: nomor pesanan aktif ungu, kartu bergaris dan berbayang, pil Open Order peach, baris item dan kotak total lavender dengan total ungu 24px, tombol sekunder putih bergaris berteks ungu, pencarian dan filter berbentuk pill.
- Dapur: kolom berupa wadah lavender bersudut 24px dengan judul 16px dan chip jumlah berwarna (Baru peach, Diproses lavender, Siap mint), nomor pesanan ungu mono. Tombol per kolom: gradasi ungu, lavender, dan hijau (varian Button baru `success` di `@pos/ui`).
- Beranda: kartu omzet bergradasi ungu, kartu bergaris dan berbayang, ikon lavender, batang grafik lavender dengan batang terakhir bergradasi, garis grafik bulanan ungu dengan isian lavender, pil aksi lavender.
- `PageHeader` (`@pos/ui`): judul 26px dan deskripsi 13px, sama dengan referensi.
- Bukti: screenshot Playwright lokal (tablet 1280x1024, mobile 393x852) sebagai Pemilik dan Kasir memakai cookie sesi lokal bertanda tangan. Tiga percobaan PIN otomatis sebelumnya gagal (PIN `.env` tidak sama dengan PIN lokal); `failedPinAttempts` Pemilik lokal dikembalikan ke 0.
- Tidak diikuti dari referensi karena mengubah fungsi atau butuh data baru: font geometris (tetap Inter), target harian dan "+12% kemarin", omzet per cabang, tab Semua/Open Order/Selesai di Pesanan (filter dropdown tetap), stepper jumlah di daftar produk ponsel, navigasi bawah untuk peran selain Kasir.
- Gerbang: lint dan typecheck 7/7, build root 6/6, api 382, web 179, shared 122, ui 5, admin-web 9 (tidak ada tes yang diubah).

## 2026-12-21 — Deploy produksi tampilan Lavender OS (commit 27e9b47)

- Branch `feat/lavender-os-ui` (dari main 5ecfdc4), commit `27e9b47`, sudah di-push; belum di-merge ke main. CHANGELOG.md menambah bagian "Tampilan" di entri 2026-12-21.
- Tanpa migrasi. Paket 34 MB, 0 file .env. Langsung diekstrak lalu restart.
- Setelah restart: /, /masuk, /daftar, /admin/login, kopisore /login, /app/home, /app/pos, /app/orders, /app/kds, /api/v1/public/store semua 200. CSS produksi `/_next/static/css/209cb2cdd2fcefed.css` berisi `--action:#7464d8` dan `--accent:#ece9fc` (token baru aktif).
- Belum dicek: tampilan halaman staf di produksi setelah login.
- Menunggu pemilik: merge `feat/lavender-os-ui` ke main bila disetujui.

## 2026-12-22 — QR meja membuka menu tanpa subdomain tenant (commit 8061fdb)

- Branch `fix/qr-tenant-url` dari main 13497b5; di-push dan di-deploy 2026-12-22 (lihat entri deploy di bawah).
- Masalah: QR meja berisi `PUBLIC_APP_URL/m/<token>` (produksi `https://ubykasir.com/m/<token>`). Di domain utama API tidak tahu tenantnya: `curl https://ubykasir.com/api/v1/public/menu?token=…` -> `{"success":false,"error":{"code":"NOT_FOUND","message":"Toko untuk tenant ini belum tersedia."}}`, sedangkan `https://kopisore.ubykasir.com/api/v1/public/menu?token=…` -> `success:true` dengan menu Kopi Sore.
- Perbaikan: `buildTableUrl` memakai subdomain tenant dari konteks permintaan bila host `PUBLIC_APP_URL` sama dengan `BASE_DOMAIN` (port dan protokol tetap). Tanpa konteks tenant hasilnya tetap seperti dulu.
- Tes baru `apps/api/test/table-url.test.ts` (2 tes; gagal lebih dulu, lalu lulus).
- Gerbang: lint dan typecheck lulus, build root 6/6, api 384, web 179, shared 122, ui 5, admin-web 9.
- Catatan: QR yang sudah dicetak dengan alamat lama tetap gagal sampai dicetak ulang dari Meja & QR (token sama, hanya alamatnya). Alternatif tanpa cetak ulang: domain utama mencari tenant dari token di `/m/<token>`; belum dibuat karena perlu keputusan pemilik.
- Menunggu pemilik: merge `fix/qr-tenant-url` ke main.

## 2026-12-22 — Deploy produksi perbaikan URL QR meja (commit 8061fdb)

- Atas izin pemilik: branch `fix/qr-tenant-url` di-push, lalu di-deploy. Belum di-merge ke main.
- Tanpa migrasi dan tanpa perubahan lockfile. Paket `scripts/build-deploy.sh .env.production`: 35 MB, 0 file .env; `apps/api/dist/app-PDIGQN5I.js` berisi `buildTableUrl` baru dan dirujuk `server.js` di server. Langsung diekstrak lalu restart.
- Setelah restart: /, /admin/login, kopisore /login, /app/pos, /m/<token>, /api/v1/public/store, /api/v1/public/menu?token=… semua 200. /masuk sempat 502 sesaat (aplikasi web masih menyala), lalu 200 pada percobaan berikutnya.
- Bukti: Kelola QR di aplikasi (HP, akun Pemilik Kopi Sore) sekarang menampilkan `https://kopisore.ubykasir.com/m/fec5ebd2b2b11799d44eef0eb6e658a8` (sebelumnya `https://ubykasir.com/m/…`).
- Belum dicek: pindai QR dengan kamera ponsel sungguhan.
- Menunggu pemilik: QR yang sudah tercetak dengan alamat lama harus dicetak ulang dari Meja & QR (Cetak Semua QR); merge ke main.

## 2026-12-22 — Push notification FCM untuk panggilan pelayan (commit 2df0b8c, 0fa85cd)

- Branch `feat/push-service-calls` dari `fix/qr-tenant-url` (4d8036f). Belum di-deploy.
- Permintaan pemilik: aplikasi tetap berbunyi saat ditutup atau di latar belakang ketika pelanggan menekan "Panggil pelayan" atau "Minta bill". Pemilik membuat proyek Firebase `ubykasir` (tanpa Analytics) dengan aplikasi Android `com.ubykasir.pos`.
- Migrasi baru `20261222100000_device_tokens`: tabel `device_tokens` (token unik, staf, tenant, platform ANDROID/IOS; cascade saat staf atau tenant dihapus). Masuk `TENANT_TABLES`.
- Endpoint: `POST /devices/push-token` {token, platform} (upsert ke staf yang login; token yang masih tercatat di tenant lain dihapus), `POST /devices/push-token/remove` {token} (lintas tenant, agar perangkat yang pindah usaha tidak lagi menerima push usaha lama).
- Pemicu: `POST /public/service-requests` mengirim push ke perangkat staf aktif selain Dapur di tenant itu; tidak ditunggu, jadi kegagalan FCM tidak mengganggu pelanggan (hanya log warn). Judul "Meja 01 · Panggil pelayan", isi nama toko; Android prioritas HIGH, channel `service_calls`, suara default.
- `lib/push.ts`: FCM HTTP v1. JWT service account RS256 ditandatangani dengan `node:crypto` lalu ditukar ke token akses OAuth (dipakai ulang sampai kedaluwarsa). Token tidak terdaftar (404/UNREGISTERED) dihapus. Tanpa paket npm baru.
- Env baru `FCM_SERVICE_ACCOUNT_PATH` (ada di `.env.example`): path file JSON service account di server. Kosong di produksi berarti push mati dan panggilan tetap tampil di aplikasi; di dev/tes memakai pengirim palsu di memori.
- Tes baru `apps/api/test/push-notifications.test.ts` (3 tes): daftar/pindah/hapus token dan validasi; penerima tanpa Dapur dengan penghapusan token mati; format permintaan OAuth dan FCM dengan `fetch` tiruan dan kunci RSA buatan tes.
- Gerbang: lint dan typecheck lulus, build root 6/6, api 387, web 179, shared 122, ui 5, admin-web 9.
- Belum diuji: pengiriman sungguhan ke FCM (butuh kunci service account) dan panggilan dari QR asli ke push (rute publik memanggil fungsi yang sudah diuji, tetapi rute itu sendiri belum diuji ujung ke ujung).
- Menunggu pemilik: (1) buat kunci service account di Firebase Console (Project settings > Service accounts > Generate new private key), unggah ke server di luar `~/ubykasir-app` (mis. `~/secrets/fcm.json`, chmod 600), isi `FCM_SERVICE_ACCOUNT_PATH` di `.env` produksi; (2) izin deploy (ada migrasi baru, jalankan sebelum restart); (3) merge ke main.
- 2026-12-22 lanjutan: pemilik membuat kunci service account (`firebase-adminsdk-fbsvc@ubykasir.iam.gserviceaccount.com`). Uji dari Mac dengan `FcmPushSender`: OAuth `https://oauth2.googleapis.com/token` 200; `messages:send` ke token palsu 400 INVALID_ARGUMENT "not a valid FCM registration token" (otentikasi dan izin benar, tanpa notifikasi terkirim). Kunci diunggah ke `/home/ubyp7293/secrets/fcm.json` (folder 700, file 600, sha256 lokal = server d1ef1719521d), di luar `~/ubykasir-app`. `.env` produksi dicadangkan ke `.env.bak-202612222346` lalu ditambah `FCM_SERVICE_ACCOUNT_PATH=/home/ubyp7293/secrets/fcm.json`. Aplikasi yang berjalan belum memakainya (belum deploy); setelah itu kopisore `/api/v1/public/store` 200.
- Catatan: token berformat salah dijawab FCM 400 INVALID_ARGUMENT dan tidak dihapus; token kedaluwarsa (404 UNREGISTERED) dihapus.
- Menunggu pemilik: izin deploy `feat/push-service-calls` (migrasi `device_tokens` sebelum restart); hapus salinan kunci di `~/Downloads` setelah disimpan di tempat aman.

## 2026-12-22 — Deploy produksi push notification (commit 0fa85cd)

- Atas izin pemilik ("ya, deploy"): branch `feat/push-service-calls` di-deploy. Belum di-merge ke main.
- Paket `scripts/build-deploy.sh .env.production`: 35 MB, 0 file .env, tanpa file kunci, memuat migrasi `20261222100000_device_tokens`; `apps/api/dist/app-ZMVGO67X.js` berisi `fcm.googleapis.com` dan `devices/push-token`. Tanpa perubahan lockfile.
- Urutan: backup `~/backups-pos/pos-20261222T164957Z-pre-deploy.sql.gz` (67 CREATE TABLE); migrasi lewat klien mysql (kredensial dari `.env` ke file sementara 600 yang dihapus) dan dicatat di `_prisma_migrations` dengan checksum sha256 (tabel `device_tokens` = 1, baris migrasi = 1); ekstrak; `prisma generate`; restart.
- Insiden kecil tanpa downtime: `prisma generate` abort (exit 134, kuota thread) sehingga skrip tidak me-restart; situs tetap 200 dengan proses lama. Berhasil dengan `node --single-threaded` (catatan ditambahkan di `docs/deploy-cpanel.md`). Client baru memuat `model DeviceToken`, lalu restart.
- Insiden lokal: perintah `scp ... $H:secrets/fcm.json` di zsh membaca `$H:s` sebagai modifier, sehingga salinan kunci tersimpan di `apps/api/ubyp7293@202.10.43.27` (untracked). Sudah dihapus; tidak pernah di-commit atau masuk paket (sha256 sama dengan kunci, d1ef1719521d). Perintah berikutnya memakai `${H}`.
- Setelah restart: /, /masuk, /admin/login, kopisore /login, /app/pos, /api/v1/public/store semua 200. `POST /api/v1/devices/push-token` tanpa login -> 401 UNAUTHORIZED (rute terpasang).
- Bukti ujung ke ujung: aplikasi di emulator HP (Pemilik kopisore) mendaftarkan token ke produksi (`device_tokens`: ANDROID, OWNER, kopisore). Aplikasi dikirim ke latar belakang, lalu satu push uji dikirim dengan `FcmPushSender` ke token itu saja: notifikasi "Meja Uji · Panggil pelayan" / "Kopi Sore (uji push, abaikan)" tampil di channel `service_calls` importance 4 dan berbunyi. Tidak ada panggilan pelanggan atau data transaksi yang dibuat.
- Belum dicek: panggilan dari QR asli (toko sedang Tutup); ikon kecil notifikasi masih ikon bawaan (lingkaran), belum ikon UbyKasir monokrom.
- Menunggu pemilik: uji dengan QR asli saat toko buka; merge `fix/qr-tenant-url` dan `feat/push-service-calls` ke main; hapus salinan kunci di `~/Downloads`.

## 2026-12-22 — Merge ke main (53daccf)

- Atas permintaan pemilik: `feat/push-service-calls` (memuat `fix/qr-tenant-url`) di-merge `--no-ff` ke main 13497b5 dan di-push. Tanpa konflik; tree hasil merge identik dengan branch yang lulus gerbang dan sudah di-deploy (diff 0 baris).
- Masih menunggu pemilik: uji panggilan dari QR asli saat toko buka; cetak ulang QR lama; push iOS (kunci APNs).

## 2026-12-23 — Upload gambar produk (commit 19288d0)

- Permintaan pemilik: di Produk & HPP > + Produk, isian URL gambar diganti upload gambar. Keputusan pemilik: berlaku di mobile dan web; gambar lama berbentuk URL tetap tampil.
- API: `POST /products/images` (izin `manage_products`, body biner `image/jpeg|png|webp`, maks 2 MB, isi berkas diperiksa dari magic bytes) menyimpan ke `STORAGE_DIR/product-images/<tenantId>/<uuid>.<ext>` dan mengembalikan `imageUrl` relatif `/api/v1/media/products/<tenantId>/<uuid>.<ext>`. `GET /media/products/:tenantId/:name` publik (menu QR dan website memakainya), nama divalidasi regex UUID, `cache-control: public, max-age=31536000, immutable`, `nosniff`. Kolom `imageUrl` tetap; tanpa migrasi dan tanpa paket baru.
- Web: field "Gambar (opsional)" dengan pratinjau, Pilih/Ganti gambar, Hapus. Browser mengecilkan gambar ke sisi terpanjang 1024 px JPEG 85% (latar putih untuk PNG transparan) sebelum diunggah.
- Tes baru `apps/api/test/product-image.test.ts` (2 tes): simpan dan sajikan tanpa login (isi sama, content-type, cache), WebP; tolak bukan gambar, lebih dari 2 MB, peran Dapur (403), path traversal, berkas tidak ada.
- Gerbang: lint dan typecheck lulus, build root 6/6, api 389, web 179, shared 122, ui 5, admin-web 9.
- Belum diuji: komponen upload web di browser (tidak ada tes jsdom karena createImageBitmap/canvas).
- Menunggu pemilik: izin deploy; pastikan `STORAGE_DIR` produksi di luar folder yang dihapus saat deploy (gambar harus bertahan antar deploy).

## 2026-12-23 — Pesanan kasir dari antrean offline (commit ac32076)

- Branch `feat/offline-orders` dari `feat/product-image-upload`. Permintaan pemilik: aplikasi mobile/tablet tetap jalan saat internet lemah atau putus dan sinkron saat online. Keputusan pemilik: cakupan Kasir saja; pesanan offline yang bentrok stok tetap diterima server (stok boleh minus); struk dicetak dengan nomor sementara.
- `createOrderSchema` menambah `offlineAt` (ISO datetime, opsional; hanya berlaku untuk channel POS). Untuk pesanan itu `createOrder`: tidak memeriksa outlet tutup, aturan satu open order per meja, kecukupan stok bahan (`checkAndLockStock`) maupun QTY produk paket BASIC (QTY kosong dihitung 0, hasil boleh minus). `createdAt`, `payments.paidAt`, dan `confirmedAt` memakai `offlineAt`; diganti jam server bila lebih dari 5 menit di depan atau bulannya (zona toko) sudah tutup buku.
- `GET /orders?q=` juga mencocokkan `idempotencyKey`; aplikasi membuat kunci `OFF-XXXX-<uuid>`, sehingga nomor sementara di struk bisa dicari setelah sinkron. Tanpa migrasi.
- Tes baru `apps/api/test/order-offline.test.ts` (4 tes): online 409 vs offline 200 dengan stok bahan -50 dan jam pesanan/bayar/konfirmasi = offlineAt, kirim ulang = duplicate, pencarian nomor sementara; outlet tutup dan meja berisi hanya dilewati untuk offline; jam masa depan dan bulan tutup buku memakai jam server; BASIC QTY 1 jual 3 -> -2.
- Gerbang: lint dan typecheck lulus, build root 6/6, api 393, web 179, shared 122, ui 5, admin-web 9.
- Catatan: `offlineAt` dikirim klien yang sudah login sebagai staf dengan izin `manage_orders`; staf itu bisa saja melewati cek stok dengan mengirim field ini. Risiko diterima sesuai keputusan pemilik (stok boleh minus) dan terlihat di Inventory.
- Menunggu pemilik: izin deploy (bersama upload gambar produk).

## 2026-12-23 — Deploy produksi upload gambar produk dan pesanan offline (commit 9d6223b)

- Atas izin pemilik ("commit, push lalu deploy"): branch `feat/offline-orders` (memuat `feat/product-image-upload`) di-deploy. Belum di-merge ke main.
- Tanpa migrasi, tanpa perubahan lockfile dan skema (tidak perlu `prisma generate`). Paket 35 MB, 0 file .env, tanpa file kunci; `apps/api/dist/app-TZM7CHOR.js` berisi `offlineAt` dan `products/images`, `chunk-VKU4QMDH.js` berisi `media/products`.
- Urutan: backup `~/backups-pos/pos-20261222T174901Z-pre-deploy.sql.gz` (68 CREATE TABLE), ekstrak, restart.
- Setelah restart: /, /masuk, /admin/login, kopisore /login, /app/pos, /app/products, /api/v1/public/store semua 200. `POST /api/v1/products/images` tanpa login -> 401; `GET /api/v1/media/products/<uuid>/<uuid>.jpg` -> 404 "Gambar tidak ditemukan."; path dengan `..%2F` -> 403 dari server web.
- Belum dicek: unggah gambar dan sinkron pesanan offline sungguhan (keduanya menulis data produksi).
- Menunggu pemilik: uji upload gambar dari Produk & HPP dan satu pesanan offline saat toko buka; merge `feat/offline-orders` ke main dan `feat/offline-kasir` ke main repo aplikasi.

## 2026-12-23 — Service fee online food (commit ef5c463)

- Permintaan pemilik: popup pembayaran online food mendapat service fee Rp atau %. Keputusan pemilik: fee ditambahkan ke total; diisi kasir per pesanan; tidak dikenai pajak; untuk online food menggantikan service charge toko; web dan aplikasi.
- `computeOrderTotals` menerima `serviceFee {type: AMOUNT|PERCENT, value}`: bila ada, `serviceAmount` = fee (% dari subtotal setelah diskon), pajak hanya dari subtotal setelah diskon, lalu pembulatan. Skema `createOrderSchema.serviceFee` (value 0..MAX_MONEY_VALUE, PERCENT maks 100, hanya type ONLINE).
- Server: pesanan ONLINE non-komplimen selalu menyimpan fee (kosong = AMOUNT 0) sehingga service toko tidak dihitung; komplimen menggugurkan fee. Migrasi baru `20261223100000_order_service_fee` (kolom `service_fee_type` VARCHAR(8), `service_fee_value` DECIMAL(14,2), keduanya NULL). Ubah item (`updateOrderItem`) dan tambah item menghitung ulang memakai fee tersimpan; pesanan lama (NULL) tetap memakai service toko.
- Web: Kasir popup pembayaran isian "Service fee" + pilihan Rp/% khusus online food; ringkasan "Service fee (10%)" atau "Service fee"; struk web memakai label Service fee untuk online food.
- Tes baru: shared `money.test.ts` 3 kasus fee; api `order-service-fee.test.ts` (3 tes: % 48.000 lalu ubah item 24.000, Rp 3.000 = 25.000, online tanpa fee 22.000, takeaway tetap service toko 23.100, komplimen 0, validasi 400); web `online food: service fee Rp atau %…`.
- Gerbang: lint dan typecheck lulus, build root 6/6, shared 125, ui 5, admin-web 9, web 180, api 396.
- Menunggu pemilik: izin deploy (dengan migrasi database baru).
## 2026-12-23 — Menu pelanggan tidak lagi membuka login staf (commit 5a46e55)

- Laporan pemilik: di halaman menu hasil scan QR di HP, navigasi kembali membuka halaman login staf. Penyebab: tautan "Tutup" (header) dan "Keluar" (bilah Menu/Pesanan saya) di `customer-app.tsx` mengarah ke `/`, dan middleware mengalihkan `/` di subdomain toko ke `/login`. Berlaku untuk mode QR dan pesan online (/order).
- Keputusan pemilik: hapus kedua tautan (pelanggan cukup menutup tab).
- Tes baru `components/customer/customer-app.test.tsx`: menu QR tidak punya tautan Keluar/Tutup atau tautan ke / dan /login (gagal sebelum perbaikan, lulus sesudahnya).
- Gerbang (branch `fix/customer-menu-links` dari main): lint dan typecheck lulus, build root 6/6, shared 122, ui 5, admin-web 9, web 180, api 393.
- Menunggu pemilik: izin deploy.

## 2026-12-23 — Deploy produksi service fee online food dan tautan menu pelanggan (main 9d7eb72)

- Atas izin pemilik ("ya, deploy"). Paket 35 MB, 0 file .env, tanpa file kunci, memuat `20261223100000_order_service_fee/migration.sql`; `apps/api/dist/app-25ZVPQ4Y.js` berisi `serviceFeeType`.
- Backup `~/backups-pos/pos-20261222T184425Z-pre-deploy.sql.gz` (68 CREATE TABLE). Migrasi lewat mysql client lalu dicatat di `_prisma_migrations` (checksum sha256 file); kolom `service_fee_type,service_fee_value` ada di `orders`. Migrasi dijalankan sebelum ekstrak; kolom NULL sehingga kode lama tetap jalan.
- Penyimpangan: `prisma generate` gagal dua kali sebelum berhasil. Percobaan 1: proses checkpoint/telemetri Prisma gagal membuka proses anak (exit 1) karena `CHECKPOINT_DISABLE=1` tidak dipasang. Percobaan 2 dengan flag itu: exit 134 (batas thread). Percobaan 3 dengan perintah sama (34 thread aktif): sukses. Selama itu server tetap menjalankan kode lama (tanpa restart), semua halaman 200. `docs/deploy-cpanel.md` sudah menyebut `CHECKPOINT_DISABLE=1`; exit 134 tampaknya sementara, ulangi sekali.
- Setelah restart (01:46 WIB): /, /masuk, /admin/login, kopisore /login, /app/pos, /app/products, /api/v1/public/store, anf /api/v1/public/menu, dan menu QR anf `/m/<token>` semua 200; client Prisma memuat `service_fee` (2 baris).
- Belum dicek: pesanan online food dengan fee sungguhan (menulis transaksi produksi).
- Menunggu pemilik: uji satu pesanan online food dengan fee; merge `feat/online-service-fee` di repo aplikasi.

## 2026-12-23 — Hapus teks versi di Data dan sistem (commit 03c5809)

- Permintaan pemilik: hapus "Versi MVP · PostgreSQL + Prisma + Fastify + Next.js" (database sebenarnya MariaDB). Baris dihapus seluruhnya; kalimat "Data transaksi tersimpan di database." tetap.
- Gerbang: lint dan typecheck lulus, build root 6/6, shared 125, ui 5, admin-web 9, web 181, api 396.
- Menunggu pemilik: izin deploy.

## 2026-12-23 — Deploy produksi hapus teks versi (main eda6e7a)

- Atas izin pemilik ("merge ke main lalu deploy lalu run di tablet"). Tanpa migrasi, lockfile, atau skema (tanpa prisma generate). Paket 35 MB, 0 file .env, tanpa file kunci; `apps/web/.next` tanpa "Versi MVP" (0 file), "Data transaksi tersimpan" ada (2 file).
- Backup `~/backups-pos/pos-20261222T185940Z-pre-deploy.sql.gz` (68 CREATE TABLE), ekstrak, restart 01:59 WIB. /, /masuk, /admin/login, kopisore /login, /app/pos, /app/settings, /api/v1/public/store, menu QR anf semua 200.
- Aplikasi: APK dari main 6a68f93 dipasang dan dijalankan di emulator tablet (kopisore, Pemilik); Pengaturan > Data dan sistem hanya menampilkan "Data transaksi tersimpan di database." tanpa teks versi.

## 2026-12-23 — Template CSV produk dari data toko (commit 9cf4ea4)

- Permintaan pemilik: template yang diunduh (Pengaturan > Data dan sistem > Unduh template) sesuai dengan Inventory dan Produk & HPP terbaru, cukup 1 contoh menu. Keputusan pemilik: contoh diambil dari produk nyata toko.
- `templateRow(products, ingredients)`: produk aktif pertama yang dilacak dan punya resep (nama, deskripsi, kategori, harga, gambar, channel, resep; hpp/margin/kapasitas/status kosong karena diabaikan saat impor). Tanpa produk beresep: "Contoh Produk" dengan bahan pertama di Inventory (takaran 1). Tanpa bahan: is_tracked=false dan resep kosong agar tetap lolos impor. Baris ekspor dan template memakai `productRow` yang sama.
- Contoh data Kopi Sore saat ini (dibaca langsung dari produksi, tidak diubah): produk beresep pertama dalam urutan API akan menjadi contoh.
- Tes baru `components/staff/product-csv-card.test.tsx` (2 tes).
- Gerbang: lint dan typecheck lulus, build root 6/6, shared 125, ui 5, admin-web 9, web 183, api 396.
- Menunggu pemilik: izin merge dan deploy.

## 2026-12-23 — Deploy produksi template CSV dari data toko (main d1b9b61)

- Atas izin pemilik ("merge ke main lalu deploy"). Tanpa migrasi, lockfile, atau skema. Paket 35 MB, 0 file .env, tanpa file kunci; `apps/web/.next` tanpa contoh kopi lama ("Susu segar=150": 0 file).
- Backup `~/backups-pos/pos-20261222T191651Z-pre-deploy.sql.gz` (68 CREATE TABLE), ekstrak, restart 02:16 WIB. Pemeriksaan pertama: /masuk dan /admin/login 502 sesaat (aplikasi masih menyala); pemeriksaan ulang semua 200: /, /masuk, /admin/login, kopisore /login, /app/pos, /app/settings, /api/v1/public/store, menu QR anf.
- Belum dicek: unduh template sungguhan dari akun toko.

## 2026-12-23 — Tombol Edit produk di semua paket (commit 9507473)

- Permintaan pemilik: tombol Edit di daftar Produk & HPP. Sebelumnya Edit hanya muncul untuk paket tanpa Inventory (HPP manual); paket Inventory hanya punya Resep dan Hapus sehingga nama/harga/kategori/gambar tidak bisa diubah.
- Edit kini tampil di semua paket. Paket Inventory: form tanpa HPP per porsi dan QTY (ProductFields sudah menyembunyikannya), PATCH hanya mengirim name, description, categoryId, price, imageUrl; validasi HPP/QTY hanya untuk HPP manual; deskripsi modal "HPP dihitung dari resep; ubah lewat tombol Resep."; toast "Produk disimpan.".
- Tes baru: web `paket Inventory: Edit tampil di samping Resep…` (products-qty-edit.test.tsx); aplikasi `productEditOnInventoryPlanSendsOnlyBasicFields`.
- Gerbang: lint dan typecheck lulus, build root 6/6, shared 125, ui 5, admin-web 9, web 184, api 396. Aplikasi 87/0.
- Menunggu pemilik: izin merge dan deploy.

## 2026-12-23 — Deploy produksi tombol Edit produk (main 04ff41b)

- Atas izin pemilik ("ya"). Kedua repo digabung ke main (web 04ff41b, aplikasi 7035ee0), tree sama dengan branch yang lulus gate. Tanpa migrasi. Paket 35 MB, 0 file .env, tanpa file kunci; `apps/web/.next` memuat "HPP dihitung dari resep" (2 file).
- Backup `~/backups-pos/pos-20261222T194753Z-pre-deploy.sql.gz` (68 CREATE TABLE), ekstrak, restart 02:47 WIB. Pemeriksaan pertama sebagian belum 200 (aplikasi masih menyala); pemeriksaan kedua semua 200: /, /masuk, /admin/login, kopisore /login, /app/pos, /app/products, /api/v1/public/store, menu QR anf.

## 2026-12-26 — Pesan "Validasi input gagal" di edit profil toko (commit 94ebd0c)

- Laporan pemilik: edit profil toko error "validasi input gagal". Log akses produksi: PATCH /api/v1/store dari aplikasi (ktor-client) 400 pukul 08:03:25, 08:03:31, 08:03:39, lalu 200 pukul 08:06:16. Data profil 5 toko di produksi (dibaca saja) semuanya valid, jadi yang ditolak adalah isian baru; body aplikasi sama dengan web.
- Akar masalah: error handler API selalu mengirim message "Validasi input gagal." tanpa menyebut aturan, dan web maupun aplikasi menampilkan message itu apa adanya.
- Perbaikan: message menjadi "Validasi input gagal: <pesan aturan pertama>" (mis. "Nomor telepon tidak valid"); batas panjang profil toko berpesan Indonesia (nama 40, tagline 80, alamat 160, kota 80). Aturan validasi tidak berubah. Aplikasi tidak perlu diubah (`apiErrorMessage` memakai message server).
- Tes baru: api `validation-message.test.ts` (gagal sebelum perbaikan: Received "Validasi input gagal.").
- Gerbang: lint dan typecheck lulus, build 6/6, shared 125, ui 5, admin-web 9, web 184, api 397.
- Menunggu pemilik: izin merge dan deploy.

## 2026-12-26 — Deploy produksi pesan validasi (main 2652d16)

- Atas izin pemilik. main 2652d16, tree sama dengan branch. Tanpa migrasi. Paket 35 MB, 0 file .env, tanpa file kunci; `apps/api/dist/app-*.js` memuat "Validasi input gagal: ".
- Backup `~/backups-pos/pos-20261226T011527Z-pre-deploy.sql.gz` (68 tabel), ekstrak, restart 08:15 WIB. Pemeriksaan pertama semua 200: /, /masuk, /admin/login, kopisore /login, /app/settings, /api/v1/public/store, menu QR anf.
- Bukti tanpa menulis data: `curl -X POST -d '{}' https://ubykasir.com/api/v1/public/newsletter` → `VALIDATION_ERROR | Validasi input gagal: Required` (ditolak skema sebelum handler).
- Penyimpangan yang ditemukan, tidak diubah: kolom yang tidak dikirim sama sekali masih memakai pesan bawaan zod berbahasa Inggris ("Required"); form profil toko selalu mengirim semua kolom sehingga tidak terkena. Login akun (`auth/account.ts`) memakai validasinya sendiri dan untuk body kosong menjawab "Required" (perilaku lama).

## Perpanjang trial dengan jumlah hari (2026-12-28, 2534643)
- Admin: tombol "Perpanjang 30 hari" diganti isian Jumlah hari (1-365, awal 30) + tombol "Perpanjang N hari"; tombol terkunci di luar 1-365.
- API `/admin/tenants/:id/extend`: toko OVERDUE yang punya trialEndsAt dan belum punya invoice PAID kembali ke status TRIAL, trialEndsAt = sekarang + N hari (keputusan pemilik 2026-12-28). Toko yang pernah bayar tetap OVERDUE, hanya masa langganan yang maju. Audit mencatat status sebelum/sesudah.
- Tes: api/test/admin-extend-trial.test.ts (4: trial berjalan +14 dari akhir trial, trial habis kembali TRIAL +14 dari sekarang, pernah bayar tetap OVERDUE, 0/366 ditolak 400; gagal sebelum fix "expected OVERDUE to be TRIAL"), admin-web tenants-page.test.tsx (+1: 400 mengunci tombol, 14 mengirim body {days:14}).
- Gate: lint OK, typecheck OK, shared 125, ui 5, admin-web 10, web 184, api 401, build 6/6.
- Menunggu pemilik: merge dan deploy.
- Lanjutan (f87cee0): di lokal Warung Bu Tini tetap Jatuh tempo setelah +14 hari karena trial_ends_at NULL (0 invoice PAID). Syarat trialEndsAt != null dihapus: cukup OVERDUE + belum ada invoice PAID. Tes +1 (gagal sebelum fix "expected OVERDUE to be TRIAL"). Gate: lint OK, typecheck OK, shared 125, ui 5, admin-web 10, web 184, api 402, build 6/6.
- Deploy (main e9004dc, merge --no-ff, tree sama): backup `~/backups-pos/pos-20261228T032748Z-pre-deploy.sql.gz` (132.474 byte, 68 tabel), ekstrak, restart 10:28 WIB, tanpa prisma generate (skema tidak berubah). Semua 200: /, /masuk, /admin/login, /admin/tenants, kopisore /login, /api/v1/public/store. Chunk admin tenants page-e5e3b5480d3fda5d.js berisi "Jumlah hari". curl POST /api/v1/admin/tenants/x/extend -> "VALIDATION_ERROR | Validasi input gagal: ID tidak valid". Baca-saja produksi: Ayam Geprek, Barber the cutz 3, Warunk Titik Kumpul OVERDUE dengan 0 invoice PAID (akan kembali ke Uji coba saat diperpanjang); anf ACTIVE 0 PAID.

## Landing tema pastel (2026-12-28, cf0eb55)
- Referensi pemilik (gambar landing smart home). Keputusan pemilik: warna pastel ungu seperti referensi; pertahankan Harga dan FAQ; testimoni berupa slot ISI SENDIRI.
- Urutan: hero (kabut lavender-peach, tablet miring berisi screenshot kasir, kartu melayang, chip Cocok untuk), Fitur 3x2 berikon SVG, Cara kerja (langkah bernomor + 3 layar ponsel HTML), Testimoni (3 slot), Harga, FAQ, footer. Dihapus: Masalah, statistik paket, banner penutup, ilustrasi fitur lama. Token warna baru di globals.css; check-contrast tanpa pasangan pita gelap. DESIGN.md: arah visual aktif 2026-12-28.
- Tes: e2e landing 13 lulus, 1 dilewati (newsletter aktif); tes masalah/statistik diganti tes cara kerja dan testimoni. scrollWidth 1280 dan 390 tanpa scroll horizontal.
- Gate: lint OK, typecheck OK, shared 125, ui 5, admin-web 10, web 184, api 402, build 6/6, kontras lulus.
- Menunggu pemilik: isi 3 testimoni asli di apps/landing/content/sections.ts (testimonialsContent), lalu merge dan deploy. Belum di-deploy.
- Lanjutan (ce99b47): screenshot tablet hero diganti tangkapan halaman Kasir sekarang (toko demo kopisore, masuk sebagai Pemilik sesuai izin pemilik, hanya lihat; kategori Coffee, 2 Americano + 1 Cappuccino di keranjang browser headless yang ditutup tanpa kirim pesanan; kartu bergambar rusak disembunyikan di tangkapan). public/landing/pos-menu.webp 1920x1200, 104.802 byte. PIN seed di .env lokal ditolak DB lokal, tidak menebak PIN lain. Gate: lint OK, typecheck OK, shared 125, ui 5, admin-web 10, web 184, api 402, build 6/6.
- Lanjutan (3a0dab7): tiga layar ponsel Cara kerja diganti screenshot asli 390x802 @2x: /daftar (formulir kosong, tidak dikirim), dialog Produk baru di kopisore (ditutup dengan Batal, tidak disimpan), layar PIN staf Rina (tanpa angka). public/landing/step-daftar.webp 26.984, step-addproduct.webp 27.168, step-pin.webp 21.690 byte. Layar HTML lama dan CSS-nya dihapus. e2e landing 13 lulus. Gate: lint OK, typecheck OK, shared 125, ui 5, admin-web 10, web 184, api 402, build 6/6.
- Lanjutan (c43c94a): kartu paket (landing dan wizard daftar, sumber packages/shared plans.ts highlights) disesuaikan dengan fitur paket sekarang. Basic: "Kasir, pesanan, dan layar dapur (KDS)", HPP manual, laba rugi (kasir dan HPP manual memang tanpa kunci untuk Basic, products/routes.ts:107). Expert: Semua fitur Basic + 17 fitur di luar Basic dalam 5 baris. Tes baru plans.test.ts "setiap fitur paket tertulis di kartunya" (gagal sebelum fix: "Basic belum menyebut: Layar dapur (KDS)"). Gate: lint OK, typecheck OK, shared 126, ui 5, admin-web 10, web 184, api 402, build 6/6.

## Diskon Kasir langsung berlaku (2026-12-28, branch fix/pos-diskon)
- Bug: di popup "Lanjut ke pembayaran" angka diskon baru dipakai setelah tombol "Diskon %" ditekan; ketik 10 lalu langsung Konfirmasi order menyimpan diskon 0%.
- Perbaikan (keputusan pemilik opsi a): `apps/web/app/app/pos/page.tsx` diskon diturunkan dari isian (dijepit 0-100, kosong/negatif = 0), tombol "Diskon %" dihapus, blur merapikan isian. Server tidak diubah (qa tidak menemukan bug server).
- Tes: web `pos-discount.test.tsx` (4; gagal 4/4 dengan page.tsx lama), api `order-discount.test.ts` (11: 10%, 12.5%, 100%, 101/-1/"10" ditolak, komplimen = 100, ONLINE + service fee PERCENT/AMOUNT, total kiriman klien diabaikan, kanal publik tetap 0), shared `money.test.ts` (+5).
- Gate: lint OK, typecheck OK, shared 130, ui 5, admin-web 10, web 188, api 413, build 6/6.
- Lokal: DB dev tertinggal migrasi `20261223100000_order_service_fee` (500 di daftar meja/dashboard); `prisma migrate deploy` di DB lokal saja.
- Temuan security, belum diperbaiki (menunggu pemilik): (1) sedang, `POST /orders/:no/payments` menerima `amount` dari klien tanpa dibandingkan total (`order-service.ts:947`), lunas dengan bayar kurang; web dan aplikasi hanya mengirim `{method}`. (2) rendah, diskon > 2 desimal dihitung penuh tetapi tersimpan Decimal(5,2), total bisa bergeser saat tambah item. (3) cek: `POST /public/orders/:no/pay` (simulasi QRIS) bisa menandai lunas oleh pelanggan. (4) info: audit log tidak mencatat besar diskon.
- Pertanyaan produk: diskon 100% pada ONLINE dengan service fee Rp menyisakan total = fee (sesuai rumus, dikunci di money.test.ts).

## Sembunyikan testimoni landing (2026-12-28, branch fix/hide-testimoni)
- Permintaan pemilik: bagian "Kata pemilik usaha" disembunyikan sampai ada 3 testimoni asli. `testimonialsContent.show = false` di `apps/landing/content/sections.ts`; `page.tsx` merender `#testimoni` hanya bila `show`. Isi slot ISI SENDIRI tetap di konten untuk diisi nanti, lalu `show: true`.
- Tes: e2e `hero.spec.ts` testimoni tidak tampil selama `show` false (tiga kartu bila true); landing e2e 13 lulus, 1 dilewati. HTML hasil build tidak memuat "Kata pemilik usaha" (0 file).
- Gate: lint OK, typecheck OK, shared 131, ui 5, admin-web 10, web 188, api 413, build 6/6.

## Hapus tombol Minta demo (2026-12-28, branch fix/hapus-minta-demo)
- Permintaan pemilik: tombol "Minta demo" dihapus dari header desktop, menu HP, hero, dan kolom Produk di footer (`hero.ts` demo/secondaryCta, `footer.ts`, `navbar.tsx`, `page.tsx`). Kartu paket tanpa pendaftaran mandiri kini kembali ke "Coba trial".
- Tes: e2e `hero.spec.ts` memastikan 0 tautan "Minta demo" di halaman, menu HP, dan footer; landing e2e 13 lulus, 1 dilewati. HTML hasil build: 0 file memuat "Minta demo". Tangkapan 1280px: header Masuk + Daftar, hero Daftar sekarang + Coba trial.
- Gate: lint OK, typecheck OK, shared 131, ui 5, admin-web 10, web 188, api 413, build 6/6.
- Sisa placeholder (tidak diubah): `footer.ts` whatsappHref `https://wa.me/NOMOR_TELEPON` di kolom Kontak.

## Warna dan isian kosong halaman Masuk/Daftar (2026-12-28, branch fix/auth-warna-autofill)
- Permintaan pemilik (tangkapan /masuk hijau, email dan password terisi saat dibuka): panel kiri `auth-shell.tsx` dari gradien hijau ke ungu (#3f3496 -> #6354c8 -> #8f80e6), tautan auth, tombol aksen, kolom kode, dan tautan kirim ulang memakai token `action`/`hover` (#7464d8/#6352c8). Tidak ada lagi warna hijau #2f9a7a di komponen auth.
- Isian terisi berasal dari isi otomatis browser (state awal sudah ''). `useNoAutofill` (code-step.tsx): kolom readOnly sampai disentuh (pointerdown, agar keyboard HP tetap muncul) atau difokus lewat Tab. Dipakai di email + password Masuk dan email Daftar (password Daftar sudah new-password). Saran kata sandi browser tetap muncul saat kolom disentuh.
- Tes: account-login.test.tsx (+1: kosong dan readOnly saat dibuka, bisa diketik, Tab membuka password), register-account.test.tsx (+1); keduanya gagal sebelum perubahan. Tangkapan 1440px /masuk dan /daftar: panel ungu, kolom kosong.
- Gate: lint OK, typecheck OK, shared 131, ui 5, admin-web 10, web 190, api 413, build 6/6.
- Belum dicek: isi otomatis di Chrome dengan kata sandi tersimpan sungguhan (headless tidak punya kata sandi tersimpan).

## Sembunyikan WhatsApp footer landing (2026-12-28, branch fix/sembunyikan-whatsapp)
- Keputusan pemilik (b) sebelum deploy 00:00: tautan WhatsApp contoh `wa.me/NOMOR_TELEPON` disembunyikan. `footerContent.contact.showWhatsapp = false`; `footer.tsx` merender kedua tautan WhatsApp (kolom Kontak saat newsletter aktif, tombol pengganti saat newsletter mati) hanya bila flag true. Untuk menampilkan lagi: isi nomor asli di `whatsappHref` dan set `showWhatsapp: true`.
- Tes: e2e `hero.spec.ts` 0 tautan WhatsApp di footer dan 0 `a[href*="NOMOR_TELEPON"]`; tes flag newsletter mati ikut disesuaikan. Landing e2e 13 lulus, 1 dilewati; `curl localhost:3300 | grep -c NOMOR_TELEPON` = 0, `wa.me` = 0.

## 2026-12-29 — Deploy produksi 00:00 WIB (main b2540bd)
- Isi: landing pastel, diskon kasir berlaku saat diketik (tanpa tombol "Diskon %"), sembunyikan testimoni, hapus Minta demo, warna ungu + kolom kosong Masuk/Daftar, sembunyikan WhatsApp footer.
- Gate qa sebelum deploy (4b90335): 749 tes lulus (shared 131, ui 5, admin-web 10, web 190, api 413), build 6/6, kontras lulus. Paket `deploy/pos-deploy.tgz` 35.807.496 byte, 0 file .env, 0 file kunci; tanpa migrasi dan tanpa prisma generate (db/api tidak berubah sejak e9004dc).
- Backup DB `~/backups-pos/pos-20261228T170017Z-pre-deploy.sql.gz` (171.153 byte, 68 tabel). Salinan versi lama untuk rollback `~/backups-pos/app-e9004dc-pre-b2540bd.tgz` (40.081.404 byte). Ekstrak dan restart 00:00 WIB.
- Smoke baca-saja, semua 200: /, /masuk, /daftar, /admin/login, kopisore /login, /api/v1/public/store. HTML landing: "Minta demo" 0, "Kata pemilik usaha" 0, NOMOR_TELEPON 0, wa.me 0. Chunk /masuk memuat `from-[#3f3496]` (1 chunk). Chunk kasir page-e568dc4db0871377.js: "Diskon %" 0, "Diskon persen" 1. Tidak ada transaksi dibuat.
- Menunggu pemilik: placeholder EMAIL_ANDA di footer (3 kemunculan di HTML landing), 4 temuan security diskon/pembayaran di atas, nomor WhatsApp asli, 3 testimoni asli.

## 2026-12-29 — Perbaikan 502 gateway produksi (main aa0a6a8, branch fix/gateway-port)
- Laporan pemilik: ubykasir.com 502 (Cloudflare) 07:42 UTC. Saat dicek semua 200; proses baru menyala ±1,5 menit sebelumnya.
- Diagnosis (stderr.log server, baca-saja): LiteSpeed mematikan app setelah 300 detik tanpa permintaan (2.220 kali). Saat bangun, proses admin lama kadang masih memegang port: EADDRINUSE 127.0.0.1:47102 (64 kali) dan 47099 (1 kali); "Layanan admin berhenti; gateway berhenti" 32 kali -> 502. Penyebab kedua, belum diperbaiki: batas proses/thread akun hosting ("fork: Resource temporarily unavailable" 234 kali, "OS can't spawn worker thread" + panic mesin Prisma 24 kali; server 72 CPU, load 16).
- Perbaikan `scripts/prod-gateway.mjs`: tunggu port web, admin, dan internal bebas (maks 20 detik) sebelum dipakai; anak (next-server) dijalankan dengan `--import` data URL yang membuatnya berhenti sendiri bila induk mati. Uji mandiri: anak yang induknya di-SIGKILL berhenti sendiri dalam 4 detik.
- Gate: lint OK, typecheck OK, shared 131, ui 5, admin-web 10, web 190, api 413, build 6/6.
- Deploy: backup `~/backups-pos/pos-20261229T080426Z-pre-deploy.sql.gz` (213.588 byte, 68 tabel), salinan versi lama `app-b2540bd-pre-aa0a6a8.tgz` (40.180.853 byte), paket 35.808.078 byte, restart 15:04 WIB, tanpa migrasi. Smoke 200: /, /masuk, /daftar, /admin/login, kopisore /login, /api/v1/public/store. Dua restart terkendali: admin 200 dalam 1-2 percobaan, 0 baris baru di stderr.log, tidak ada next-server yatim.
- Menunggu pemilik: cek cPanel Resource Usage (faults NPROC/EP/PMEM) untuk penyebab kedua.

## P-007a Pembacaan angka CSV produk (2026-12-29, branch fix/csv-baca-angka)
- Masalah: `parseNumber` di kartu CSV membuang semua titik, jadi takaran "0.5" hasil ekspor terbaca 5, "0.02" jadi 2, "25000.00" jadi 2.500.000; impor ulang melipatgandakan resep tanpa galat. Spesifikasi: `produk/spesifikasi/P-007a-baca-angka.md` (lokal).
- Perubahan: `apps/web/lib/csv-number.ts` baru, `parseCsvRupiah` (Rupiah bulat > 0; "Rp 25.000", "25,000", "25.000,00" = 25000; pecahan bukan nol ditolak) dan `parseCsvDecimal` (titik atau koma desimal, maks 4 angka; satu tanda + tepat 3 digit seperti "1.500" ditolak sebagai ambigu dengan pesan "Tulis 1500 atau 1,5"; huruf, minus, spasi, di atas batas API ditolak). Kartu lama memakai keduanya untuk harga dan takaran resep; `parseNumber` dihapus.
- Perubahan perilaku disengaja: "25,000" di kolom harga dulu 25, sekarang 25000; takaran "1.125" dari ekspor lama ditolak sebagai ambigu (ekspor format baru di P-007d).
- Tes: csv-number.test.ts (53), product-csv-card.test.tsx +2 (parseRecipe "0.5" = 0,5; "1.125" ditolak).
- Gate: lint OK, typecheck OK, shared 131, ui 5, admin-web 10, web 245, api 413, build 6/6.
- Menunggu pemilik: izin merge dan deploy. Berikutnya P-007b sampai d.

## P-007b-d Impor/ekspor CSV Expert satu berkas (2026-12-29, branch feat/csv-impor-expert, dari fix/csv-baca-angka)
- Spesifikasi `produk/spesifikasi/P-007*.md` + `P-007-kontrak-api.md`, keputusan pemilik: "Cara A" satu baris per bahan resep; simpan yang benar saja; bahan baru harga 0 boleh dengan peringatan (sel kosong = salah); centang "Perbarui harga bahan" untuk pemilik/manajer.
- API: `POST /products/import/preview`, `POST /products/import`, `GET /products/export` (`modules/products/import-routes.ts`), pemeriksa tunggal `checkProductImport` + `saveProductImport` (transaksi per menu, kunci tenant, `lockIngredients` sebelum ubah harga), audit per menu/bahan + ringkasan. Gerbang: izin manage_products + manage_stock, fitur `hpp` dan `inv`.
- Web: `lib/csv-file.ts` (deteksi pemisah, BOM, kutip; tulis titik koma + BOM; penjaga rumus `=+-@\t\r'`), `formatCsvDecimal/formatCsvRupiah`, kartu `product-csv-card.tsx` diganti (pratinjau, daftar masalah, unduh baris gagal).
- Tes: api product-import.test.ts 11, web csv-file.test.ts + product-csv-card.test.tsx 16 + csv-number.
- Gate (setelah perbaikan temuan security): lint OK, typecheck OK, shared 131, ui 5, admin-web 10, web 280, api 424, build 6/6. Kode tidak berubah sejak gate.
- Uji manual lokal (kopisore, pemilik): ekspor 35 baris titik koma; template 4 baris; impor berkas ubahan -> pratinjau "1 menu baru, 2 menu diubah, 11 menu tidak berubah, 1 bahan baru", baris 37 harga "abc" ditolak; simpan 14 menu; DB: Americano 23000, takaran croissant 0,5000, Teh celup 500/pcs, TES Salah tidak ada; HPP croissant Rp3.750; audit "Impor menu CSV: 1 menu baru, 2 diubah, 1 bahan baru"; ekspor lalu impor ulang = 0 berubah. Kasir: ekspor 403.
- Penyimpangan: galat validasi 400 (bukan 422); gerbang `inv` di rute, bukan FEATURE_ROUTES; harga bahan diperbarui sebelum menu disimpan.
- Belum diuji: centang "Perbarui harga bahan", buka di Excel sungguhan, BOM berkas unduhan. Menunggu pemilik: merge fix/csv-baca-angka + feat/csv-impor-expert, deploy.

## P-008 Impor/ekspor CSV Basic (2026-12-29, branch feat/csv-basic, dari feat/csv-impor-expert 86109bf)
- Spesifikasi `produk/spesifikasi/P-008*.md`, keputusan pemilik: impor menimpa stok menu bila sel terisi (kosong = tidak berubah, pratinjau "87 menjadi 80", audit stok lama/baru); HPP kosong = peringatan; berkas menang untuk harga dan HPP; stok minus diekspor apa adanya, minus sama dengan tersimpan = tidak berubah, minus lain = galat. Satu baris P-008c yang masih menulis "stok minus ditulis 0" disamakan dengan keputusan ini.
- API (endpoint sama dengan Expert): mode dipilih server dari paket (`inv` ada = Expert, tidak = Basic), dibaca sekali per permintaan di preHandler (temuan security). Basic cukup `manage_products`. `checkProductImportBasic` (pratinjau dan simpan ulang), `saveProductImportBasic` (transaksi per menu + kunci tenant, kategori baru hanya untuk menu sah, menu tak berubah tidak ditulis, menu baru isTracked false + 3 kanal), `exportProductsBasic`. Berkas Expert di Basic ditolak "Berkas ini untuk paket Expert (ada kolom bahan). Unduh template Basic." dan sebaliknya.
- Web: `product-csv-basic-card.tsx` (baru, 7 kolom), Pengaturan menampilkan kartu Basic tanpa `inv` dan kartu hanya untuk peran ber-`manage_products`; `parseCsvWholeNumber` untuk HPP/Stok; pembaca, pratinjau, dan daftar masalah dipakai bersama dengan kartu Expert.
- Perbaikan bug lama Expert (ditemukan saat uji manual): awalan "Baris N, menu:" tercetak dua kali untuk pesan dari server; `issueText()` menulisnya sekali (tes baru di product-csv-card.test.tsx).
- Tes: api product-import-basic.test.ts 12 (baru), product-import.test.ts disesuaikan (Basic tidak lagi 402; berkas paket lain ditolak 400); web csv-number +27, product-csv-basic-card 11, settings-csv-card 3, issueText 1.
- Gate: lint OK, typecheck OK, shared 131, ui 5, admin-web 10, web 321, api 436, build 6/6.
- Uji manual lokal (warkop-ujo, pemilik Basic): ekspor 2 menu dan template 2 baris CONTOH, keduanya ber-BOM EF BB BF; impor berkas ubahan -> pratinjau "1 menu baru, 2 menu diubah", "cappuchino: stok 87 menjadi 80", "roti bakar: harga Rp 10.000 menjadi Rp 12.000", HPP kosong = peringatan, stok -1 menu baru = galat; simpan 3 menu; DB: cappuchino stok 80, roti bakar 12000 stok tetap 89 (sel kosong), TES Kerupuk HPP NULL stok 30, 3 kanal; audit "Produk cappuchino diubah, stok 87 menjadi 80"; berkas Expert ditolak; ekspor lalu impor ulang = 0 berubah.
- Penyimpangan: galat validasi 400 (spesifikasi 422), sama dengan Expert dan API lain. Harga tersimpan berdesimal akan ditolak saat impor ulang. Collation MariaDB produksi untuk nama beda huruf besar/kecil belum dicek.
- Belum diuji: ponsel 360px, Excel Indonesia dan Google Sheets (P-008c kriteria 8, uji manual pemilik), ekspor > 2000 menu. Menunggu pemilik: commit/push, merge, deploy.

## P-009 Catatan per item di Kasir (2026-12-29, branch feat/catatan-item, worktree ../POS-catatan)
- Spesifikasi `produk/spesifikasi/P-009-catatan-per-item.md`, disetujui pemilik: produk tanpa modifier tetap satu ketukan; catatan lewat tombol di baris keranjang; struk pelanggan mencetak catatan. Tanpa migrasi (server sudah menerima `note`, maks 120, dipangkas).
- Web: `pos/cart-line-note.tsx` (baru, "+ Catatan"/"Ubah catatan", Simpan/Hapus/Batal, maxLength 120); `pos/page.tsx` `lineKey()` + `changeNote()` (gabung bila kunci sama, jumlah dijumlah), dipasang di keranjang HP dan panel tablet/desktop; kolom catatan dialog modifier kini maxLength 120; `receipt-view.tsx` mencetak "Catatan: ...".
- API: `serialization.ts` `itemLine()` membuat `itemSummary`/`pendingItemSummary` "1× Steak (matang)"; item tanpa catatan tidak berubah (order-add-items.test.ts:288 tetap). KDS web dan APK menampilkannya apa adanya; Beranda juga.
- Keamanan (temuan security, rendah): catatan bisa dikirim pelanggan QR lewat API, jadi di ringkasan catatan dijadikan satu baris dan "×" diganti "x" agar tidak menyamar sebagai item lain. Sisa risiko: teks seperti "matang), 2x Tomahawk (" tetap tampil di KDS; solusi penuh = field catatan terpisah per item (perlu ubah KDS web + APK).
- Tes: `order-item-notes.test.ts` 8 (K4, K5 120/121 Basic+Expert+tambah item, K5 spasi, K6 402 modifier Basic, K6 subtotal/total/HPP/stok identik, K7 format, K7 sanitasi, K8 lintas tenant daftar/detail/struk/PATCH + dapur 403); `pos-item-note.test.tsx` 5; `receipt-view.test.tsx` 1.
- Penyimpangan: asersi urutan ringkasan K7 dibuat tidak bergantung urutan, karena item dari satu permintaan bisa punya createdAt sama (presisi ms) sehingga urutan item di daftar/KDS/struk tidak tetap. Ini perilaku lama, tidak diubah.
- Gate: lint OK, typecheck OK, shared 131, ui 5, admin-web 10, web 196, api 421, build 6/6.
- Menunggu pemilik: commit/push, merge, deploy; uji manual di browser belum dilakukan.

## P-010b tahap 1 Kelola tambahan (modifier) di web (2026-12-29, branch feat/kelola-tambahan dari main)
- Keputusan pemilik: tahap 1 tanpa grup dan tanpa efek bahan; grup wajib/maks menyusul bersama P-010a dan P-010c.
- Web: tombol "Pilihan menu" di Produk & HPP (hanya paket dengan `mod` dan peran `manage_products`), `components/staff/modifier-manager.tsx`: daftar termasuk nonaktif, buat/ubah nama dan harga (pembaca Rupiah tegas: "12.500" = 12500, "7.5"/"-1" ditolak), nonaktifkan/aktifkan lagi, pasang ke produk (PUT hanya untuk produk yang berubah). Kunci cache memuat tenantId; `logout` kini mengosongkan cache React Query (temuan security).
- API: harga tambahan wajib Rupiah bulat (`moneySchema.int`), nama kembar per outlet ditolak 409 "Nama tambahan sudah dipakai.", audit ubah menyebut nama/harga/status lama dan baru (metadata priceOld/priceNew).
- Tes: api modifier-manage.test.ts 4 (harga bulat, 409, harga 7000->8000 pesanan lama 57000 baru 58000 + audit, aktif/nonaktif, Basic 402, kasir 403, lintas tenant GET/PATCH/DELETE 404 dan PUT produk 400); web modifier-manager 10, products-modifier-button 3, auth-provider 1.
- Gate: lint OK, typecheck OK, shared 131, ui 5, admin-web 10, web 204, api 417, build 6/6.
- Uji manual lokal (kopisore, pemilik): "7.5" ditolak dengan pesan; "Saus Mushroom" 7.000 tersimpan Rp7.000; dipasang ke Americano; dialog kasir menampilkan "Saus Mushroom +Rp7.000" bersama Extra shot. Data uji ini masih ada di DB lokal.
- Sisa temuan security rendah (tidak diubah): GET /modifiers bisa dibaca kasir/dapur Expert outlet sendiri; audit PUT /products/:id/modifiers tanpa daftar lama/baru; kunci cache lama (produk, kategori, paket) tanpa tenantId, tertutup oleh clear saat logout.
- Belum diuji manual: ubah harga, nonaktifkan, lepas dari produk, tampilan ponsel. Menunggu pemilik: commit/push, merge, deploy.

## 2026-12-29 — Merge ke main (395c366, d74e582, fcca852)
- Digabung `--no-ff`: feat/csv-basic (memuat fix/csv-baca-angka 5cb6ea9 dan feat/csv-impor-expert 86109bf; P-008 917e065), feat/catatan-item (P-009 933227d), feat/kelola-tambahan (P-010b ec48806). Bentrok hanya di docs/progress.md (catatan kedua sisi dipertahankan).
- Gate gabungan di main: lint OK, typecheck OK, shared 131, ui 5, admin-web 10, web 341, api 448, build 6/6.
- APK: feat/catatan-item (98aad2c) digabung ke main APK (80c92b4); :shared:testAndroidHostTest 90/0, assembleDebug lulus; sudah di-push.
- Belum dideploy. Menunggu pemilik: deploy web (tanpa migrasi baru), rilis APK versi baru.

## P-010 Grup pilihan modifier: P-010a server, P-010b tahap 2 kelola grup, P-010c pemilih (2026-12-29, branch feat/grup-pilihan web dan APK, belum di-commit)
- Keputusan pemilik: layar grup ikut dikerjakan; pesanan offline APK diterima tanpa cek wajib minimal, tetapi batas maksimal tetap ditegakkan dan kekurangan dicatat di audit (keputusan A atas temuan security); nama tambahan tetap unik per outlet; struk menampilkan pilihan Rp0.
- Migrasi baru `20261229100000_modifier_groups`: tabel modifier_groups (masuk TENANT_TABLES), modifiers.group_id (FK SET NULL) dan sort_order, order_item_modifiers.group_name_snapshot dan sort_order. Sudah dijalankan di DB lokal pos dan pos_test, belum di produksi.
- API: /modifier-groups GET/POST/PATCH/DELETE (hapus hanya jika kosong, "Pindahkan pilihan dulu"), PUT /modifier-groups/:id/modifiers (isi dan urutan), PATCH /modifiers/:id groupId/sortOrder; manage_products untuk menulis, fitur 'mod' (Basic 402), audit setiap perubahan.
- Respons produk: `modifiers` datar tetap (APK lama aman) + groupId/sortOrder, `modifierGroups`, `modifiersIncomplete`; publik hanya tanda incomplete (tanpa nama grup).
- Pesanan: cek grup di prepareLines (kasir, QR, website, tambah item dine-in), 409 "Saus steak: pilih tepat 1" / "Sambal: pilih 1 sampai 2"; dilewati untuk paket tanpa mod+inv dan tambah jumlah item lama; offline: maksimal ditolak, kekurangan minimal diterima dan diaudit "Pesanan offline X tidak memenuhi pilihan menu: ...". Harga dan stok tidak berubah. itemSummary KDS "1× Steak [Saus steak: Black pepper · Sambal: SP, P] (matang)"; teks dinetralkan (karakter kontrol/bidi, kurung siku, "×").
- Web: kelola grup di "Pilihan menu" (label wajib/opsional, cek min<=maks, pilih grup per tambahan, naik/turun, tanda "Pilihan menu belum lengkap"); pemilih kasir dan pelanggan QR/website (radio untuk maks 1, kotak centang berhenti di maks, Tambah nonaktif sampai wajib terpenuhi); keranjang, struk, detail pesanan per grup.
- APK: DTO dengan bawaan (respons lama tetap terbaca), pemilih grup, kunci gabung tidak peduli urutan, struk dan tiket dapur per grup (Rp0 ikut), pilihan nonaktif atau dari grup nonaktif tidak ditawarkan.
- Tes: api modifier-groups.test.ts 14 (a1-a8, b3/b5/b6, offline keputusan A, Rp174.000 dan stok x2, dua tenant termasuk rute publik), order-item-notes +1 pemeriksaan penetralan teks, basic-plan-gates +1; web +21 (modifier-manager 7, pos-modifier-groups 5, modifier-picker 5, lainnya 4); APK ModifierGroupTest 9, EscPosTest +1, ViewModelTest +1.
- Gate web: lint OK, typecheck OK, shared 131, ui 5, admin-web 10, web 362, api 462, build 6/6. Gate APK: testAndroidHostTest 101/0, assembleDebug dan kompilasi iOS lulus.
- Uji manual lokal (kopisore, pemilik): grup "Gula" min 2 maks 1 ditolak "Minimal tidak boleh lebih besar dari maksimal"; Gula wajib tepat 1 dibuat; Gula normal dan Less sugar (Rp0) dimasukkan ke grup dan dipasang ke Café Latte; dialog kasir "Gula · Wajib pilih 1" radio, Tambah nonaktif "Lengkapi pilihan: Gula: pilih tepat 1"; Less sugar + Oat milk x2 = Rp68.000, keranjang "Gula: Less sugar · Oat milk"; keranjang dikosongkan, tidak ada pesanan dibuat. Data uji grup Gula masih di DB lokal.
- Temuan security rendah yang dicatat tanpa diubah: FK komposit grup-outlet di DB, audit grup asal saat pilihan dipindah lewat PUT, kemungkinan balapan hapus grup, belum ada tes multi-outlet, downgrade ke Basic membuat grup wajib berbayar tidak ditegakkan.
- Belum diuji manual: APK di perangkat dan printer, QR/website di ponsel, KDS dengan pesanan bergrup sungguhan. Menunggu pemilik: commit/push, merge, deploy (wajib backup DB lalu migrasi), rilis APK.
- Uji manual tablet (emulator Pixel C API 35, 2560x1800, APK debug uji sementara ke server lokal lewat adb reverse + /etc/hosts emulator; perubahan URL dan cleartext dikembalikan, tidak di-commit): login akun uji lokal (tertaut ke Sari Manajer, kredensial di .claude/akun-uji-lokal.md, tidak di repo) + kode dari /dev/outbox, PIN dimasukkan pemilik. Kasir Rina: Café Latte menampilkan "Gula · Wajib pilih 1" dan "Tambahan"; Tambah nonaktif dengan "Pilih dulu: Gula"; memilih Less sugar melepas Gula normal; Less sugar + Oat milk x2 = Rp68.000; tambah ulang dengan urutan terbalik jadi satu baris jumlah 3 Rp102.000, teks "Gula: Less sugar · Oat milk"; keranjang dikosongkan, tidak ada pesanan.
- Temuan UX tablet diperbaiki (PosScreen.kt ChoiceSection/ChoiceMark): sakelar dengan nama ganda diganti tombol radio (grup maks 1) dan kotak centang (lainnya), nama sekali, harga di kanan, seluruh baris bisa diketuk (toggleable dengan peran RadioButton/Checkbox), pilihan di batas maks tampil redup. APK 101/0, assembleDebug dan iOS lulus. Dicek ulang di tablet: Less sugar melepas Gula normal, Oat milk tercentang, Rp34.000, Tambah aktif.

## 2026-12-29 — Uji manual 8 catatan pemilik di tablet dan perbaikan tampilan APK (web fix/urut-tambahan, APK fix/apk-tampilan-pilihan, belum di-commit)
- Uji tablet (emulator Pixel C mendatar, APK uji ke server lokal, data uji lokal: kategori "Steak (uji)", Steak Ayam Rp30.000, Steak Crispy Rp35.000, grup Saus steak 1/1, Level pedas 1-2 urut SP, S, P, PB, TB, Nasi 0-1 (Nasi TO +5.000), Daun jeruk 0-1, tambahan Basreng 5.000, Kripik pouch 8.000, Ekstra saus madura 3.000, Ekstra kentang 6.000, Upgrade saus 7.000 hanya di Steak Crispy; harga contoh uji).
- Hasil: (1) catatan tersimpan, tampil di dapur; (2) saus wajib 1 radio, upgrade hanya Steak Crispy; (3) level pedas berhenti di 2; (4) custom produk tidak ada fiturnya; (5) ubah nama produk di APK sebagai Pemilik berhasil ("Steak Ayam" -> "Steak Ayam Original"); (6) CSV tidak ada di APK, hanya web; (7) nasi dan daun jeruk opsional serta tambahan berfungsi, ongkir belum ada (P-011); (8) Steak Crispy lengkap = Rp52.000 sama dengan server. Pesanan uji lokal POS-1036 (Takeaway, belum dibayar): dapur "1× Steak Crispy [Saus steak: Saus Black Pepper · Level pedas: SP, S · Nasi: Nasi TO · Daun jeruk: Pakai daun jeruk · Tambahan: Basreng, Upgrade saus] (tanpa sayur)".
- Perbaikan APK: pilihan dan catatan di baris keranjang dan detail pesanan tidak lagi dipotong satu baris (catatan tampil "Catatan: ..."); grid kasir tablet kini membaca state kategori/pencarian (sebelumnya baru berubah saat produk dimuat ulang, sekitar 2 detik, sehingga ketukan bisa mengenai menu lain); "Tambahan" diurutkan sortOrder lalu nama. Web: bagian Tambahan pemilih juga diurutkan sama.
- Tes: APK ModifierGroupTest +1 (102/0, assembleDebug dan iOS lulus); web modifier-picker.test.ts +1. Gate web: lint OK, typecheck OK, shared 131, ui 5, admin-web 10, web 363, api 462, build 6/6. Catatan: typecheck sempat gagal karena dist @pos/shared lokal usang, lulus setelah `pnpm --filter @pos/shared build`.
- Dicek ulang di tablet: kategori langsung tersaring (0,4 detik setelah ketuk), keranjang menampilkan semua pilihan dan "Catatan: tanpa sayur", Tambahan urut abjad, detail POS-1036 lengkap.
- Belum diuji: cetak struk ke printer, CSV di browser tablet, tablet 7 inci. Menunggu pemilik: commit/push kedua branch, keputusan "custom produk", P-011 ongkir.

## 2026-12-29 — P-011 ongkir sebagai titipan kurir (web dan APK feat/ongkir, belum di-commit)
- Keputusan pemilik: tipe pesanan baru Delivery; ongkir hanya untuk Delivery di kasir; tanpa pajak/layanan, diskon tidak memotong; Basic dan Expert; salah ketik = batal lalu buat ulang; kasir, pemilik, manajer boleh mencatat serah; batal serah dan laporan hanya pemilik/manajer. Dicatat di produk/spesifikasi/P-011-ongkir.md.
- Migrasi baru 20261230100000_shipping_handovers (enum DELIVERY, orders.shipping_amount default 0, tabel shipping_handovers di TENANT_TABLES). Dijalankan hanya di DB lokal pos dan pos_test.
- API: shippingAmount di POST /orders dan respons pesanan; POST/GET /shipping-handovers, POST /shipping-handovers/:id/void, GET /reports/shipping; izin baru record_shipping_handover; arus kas shippingReceived/shippingHandedOver; neraca shippingDeposit/shippingReceivable; daily-closing shippingAmount.
- Ongkir bukan penjualan: laba rugi, Beranda, /reports/summary, sales-by-channel, daily-closing. Kas sistem dikurangi serah yang tidak batal. Cek saldo serah dalam transaksi dengan kunci baris store.
- Tes ditulis dulu: money.test.ts 4 gagal sebelum kode; qa 22 gagal/14 lulus sebelum kode (14 itu tes penolakan yang skemanya sudah masuk); APK MoneyTest gagal kompilasi lalu gagal asersi sebelum kode.
- Security: tidak ada tinggi. Dua sedang diperbaiki di recordPayment: pesanan REFUNDED tidak bisa dibayar lagi (409), jumlah bayar harus sama dengan total (400). Dua tes baru di shipping-deposit.test.ts gagal tanpa perbaikan (expected 200 to be 409/400) dan lulus dengan perbaikan.
- Low tersisa (dicatat, tidak dikerjakan): serah bertanggal mundur hanya dicek terhadap saldo tanggal itu dan hari ini; refund bersamaan tidak memakai kunci yang sama; kasir bisa menebak saldo dari pesan tolak; pembulatan toko bisa membuat penjualan negatif kecil bila diskon 100% dan ongkir tidak bulat; loadShippingFlows memuat semua riwayat; writeAudit di luar transaksi; tanggal form serah memakai zona peramban.
- Gate web: lint OK, typecheck OK, shared 140, ui 5, admin-web 10, web 386, api 500, build OK. APK: 106/0, assembleDebug dan iOS lulus.
- Uji manual tablet (APK uji ke server lokal, Pemilik): Delivery ada di pemilih tipe; ongkir "12.5" ditolak "Ongkir harus Rupiah bulat" dan Konfirmasi nonaktif; "12.000" menampilkan baris Ongkir Rp12.000, total Rp35.000; POS-1037 lunas Rp35.000; detail menampilkan Ongkir terpisah; omzet Beranda naik dari Rp60.000 ke Rp83.000 (bukan Rp95.000).
- Uji manual web: serah 20.000 ditolak "Jumlah serah melebihi saldo titipan ongkir."; serah 12.000 "Kurir Andi" tersimpan; Laporan ongkir Desember: diterima 12.000, dikembalikan 0, diserahkan 12.000, saldo akhir 0, 1 pesanan.
- Catatan tampilan: Closing Harian menampilkan tunai diharapkan Rp83.000 tanpa menyebut ongkir di laci; laporan ongkir menampilkan semua hari termasuk yang nol; isian ongkir APK hanya bisa diketuk di kotak angka sebelah kanan (sama dengan Diskon).
- Belum: cetak struk ke printer, laporan ongkir di ponsel, fixture APK dibuat ulang setelah commit web (hash sumber). Menunggu pemilik: commit/push, deploy dengan backup DB dan migrasi baru.

## 2026-12-29 — P-012 halaman Detail menu untuk mengatur pilihan (web, branch feat/detail-menu, belum di-commit)
- Dasar: rancangan tim desain yang disetujui pemilik (produk/desain/menu-detail/, tidak di-commit); spesifikasi produk/spesifikasi/P-012-detail-menu.md, P-012a, P-012b. Keputusan pemilik: formulir di dalam halaman, aturan hanya "Wajib pilih satu" dan "Boleh pilih beberapa", tombol lama "Pilihan menu" dihapus. Keputusan lead (dicatat di spesifikasi, pemilik meminta dilanjutkan): urutan naik/turun; menu "..." per grup (lepas, nonaktifkan, hapus grup kosong); Ubah info/Resep membuka dialog lama; pilihan baru pada grup bersama hanya ke menu ini; "Pakai tambahan yang sudah ada".
- API (tanpa migrasi): POST /products/:id/modifier-groups (grup baru + pilihan + pasang, satu transaksi), POST /products/:id/modifier-groups/:groupId (pakai grup yang ada), POST /products/:id/modifier-options (tambah satu pilihan ke menu ini), POST /products/:id/modifiers (pasang tambahan lama, hanya menambah). Izin manage_products, fitur mod (feature-routes), audit per aksi. Grup baru di urutan terakhir.
- Web: rute /app/products/[id] dengan components/staff/menu-detail.tsx; nama menu di Produk & HPP menjadi tautan (Expert + manage_products); modifier-manager.tsx dan tesnya dihapus; pratinjau kasir memakai ModifierPicker dengan tanda "Baru".
- Tes: qa product-modifier-detail.test.ts 10 tes (9 gagal semua sebelum kode backend: rute tidak ditemukan); web menu-detail.test.tsx 21, products-menu-link.test.tsx 4; basic-plan-gates ditambah dua rute baru dengan body sah (validasi skema berjalan sebelum gerbang paket).
- Security: tidak ada tinggi/sedang. Empat rendah diperbaiki: tambahan/grup nonaktif ditolak saat dipasang (tes baru gagal tanpa perbaikan: "expected [400] to include 200"); "Lepas dari menu ini" dan ubah urutan pilihan mengambil data terbaru sebelum PUT; id di alamat dicek UUID sebelum memanggil API.
- Gate: lint OK, typecheck OK, shared 140, ui 5, admin-web 10, web 392, api 510, build OK.
- Uji manual (Chrome, lokal, Pemilik): tombol "Pilihan menu" hilang; klik Steak Ayam Original membuka Detail menu dengan 4 grup · 4 tambahan dan aturan dalam kalimat; formulir grup "Ukuran porsi" (Wajib pilih satu, Reguler 0, Jumbo 8.000) memperbarui pratinjau dengan tanda Baru, tersimpan "Grup pilihan disimpan.", jadi 5 grup; peringatan keluar halaman muncul saat formulir belum disimpan; kasir web menampilkan Ukuran porsi Wajib pilih 1 dengan Jumbo +Rp8.000.
- Ditemukan dan diperbaiki saat uji manual: kolom nama pilihan menyempit (w-full bawaan Input mengalahkan w-28; harga dibungkus div w-28); harga awal "0" kini terseleksi saat diketuk sehingga ketikan menggantikannya; grup baru sebelumnya muncul paling atas.
- Fungsi modal lama yang tidak dipindah: memasang satu tambahan ke banyak menu sekaligus, dan memindah tambahan antar grup. Data lama tidak hilang.
- Belum: versi ponsel diuji di perangkat, APK (pengaturan pilihan tetap web saja). Data uji lokal: grup "Ukuran porsi" di Steak Ayam Original. Menunggu pemilik: commit/push/merge/deploy.

## 2026-12-29 — Area klik sel Produk (web fix/tap-baris-produk) dan Detail menu di APK (APK feat/detail-menu), belum di-commit
- Permintaan pemilik: Detail menu di APK; area tap diperbesar lalu dikoreksi "hanya pada produk saja" = seluruh sel Produk (nama + kategori), bukan seluruh baris. "Pakai grup yang sudah ada" tetap dipertahankan (keputusan pemilik).
- Web: sel Produk dibungkus satu tautan blok ke /app/products/:id (Expert + manage_products); harga, sakelar, dan tombol tidak membuka Detail menu. Tes products-menu-link.test.tsx memastikan kategori di dalam tautan dan harga tidak.
- APK: MenuDetailViewModel.kt dan MenuDetailScreen.kt (fitur sama dengan web, memakai rute server yang sudah ada, tanpa perubahan server); sel Produk di daftar APK membuka Detail menu; dua kolom di tablet mendatar dengan gulir terpisah agar pratinjau tetap terlihat; satu kolom dengan lembar pratinjau di layar tegak/ponsel. Tes ditulis dulu (gagal kompilasi 248 galat sebelum kode); 12 tes baru di ViewModelTest.
- Security: tidak ada tinggi/sedang. Rendah yang diperbaiki di APK: panel yang dibuka selama simpan tidak tertutup; lepas grup dan ubah urutan memakai anggota grup terbaru dan berhenti bila grup sudah dihapus; pesan jelas untuk harga lama berdesimal. Rendah dibiarkan: urutan grup dikirim PATCH satu per satu (dimuat ulang setelahnya).
- Gate web: lint OK, typecheck OK, shared 140, ui 5, admin-web 10, web 392, api 510, build OK. Gate APK: 118/0, assembleDebug dan iOS lulus.
- Uji manual tablet (Pixel C mendatar, APK uji ke server lokal, Pemilik): ketuk kategori di sel Produk membuka Detail menu; 5 grup · 4 tambahan, aturan dalam kalimat; tombol tambah grup tersembunyi saat formulir terbuka; harga "0" tergantikan (bukan "02.000"); server menolak "Nama grup sudah dipakai." dan "Nama tambahan sudah dipakai." dengan isian tetap; grup "Sambal steak" (+Rp2.000) tersimpan di urutan terakhir; penjaga "Ada isian yang belum disimpan" muncul pada tombol kembali; setelah perbaikan, pratinjau tetap terlihat saat kolom kiri digulir.
- Catatan: sakelar POS Americano di data lokal dimatikan oleh Pemilik pukul 22.21 WIB (audit), bukan oleh uji. Data uji lokal: grup "Sambal steak", "Ukuran porsi".
- Belum: layar tegak/ponsel APK diuji di perangkat, tombol kembali iOS (tidak ada). Menunggu pemilik: commit/push/merge, rilis APK.

## 2026-12-29 — Deploy produksi 22.49 WIB (main a5c3980) dan rilis APK 0.1.2
- Isi sejak aa0a6a8 (20 commit): ongkir dan tipe Delivery (P-011), grup pilihan dan halaman Detail menu (P-012), sel Produk membuka Detail menu, CSV impor/ekspor, perbaikan pembayaran (refund/jumlah).
- Paket `deploy/pos-deploy.tgz` 35.934.945 byte, 0 file .env/kunci. Dependensi tidak berubah (tanpa pnpm install).
- Backup DB `~/backups-pos/pos-20261229T154844Z-pre-deploy.sql.gz` (213.820 byte, 68 tabel). Salinan versi lama untuk rollback `~/backups-pos/app-aa0a6a8-pre-a5c3980.tgz` (40.215.137 byte); rollback kode juga wajib `prisma generate` ulang dari skema lama (kolom/tabel baru boleh tetap ada).
- Urutan: ekstrak prisma saja -> `migrate deploy` (node --single-threaded, thread 1) "All migrations have been successfully applied" (20261229100000_modifier_groups, 20261230100000_shipping_handovers; hanya CREATE/ADD) -> `prisma generate` -> ekstrak paket -> restart 22.49 WIB.
- Smoke baca-saja percobaan pertama semua 200: /, /masuk, /daftar, /admin/login, kopisore /login, kopisore /app/products, /api/v1/public/store. Rute baru tanpa token: /api/v1/shipping-handovers 401, /api/v1/modifier-groups 401. Build memuat app/products/[id]/page.js berisi "Detail menu". stderr.log tidak berubah setelah restart; satu panic tokio pukul 22.49.41 (sebelum restart, proses lama/generate, pola batas thread yang sudah dikenal). Tidak ada transaksi dibuat.
- APK 0.1.2 (APK main fa1a256): versionCode 3, 14.563.464 byte, sertifikat sama dengan 0.1.1, tes 118/0, salinan `~/Downloads/ubykasir-0.1.2.apk`.
- Menunggu pemilik: cek Detail menu dan laporan ongkir di produksi setelah login; pasang APK 0.1.2 di tablet; keputusan yang masih terbuka (titipan ongkir di Closing Harian, custom produk, foto Steak Ayam Original, harga Steak Crispy).

## Pengaturan pembayaran, nomor meja, QRIS, ganti seluruh menu (branch feat/pengaturan-bayar, belum commit)

- Item 6: persen layanan bisa diubah kasir saat bayar (`serviceRate` per pesanan, POS saja, bukan ONLINE/traktir). Pajak tetap dihitung dari subtotal + layanan. Tes: order-service-fee (+2), pos-service-rate (3).
- Item 3: foto QRIS di Pengaturan (migrasi baru `20261231100000_qris_image`), tampil di kasir saat metode QRIS. GET semua staf, POST/DELETE `manage_settings`, ada audit. Tes: store-qris (3), settings-qris (2), pos-qris (2).
- Item 2: nomor meja ketik bebas di kasir dine-in (migrasi baru `20261231110000_order_table_label`); `tableId` lama tetap berlaku untuk APK 0.1.2. Tes: order-table-label (3); dua tes pos-entitlements tentang /tables diganti (bukan dilonggarkan).
- Item 1: impor CSV "Ganti seluruh menu" (Basic dan Expert), hapus permanen menu yang tidak ada di berkas; hanya jalan bila berkas bebas galat; wajib centang konfirmasi; riwayat pesanan utuh (productId jadi null, nama dan harga tersimpan); audit per menu. Tes: product-import-replace (4), product-csv-replace (3).
- Gate: lint 0, typecheck 0, tes shared 140, ui 5, admin-web 10, web 401, api 522 lulus, build lulus.
- Menunggu pemilik: persetujuan commit/push/merge/deploy (2 migrasi baru); rilis APK 0.1.3 (item 2, 3, 6 belum ada di APK); item 4 (butuh alamat browser dan pesan galat persis); item 5 (keputusan keamanan: pemilik/manajer mengetahui kata sandi staf).

### Deploy 2026-12-31 (main 6f1d226): SELESAI 10:32 WIB
- Backup DB `pos-20261231T031634Z-pre-deploy.sql.gz` (70 tabel), rollback `app-a5c3980-pre-6f1d226.tgz`.
- Penyebab gagal awal: `prisma migrate deploy` abort (exit 134) karena batas 40 proses hosting tercapai (cPanel: 14 kali dalam 24 jam). Solusi: stop `ubykasir-app` dan `ubykasir-tenant` di cPanel, migrasi, ekstrak, start lagi.
- Dua migrasi terpasang dan terverifikasi (`qris_image_url`, `table_label`); `/api/v1/store/qris` tanpa login = 401; ubykasir.com 200.
- Menunggu pemilik: cara deploy berikutnya harus stop aplikasi dulu, atau minta Rumahweb menaikkan batas proses.

## Item 5: login email dan sandi untuk kasir dan dapur (branch feat/login-email-staf, belum commit)
- Keputusan: pemilik mengisi email staf; staf menetapkan sandi sendiri lewat kode di /lupa-password (pemilik tidak pernah tahu sandi). Setelah login email tetap ada langkah pilih usaha, pilih peran, lalu PIN.
- API: `POST /staff/:id/email` (izin manage_staff = pemilik); `POST /staff` menerima `email` untuk MANAGER/CASHIER/KITCHEN (bukan OWNER); pemilih usaha dan handoff menerima semua peran. Email manajer tetap hanya oleh pemilik; staf yang sudah punya email dijawab 409; OWNER lewat jalur ini ditolak.
- Web: kolom "Email login" di form tambah staf, tombol "Email login" per baris staf, tautan "Masuk dengan email" untuk semua peran, label peran Kasir/Dapur di pemilih usaha.
- Tes: login-email 15 (6 baru: kasir, dapur, nonaktif, tautkan email, batas peran, 404), login-client diperbarui (kasir/dapur kini punya tautan email; tes lama yang menegaskan "hanya PIN" diganti sesuai keputusan).
- Self-service /auth/me/email dan /auth/me/password tetap hanya OWNER/MANAGER (tes password-auth tidak berubah).
- Gate: lint 0, typecheck 0, shared 140, ui 5, admin-web 10, web 401, api 527, build lulus. SMTP production terisi (kunci ada; isi tidak dicetak).
- Penyimpangan: pemilik meminta "pemilik atau manajer" yang mengisi email; manajer tidak punya izin manage_staff dan tab Staf hanya untuk pemilik, jadi baru pemilik. Memberi manajer izin itu menunggu keputusan.
- Menunggu pemilik: izin manajer, commit/merge/deploy (tanpa migrasi baru), APK belum mendukung login email untuk kasir/dapur.

## Daftar lebih dari 100 data (branch feat/daftar-lebih-100 web, fix/daftar-lebih-100 APK; belum commit)
- Laporan pengguna: produk "mentok di 100". Bukan batas paket: `plans.max_products` kosong (tak terbatas) untuk Basic dan Per Usaha di production (query baca-saja). Penyebab: server membatasi satu halaman 100 data (`MAX_PAGE_SIZE`), dan layar web/APK hanya membaca halaman pertama; produk ke-101 dst tersimpan tetapi tidak tampil di Kasir/Produk.
- Perbaikan web: `lib/api-all.ts` (`apiFetchAll`, baca halaman sampai tidak penuh, maksimal 50 halaman) dipakai untuk produk, kategori, bahan, meja, staf di Kasir, Produk, Website, Inventory, Beranda, Meja, Pengaturan, Onboarding. Path halaman pertama tidak berubah.
- Perbaikan APK: `allPages` (sudah ada) kini dipakai untuk produk, kategori, bahan, meja, staf dan menangani path berparameter.
- Tes: web api-all 5 + pos-many-products 1 (130 menu tampil, halaman 2 diminta); APK DataTest +2 (130 kategori dua halaman; filter produk dipertahankan).
- Gate web: lint 0, typecheck 0, shared 140, ui 5, admin-web 10, web 407, api 527, build lulus. Gate APK: 120 tes, 0 gagal, assembleDebug dan kompilasi iOS lulus.
- Tidak dicakup: daftar pesanan (KDS), pinjaman, aset tetap (tetap 100 pertama).
- Menunggu pemilik: commit/merge/deploy web; APK 0.1.3 memuat ini.

### Deploy 2026-12-31 11:38 WIB (main d9aaaf1): perbaikan daftar lebih dari 100 data
- Tanpa migrasi. Backup `pos-20261231T043734Z-pre-deploy.sql.gz`, rollback `app-6f1d226-pre-d9aaaf1.tgz`. Kedua aplikasi di-stop lewat cPanel, paket diekstrak, lalu di-start; ubykasir.com 200, subdomain 307, API 401 tanpa login.
- APK: perbaikan sama sudah di-commit di branch `fix/daftar-lebih-100` (37aa043, di atas `feat/pilih-peran-saat-buka`), belum di-merge; ikut rilis 0.1.3.

## Filter Aktif/Nonaktif di Produk & HPP (branch feat/produk-filter-status; belum commit)
- Masalah: halaman Produk menyembunyikan semua produk nonaktif, jadi menu berstatus Nonaktif (mis. dari CSV) tidak bisa diaktifkan dari layar; hanya lewat CSV.
- Perubahan (hanya web, tanpa API/migrasi): tombol filter "Aktif (n)" (bawaan, tampilan lama) dan "Nonaktif (n)"; di Nonaktif tiap baris berlencana "Nonaktif", switch kanal dimatikan, dan tombol "Aktifkan" memanggil PATCH `/products/:id` `{isActive:true}`.
- Keputusan pemilik: pakai filter, bukan satu daftar bercampur. Tombol Hapus tetap menonaktifkan (tidak diubah). APK tidak diubah.
- Tes: products-status-filter 3 (bawaan aktif saja, Aktifkan kirim PATCH, keterangan kosong). Gate: lint 0, typecheck 0, shared 140, ui 5, admin-web 10, web 410, api 527, build lulus.
- Menunggu pemilik: commit/merge/deploy.
- Tambahan (permintaan pemilik): tombol di tiap baris produk kini "Nonaktifkan" (dulu berlabel "Hapus", perilaku sama: DELETE /products/:id hanya menonaktifkan) dan "Hapus" baru untuk hapus permanen. Hapus permanen memunculkan popup "Apakah Anda yakin akan menghapus menu … secara permanen?" dengan tombol "Ya, hapus permanen"; tersedia di daftar Aktif dan Nonaktif.
- API baru: `DELETE /products/:id/permanent` (izin manage_products; 404 untuk id tak dikenal atau milik toko lain; audit "Produk X dihapus permanen"). Resep, kanal, dan pilihan ikut terhapus; riwayat pesanan tetap (productId null, nama/harga tersimpan), sama seperti "Ganti seluruh menu" di CSV. Tanpa migrasi.
- Tes: API product-delete-permanent 2; web +2 (popup konfirmasi/Batal tidak memanggil API, tersedia di filter Nonaktif); 1 tes lama diubah labelnya (Hapus → Nonaktifkan), asersinya sama. Gate: lint 0, typecheck 0, shared 140, ui 5, admin-web 10, web 412, api 529, build lulus.
- Menu dengan grup pilihan (modifier) dan pernah terjual: tes API membuktikan hapus permanen berhasil (satu tes baru, paket Expert): menu hilang, pilihan di pesanan lama tetap tersimpan sebagai riwayat (nama dan harga), grup pilihan milik toko tidak ikut hilang, menu lain utuh. Semua relasi ke produk di skema memakai onDelete Cascade.
- APK (branch feat/produk-status-hapus, repo POS_apps_android): filter Aktif/Nonaktif, Aktifkan, Nonaktifkan, dan Hapus permanen dengan popup yang sama. 1 tes ViewModel baru (121 tes, 0 gagal), `assembleDebug` dan kompilasi iOS lulus; dicoba di emulator tablet (daftar Aktif 86 / Nonaktif 4, tombol muat di 1024dp, popup tampil, Batal tidak menghapus). Penghapusan nyata di tablet tidak dijalankan.

### Deploy 2026-12-31 13:35 WIB (main d8a561f): filter Aktif/Nonaktif dan hapus permanen
- Tanpa migrasi. Backup `pos-20261231T063432Z-pre-deploy.sql.gz`, rollback `app-d9aaaf1-pre-d8a561f.tgz`. Kedua aplikasi di-stop lewat cPanel, paket diekstrak, lalu di-start. ubykasir.com 200, subdomain 307, API produk 401 tanpa login; `DELETE /products/:id/permanent` 401 (rute ada; rute tak dikenal 404).
- Gate sebelum deploy: lint 0, typecheck 0, shared 140, ui 5, admin-web 10, web 412, api 530, build lulus.
- APK: fitur sama sudah di main APK (7081afd), belum dirilis (menunggu 0.1.4).

## P-013 Tahap A: API kelola kategori (2026-01-01, branch feat/kelola-kategori, belum di-commit)
- Spesifikasi `produk/spesifikasi/P-013-kelola-kategori-filter.md` (keputusan pemilik: kolom "Urutan tampil" dihapus, tanpa pindah-menu massal). Tahap B (web) dan C (APK) belum dikerjakan.
- `PUT /categories/order` `{ ids }`: seluruh urutan ditulis 0,1,2,... dalam satu transaksi; daftar kurang/berlebih/ganda/id toko lain ditolak 400 tanpa perubahan. `DELETE /categories/:id` berisi menu (aktif atau hanya nonaktif) menjawab 409 dengan details `{ total, active, inactive }`. `PATCH` memeriksa nama kembar (409). `POST` tanpa `sortOrder` masuk paling bawah (`sortOrder` kini opsional di `createCategorySchema`).
- Tes `apps/api/test/categories.test.ts` (8): A1 kasir/dapur 403, anonim 401, manajer boleh; A2 urutan; A3 daftar tidak sah; A4 hapus kosong + audit; A5 hapus berisi menu 409; A6 ganti nama; A7 kategori baru paling bawah; A8 tenant lain 404. Tes dulu: 5 gagal sebelum kode (A6 sudah lulus karena indeks unik `(storeId, name)` sudah memberi 409).
- Gate: lint 0, typecheck 0, shared 140, ui 5, admin-web 10, web 412, api 538 (semua lulus), build root 0.
- Security (baca saja): tanpa temuan berat. Diperbaiki: daftar dibaca di dalam transaksi dan update dibatasi storeId; tes dapur/manajer ditambah. Dibiarkan (rendah): hitung lalu hapus tidak atomik (FK Restrict tetap melindungi), urutan kembar bila dua POST bersamaan, audit urutan memakai id toko.
- Penyimpangan: build root pertama gagal `ENOSPC` (disk hampir penuh), bukan kode; lulus setelah `.next` dibersihkan. Tidak ada migrasi dan tidak ada paket baru.
- Menunggu pemilik: commit/merge Tahap A (belum ada pemakai endpoint baru sampai Tahap B); jawaban soal kategori per outlet.

## P-013 Tahap B: web kelola kategori dan filter kategori (2026-01-01, branch feat/kelola-kategori, belum di-commit)
- Komponen baru `apps/web/components/staff/category-manager.tsx` (modal "Kelola kategori": naik/turun satu panggilan `PUT /categories/order`, ganti nama inline, hapus kategori kosong dengan konfirmasi "Batal" sebagai fokus awal, kategori berisi menu memunculkan dialog rincian tanpa panggilan DELETE dan tombol "Lihat menunya"; 409 dari server menampilkan dialog yang sama). Tombol hanya untuk izin `manage_products`.
- `products/page.tsx`: baris chip kategori ("Semua N" + satu chip per kategori menurut urutan Kelola kategori) bersama filter Aktif/Nonaktif; chip kosong disembunyikan kecuali yang terpilih; badge Aktif/Nonaktif tetap menghitung semua; kategori terpilih yang hilang kembali ke "Semua"; kolom "Urutan tampil" dihapus dari "Kategori baru" (permintaan hanya mengirim nama). `pos/page.tsx`: chip terpilih yang hilang (kategori diganti nama) kembali ke All.
- Tes baru 10: `products/category-manager.test.tsx` (9: izin tombol, naik satu panggilan, gagal simpan urutan kembali + Coba lagi, validasi ganti nama kosong/41 huruf/kembar 409/nama dirapikan, hapus kosong + Batal, dialog belum bisa dihapus + Lihat menunya, 409 server, filter kategori, kategori baru tanpa urutan) dan `pos/pos-category-chip.test.tsx` (1; dicek gagal tanpa perbaikan). Total web 422 (sebelumnya 412).
- Gate: lint 0, typecheck 0, shared 140, ui 5, admin-web 10, web 422, api 538, build root 0. Lint pertama gagal dua `autoFocus` (jsx-a11y), diperbaiki dengan ref fokus (perbaikan 1 dari 2).
- Penyimpangan: jumlah aktif/nonaktif di dialog memakai daftar produk yang sudah dimuat halaman; bila daftar belum ada hanya jumlah total. Tombol 44 px hanya di bawah lebar `sm`. Tata letak ponsel/web belum dilihat di peramban nyata (hanya tes jsdom), pilihan kategori tidak bertahan setelah Detail menu (bawaan spesifikasi).
- Menunggu pemilik: cek tampilan di peramban, commit/merge Tahap A+B, deploy; Tahap C (APK) belum dikerjakan.

## Kategori tambahan per menu / Favorite (2027-01-01, branch feat/kategori-favorit, commit 34bba94; APK e398a79 di branch feat/apk-kategori-favorit)
- Permintaan pemilik: menu berkategori (mis. Cappuccino di Coffee) bisa ditambahkan ke kategori lain (Favorite) tanpa keluar dari Coffee. Keputusan pemilik: satu menu boleh banyak kategori, web dan APK.
- Desain: kategori utama tetap `products.category_id` (laporan, CSV, pengelompokan tidak berubah); kategori tambahan di tabel baru `product_categories` (migrasi baru `20270101120000_product_extra_categories`, hanya menambah tabel; hapus menu ikut menghapus tautan, kategori `ON DELETE RESTRICT`). API: `extraCategoryIds` di POST/PATCH produk (unik, kategori utama diabaikan, id toko lain 400, PATCH tanpa field itu tidak mengubah tambahan, ganti kategori utama membuang duplikatnya); respons memuat `extraCategoryIds` dan `extraCategories` {id,name}; `GET /products?categoryId=` memuat menu utama atau tambahan; hapus kategori dan `productCount` ikut menghitung menu tambahan (409 bila masih ada).
- Web: di form Tambah/Edit menu ada grup "Masuk juga ke kategori" (tombol per kategori, kategori utama tidak ditawarkan); chip Produk & HPP, Kelola kategori, dan chip Kasir ikut menghitung dan menyaring menu tambahan. APK: field, chip, dan kasir yang sama.
- Tes: API +5 (product-extra-categories, 543 total), web +4 (products-extra-category 3, pos-extra-category 1; 426 total), APK +2 (133 total). Dua asersi lama diubah karena body PATCH kini memuat `extraCategoryIds` (maksudnya, tanpa HPP/QTY, tetap).
- Gate: lint 0, typecheck 0, shared 140, ui 5, admin-web 10, web 426, api 543, build root 0; APK 133/0, assembleDebug dan kompilasi iOS lulus. Catatan: memuat `.env` ke lingkungan membuat 2 tes `/daftar` merah (flag pendaftaran terisi); tanpa itu lulus, tidak terkait perubahan ini.
- Temuan saat menulis tes web: `Field` membungkus isi dengan <label>, sehingga tombol kategori ikut dalam label; diganti grup `role="group"`.
- Penyimpangan: menu QR/website publik (`/public/...`) belum memakai kategori tambahan; urutan chip Favorite di Kasir: kategori utama dulu, tambahan di belakang; tampilan di layar belum dicoba di peramban/emulator.
- Menunggu pemilik: cek tampilan, merge, deploy (ADA migrasi baru; cara deploy: stop aplikasi dulu, lihat catatan batas proses), APK baru setelah API production punya migrasi ini.
- Uji emulator (tablet Pixel Tablet dan hp Pixel 6, build uji sementara ke API lokal, tidak di-commit): form Edit menampilkan "Masuk juga ke kategori"; Favorite dipilih dan disimpan di tablet (MIE GEPREK) dan hp (MIE GEPREK TELUR); chip Produk & HPP "Favorite 1" lalu "Favorite 2", "MENU MIE" tetap 2, filter Favorite menampilkan menu itu; chip Kasir "Favorite" di ujung baris menampilkan menu yang sama di tablet dan hp.
- Bug ditemukan saat uji: sorotan chip Kasir APK tidak pindah dari "All" (`val state by ...` tidak pernah dibaca di `CategoryChips`). Diperbaiki dengan membaca `.value`; terbukti di tablet dan hp. Bug ini sudah ada sebelum fitur Favorite.
- Tidak dicoba: form Tambah menu baru dengan kategori tambahan, hapus kategori yang hanya berisi menu tambahan di layar, tampilan web di peramban.
- Merge ke main (2027-01-01, belum di-push, belum di-deploy): web/API `f793720` (memuat P-013 tahap A dan B serta kategori tambahan), APK `8b022a3` (P-013 tahap C, kategori tambahan, perbaikan chip). Main tidak punya commit baru sebelum merge, jadi pohon sama dengan yang diuji.

## Kategori baru masuk paling atas (2027-01-01, branch fix/kategori-baru-di-atas, belum di-merge)
- Permintaan pemilik: di Kelola kategori, kategori baru tampil di posisi paling atas (sebelumnya paling bawah, aturan A7 P-013).
- Perubahan hanya di API (web dan APK memakai urutan server, jadi otomatis ikut): `POST /categories` tanpa `sortOrder` memakai terkecil - 1 (0 bila belum ada; boleh negatif sampai urutan disimpan, yang menulis ulang 0,1,2,...). `sortOrder` eksplisit tetap dihormati. Urutan yang sama dipakai chip Produk, chip Kasir, dan Kelola kategori, jadi kategori baru juga paling depan di sana.
- Tes: A7 diubah (atas, bukan bawah; -1, -2; GET terurut; sortOrder manual 7 dihormati). Gate: lint 0, typecheck 0, api 543, web 426 (lingkungan bersih); tanpa migrasi, tanpa paket baru. Spesifikasi P-013 (belum di-commit, folder produk/) diperbarui.
- Menunggu pemilik: merge dan deploy API (tanpa migrasi). Kategori baru yang dibuat dari form menu ("+ Kategori") juga masuk paling atas.
- Lanjutan (2027-01-01): chip Kasir ikut urutan Kelola kategori (kategori paling atas = paling kiri setelah All). Sebelumnya chip dibentuk dari urutan kemunculan menu. API kini mengirim `sortOrder` pada `category` dan `extraCategories` di data menu (tanpa permintaan baru, tanpa migrasi); web mengurutkan chip dengannya (sama rata: urutan kemunculan). Tes: web `pos-extra-category` (+1: All, Favorite, Steak, Kopi); API E1 memeriksa `sortOrder`. Gate: lint 0, typecheck 0, api 543, web 427. APK di branch fix/apk-chip-kasir-urutan (lihat progress APK). Belum dilihat di layar.

### Deploy 2027-01-01 ~20:55 WIB (main fd847c9): kelola kategori, kategori tambahan (Favorite), kategori baru di atas, chip Kasir berurutan
- ADA migrasi: `20270101120000_product_extra_categories` (tabel `product_categories`), diterapkan dengan `prisma migrate deploy` (aplikasi sedang di-stop, tanpa EAGAIN); tercatat selesai di `_prisma_migrations`, tabel ada (0 baris).
- Urutan: unggah `pos-deploy.tgz` (35.953.702 byte, sama dengan lokal) -> stop `ubykasir-tenant` dan `ubykasir-app` (`cloudlinux-selector stop`, 0 proses node tersisa) -> backup `pos-20270101T135710Z-pre-deploy.sql.gz` (305.603 byte, 70 tabel) dan rollback kode `app-d8a561f-pre-fd847c9.tgz` (14 MB) -> ekstrak -> `remote-generate.sh` (Prisma client v6.19.3) -> migrate deploy -> start kedua aplikasi.
- Bukti: ubykasir.com 200, /masuk 200, kopisore 307, API produk 401 dan kategori 401 tanpa login, rute ngawur 404; PUT/DELETE/POST /categories 400 tanpa login (rute ada; bukan 404).
- Push: main repo utama `98631ef..fd847c9`, APK `3fe2c2c..abcfaee`. Gate sebelum deploy: lint 0, typecheck 0, api 543, web 427, APK 140.
- Tidak dicoba: alur login tenant nyata di produksi (butuh PIN pemilik), tampilan di peramban.
- Menunggu pemilik: rilis APK baru (versionName 0.1.6) dan uji cetak logo di printer termal; API produksi kini siap untuk APK itu.

## Kelola kategori web lebih rapi dan tanpa glitch panah (2027-01-01, branch fix/kelola-kategori-rapi, belum di-merge/deploy)
- Laporan pemilik: popup Kelola kategori tidak rapi dan glitch saat panah atas/bawah diklik.
- Penyebab (dari kode, belum terlihat di layar): tiap klik semua panah di-disable lalu aktif lagi (berkedip), teks "Menyimpan..." muncul-hilang di baris (baris bergeser), toast tiap klik, fokus hilang saat baris pindah sehingga klik beruntun gagal, dan margin `ml-2` janggal pada Hapus.
- Perbaikan (`category-manager.tsx`): panah tidak lagi di-disable; PUT diantrekan berurutan (klik beruntun aman, urutan akhir di server = di layar); satu baris status tetap "Menyimpan..." / "Urutan tersimpan" di atas tanpa menggeser daftar, tanpa toast; fokus tetap di panah yang sama; tombol tidak menyusut dan nama panjang membungkus.
- Tes: +1 (klik beruntun: dua PUT `[c1,c3,c2]` lalu `[c3,c1,c2]`, fokus tetap, status tersimpan, tanpa toast). Gate: lint 0, typecheck 0, build 6 tugas, web 428. API tidak berubah.
- Tidak dicek: tampilan nyata di peramban (tab pemilik tidak terlihat oleh sesi); APK belum diperiksa untuk masalah serupa.
- Temuan dari produksi (tab Chrome, hanya dilihat, tanpa klik panah): modal `md` (448 px) terlalu sempit; baris "Non-coffee 2 menu" membungkus dan tombol Hapus turun ke baris kedua, baris lain satu baris. Perbaikan tambahan: modal `lg` (672 px), nama satu baris dengan elipsis, jumlah menu tidak membungkus, tombol satu baris di layar lebar (tumpuk hanya di hp). Tampilan setelah perbaikan belum dilihat di peramban.

### Deploy 2027-01-01 ~21:25 WIB (main ac09502): Kelola kategori web rapi dan panah tanpa glitch
- Tanpa migrasi. Backup `pos-20270101T142441Z-pre-deploy.sql.gz` (327.852 byte, 71 tabel), rollback kode `app-fd847c9-pre-ac09502.tgz` (14 MB). Paket 35.953.973 byte (sama dengan lokal). Kedua aplikasi di-stop (`cloudlinux-selector stop`, 0 proses node), paket diekstrak, lalu di-start.
- Bukti: ubykasir.com 200, /masuk 200, kopisore 307, API produk 401 dan kategori 401 tanpa login; teks "Urutan tersimpan" ada di build terpasang (chunk products/page).
- Uji sebelum deploy: web lokal di peramban (tata letak satu baris, panah beruntun + fokus, urutan DB sama dengan layar), APK hp dan tablet (modal seragam, panah lancar). Tidak teruji: modal web di lebar hp (jendela Chrome tidak bisa diperkecil).
- Push: main `fd847c9..ac09502`.
