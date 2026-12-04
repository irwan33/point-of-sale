# Rencana Login dan Registrasi Google (OpenID Connect)

## Alur registrasi
Wizard tiga langkah di domain pusat (keputusan 2026-12-04, D12):

```
Landing (Daftar) -> /daftar ........ Langkah 1 dari 3: Akun (Google ATAU username + email + password)
                 -> /daftar/usaha .. Langkah 2 dari 3: Data usaha (nama, Alamat URL, PIN, persetujuan, CAPTCHA)
                                     Langkah 3 dari 3: Pilih paket (Basic | Expert, tanpa pilihan bawaan)
                 -> POST /public/register/google {.., plan} -> createTenant -> handoff -> subdomain /app/home
```

- Langkah 1: Google (callback pusat memvalidasi ID token) atau formulir password (hanya hash bcrypt di draf). Keduanya memasang cookie draf yang sama, jadi CAPTCHA, batas laju, dan pembuatan tenant sama untuk kedua jalur.
- Langkah 2 dan 3 adalah satu formulir klien. Indikator "Langkah N dari 3" memakai `aria-current="step"`; Langkah 1 tampil selesai dengan email akun. "Kembali" dari Langkah 3 mempertahankan nama dan slug; PIN hanya di memori React (tidak di URL, storage, atau log; setelah refresh diminta lagi).
- Langkah 3: dua kartu radio (Basic, Expert) dari `signupPlanCards()` di `packages/shared` (nama tampilan, harga, fitur utama, `TRIAL_DAYS`). Tombol "Buat usaha" nonaktif sampai satu kartu dipilih; kartu terpilih bertanda centang dan teks "Dipilih". Teks: "Tanpa kartu kredit. Bisa diganti kapan saja di Tagihan."
- Server mewajibkan `plan` = `BASIC` atau `USAHA` (kode internal Expert); nilai lain atau hilang = 400 sebelum draf dipakai, tanpa tenant atau identitas. Harga dan fitur selalu dari database, tidak dari klien.
- `createTenant` (satu-satunya pembuat tenant, juga dipakai admin) membuat tenant TRIAL `TRIAL_DAYS` hari, subscription paket pilihan, toko, pengaturan, OWNER, lalu audit log tenant "Usaha dibuat dengan paket X" (`metadata.planCode`).
- PIN OWNER disimpan di transaksi yang sama; identitas ditautkan ke OWNER; serah-terima lewat kode sekali pakai. Idempotensi draf dan callback tidak berubah (kirim ulang memulihkan handoff yang sama).
- Tambah usaha dari `/pilih-tenant` memakai wizard yang sama (Langkah 1 sudah selesai oleh sesi pemilih).

## Keputusan pemilik produk
- Pemilik produk menyetujui semua rekomendasi A1; login Google dan login email tautan sama-sama tersedia untuk OWNER/MANAGER.
- Akun Google Workspace diperbolehkan selama `email_verified` bernilai true; akun Google biasa juga diperbolehkan setelah verifikasi yang sama.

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
- Masa simpan log pengiriman email adalah 30 hari untuk troubleshooting pengiriman dan pembatasan penyalahgunaan tanpa menyimpan isi pesan.
- Masa simpan `auth_events` adalah 180 hari untuk investigasi insiden, deteksi penyalahgunaan, dan kebutuhan audit keamanan.
- Pendaftaran yang belum terverifikasi disimpan paling lama 24 jam agar data pribadi calon pelanggan yang ditinggalkan tidak menumpuk, lalu dihapus atau dianonimkan.
- Data identitas dihapus atau dianonimkan ketika staf dihapus, kecuali audit yang wajib disimpan sesuai kebijakan retensi.

## 2. Protokol OAuth/OIDC
- Gunakan Authorization Code Flow dengan PKCE metode S256; jangan memakai implicit flow atau password grant.
- Scope hanya `openid`, `email`, dan `profile`; jangan meminta `offline_access` atau scope Google lain.
- Buat `state` acak kriptografis, simpan hash-nya di server, ikat ke cookie HttpOnly/Secure/SameSite=Lax milik browser yang memulai login, dan tolak state dari browser lain, state kedaluwarsa, atau state yang sudah dipakai.
- Gunakan pustaka `openid-client` 6.8.9 (rilis 2 November 2026) sebagai pustaka OIDC utama dan `jose` 6.2.15 (rilis 1 November 2026) hanya untuk validasi JWT tingkat rendah; tanggal diverifikasi dengan `npm view openid-client time --json` dan `npm view jose time --json` pada 20 November 2026, keduanya berumur lebih dari 14 hari, dan `npm audit` sementara menunjukkan 0 kerentanan.
- Jangan menulis verifikasi tanda tangan sendiri; gunakan verifikasi JWKS dari pustaka OIDC/JWT yang sudah terpelihara.
- Setiap paket baru wajib dilaporkan dengan tanggal rilis dari `npm view <paket> time --json`, dipasang dengan versi persis tanpa `^` atau `~`, dan hanya dipilih jika rilisnya lebih dari 14 hari.
- Buat `nonce` acak, sertakan pada permintaan autentikasi, dan wajibkan nilainya sama pada ID token.
- Tukar authorization code hanya dari server ke token endpoint Google menggunakan client secret yang disimpan di secret manager.
- Validasi tanda tangan ID token memakai JWKS Google, algoritma yang diizinkan, serta `kid` yang dikenal.
- Validasi `iss` hanya `https://accounts.google.com` atau `accounts.google.com`, `aud` sama dengan client ID, `azp` bila ada, `exp`, `iat`, dan toleransi clock skew maksimal 60 detik.
- Validator aplikasi wajib menolak token tanpa `sub`, token tanpa `email`, `azp` yang tidak cocok ketika `aud` berupa array, `iat` di masa depan, dan selisih jam lebih dari 60 detik.
- Wajibkan `email_verified` bernilai benar; tolak login jika email tidak tersedia atau belum terverifikasi.
- Wajibkan `sub` ada, nonce cocok, dan ID token belum digunakan untuk transaksi lain.
- Jangan memercayai email dari query, cookie, atau body sebelum ID token tervalidasi.
- Semua kegagalan token dikembalikan sebagai pesan generik agar detail validasi tidak bocor ke penyerang.
- Terapkan rate limit terpisah untuk endpoint mulai login, callback, handoff, dan tautan email.

## 3. Subdomain dan serah-terima
- Gunakan satu redirect URI tetap di domain pusat untuk semua tenant; di produksi `https://auth.<BASE_DOMAIN>/api/v1/auth/google/callback` dan di dev `http://localhost:<port>/api/v1/auth/google/callback` tanpa wildcard subdomain.
- Di dev, setelah callback pusat serah-terima diarahkan ke `http://<tenant>.localhost:<port>/auth/handoff`; di produksi diarahkan ke `https://<tenant>.<BASE_DOMAIN>/auth/handoff`.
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
- Pelepasan tautan hanya boleh dilakukan setelah pengguna memiliki metode login lain yang aktif, OWNER terakhir tidak boleh melepaskan seluruh metode login, dan semua sesi aplikasi LOKA serta refresh token sesi aplikasi LOKA terkait identitas itu langsung dicabut; refresh token Google tidak pernah disimpan atau dicabut oleh aplikasi.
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
- Tautan email adalah alternatif login tetap untuk OWNER/MANAGER, bukan hanya pemulihan; klik tautan tidak boleh menautkan identitas Google baru secara otomatis dan hanya membuat sesi login alternatif.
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
- [ ] Daftarkan hanya domain pusat sebagai authorized domain dan verifikasi kepemilikan domain pusat di Google Search Console; domain tenant tidak perlu didaftarkan.
- [ ] Tambahkan redirect URI pengembangan `http://localhost:<port>/api/v1/auth/google/callback`; Google hanya menerima HTTP untuk localhost, jadi jangan memakai HTTPS lokal.
- [ ] Tambahkan redirect URI produksi `https://auth.<BASE_DOMAIN>/api/v1/auth/google/callback`, tanpa wildcard subdomain.
- [ ] Pastikan hanya scope `openid`, `email`, dan `profile` yang diminta; jangan menambahkan scope Gmail, Drive, atau Calendar.
- [ ] Tambahkan test user selama status Testing, lalu lakukan uji login penuh sebelum publikasi.
- [ ] Siapkan halaman kebijakan privasi dan syarat layanan final yang dapat diakses publik sebelum mengubah status ke Production.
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
- Logout admin dan pelanggan mencabut refresh token sesi aplikasi LOKA, bukan token Google, menghapus cookie sesi, dan membatalkan kode handoff yang belum dipakai.
- Gunakan pesan galat yang jelas untuk pengguna: akun belum terdaftar, email belum terverifikasi, login dibatalkan, dan sesi kedaluwarsa, tanpa membocorkan apakah email tertentu terdaftar.
- Rotasi sesi setelah login, tautkan sesi ke perangkat/user agent bila memungkinkan, dan cabut sesi pada logout atau perubahan kredensial.
- Terapkan CSP, cookie HttpOnly/Secure/SameSite, proteksi CSRF, rate limit, dan pembersihan pesan error agar tidak membocorkan detail internal.
- Gunakan tombol dan atribusi Google sesuai brand guidelines resmi: logo Google tidak diubah warna/bentuk, teks mengikuti panduan, dan tombol tidak meniru UI Google secara menyesatkan.
- Jangan menaruh kode handoff, token email, atau ID token pada log aplikasi, analytics, atau URL yang di-cache.
- Sediakan prosedur pencabutan semua sesi OWNER dan semua tautan Google saat insiden keamanan.

## 9. Keputusan dan urutan pengerjaan

### Keputusan yang sudah disetujui
- Domain pusat: `auth.<BASE_DOMAIN>` terpisah dari API dan subdomain tenant.
- Login OWNER/MANAGER: Google sebagai login utama dashboard, ditambah email tautan; PIN tetap untuk POS dan persetujuan sensitif.
- Email transaksional: antarmuka pengirim abstrak lebih dulu, penyedia nyata (Amazon SES atau Resend) dipasang setelah keputusan pemilik produk.
- Akun Google: semua akun Google dan Google Workspace diperbolehkan selama `email_verified` true.
- Identitas: satu identitas Google utama per staf pada MVP.
- Multi-tenant: pemilih tenant eksplisit setiap login, tanpa auto-login ke tenant terakhir.
- 2FA admin: TOTP untuk semua peran admin, recovery code sekali pakai, WebAuthn menyusul.
- Pemulihan OWNER: dua admin platform, bukti invoice, kontrol domain/DNS, dan konfirmasi kontak tenant; tanpa self-approval.

### Keputusan pemilik produk 2026-11-30
- D1 Undangan staf: OWNER atau MANAGER menyalin tautan dari dashboard dan mengirimnya manual (mis. WhatsApp); tautan ditampilkan sekali; token 128-bit, hanya hash disimpan, TTL 72 jam, sekali pakai, terikat tenant, staf, dan email yang diharapkan; email Google terverifikasi wajib sama persis (huruf kecil) dengan email undangan, jika tidak ditolak dengan pesan umum dan dicatat di `auth_events`; tautan baru membatalkan tautan lama; pembuatan, pemakaian, dan kegagalan masuk audit; Tugas 9a hanya menambah pengiriman lewat antarmuka pengirim email.
- D2 Metode login dashboard adalah tautan Google dan email tautan terverifikasi; PIN tidak dihitung; melepas tautan Google yang menyisakan nol metode dilarang; tenant selalu memiliki minimal satu OWNER aktif yang dapat login; mencabut akses berarti menonaktifkan staf.
- D3 Pencabutan sesi: kolom `session_version` pada staf (default 1) dan klaim `sv` di JWT dicek di setiap request terautentikasi; versi naik saat tautan diputus, staf dinonaktifkan, peran berubah, email berubah, PIN direset, atau keluar dari semua perangkat; JWT tanpa `sv` atau dengan `sv` lama ditolak 401; umur token tidak berubah.
- D4 Email staf: kolom `email` (nullable, huruf kecil) dan `email_verified_at` (nullable), unik per tenant pada `lower(email)` bila tidak kosong; `email_verified_at` terisi saat tautan Google dengan `email_verified` true dan email sama, atau saat tautan email dipakai; ganti email mengosongkan `email_verified_at` dan menaikkan versi sesi; tautan email hanya untuk OWNER dan MANAGER terverifikasi, token 128-bit di-hash, TTL 15 menit, sekali pakai, respons anti-enumerasi seragam, batas laju per IP dan per email.
- D5 Host: satu fungsi `parseHost()` (huruf kecil, buang port, label `^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$`, tolak IP literal, userinfo, titik di akhir, label kosong); Host tidak valid atau berakhiran titik ditolak 404 di middleware web, admin, landing, dan konteks tenant API; fungsi yang sama dipakai validasi tujuan handoff dan pembangun URL redirect.
- D6 Trial pendaftaran mandiri (2026-12-01): tenant dari `/daftar/usaha` mendapat paket Starter, status TRIAL, trial 14 hari (`TRIAL_DAYS` di `apps/api/src/lib/tenant-provisioning.ts`), tanpa kartu; selama status TRIAL dan sebelum `trialEndsAt` batas outlet/staf/produk setara Growth (`subscriptions.trial_plan_id`, keputusan pemilik 2026-12-01), fitur tetap Starter, setelah itu batas kembali ke Starter; belum ada penegakan masa trial lain, banner dashboard menampilkan sisa hari trial, admin dapat memperpanjang (`POST /admin/tenants/:id/extend`). Admin dan pendaftaran mandiri memakai satu fungsi `createTenant` (tenant, subscription, toko, pengaturan awal, OWNER dalam satu transaksi).
- D7 Login multi-tenant pemilik/manajer (2026-12-02): `Landing (Masuk) -> /masuk -> Google -> /pilih-tenant: Usaha -> Peran -> PIN -> dashboard`. Callback LOGIN tidak pernah lagi membuat sesi langsung; selalu memasang cookie pemilih (10 menit) dan `POST /auth/google/select-tenant` mewajibkan `{tenant, staffId, pin}` yang diverifikasi ulang terhadap keanggotaan (staf aktif OWNER/MANAGER tertaut, tenant tidak SUSPENDED/TERMINATED) dan PIN staf itu dengan penguncian yang sama seperti login PIN. "Peran" = staf tertaut di usaha itu (biasanya satu, dilewati otomatis). PIN tetap per keanggotaan (per staf), bukan satu PIN global: PIN disimpan per baris staf dan login PIN staf bergantung padanya. Ganti usaha: `POST /auth/google/switch` (sesi tenant + tautan Google) -> kode sekali pakai 60 detik (`handoff_codes.purpose = TENANT_SWITCH`) -> `GET /auth/google/resume` di domain pusat -> pemilih -> PIN usaha tujuan; tanpa login Google ulang. Undangan dan pendaftaran mandiri tetap langsung handoff (orientasi satu kali). Staf kasir/dapur tidak berubah: subdomain -> pilih nama -> PIN.
- D8 Login username/email + password (2026-12-02): kredensial tambahan pada identitas akun yang sama (`google_identities`, kini `google_sub` boleh null) agar pengguna Google tidak punya akun ganda. Password diatur di Pengaturan > Akun saya oleh OWNER/MANAGER yang sedang masuk (PIN atau Google); staf tanpa Google membuat akun baru (username + email + password, email belum terverifikasi) yang langsung tertaut ke stafnya. Login email hanya untuk email terverifikasi; username selalu bisa. Hash bcrypt cost 12 (paket `bcryptjs` yang sudah ada), kebijakan minimal 10 karakter + huruf + angka, maksimal 72 byte. Penguncian per akun setelah 5 gagal (5–60 menit) + batas laju per IP; pesan gagal sama untuk akun tidak dikenal. Lupa password: tautan sekali pakai 30 menit (`account_tokens`, hanya hash), respons sama untuk email terdaftar atau tidak, reset mengakhiri sesi dashboard staf tertaut. Verifikasi email lewat tombol (POST) agar pemindai tautan tidak memakai token. Akun password yang kemudian menerima undangan Google: Google ditambahkan ke identitas yang sama. Setelah login password, alur sama dengan Google: usaha -> peran -> PIN.
- D9 Daftar dengan username/email + password (2026-12-01): `/daftar` menampilkan Google ATAU formulir username + email + password + konfirmasi. `POST /public/register/password` (domain pusat, cek Origin, 5 percobaan/15 menit per IP) menolak username terpakai dan email yang sudah dipakai identitas mana pun (Google atau password; satu orang satu akun, 409 per kolom: membocorkan keberadaan email, dibatasi laju; keputusan sadar karena pengguna perlu tahu harus masuk/lupa password), lalu menyimpan hanya hash bcrypt di `registration_drafts.data` dan memasang cookie draf yang sama dengan Google. Langkah 2 tetap `/daftar/usaha` (nama, slug, PIN, persetujuan, Turnstile). Identitas berpassword baru dibuat di transaksi pembuatan usaha (tidak ada akun yatim/penyerobotan email dari draf yang ditinggalkan); setelahnya draf hanya berisi `identityId` (hash dihapus). Email belum terverifikasi: tautan verifikasi dikirim (bila pengirim email tersedia); sampai diverifikasi, masuk memakai username. Bentrok username/email di antara langkah 1 dan 2 -> 409 tanpa tenant.
- D10 Tambah usaha (2026-12-01): tombol "+ Tambah usaha" di `/pilih-tenant` (semua langkah, juga keadaan kosong; hanya bila `SELF_SIGNUP_ENABLED`). `POST /public/register/add-tenant` (domain pusat, cek Origin, batas laju) memakai sesi pemilih (Google atau password), membuat draf berisi `identityId` akun itu, lalu ke `/daftar/usaha` yang sama (nama, Alamat URL, PIN, persetujuan, CAPTCHA). Usaha baru tertaut ke akun yang sama dan muncul di pemilih; tanpa akun ganda. Trial: lihat D11.
- D11 Harga per usaha dan omset semua usaha (keputusan pemilik 2026-12-01): setiap usaha dari pendaftaran mandiri atau Tambah usaha memakai paket `USAHA` "Per Usaha" Rp50.000/bulan (migrasi `20261202130000_plan_per_business`, `SELF_SIGNUP_PLAN_CODE`), trial 14 hari dengan paket yang sama: semua fitur (semua menu) dan staf/produk tanpa batas; outlet 100 (batas tertinggi editor paket admin, kolom wajib angka). Menggantikan D6 (Starter + batas Growth) untuk tenant baru; tenant lama dan tenant buatan admin tetap di paketnya (Starter/Growth/Pro tidak dihapus). Penafsiran: paket Rp50.000 sesudah trial juga tanpa batas dan semua fitur; harga/batas/fitur dapat diubah admin di halaman Paket. Beranda pemilik: kartu "Omset semua usaha" (`GET /dashboard/businesses`, hanya role OWNER) menjumlahkan omset hari ini dan bulan ini (pesanan lunas, tidak batal, zona waktu tiap outlet) untuk semua usaha tempat akun yang sama (tautan identitas) menjadi OWNER aktif, plus baris per usaha; tampil bila lebih dari satu usaha. Usaha tempat akun hanya MANAGER tidak ikut.

- D12 Paket Basic dan Expert (2026-12-04, menggantikan D11 untuk pendaftar baru): pendaftar memilih paket di Langkah 3. Expert = nama tampilan paket `USAHA` (kode internal tetap `USAHA`); Basic = paket baru `BASIC`. Keduanya Rp50.000/usaha/bulan (`PLAN_PRICE_BASIC`, `PLAN_PRICE_USAHA`), trial 14 hari. Starter/Growth/Pro tidak ditawarkan ke pendaftar baru; tidak ada tenant yang dipindah. Isi paket dan daftar endpoint terbatas: `docs/plans.md`. Pemilik mengganti Basic <-> Expert di Tagihan (`POST /billing/plan`), berlaku segera tanpa prorata; turun paket tidak menghapus data.

### Tabel per tugas
- Tugas 2 membuat `oauth_transactions` dan `auth_events`.
- Tugas 4 membuat `google_identities` dan `staff_google_identities`.
- Tugas 5 membuat `handoff_codes`.
- Tugas 6 membuat `consent_records`.
- Tugas 7 membuat `staff_invitations`.
- Tugas 9a membuat `email_login_tokens`.
- Tugas 9b membuat `admin_mfa_credentials`.
- Tugas 9c membuat `owner_recovery_requests`.
- Tugas 1 tidak membuat tabel fitur sekaligus; Tugas 1 hanya menyiapkan baseline migrasi, RLS, dan test harness, lalu setiap tabel dibuat pada tugas yang memakainya.

### Urutan tugas dan bukti
- Tugas 1: siapkan baseline migrasi bertahap, RLS, dan test harness tanpa membuat tabel fitur sekaligus; bukti berupa tes migrasi kosong, baseline RLS, dan rollback.
- Tugas 0: buat penyedia OIDC palsu lokal dengan JWKS buatan sebelum Tugas 2, tanpa ketergantungan pada Tugas 1, lalu pakai penyedia itu untuk semua tes berikutnya; bukti berupa JWKS dapat diverifikasi oleh pustaka OIDC dan endpoint discovery palsu berjalan.
- Tugas 2: buat endpoint mulai OAuth pusat dengan state terikat browser, nonce, PKCE, `oauth_transactions`, dan `auth_events`; bukti berupa tes state salah, state dari browser lain, state kedaluwarsa, state dipakai ulang, dan rate limit.
- Tugas 3: buat validator ID token memakai `openid-client` 6.8.9 dan `jose` 6.2.15; bukti berupa unit test signature, iss, aud, exp, iat, nonce, email_verified, alg, JWKS palsu, sub/email hilang, dan azp array.
- Tugas 4: buat callback pusat, `google_identities`, `staff_google_identities`, dan pemilih tenant tanpa auto-link; bukti berupa tes identitas belum tertaut, multi-tenant, peran ditolak, dan tidak ada sesi sebelum validasi selesai.
- Tugas 5: buat serah-terima ke subdomain tenant dengan `handoff_codes`; bukti berupa tes kode 60 detik, hash, sekali pakai, terikat tenant, tenant nonaktif, open redirect ditolak, dan `tenant.localhost` di dev.
- Tugas 6: buat formulir data usaha, CAPTCHA, rate limit, `consent_records`, dan registrasi setelah serah-terima; bukti berupa tes slug, persetujuan berversi, callback idempoten, rollback tenant, dan PIN dalam sesi yang sama.
- Tugas 7: buat penautan dari sesi login dan undangan sekali pakai dengan `staff_invitations`; bukti berupa tes tanpa auto-link email, undangan kedaluwarsa, undangan lintas tenant, dan pencabutan sesi LOKA saat tautan diputus.
- Tugas 8: terapkan aturan Google untuk OWNER/MANAGER dan PIN untuk CASHIER/KITCHEN; bukti berupa tes peran ditolak dari Google, Google tidak melewati PIN pada aksi sensitif, dan regresi lockout PIN.
- Tugas 9a: buat tautan email dengan `email_login_tokens` dan antarmuka pengirim email yang versi palsunya dipakai di dev dan tes; bukti berupa tes token sekali pakai, anti-enumerasi, batas laju, dan email tidak terkirim ke penyedia nyata.
- Tugas 9b: terapkan 2FA admin terpisah dengan `admin_mfa_credentials`, enrollment, recovery code, dan step-up; bukti berupa tes login tanpa 2FA ditolak dan aksi sensitif memerlukan step-up.
- Tugas 9c: buat pemulihan admin dua orang dengan `owner_recovery_requests` setelah 2FA admin; bukti berupa tes permintaan, bukti invoice/domain/kontak, persetujuan dua admin, penolakan self-approval, dan audit.
- Tugas 10: buat pesan galat jelas dan tombol Google sesuai brand guidelines; bukti berupa tes teks akun belum terdaftar, email belum terverifikasi, login dibatalkan, sesi kedaluwarsa, dan snapshot tombol.
- Tugas 11: tinggal tes end-to-end di browser memakai penyedia OIDC palsu dari Tugas 0; bukti wajib mencakup state salah, nonce salah, aud salah, token kedaluwarsa, email_verified false, handoff dipakai dua kali, handoff kedaluwarsa, dan tujuan redirect tidak dikenal.
