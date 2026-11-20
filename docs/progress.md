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
