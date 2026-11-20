# Aturan Kerja

- Tiap tugas harus lulus lint, typecheck, build root, dan suite penuh sebelum lanjut; jika gagal, perbaiki maksimal 2 kali lalu berhenti dan laporkan, dan jangan melonggarkan tes.
- Hemat token: gunakan tes terfokus saat bekerja, suite penuh di akhir tugas, baca hanya file yang perlu, dan jangan menempelkan keluaran panjang.
- Perbarui `docs/progress.md` di akhir tiap tugas dengan nomor, hash, jumlah tes per area, keputusan desain, bukti (nama tes dan keluaran curl), penyimpangan, dan hal yang menunggu tindakan pemilik.
- Laporkan satu baris per item, tanpa tabel, dengan angka nyata; tidak ada klaim tanpa bukti.
- Paket baru wajib memakai versi persis tanpa `^` atau `~`, mencantumkan tanggal rilis dari `npm view <paket> time --json`, dan hanya dipilih jika rilisnya lebih dari 14 hari.
- Migrasi lama tidak boleh diubah; hanya migrasi baru. Tidak ada rahasia di repo. Jangan menambah fitur di luar tugas. Jangan merge ke `main`.
- Berhenti dan tulis di `docs/progress.md` jika membutuhkan kredensial Google Cloud, penyedia email sungguhan, atau domain asli; membutuhkan keputusan produk yang tidak ada di dokumen; tes sebelumnya gagal setelah 2 perbaikan; atau ada keraguan keamanan.
