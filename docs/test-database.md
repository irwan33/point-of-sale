# Database Tes Terisolasi

Tes API tidak memakai database dev.

- Database MariaDB (>= 10.6) yang namanya wajib berakhiran `_test` (di cPanel: buat `pos_test`, jadi `akun_pos_test`).
- `apps/api/test/global-setup.ts` menghapus semua tabel database tes (tanpa DROP/CREATE DATABASE, karena hosting cPanel tidak mengizinkannya), menjalankan `prisma migrate deploy`, lalu seed fixture tes.
- `apps/api/test/setup-env.ts` menolak tes jika nama database bukan `_test`.
- Tes membuat record `E2E-*` sendiri dan membersihkannya; tidak menulis biaya bahan langsung.
- Database dev tetap `pos` dan tidak disentuh.

Konfigurasi di `.env` (password dengan `@ : / ? #` harus di-encode, mis. `@` menjadi `%40`):

```bash
TEST_DATABASE_URL='mysql://akun_posuser:password@host:3306/akun_pos_test'
# Opsional: user terpisah untuk query tenant; bila kosong memakai TEST_DATABASE_URL.
TEST_APP_DATABASE_URL=
```

Tanpa `TEST_DATABASE_URL`, nama database di `DATABASE_URL` diganti `TEST_DB_NAME` (bawaan `pos_test`).

Jalankan:

```bash
pnpm --filter @pos/api test
```
