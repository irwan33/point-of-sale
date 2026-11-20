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
