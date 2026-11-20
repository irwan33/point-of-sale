# Rencana Login dan Registrasi Google (OpenID Connect)

## Alur registrasi
- Landing menampilkan tombol “Daftar dengan Google” yang memulai OAuth ke domain pusat, bukan ke subdomain tenant.
- Callback pusat menukar authorization code, memvalidasi ID token, lalu menyimpan identitas Google yang belum terhubung ke staf.
- Pengguna diarahkan ke formulir data usaha di domain pusat untuk mengisi nama usaha, slug, dan persetujuan syarat/privacy.
- Server memvalidasi nama, slug, ketersediaan slug, persetujuan, dan identitas Google sebelum membuat tenant.
- Pembuatan tenant memakai `tenant-provisioning` yang sudah ada agar store, pengaturan awal, OWNER, dan setup token tetap konsisten.
- PIN OWNER dibuat pada sesi yang sama menggunakan setup token internal yang tidak pernah dikirim ke browser.
- Setelah PIN tersimpan, identitas Google ditautkan ke staf OWNER baru dan setup token dihapus.
- Pengguna diarahkan ke onboarding tenant melalui kode serah-terima sekali pakai, lalu status tenant dimulai sebagai TRIAL.
- Jika salah satu langkah gagal, pembuatan tenant dan penautan identitas dibatalkan dalam satu transaksi atau dikompensasi secara eksplisit.

## 1. Model data
- Tabel `google_identities` menyimpan id internal, `sub` Google yang unik dan tidak berubah, email lowercase, status email terverifikasi, nama, URL foto opsional, waktu dibuat, dan waktu login terakhir.
- Tabel `staff_google_identities` menghubungkan satu identitas Google ke satu staf pada tenant tertentu, dengan pasangan identitas-staf unik dan indeks pada kedua arah.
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
- Data identitas dihapus atau dianonimkan ketika staf dihapus, kecuali audit yang wajib disimpan sesuai kebijakan retensi.

## 2. Protokol OAuth/OIDC
- Gunakan Authorization Code Flow dengan PKCE metode S256; jangan memakai implicit flow atau password grant.
- Scope hanya `openid`, `email`, dan `profile`; jangan meminta `offline_access` atau scope Google lain.
- Buat `state` acak kriptografis, simpan hash-nya di server, ikat ke cookie HttpOnly/Secure/SameSite=Lax, dan tolak state yang tidak cocok atau sudah dipakai.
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
- Callback pusat membuat kode serah-terima berumur 60 detik setelah identitas dan staf cocok; kode disimpan sebagai hash, sekali pakai, dan terikat pada transaksi OAuth.
- Redirect ke tenant hanya boleh memakai origin yang dibentuk server dari `BASE_DOMAIN` dan slug tenant yang tersimpan pada state atau relasi staf.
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
- Undangan staf dari OWNER dapat memuat token undangan yang terikat pada tenant, staf, email undangan, peran, dan waktu kedaluwarsa.
- Token undangan hanya boleh ditukar setelah login Google berhasil dan identitas yang masuk sesuai dengan undangan.
- Undangan tidak boleh menautkan identitas ke staf lain, tenant lain, atau peran yang lebih tinggi dari yang tercantum.
- Identitas yang sudah tertaut ke satu staf tidak otomatis tertaut ke staf lain dengan email sama; gunakan pemilih tenant atau undangan baru.
- Pelepasan tautan hanya boleh dilakukan setelah pengguna memiliki metode login lain yang aktif, dan OWNER terakhir tidak boleh melepaskan seluruh metode login.
- Setiap penautan dan pelepasan identitas dicatat pada audit dengan aktor, identitas, staf, tenant, dan hasilnya.

## 5. Peran dan PIN
- Login Google hanya diizinkan untuk staf dengan peran OWNER dan MANAGER; peran CASHIER dan KITCHEN tetap login dengan PIN.
- Upaya login Google untuk peran CASHIER atau KITCHEN ditolak tanpa membuat sesi dan tanpa menautkan identitas.
- PIN tetap dipakai untuk login cepat di terminal POS dan untuk persetujuan sensitif OWNER, termasuk tutup periode dan kas fisik.
- Aturan lockout PIN yang ada tidak berubah: batas percobaan per akun, eskalasi waktu kunci, dan batas percobaan per IP tetap berlaku.
- Login Google tidak boleh mereset `failedPinAttempts`, `lockedUntil`, atau memperpendek waktu kunci PIN.
- MANAGER yang diundang lewat Google tetap memiliki PIN jika kebijakan operasional membutuhkannya untuk terminal.
- OWNER tetap wajib memiliki PIN cadangan untuk persetujuan dan pemulihan, meskipun login dashboard memakai Google.
- Perubahan peran staf harus menolak penurunan peran atau penonaktifan OWNER terakhir, termasuk saat identitas Google ditautkan.

## 6. Pemulihan dan alternatif email
- Jika akun Google OWNER hilang, OWNER dapat memakai tautan email satu kali ke email terverifikasi yang tersimpan pada staf OWNER.
- Tautan email berlaku maksimal 15 menit, hanya sekali pakai, di-hash di database, dan hanya dikirim ke email yang sudah diverifikasi.
- Klik tautan email tidak boleh menautkan identitas Google baru secara otomatis; tautan hanya membuat sesi login alternatif.
- Jika email juga hilang, pemulihan dilakukan admin platform setelah verifikasi kepemilikan usaha, dengan 2FA admin dan audit wajib.
- Admin pemulihan dapat mereset tautan Google OWNER dan menerbitkan setup token OWNER baru; token lama harus dicabut.
- Pemulihan tidak boleh mengubah email staf, peran, atau kepemilikan tenant tanpa persetujuan eksplisit dan audit.
- Opsi email memerlukan penyedia pengiriman email transaksional, template, batas laju, dan pencatatan status pengiriman yang belum ada saat ini.
- Jangan menampilkan apakah email terdaftar; pesan permintaan tautan harus sama untuk email yang ada dan tidak ada.
- Tautan email untuk MANAGER mengikuti aturan yang sama, sedangkan CASHIER dan KITCHEN tetap memakai PIN.

## 7. Persiapan Google Cloud
- [ ] Buat project Google Cloud khusus LOKA dan pisahkan kredensial dev dari produksi.
- [ ] Konfigurasikan OAuth consent screen bertipe External dengan nama aplikasi, logo, email dukungan, homepage, kebijakan privasi, dan syarat layanan.
- [ ] Daftarkan domain pusat dan domain tenant yang diperlukan sebagai authorized domain; verifikasi kepemilikan domain di Google Search Console.
- [ ] Tambahkan redirect URI pengembangan yang tepat untuk callback pusat lokal, tanpa wildcard.
- [ ] Tambahkan redirect URI produksi yang tepat untuk callback pusat, tanpa wildcard.
- [ ] Pastikan hanya scope `openid`, `email`, dan `profile` yang diminta; jangan menambahkan scope Gmail, Drive, atau Calendar.
- [ ] Tambahkan test user selama status Testing, lalu lakukan uji login penuh sebelum publikasi.
- [ ] Publish aplikasi ke Production dan selesaikan verifikasi branding bila diminta Google.
- [ ] Simpan client ID dan client secret di secret manager produksi, bukan di repo atau file `.env` yang dibagikan.
- [ ] Tetapkan siapa pemilik akun Google Cloud dan siapa yang boleh mengubah consent screen serta kredensial.

## 8. Keamanan, audit, dan 2FA admin
- Catat audit untuk login berhasil, login gagal, validasi token gagal, state/nonce gagal, handoff dibuat, handoff dikonsumsi, penautan, pelepasan tautan, undangan, dan pemulihan.
- Audit minimal memuat waktu, jenis peristiwa, hasil, identitas Google, staf, tenant, tenant slug, user agent, dan IP yang di-hash; jangan menyimpan token atau secret.
- Gunakan `auth_events` untuk peristiwa sebelum tenant diketahui dan `AuditLog` tenant untuk peristiwa setelah staf/tenant teridentifikasi.
- Audit login pusat harus tetap tercatat ketika login ditolak karena peran, tenant nonaktif, atau identitas belum tertaut.
- Dashboard admin platform wajib 2FA untuk semua peran admin; password saja tidak cukup untuk membuat sesi penuh.
- Gunakan TOTP sebagai metode 2FA awal dengan kode pemulihan sekali pakai yang di-hash, lalu pertimbangkan WebAuthn sebagai peningkatan.
- Wajibkan enrollment 2FA pada login admin pertama dan gunakan sesi sementara yang belum memiliki akses sebelum verifikasi 2FA selesai.
- Wajibkan step-up 2FA untuk aksi sensitif seperti suspend tenant, pemulihan OWNER, perubahan plan, dan pengelolaan kredensial.
- Rotasi sesi setelah login, tautkan sesi ke perangkat/user agent bila memungkinkan, dan cabut sesi pada logout atau perubahan kredensial.
- Terapkan CSP, cookie HttpOnly/Secure/SameSite, proteksi CSRF, rate limit, dan pembersihan pesan error agar tidak membocorkan detail internal.
- Jangan menaruh kode handoff, token email, atau ID token pada log aplikasi, analytics, atau URL yang di-cache.
- Sediakan prosedur pencabutan semua sesi OWNER dan semua tautan Google saat insiden keamanan.

## 9. Keputusan dan urutan pengerjaan
- Putuskan domain pusat autentikasi, misalnya `auth.lokadigital.com` atau memakai domain API yang ada.
- Putuskan apakah OWNER/MANAGER tetap boleh login PIN di dashboard sebagai fallback atau PIN hanya untuk POS dan persetujuan.
- Putuskan penyedia email transaksional, alamat pengirim, dan kebijakan retensi log pengiriman untuk tautan pemulihan.
- Putuskan apakah akun Google dibatasi ke Google Workspace tertentu atau semua akun Google diperbolehkan.
- Putuskan apakah satu staf boleh memiliki lebih dari satu identitas Google atau hanya satu identitas utama.
- Putuskan perilaku multi-tenant: pemilih tenant setiap login, mengingat tenant terakhir, atau halaman pemilih default.
- Putuskan cakupan 2FA admin: semua peran atau hanya ADMIN/FINANCE, serta apakah TOTP cukup atau perlu WebAuthn.
- Putuskan siapa yang berwenang menyetujui pemulihan OWNER dan bukti kepemilikan usaha apa yang diterima.
- Tugas 1: tambah tabel identitas, tautan staf, transaksi OAuth, handoff, token email, dan 2FA admin melalui migrasi terpisah; bukti berupa tes constraint unik dan rollback migrasi.
- Tugas 2: buat endpoint mulai OAuth pusat dengan state, nonce, PKCE, dan cookie sesi; bukti berupa tes state salah, state kedaluwarsa, dan state dipakai ulang.
- Tugas 3: buat validator ID token Google; bukti berupa unit test iss, aud, exp, nonce, email_verified, signature, dan alg yang salah.
- Tugas 4: buat callback pusat dan pemilih tenant tanpa penautan email otomatis; bukti berupa tes identitas belum tertaut, multi-tenant, dan penolakan peran.
- Tugas 5: buat formulir data usaha dan provisioning tenant; bukti berupa tes slug tidak valid, slug terpakai, persetujuan kosong, rollback tenant, dan setup PIN dalam sesi yang sama.
- Tugas 6: buat handoff ke subdomain tenant; bukti berupa tes kode sekali pakai, kedaluwarsa 60 detik, tenant nonaktif, dan open redirect ditolak.
- Tugas 7: buat penautan dari sesi login dan undangan staf; bukti berupa tes tidak ada tautan otomatis berdasarkan email dan undangan lintas tenant ditolak.
- Tugas 8: terapkan aturan peran Google versus PIN; bukti berupa tes CASHIER/KITCHEN ditolak dari Google dan regresi lockout PIN tetap sama.
- Tugas 9: buat tautan email pemulihan dan alur pemulihan admin; bukti berupa tes token sekali pakai, email tidak terdaftar tidak bocor, dan reset OWNER teraudit.
- Tugas 10: terapkan 2FA admin dan dashboard audit; bukti berupa tes login admin tanpa 2FA ditolak dan aksi sensitif memerlukan step-up.
- Tugas 11: tambahkan uji Playwright dengan penyedia OIDC palsu untuk registrasi, login, multi-tenant, pemulihan, dan penolakan peran; bukti berupa alur end-to-end tanpa memanggil Google asli.
