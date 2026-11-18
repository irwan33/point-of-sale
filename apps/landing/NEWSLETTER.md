# Newsletter Footer

- Flag: `NEWSLETTER_ENABLED=true` saat build untuk merender formulir. Default `false`: kolom Kontak menampilkan tombol WhatsApp.
- Endpoint: `POST /api/v1/public/newsletter`, publik, tanpa konteks tenant.
- Tabel: `newsletter_subscribers` (`email` lowercase unik, `consent_at`, `created_at`, `source`). Tidak memakai RLS tenant dan hanya diakses role server aplikasi.
- Data disimpan tanpa IP mentah. Rate limit 5 permintaan/15 menit per IP.
- Duplikat email mengembalikan respons sukses yang sama dengan email baru; tidak ada informasi status pendaftaran.
- Honeypot `website` harus kosong.
- Belum ada pengiriman email. Pendaftaran hanya menyimpan email dan waktu persetujuan.
- Sebelum produksi: isi `NOMOR_TELEPON`, `EMAIL_ANDA`, dan sambungkan penyimpanan/persetujuan privasi yang final.
