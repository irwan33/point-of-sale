# Koreksi Data

Kebijakan: koreksi transaksi dilakukan dengan **void lalu catat ulang**. Tidak ada edit di tempat untuk nilai/transaksi yang sudah tercatat.

## Alur

1. Pastikan periode transaksi masih terbuka. Jika tertutup, buka kembali sebagai OWNER dengan alasan.
2. Void transaksi lama dengan alasan yang jelas.
3. Catat transaksi baru melalui endpoint resmi, bukan SQL langsung.
4. Periksa audit log dan laporan keuangan.
5. Tutup kembali periode bila sudah benar.

## Per modul

- Beban: `POST /api/v1/expenses/:id/void`, lalu `POST /api/v1/expenses`.
- Pembelian: refund dana bila sudah dibayar, `POST /api/v1/purchases/:id/void`, lalu buat pembelian baru.
- Modal/prive: `POST /api/v1/equity/:id/void`, lalu catat entri baru.
- Aset tetap: `POST /api/v1/fixed-assets/:id/void`, lalu catat aset baru.
- Pinjaman: `POST /api/v1/loans/:id/void`, lalu catat pinjaman baru.
- Kas fisik: `POST /api/v1/cash-counts/:id/void`, lalu catat hitungan baru.
- Harga/biaya bahan: jangan edit langsung. Gunakan modul pembelian/restock; koreksi biaya historis hanya lewat `reconcile-cost` dengan audit.

## Larangan

- Tidak ada `UPDATE` langsung ke tabel transaksi.
- Tidak ada edit tanggal/nominal di tempat untuk transaksi yang sudah memengaruhi laporan.
- Koreksi tidak boleh mengubah periode tertutup; buka periode secara eksplisit dan catat alasannya.
