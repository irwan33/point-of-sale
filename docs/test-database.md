# Database Tes Terisolasi

Tes API tidak memakai database dev.

- Nama default: `pos_test` (wajib berakhiran `_test`).
- `apps/api/test/global-setup.ts` menghapus/membuat ulang database, menjalankan migrasi, RLS, dan seed fixture tes.
- `apps/api/test/setup-env.ts` menolak tes jika URL database bukan `_test`.
- Tes membuat record `E2E-*` sendiri dan membersihkannya; tidak menulis biaya bahan langsung.
- Database dev tetap `pos` dan tidak disentuh.

Konfigurasi opsional:

```bash
TEST_DATABASE_URL='postgresql://pos:pos@localhost:55432/pos_test?schema=public'
TEST_APP_DATABASE_URL='postgresql://pos_app:...@localhost:55432/pos_test?schema=public'
TEST_DB_NAME=pos_test
```

Jalankan:

```bash
pnpm --filter @pos/api test
```
