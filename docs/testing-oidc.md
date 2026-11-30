# Menggunakan Penyedia OIDC Palsu

- Jalankan tes penyedia dengan `pnpm --filter @pos/api test:oidc`.
- Impor `FakeOidcProvider` hanya dari `test/oidc/fake-provider.ts`; jangan pernah mengimpor modul ini dari `src` aplikasi.
- Mulai provider dengan `FakeOidcProvider.start()` dan hentikan dengan `stop()` di `afterAll` agar port tes selalu ditutup.
- Gunakan `provider.issuer`, `provider.authorizationUrl`, `provider.tokenUrl`, dan `provider.jwksUrl` untuk discovery serta alur authorization code.
- Gunakan `provider.createIdToken(overrides)` untuk membuat token valid atau negatif tanpa memanggil Google.
- Override yang tersedia mencakup `sub`, `email`, `emailVerified`, `aud`, `iss`, `exp`, `nonce`, `kid`, dan `signing`.
- Nilai `signing` mencakup `valid`, `wrong-signature`, `unknown-kid`, `alg-none`, dan `hs256-public-key`.
- Gunakan `provider.rotateKeys({ retainPrevious: true })` untuk masa transisi dan `retainPrevious: false` untuk menghapus kunci lama.
- Validasi token referensi memakai `validateReferenceToken` dengan JWKS hasil `fetch(provider.jwksUrl)`, issuer, audience, dan nonce yang diharapkan.
- JWKS dan kunci dibuat ulang setiap tes di memori dan tidak pernah ditulis ke disk atau dibaca dari environment.
- Modul palsu tidak masuk build produksi karena hanya berada di `test/oidc` dan tidak diimpor oleh `src`.

## Database tes PostgreSQL 55432

- Dengan Docker: jalankan `POSTGRES_PORT=55432 docker compose up -d db`, lalu tunggu `pg_isready -h 127.0.0.1 -p 55432`.
- Tanpa Docker: buat cluster lokal dengan `LC_ALL=C initdb -D /tmp/loka-pg-55432 -U pos --auth=trust`.
- Jalankan cluster dengan `LC_ALL=C pg_ctl -D /tmp/loka-pg-55432 -o "-p 55432" -l /tmp/loka-pg-55432.log start`.
- Buat database awal dengan `createdb -h 127.0.0.1 -p 55432 -U pos pos`; database `pos_test` dibuat ulang otomatis oleh global setup tes API.
- Hentikan cluster dengan `pg_ctl -D /tmp/loka-pg-55432 stop` setelah tes selesai.
- Jalankan seluruh suite dengan `pnpm test`; suite OIDC juga dijalankan oleh `pnpm test` dan CI `.github/workflows/ci.yml`.

## E2E browser

- Jalankan `pnpm build` lalu `pnpm test:e2e:google`; Playwright menyalakan penyedia palsu (`apps/api/test/oidc/serve.ts`), API di database `pos_e2e_test` yang direset, web/landing (flag pendaftaran nyala dan mati), dan proxy di port 3900–3941.
- Klaim login berikutnya diatur lewat `POST http://127.0.0.1:3941/control` dengan `claims`, `tokenOverrides`, dan `authorize` (`state`, `error`, `extraParams`).
