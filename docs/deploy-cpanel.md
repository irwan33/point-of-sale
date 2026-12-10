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
- Thread terukur: gateway+API 11, web 7, admin 7, penerus toko 5 (total 30). Tiap subdomain toko
  tambahan menambah satu penerus (~5 thread).
- Token admin di `sessionStorage` (admin satu origin dengan landing dan halaman masuk).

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
# untuk kedua app-root:
cloudlinux-selector set --json --interpreter nodejs --app-root <root> \
  --env-vars '{"NODE_OPTIONS":"--v8-pool-size=2","UV_THREADPOOL_SIZE":"2","TOKIO_WORKER_THREADS":"2"}'
```

Jangan menyalin blok Passenger `ubykasir-app` ke subdomain lain: tiap domain menyalakan gateway penuh
dan akun kehabisan thread (sudah terjadi 2026-12-10).
