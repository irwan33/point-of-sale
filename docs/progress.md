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
