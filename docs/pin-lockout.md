# Lockout PIN

- 5 percobaan salah: kunci 15 menit.
- 10 percobaan salah: kunci 1 jam.
- 15 percobaan salah: kunci 24 jam; penguncian berikutnya tetap 24 jam.
- Batas per IP: 10 percobaan gagal per 15 menit (dapat diubah dengan `PIN_IP_MAX_ATTEMPTS`).
- Setiap penguncian dicatat ke audit log (`entityType=staff`, metadata `source`, `ip`, `attempts`, `lockMinutes`).
- Login dan buka kembali periode memakai penghitung yang sama.
- Login berhasil mereset `failedPinAttempts` dan `lockedUntil` akun.

Membuka kunci OWNER dari server:

```bash
pnpm owner:unlock kopisore Pemilik
```

Perintah ini mereset `failedPinAttempts` dan `lockedUntil` akun OWNER pada tenant tersebut. Jalankan hanya dari server dengan akses database.
