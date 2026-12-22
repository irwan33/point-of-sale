# Deploy ke hosting cPanel (Rumahweb)

Server (diperiksa 2026-12-10): EL9 (CloudLinux/CageFS), OpenSSL 3.5, Node 22.23.5 di
`/opt/alt/alt-nodejs22`, LiteSpeed (`lsnode`, kompatibel Passenger), SSH port 2223
(key `~/.ssh/ubykasir_rumahweb`).

## Batasan hosting yang membentuk rancangan

- Batas thread akun sekitar 35-40 (fork gagal di ~38). Server 72 core, jadi semua alat yang membuat
  thread per core harus dibatasi: `PNPM_WORKERS=71` (pnpm), `TOKIO_WORKER_THREADS=2` (Prisma),
  `GOMAXPROCS=2` (esbuild/tsx), `UV_THREADPOOL_SIZE=2` dan `NODE_OPTIONS=--v8-pool-size=2` (Node).
- LiteSpeed menyalakan satu salinan aplikasi per domain/subdomain, dan `lsnode` mengabaikan semua
  `listen()` setelah yang pertama (gateway mengembalikan `listen` asli sesudahnya).
- Aplikasi menganggur dimatikan setelah 300 detik; permintaan berikutnya menyalakan ulang (~4 detik).

## Susunan

- `ubykasir.com` -> aplikasi `~/ubykasir-app`, startup `scripts/passenger-start.cjs` ->
  `scripts/prod-gateway.mjs`: API (satu proses dengan gateway), landing statis, `/masuk` dan halaman
  pusat lain (web), `/admin` (admin-web, build dengan `ADMIN_BASE_PATH=/admin`), `/api`.
- `kopisore.ubykasir.com` -> aplikasi `~/ubykasir-tenant` (`app.cjs` berisi
  `import("../ubykasir-app/scripts/tenant-proxy.mjs")`): penerus 1 proses ke port internal gateway
  (`GATEWAY_INTERNAL_PORT`, default 47099), membangunkan aplikasi utama bila tidur.
- Thread terukur: gateway+API 11, web 7, admin 7, penerus toko 5 (total 30). Dengan wildcard
  (bagian berikut) jumlah ini tetap untuk semua toko; tiap subdomain toko yang didaftarkan terpisah di
  cPanel menambah satu penerus (~5 thread).
- Pool database dibatasi `DB_CONNECTION_LIMIT=3` per Prisma client (2 client).
- Token admin di `sessionStorage` (admin satu origin dengan landing dan halaman masuk).

## Toko baru tanpa cPanel: wildcard `*.<domain>`

Satu aplikasi melayani semua toko: toko baru = satu baris di tabel `tenants` (pendaftaran membuat
`<slug>.<domain>` langsung). Yang menambah thread adalah tiap subdomain yang didaftarkan terpisah di
cPanel (LiteSpeed menyalakan satu aplikasi per vhost), jadi semua toko lewat SATU vhost wildcard yang
menjalankan `tenant-proxy` (~5 thread, tetap berapa pun jumlah toko).

1. cPanel -> Domains -> Create A New Domain: `*.ubykasir.com`, document root mis.
   `public_html/wildcard` (tanpa "Share document root").
2. DNS (Zone Editor): A record `*` -> IP server (202.10.43.27). Biasanya dibuat otomatis oleh langkah 1.
3. Pindahkan aplikasi penerus ke wildcard:
   `cloudlinux-selector create ... --app-root ubykasir-tenant --domain '*.ubykasir.com'` (atau
   Setup Node.js App -> ubykasir-tenant -> Application URL `*.ubykasir.com`), lalu hapus subdomain
   `kopisore.ubykasir.com` di Domains (subdomain eksplisit menimpa wildcard dan menambah satu aplikasi).
4. HTTPS wildcard, pilih salah satu:
   - AutoSSL cPanel (Let's Encrypt) bisa menerbitkan `*.ubykasir.com` hanya bila DNS dikelola cPanel dan
     penyedia AutoSSL mendukung DCV DNS; cek SSL/TLS Status setelah langkah 1-2. Tanyakan Rumahweb bila
     wildcard tidak muncul.
   - Cloudflare (gratis): pindahkan nameserver ke Cloudflare, record `@` dan `*` -> 202.10.43.27 dengan
     proxy aktif (awan oranye); Universal SSL mencakup `ubykasir.com` dan `*.ubykasir.com`. SSL/TLS mode
     "Full" (sertifikat server boleh AutoSSL biasa) atau "Full (strict)" dengan Cloudflare Origin
     Certificate dipasang di cPanel -> SSL/TLS. Catatan: IP pengunjung lalu datang dari Cloudflare;
     `TRUST_PROXY=true` sudah membaca `X-Forwarded-For`.
5. Slug cadangan (`packages/shared/src/constants/saas.ts`) sudah mencakup subdomain layanan cPanel
   (`webmail`, `cpanel`, `autodiscover`, ...) yang menimpa wildcard.

## Tagihan otomatis lewat Cron Job

Aplikasi tidur setelah 300 detik, jadi `setInterval` internal bisa terlewat. Di `.env` server:
`BILLING_JOB_ENABLED=false` dan `BILLING_CRON_TOKEN=<openssl rand -hex 32>`. cPanel -> Cron Jobs, tiap
15 menit (`*/15 * * * *`):

```
curl -s -X POST -H "x-token: <BILLING_CRON_TOKEN>" https://ubykasir.com/internal/run-billing > /dev/null
```

Terpasang 2026-12-10 lewat `crontab` akun, membaca token langsung dari `.env` agar token tidak pernah ditempel:
`*/15 * * * * curl -s -X POST -H "x-token: $(grep ^BILLING_CRON_TOKEN= $HOME/ubykasir-app/.env | cut -d= -f2)" https://ubykasir.com/internal/run-billing > /dev/null 2>&1`.
Saat semua aplikasi bangun, akun memakai ~33 thread (gateway+API 10, web 7, admin 7, penerus 5) dari batas ~38;
perintah berat lewat SSH (mis. `crontab -l | ...` yang memakai Python) bisa gagal `fork: Resource temporarily
unavailable`. Pakai perintah sesingkat mungkin atau jalankan saat aplikasi tidur.

Siklus idempoten (kunci `GET_LOCK`, tagihan unik per tenant+periode, transisi berdasarkan status) dan
bertahap (tiap tahap dibatasi 50-500 baris; panggilan berikutnya melanjutkan sisanya), jadi aman
dipanggil berulang atau terlambat. Token disimpan di Cron Job cPanel (hanya terlihat oleh akun ini).

## 1. Build di mesin lokal

`.env.production` (tidak masuk git, tanpa rahasia): `NODE_ENV=production`, `BASE_DOMAIN`,
`ADMIN_SUBDOMAIN`, `NEXT_PUBLIC_BASE_DOMAIN`, `NEXT_PUBLIC_ADMIN_SUBDOMAIN`,
`NEXT_PUBLIC_API_URL=/api/v1`, `AUTH_CENTRAL_URL=https://<domain>`, `PUBLIC_APP_URL=https://<domain>`,
`LANDING_URL`, `ADMIN_BASE_PATH=/admin`. Lalu `scripts/build-deploy.sh .env.production`
-> `deploy/pos-deploy.tgz`. Landing ikut dibakukan; mengubah `SELF_SIGNUP_ENABLED` perlu build ulang.

## 2. Pasang di server

```
scp -i ~/.ssh/ubykasir_rumahweb -P 2223 deploy/pos-deploy.tgz ubyp7293@<host>:~/
ssh -i ~/.ssh/ubykasir_rumahweb -p 2223 ubyp7293@<host>
cd ~/ubykasir-app && rm -rf apps/web/.next apps/admin-web/.next apps/landing/static-site
tar -xzf ~/pos-deploy.tgz
export PATH=/opt/alt/alt-nodejs22/root/usr/bin:$PATH COREPACK_ENABLE_DOWNLOAD_PROMPT=0
PNPM_WORKERS=71 corepack pnpm install --frozen-lockfile --network-concurrency 4 --child-concurrency 1 \
  --filter "@pos/api..." --filter "@pos/db"
# CageFS tanpa /etc/os-release: Prisma CLI salah memilih mesin debian-openssl-1.1.x. Unduh mesin rhel:
E=~/ubykasir-app/node_modules/.pnpm/@prisma+engines@6.19.3/node_modules/@prisma/engines
(cd $E && PRISMA_CLI_BINARY_TARGETS=rhel-openssl-3.0.x node scripts/postinstall.js)
export PRISMA_SCHEMA_ENGINE_BINARY=$E/schema-engine-rhel-openssl-3.0.x TOKIO_WORKER_THREADS=2
cd packages/db && ./node_modules/.bin/prisma generate
set -a && . ../../.env && set +a && ./node_modules/.bin/prisma migrate deploy
touch ~/ubykasir-app/tmp/restart.txt
```

Catatan (deploy 2026-12-20): `prisma generate` dan `migrate deploy` gagal (panik thread / `spawn EAGAIN`)
bila aplikasi sedang jalan, karena kuota proses akun habis. Jalankan dengan `GOMAXPROCS=2 TOKIO_WORKER_THREADS=2
UV_THREADPOOL_SIZE=2 NODE_OPTIONS=--v8-pool-size=2 CHECKPOINT_DISABLE=1`, dan **sebelum** `tar -xzf` /
`restart.txt`, supaya kode baru tidak jalan di skema lama. Bila schema engine tetap EAGAIN: backup dulu
(`mysqldump ... | gzip > ~/backups-pos/...`), jalankan tiap `migration.sql` lewat klien `mysql`, lalu catat
di `_prisma_migrations` (checksum = `sha256sum migration.sql`, `finished_at`, `applied_steps_count=1`).

Catatan (deploy 2026-12-22): `prisma generate` lewat `./node_modules/.bin/prisma` tetap abort (exit 134) saat
aplikasi jalan (±31 dari ±38 thread terpakai). Yang berhasil: `node --single-threaded --v8-pool-size=1
$(readlink -f node_modules/prisma/build/index.js) generate` dengan `GOMAXPROCS=1 TOKIO_WORKER_THREADS=1
UV_THREADPOOL_SIZE=1` (`--single-threaded` tidak boleh lewat `NODE_OPTIONS`). Prisma client tidak ikut di
`pos-deploy.tgz`: migrasi yang menambah model wajib diikuti generate di server sebelum `restart.txt`, karena
API menolak start bila `TENANT_TABLES` tidak cocok dengan client.

`~/ubykasir-app/.env` (600) berisi semua variabel produksi termasuk `TOKIO_WORKER_THREADS=2`,
`UV_THREADPOOL_SIZE=2`, `NODE_OPTIONS=--v8-pool-size=2`, `GOMAXPROCS=2`. API menolak start tanpa
SMTP, `VERIFICATION_CODE_KEY`, dan `CAPTCHA_SECRET`.

Seed pertama (sekali saja) dari `packages/db`: muat `.env` dulu, lalu set `ADMIN_BOOTSTRAP_EMAIL`,
`ADMIN_BOOTSTRAP_PASSWORD`, dan `SEED_OWNER_PIN` (tepat 4 digit) lewat `read -s` agar tidak tersimpan
di file, lalu `GOMAXPROCS=2 TOKIO_WORKER_THREADS=2 ./node_modules/.bin/tsx prisma/seed.ts`.

## 3. Aplikasi Node (sudah dibuat lewat `cloudlinux-selector`)

```
cloudlinux-selector create --json --interpreter nodejs --version 22 --app-root ubykasir-app \
  --domain ubykasir.com --app-uri / --app-mode production --startup-file scripts/passenger-start.cjs
cloudlinux-selector create --json --interpreter nodejs --version 22 --app-root ubykasir-tenant \
  --domain kopisore.ubykasir.com --app-uri / --app-mode production --startup-file app.cjs
# 2026-12-10: dipindah ke wildcard dengan
#   cloudlinux-selector set --json --interpreter nodejs --domain kopisore.ubykasir.com \
#     --app-root ubykasir-tenant --new-domain '*.ubykasir.com' --skip-web-check
# lalu subdomain kopisore dihapus di cPanel -> Domains.
# untuk kedua app-root:
cloudlinux-selector set --json --interpreter nodejs --app-root <root> \
  --env-vars '{"NODE_OPTIONS":"--v8-pool-size=2","UV_THREADPOOL_SIZE":"2","TOKIO_WORKER_THREADS":"2"}'
```

Jangan menyalin blok Passenger `ubykasir-app` ke subdomain lain: tiap domain menyalakan gateway penuh
dan akun kehabisan thread (sudah terjadi 2026-12-10).
