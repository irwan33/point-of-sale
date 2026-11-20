# Progres Upgrade dan Login Google

## A1 — Mitigasi image optimizer Next 14
- Commit: `88c532f`.
- Perubahan: `apps/web` dan `apps/admin-web` menambahkan `images: { unoptimized: true }`; `apps/landing` sudah memakai opsi yang sama.
- Bukti sebelum: web `200`, admin `400`, landing `404` pada `/_next/image?url=%2Flanding%2Fpos.webp&w=64&q=75`.
- Bukti sesudah: web `404`, admin `404`, landing `404`; endpoint tidak memproses gambar.
- Tes: suite penuh 279 lulus; lint dan typecheck lulus; `next build` tiga app lulus.
- Penyimpangan: `pnpm --filter @pos/landing build` tetap gagal di guard konten karena placeholder lama `ISI SENDIRI`, `EMAIL_ANDA`, `NOMOR_TELEPON`; `next build` landing lulus.
- Menunggu tindakan: isi teks/harga/telepon landing atau setujui guard konten sebelum build produksi landing.
