# Rencana Login dan Registrasi Google (OpenID Connect)

## Alur registrasi
- Landing menampilkan tombol “Daftar dengan Google” yang memulai OAuth ke domain pusat, bukan ke subdomain tenant.
- Callback pusat menukar authorization code, memvalidasi ID token, lalu menyimpan identitas Google yang belum terhubung ke staf.
- Pengguna diarahkan ke formulir data usaha di domain pusat untuk mengisi nama usaha, slug, dan persetujuan syarat/privacy dengan versi dokumen yang tersimpan.
- Server memvalidasi nama, slug, ketersediaan slug, persetujuan, CAPTCHA, batas laju, dan identitas Google sebelum membuat tenant.
- Pembuatan tenant memakai `tenant-provisioning` yang sudah ada agar store, pengaturan awal, OWNER, dan setup token tetap konsisten.
- PIN OWNER dibuat pada sesi yang sama menggunakan setup token internal yang tidak pernah dikirim ke browser.
- Setelah PIN tersimpan, identitas Google ditautkan ke staf OWNER baru dan setup token dihapus.
- Pengguna diarahkan ke onboarding tenant melalui kode serah-terima sekali pakai, lalu status tenant dimulai sebagai TRIAL.
- Jika salah satu langkah gagal, pembuatan tenant dan penautan identitas dibatalkan dalam satu transaksi atau dikompensasi secara eksplisit.

## 1. Model data
- Tabel `google_identities` menyimpan id internal, `sub` Google yang unik dan tidak berubah, email lowercase, status email terverifikasi, nama, waktu dibuat, dan waktu login terakhir.
- Tabel `staff_google_identities` menghubungkan satu identitas Google ke satu staf pada tenant tertentu, dengan pasangan identitas-staf unik dan indeks pada kedua arah.
- Identitas Google bersifat global di luar RLS tenant; tabel staf dan tabel tautan tetap berada di bawah RLS tenant agar isolasi data tenant tidak berubah.
- Tabel `consent_records` menyimpan persetujuan pendaftaran beserta versi dokumen syarat dan kebijakan privasi yang berlaku saat itu.
- Satu identitas Google boleh terhubung ke beberapa staf di tenant berbeda; satu staf hanya memiliki satu identitas Google utama pada MVP.
- Identitas Google tidak menyimpan tenant sebagai kolom utama karena tenant diturunkan dari staf yang ditautkan.
- Tabel `oauth_transactions` menyimpan hash state, nonce, tujuan login/registrasi/tautan, slug tenant yang diminta, waktu kedaluwarsa, dan waktu dipakai.
- PKCE verifier tidak disimpan sebagai plaintext di database; gunakan sesi server terenkripsi atau cookie HttpOnly terenkripsi berumur pendek.
- Tabel `handoff_codes` menyimpan hash kode sekali pakai, identitas, staf, slug tenant, tujuan, waktu kedaluwarsa 60 detik, dan waktu konsumsi.
- Tabel `email_login_tokens` menyimpan hash token tautan email, staf, waktu kedaluwarsa, waktu pakai, dan alasan penerbitan untuk opsi pemulihan.
- Tabel `admin_mfa_credentials` menyimpan status 2FA admin, secret TOTP terenkripsi, kode pemulihan yang di-hash, dan waktu aktivasi.
- Tabel `auth_events` menyimpan audit autentikasi yang tidak selalu memiliki tenant, seperti login pusat, kegagalan token, penautan, handoff, dan pemulihan.
- Tidak ada access token, refresh token, atau ID token Google yang disimpan; token hanya hidup di memori selama satu pertukaran callback.
- Email Google bukan kunci identitas; `sub` adalah kunci utama dan email hanya atribut yang dapat berubah.
- Pemutusan tautan menandai relasi tidak aktif, mencabut sesi terkait, dan tidak menghapus staf atau tenant lain yang memakai identitas yang sama.
- Penghapusan data mengikuti UU PDP: identitas tanpa tautan aktif dihapus atau dianonimkan, email di audit tidak disimpan mentah, dan permintaan penghapusan pengguna diproses dengan bukti serta catatan audit.
- Data identitas dihapus atau dianonimkan ketika staf dihapus, kecuali audit yang wajib disimpan sesuai kebijakan retensi.

## 2. Protokol OAuth/OIDC
- Gunakan Authorization Code Flow dengan PKCE metode S256; jangan memakai implicit flow atau password grant.
- Scope hanya `openid`, `email`, dan `profile`; jangan meminta `offline_access` atau scope Google lain.
- Buat `state` acak kriptografis, simpan hash-nya di server, ikat ke cookie HttpOnly/Secure/SameSite=Lax milik browser yang memulai login, dan tolak state dari browser lain, state kedaluwarsa, atau state yang sudah dipakai.
- Gunakan pustaka `openid-client` versi 6.8.9 (dirilis 2 November 2026) sebagai pustaka OIDC utama; gunakan `jose` versi 6.2.15 (dirilis 1 November 2026) hanya bila membutuhkan validasi JWT tingkat rendah, keduanya berumur lebih dari 14 hari per 20 November 2026, dan jangan menulis verifikasi tanda tangan sendiri.
- Buat `nonce` acak, sertakan pada permintaan autentikasi, dan wajibkan nilainya sama pada ID token.
- Tukar authorization code hanya dari server ke token endpoint Google menggunakan client secret yang disimpan di secret manager.
- Validasi tanda tangan ID token memakai JWKS Google, algoritma yang diizinkan, serta `kid` yang dikenal.
- Validasi `iss` hanya `https://accounts.google.com` atau `accounts.google.com`, `aud` sama dengan client ID, `azp` bila ada, `exp`, `iat`, dan toleransi clock skew maksimal 60 detik.
- Wajibkan `email_verified` bernilai benar; tolak login jika email tidak tersedia atau belum terverifikasi.
- Wajibkan `sub` ada, nonce cocok, dan ID token belum digunakan untuk transaksi lain.
- Jangan memercayai email dari query, cookie, atau body sebelum ID token tervalidasi.
- Semua kegagalan token dikembalikan sebagai pesan generik agar detail validasi tidak bocor ke penyerang.
- Terapkan rate limit terpisah untuk endpoint mulai login, callback, handoff, dan tautan email.

## 3. Subdomain dan serah-terima
- Gunakan satu redirect URI tetap di domain pusat, misalnya `auth.<domain>/api/v1/auth/google/callback`, untuk semua tenant.
- Endpoint OAuth pusat berjalan tanpa konteks tenant dan hanya membaca tenant dari state/identitas yang sudah tervalidasi.
- Callback pusat membuat kode serah-terima berumur 60 detik setelah identitas dan staf cocok; kode disimpan sebagai hash, terikat pada transaksi OAuth dan tenant, serta dikonsumsi dalam satu transaksi agar pemakaian kedua ditolak.
- Redirect ke tenant hanya boleh memakai origin yang dibentuk server dari `BASE_DOMAIN` dan slug tenant yang tersimpan pada state atau relasi staf, dan tenant tujuan wajib ada serta aktif di database.
- Tolak `return_url`, `redirect_uri`, atau slug absolut yang berasal dari input pengguna untuk mencegah open redirect.
- Tolak skema selain HTTPS, alamat protocol-relative, backslash, CRLF, dan slug yang tidak lolos validasi tenant.
- Endpoint handoff di subdomain menukar kode menjadi sesi staf tenant, lalu langsung menghapus kode dan mencatat audit konsumsi.
- Jika identitas terhubung ke beberapa tenant, tampilkan pemilih tenant hanya untuk tenant tempat staf aktif dan tidak dalam status SUSPENDED atau TERMINATED.
- Pemilihan tenant disimpan di state, bukan di URL yang dapat diubah bebas, dan setiap perpindahan tenant membuat handoff baru.
- Gunakan header `Referrer-Policy: no-referrer` pada halaman callback dan handoff agar kode tidak bocor lewat referrer.

## 4. Penautan akun
- Tidak boleh ada penautan otomatis berdasarkan email, walaupun email Google sudah terverifikasi dan sama dengan email staf.
- Login Google tanpa relasi identitas hanya boleh membuat identitas baru atau masuk ke alur registrasi, bukan menebak staf yang sudah ada.
- Penautan ke staf lama hanya boleh dimulai dari sesi login yang sah, misalnya OWNER/MANAGER yang sudah masuk dengan Google atau PIN.
- Penautan dari sesi login wajib meminta konfirmasi ulang identitas dan menampilkan nama tenant serta nama staf yang akan ditautkan.
- Undangan staf dari OWNER memakai token sekali pakai yang di-hash, terikat pada tenant, staf, email undangan, peran, dan waktu kedaluwarsa.
- Token undangan hanya boleh ditukar setelah login Google berhasil, identitas sesuai undangan, dan token belum pernah dipakai atau kedaluwarsa.
- Undangan tidak boleh menautkan identitas ke staf lain, tenant lain, atau peran yang lebih tinggi dari yang tercantum.
- Identitas yang sudah tertaut ke satu staf tidak otomatis tertaut ke staf lain dengan email sama; gunakan pemilih tenant atau undangan baru.
- Pelepasan tautan hanya boleh dilakukan setelah pengguna memiliki metode login lain yang aktif, OWNER terakhir tidak boleh melepaskan seluruh metode login, dan semua sesi serta refresh token terkait identitas itu langsung dicabut.
- Setiap penautan dan pelepasan identitas dicatat pada audit dengan aktor, identitas, staf, tenant, dan hasilnya.

## 5. Peran dan PIN
- Login Google hanya diizinkan untuk staf dengan peran OWNER dan MANAGER; peran CASHIER dan KITCHEN tetap login dengan PIN.
- Upaya login Google untuk peran CASHIER atau KITCHEN ditolak tanpa membuat sesi dan tanpa menautkan identitas.
- PIN tetap dipakai untuk login cepat di terminal POS dan untuk persetujuan sensitif OWNER, termasuk tutup periode dan kas fisik; login Google tidak boleh melewati PIN pada tindakan sensitif tersebut.
- Aturan lockout PIN yang ada tidak berubah: batas percobaan per akun, eskalasi waktu kunci, dan batas percobaan per IP tetap berlaku.
- Login Google tidak boleh mereset `failedPinAttempts`, `lockedUntil`, atau memperpendek waktu kunci PIN.
- MANAGER yang diundang lewat Google tetap memiliki PIN jika kebijakan operasional membutuhkannya untuk terminal.
- OWNER tetap wajib memiliki PIN cadangan untuk persetujuan dan pemulihan, meskipun login dashboard memakai Google.
- Perubahan peran staf harus menolak penurunan peran atau penonaktifan OWNER terakhir, termasuk saat identitas Google ditautkan.

## 6. Pemulihan dan alternatif email
- Jika akun Google OWNER hilang, OWNER dapat memakai tautan email satu kali ke email terverifikasi yang tersimpan pada staf OWNER.
- Tautan email berlaku maksimal 15 menit, hanya sekali pakai, di-hash di database, dan hanya dikirim ke email yang sudah diverifikasi.
- Klik tautan email tidak boleh menautkan identitas Google baru secara otomatis; tautan hanya membuat sesi login alternatif.
- Jika email juga hilang, pemulihan dilakukan admin platform setelah verifikasi kepemilikan usaha dengan bukti minimal berupa invoice langganan yang cocok, kontrol domain atau DNS TXT, dan konfirmasi telepon/email tenant yang terdaftar; keputusan sensitif ini memerlukan dua admin dan 2FA.
- Admin pemulihan dapat mereset tautan Google OWNER dan menerbitkan setup token OWNER baru; token lama harus dicabut.
- Pemulihan tidak boleh mengubah email staf, peran, atau kepemilikan tenant tanpa persetujuan eksplisit dan audit.
- Opsi email memerlukan penyedia pengiriman email transaksional, alamat pengirim, template, batas laju, dan pencatatan status pengiriman; rekomendasi awal adalah Amazon SES atau Resend dengan log pengiriman disimpan maksimal 30 hari.
- Semua pemulihan manual admin, permintaan tautan email, penerbitan token, dan pencabutan tautan lama wajib dicatat pada audit log.
- Jangan menampilkan apakah email terdaftar; pesan permintaan tautan harus sama untuk email yang ada dan tidak ada.
- Tautan email untuk MANAGER mengikuti aturan yang sama, sedangkan CASHIER dan KITCHEN tetap memakai PIN.

## 7. Persiapan Google Cloud
- [ ] Buat project Google Cloud khusus LOKA dan pisahkan kredensial dev dari produksi.
- [ ] Konfigurasikan OAuth consent screen bertipe External dengan nama aplikasi, logo, email dukungan, homepage, kebijakan privasi, dan syarat layanan.
- [ ] Daftarkan domain pusat dan domain tenant yang diperlukan sebagai authorized domain; verifikasi kepemilikan domain di Google Search Console.
- [ ] Tambahkan redirect URI pengembangan yang tepat untuk callback pusat lokal, tanpa wildcard subdomain.
- [ ] Tambahkan redirect URI produksi yang tepat untuk callback pusat, tanpa wildcard subdomain.
- [ ] Pastikan hanya scope `openid`, `email`, dan `profile` yang diminta; jangan menambahkan scope Gmail, Drive, atau Calendar.
- [ ] Tambahkan test user selama status Testing, lalu lakukan uji login penuh sebelum publikasi.
- [ ] Publish aplikasi ke Production dan selesaikan verifikasi branding bila diminta Google.
- [ ] Simpan client ID dan client secret di secret manager produksi dan variabel lingkungan dev yang terpisah melalui `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REDIRECT_URI`, dan `AUTH_CENTRAL_URL`, bukan di repo atau file `.env` yang dibagikan.
- [ ] Tetapkan siapa pemilik akun Google Cloud dan siapa yang boleh mengubah consent screen serta kredensial.

## 8. Keamanan, audit, dan 2FA admin
- Catat audit untuk login berhasil, login gagal, validasi token gagal, state/nonce gagal, handoff dibuat, handoff dikonsumsi, penautan, pelepasan tautan, undangan, dan pemulihan.
- Audit minimal memuat waktu, jenis peristiwa, hasil, identitas Google, staf, tenant, tenant slug, user agent, dan IP yang di-hash; jangan menyimpan token atau secret.
- Gunakan `auth_events` untuk peristiwa sebelum tenant diketahui dan `AuditLog` tenant untuk peristiwa setelah staf/tenant teridentifikasi.
- Audit login pusat harus tetap tercatat ketika login ditolak karena peran, tenant nonaktif, atau identitas belum tertaut.
- Dashboard admin platform wajib 2FA terpisah dari alur login pelanggan: semua peran admin memakai domain/path admin, sesi admin sendiri, dan password saja tidak cukup untuk membuat sesi penuh.
- Gunakan TOTP sebagai metode 2FA awal dengan kode pemulihan sekali pakai yang di-hash, lalu pertimbangkan WebAuthn sebagai peningkatan.
- Wajibkan enrollment 2FA pada login admin pertama dan gunakan sesi sementara yang belum memiliki akses sebelum verifikasi 2FA selesai.
- Wajibkan step-up 2FA untuk aksi sensitif seperti suspend tenant, pemulihan OWNER, perubahan plan, dan pengelolaan kredensial.
- Logout admin dan pelanggan mencabut refresh token, menghapus cookie sesi, dan membatalkan kode handoff yang belum dipakai.
- Gunakan pesan galat yang jelas untuk pengguna: akun belum terdaftar, email belum terverifikasi, login dibatalkan, dan sesi kedaluwarsa, tanpa membocorkan apakah email tertentu terdaftar.
- Rotasi sesi setelah login, tautkan sesi ke perangkat/user agent bila memungkinkan, dan cabut sesi pada logout atau perubahan kredensial.
- Terapkan CSP, cookie HttpOnly/Secure/SameSite, proteksi CSRF, rate limit, dan pembersihan pesan error agar tidak membocorkan detail internal.
- Gunakan tombol dan atribusi Google sesuai brand guidelines resmi: logo Google tidak diubah warna/bentuk, teks mengikuti panduan, dan tombol tidak meniru UI Google secara menyesatkan.
- Jangan menaruh kode handoff, token email, atau ID token pada log aplikasi, analytics, atau URL yang di-cache.
- Sediakan prosedur pencabutan semua sesi OWNER dan semua tautan Google saat insiden keamanan.

## 9. Keputusan dan urutan pengerjaan
- Keputusan domain pusat autentikasi: rekomendasi `auth.<BASE_DOMAIN>` yang terpisah dari API dan subdomain tenant agar cookie, callback, dan isolasi sesi lebih jelas.
- Keputusan PIN OWNER/MANAGER: rekomendasi Google sebagai login utama dashboard, tetapi PIN tetap aktif untuk terminal POS dan persetujuan sensitif.
- Keputusan penyedia email transaksional: rekomendasi Amazon SES atau Resend dengan pengirim `no-reply@<domain>`, retensi log pengiriman 30 hari, dan pemantauan bounce.
- Keputusan jenis akun Google: rekomendasi izinkan semua akun Google untuk OWNER/MANAGER, dengan verifikasi kepemilikan usaha saat pemulihan.
- Keputusan jumlah identitas per staf: rekomendasi satu identitas Google utama per staf pada MVP, dengan kemungkinan menambah identitas kedua di fase berikutnya.
- Keputusan perilaku multi-tenant: rekomendasi selalu tampilkan pemilih tenant eksplisit jika identitas terhubung ke lebih dari satu tenant, tanpa auto-login ke tenant terakhir.
- Keputusan cakupan 2FA admin: rekomendasi wajib TOTP untuk semua peran admin, recovery code sekali pakai, dan WebAuthn sebagai peningkatan berikutnya.
- Keputusan wewenang pemulihan OWNER: rekomendasi dua admin platform dengan bukti invoice, kontrol domain/DNS, dan konfirmasi kontak tenant; tidak ada self-approval.
- Tugas 1: tambah tabel identitas global, tautan staf per tenant dengan RLS, transaksi OAuth, handoff, consent record berversi, token email, auth event, dan 2FA admin melalui migrasi terpisah; bukti berupa tes constraint unik, isolasi RLS, dan rollback migrasi.
- Tugas 2: buat endpoint mulai OAuth pusat dengan state yang terikat browser, nonce, PKCE, dan cookie sesi; bukti berupa tes state salah, state dari browser lain, state kedaluwarsa, dan state dipakai ulang.
- Tugas 3: pasang `openid-client` 6.8.9 dan `jose` 6.2.15, lalu buat validator ID token; bukti berupa unit test iss, aud, exp, nonce, email_verified, signature, dan alg yang salah.
- Tugas 4: buat callback pusat, pemilih tenant, dan penolakan email auto-link; bukti berupa tes identitas belum tertaut, multi-tenant, peran ditolak, dan tidak ada sesi sebelum validasi selesai.
- Tugas 5: buat formulir data usaha dengan CAPTCHA, rate limit, persetujuan beserta versi dokumen, dan provisioning tenant dalam satu transaksi; bukti berupa tes slug tidak valid, slug terpakai, persetujuan kosong, rollback, dan setup PIN dalam sesi yang sama.
- Tugas 6: buat callback idempoten dan handoff ke subdomain tenant; bukti berupa tes callback dipanggil dua kali hanya membuat satu tenant, kode 60 detik, kode hash, kode sekali pakai, kode kedaluwarsa, tenant nonaktif, dan open redirect ditolak.
- Tugas 7: buat penautan dari sesi login dan undangan sekali pakai; bukti berupa tes tidak ada tautan otomatis berdasarkan email, undangan kedaluwarsa, undangan lintas tenant, dan pencabutan sesi saat tautan diputus.
- Tugas 8: terapkan aturan peran Google versus PIN dan pastikan Google tidak melewati PIN pada aksi sensitif; bukti berupa tes CASHIER/KITCHEN ditolak dari Google dan regresi lockout PIN tetap sama.
- Tugas 9: buat tautan email pemulihan dan alur pemulihan manual admin dengan dua-admin approval; bukti berupa tes token sekali pakai, email tidak terdaftar tidak bocor, verifikasi bukti, dan reset OWNER teraudit.
- Tugas 10: terapkan 2FA admin terpisah, enrollment, recovery code, step-up, dan dashboard audit; bukti berupa tes login admin tanpa 2FA ditolak dan aksi sensitif memerlukan step-up.
- Tugas 11: buat tampilan galat dan tombol Google sesuai brand guidelines; bukti berupa tes teks galat akun belum terdaftar, email belum terverifikasi, login dibatalkan, sesi kedaluwarsa, serta snapshot tombol Google.
- Tugas 12: tambahkan Playwright dengan penyedia OIDC palsu lokal dan JWKS buatan; bukti wajib mencakup state salah, nonce salah, aud salah, token kedaluwarsa, email_verified false, kode handoff dipakai dua kali, kode handoff kedaluwarsa, dan tujuan redirect tidak dikenal.
