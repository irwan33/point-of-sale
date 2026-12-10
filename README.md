# Kasir CRM HPP — Production Monorepo

Aplikasi POS/CRM untuk kedai kopi **Kopi Sore**, hasil konversi dari prototype HTML menjadi monorepo TypeScript production-ready.

Fitur utama:

- Kasir/POS dengan katalog, modifier, meja, diskon, pembayaran, dan validasi stok transaksional.
- Reservasi stok saat order dibuat, konsumsi stok saat order dikonfirmasi.
- Pesanan dari kasir, QR meja, dan website.
- Dapur (KDS), inventory, HPP/resep, meja & QR, laporan, dan pengaturan toko.
- Mode pelanggan untuk QR meja (`/m/[token]`) dan website (`/order`).
- Autentikasi staf dengan PIN + JWT.
- REST API dengan Zod, Swagger, rate limit, CORS, dan Helmet.
- MariaDB + Prisma, migrasi, seed, Docker, dan pengujian.

## Tech stack

| Area      | Teknologi                                         |
| --------- | ------------------------------------------------- |
| Monorepo  | pnpm workspaces + Turborepo                       |
| Web       | Next.js 14 App Router + TypeScript + Tailwind CSS |
| UI        | `packages/ui` (React + Tailwind)                  |
| API       | Fastify 5 + TypeScript                            |
| Database  | MariaDB 10.6+ + Prisma 6                          |
| Validasi  | Zod (`packages/shared`)                           |
| Auth      | JWT staf, PIN 4 digit                             |
| Testing   | Vitest, Testing Library                           |
| Container | Docker multi-stage + docker-compose               |

## Struktur monorepo

```text
.
├─ apps/
│  ├─ api/                # Fastify REST API
│  └─ web/                # Next.js App Router
├─ packages/
│  ├─ config/             # tsconfig, eslint, prettier bersama
│  ├─ db/                 # Prisma schema, migrasi, seed
│  ├─ shared/             # tipe, konstanta, skema Zod, util
│  └─ ui/                 # komponen UI reusable
├─ docker-compose.yml
├─ .env.example
├─ package.json
├─ pnpm-workspace.yaml
├─ turbo.json
└─ README.md
```

## Prasyarat

- Node.js **20.11+** (disarankan Node 20 LTS atau 22 LTS)
- **pnpm 9**
  ```bash
  npm install -g pnpm@9.9.0
  ```
  Alternatif: `corepack enable && corepack prepare pnpm@9.9.0 --activate`
- Docker + Docker Compose
- MariaDB 10.6+ (jika tidak memakai Docker)

## Quick start (Definition of Done)

```bash
cp .env.example .env
# Edit .env minimal: JWT_SECRET
docker compose up -d db
pnpm install
pnpm db:migrate && pnpm db:seed
pnpm dev            # API :4000, POS :3100, admin :3200
pnpm dev:proxy      # terminal kedua, proxy :3000
```

Buka:

- POS tenant: <http://kopisore.localhost:3000>
- Admin: <http://admin.localhost:3000>
- Landing/root: <http://localhost:3000>
- API langsung: <http://localhost:4000>
- Swagger UI: <http://localhost:4000/docs>
- Health check: <http://localhost:4000/health>

Login staf memakai PIN unik dari `SEED_OWNER_PIN` yang wajib diisi saat setup pertama; tidak ada PIN default.
PIN staf lain diatur oleh Pemilik lewat Pengaturan → Staf.

Login admin internal (dashboard tenant) memakai `ADMIN_BOOTSTRAP_EMAIL` dan
`ADMIN_BOOTSTRAP_PASSWORD` dari `.env` pada <http://admin.localhost:3000>.

> Catatan: `pnpm db:migrate` dan `pnpm db:seed` membaca `.env` dari root repository. Jika `.env` tidak ada, perintah akan gagal.

## Routing subdomain multi-tenant

Semua aplikasi dilayani dari satu port melalui reverse proxy. Domain dasar diatur
oleh `BASE_DOMAIN`; tidak ada nama domain yang ditulis langsung di kode.

- `http://{slug}.{BASE_DOMAIN}:3000` → POS tenant, contoh `http://kopisore.localhost:3000`
- `http://{ADMIN_SUBDOMAIN}.{BASE_DOMAIN}:3000` → dashboard admin, contoh `http://admin.localhost:3000`
- `http://{BASE_DOMAIN}:3000` → landing/root
- `/api/*` diteruskan ke API dengan Host asli dipertahankan

Docker: `docker compose up` menjalankan Caddy di port 3000, web POS, admin web,
dan API. Host tenant/admin diarahkan oleh Caddy.

Tanpa Docker: jalankan `pnpm dev` lalu `pnpm dev:proxy` di terminal lain.
Proxy lokal memakai `BASE_DOMAIN`, `ADMIN_SUBDOMAIN`, `POS_WEB_PORT`, dan
`ADMIN_WEB_PORT`.

### Kompatibilitas `*.localhost`

Chrome, Edge, dan Firefox meresolve `*.localhost` otomatis. Safari, `curl`, dan
Postman kadang tidak. Gunakan `--resolve`:

```bash
curl --resolve kopisore.localhost:3000:127.0.0.1 \
  http://kopisore.localhost:3000/api/v1/public/store
```

Alternatif jika `*.localhost` tidak tersedia:

1. Ganti `BASE_DOMAIN=lvh.me` atau `localtest.me` (wildcard DNS publik ke 127.0.0.1).
2. Tambahkan entri manual di `/etc/hosts`:
   ```text
   127.0.0.1 kopisore.localhost admin.localhost
   ```

Tenant seed dev bernama **Kopi Sore** dengan slug `kopisore`. PIN Pemilik wajib diisi lewat `SEED_OWNER_PIN` saat setup.

Sesi memakai cookie host-only: `tenant_session`/`tenant_refresh` untuk POS dan
`admin_session`/`admin_refresh` untuk admin. Cookie tidak memakai atribut `Domain`,
sehingga tidak terbaca lintas subdomain. `Secure` hanya aktif di produksi HTTPS
(dapat dipaksa lewat `COOKIE_SECURE`).

## Environment variables

Semua variabel ada di `.env.example`.

| Variabel                       | Wajib | Default                 | Keterangan                                              |
| ------------------------------ | ----- | ----------------------- | ------------------------------------------------------- |
| `MARIADB_USER`                 | ya    | `pos`                   | User MariaDB untuk container                            |
| `MARIADB_PASSWORD`             | ya    | `pos`                   | Password MariaDB                                        |
| `MARIADB_DATABASE`             | ya    | `pos`                   | Nama database                                           |
| `MARIADB_PORT`                 | tidak | `3306`                  | Port MariaDB di host (hanya 127.0.0.1)                  |
| `DATABASE_URL`                 | ya    | —                       | URL database untuk Prisma/API saat dijalankan dari host |
| `API_HOST`                     | tidak | `0.0.0.0`               | Host API                                                |
| `API_PORT`                     | tidak | `4000`                  | Port API                                                |
| `JWT_SECRET`                   | ya    | —                       | Secret JWT, minimal 32 karakter                         |
| `JWT_EXPIRES_IN`               | tidak | `12h`                   | Masa berlaku token                                      |
| `CORS_ORIGIN`                  | tidak | —                       | Origin tambahan yang diizinkan, pisahkan dengan koma    |
| `PUBLIC_APP_URL`               | tidak | `http://localhost:3000` | URL publik untuk tautan QR meja                         |
| `BASE_DOMAIN`                  | ya    | —                       | Domain dasar multi-tenant (`localhost` / domain anda)   |
| `ADMIN_SUBDOMAIN`              | tidak | `admin`                 | Subdomain dashboard admin internal                      |
| `TRUST_PROXY`                  | tidak | `false`                 | Percayai `X-Forwarded-Host` hanya di balik proxy        |
| `LOG_LEVEL`                    | tidak | `info`                  | Level log Fastify                                       |
| `RATE_LIMIT_MAX`               | tidak | `300`                   | Batas request global per window                         |
| `RATE_LIMIT_WINDOW`            | tidak | `1 minute`              | Window rate limit                                       |
| `ENABLE_DEV_ROUTES`            | tidak | `true`                  | Aktifkan endpoint simulasi `/dev/*` di non-production   |
| `APP_DATABASE_URL`             | tidak | `DATABASE_URL`          | User terpisah untuk query tenant (hak DML saja)         |
| `DB_CONNECTION_LIMIT`          | tidak | `3`                     | Batas pool koneksi per Prisma client (2 client)         |
| `UV_THREADPOOL_SIZE`           | tidak | `4`                     | Hosting bersama: `2` (lihat docs/deploy-cpanel.md)      |
| `BILLING_CRON_TOKEN`           | tidak | kosong (rute mati)      | Token `x-token` untuk `POST /internal/run-billing` (cron) |
| `ADMIN_JWT_SECRET`             | ya    | —                       | Secret JWT admin, minimal 32 karakter                   |
| `REFRESH_TOKEN_DAYS`           | tidak | `30`                    | Masa berlaku refresh token                              |
| `STORAGE_DIR`                  | tidak | `storage`               | Direktori bukti transfer manual                         |
| `BILLING_JOB_ENABLED`          | tidak | `true`                  | Jalankan job siklus langganan di proses API             |
| `BILLING_JOB_INTERVAL_MINUTES` | tidak | `60`                    | Interval job siklus langganan                           |
| `INVOICE_DUE_DAYS`             | tidak | `7`                     | Jatuh tempo tagihan baru                                |
| `NEXT_PUBLIC_API_URL`          | tidak | `/api/v1`               | URL API relatif agar same-origin melalui proxy          |
| `NEXT_PUBLIC_BASE_DOMAIN`      | ya    | —                       | `BASE_DOMAIN` yang diekspos ke browser                  |
| `NEXT_PUBLIC_ADMIN_SUBDOMAIN`  | tidak | `admin`                 | `ADMIN_SUBDOMAIN` untuk browser                         |
| `WEB_PORT`                     | tidak | `3000`                  | Port publik reverse proxy (Caddy/proxy lokal)           |
| `PROXY_PORT`                   | tidak | `3000`                  | Port proxy lokal mode tanpa Docker                      |
| `POS_WEB_PORT`                 | tidak | `3100`                  | Port internal web POS saat development                  |

Contoh membuat `JWT_SECRET` acak:

```bash
openssl rand -base64 48
```

**Jangan commit `.env`.** `.env` sudah masuk `.gitignore`.

## Scripts

Dari root repository:

```bash
pnpm dev              # Jalankan semua app (API + web + watch packages)
pnpm build            # Build semua package/app
pnpm lint             # Lint semua package/app
pnpm typecheck        # Typecheck semua package/app
pnpm test             # Jalankan semua test
pnpm format           # Format dengan Prettier
pnpm format:check     # Cek format

pnpm db:generate      # Generate Prisma Client
pnpm db:migrate       # Terapkan migrasi (deploy)
pnpm db:migrate:dev   # Buat migrasi baru saat development
pnpm db:seed          # Seed data demo
pnpm db:studio        # Prisma Studio
```

Script per package juga tersedia, misalnya:

```bash
pnpm --filter @pos/api dev
pnpm --filter @pos/web dev
pnpm --filter @pos/db run seed
```

## Menjalankan dengan Docker (full stack)

Pastikan database sudah dimigrasi dan di-seed dari host:

```bash
cp .env.example .env
docker compose up -d db
pnpm install
pnpm db:migrate && pnpm db:seed
docker compose up -d --build api web
```

Akses:

- Web: <http://localhost:3000>
- API: <http://localhost:4000>
- Swagger: <http://localhost:4000/docs>

Hentikan:

```bash
docker compose down
```

Hapus database Docker (reset total):

```bash
docker compose down -v
docker compose up -d db
pnpm db:migrate && pnpm db:seed
```

> Build Docker API/Web tidak menjalankan migrasi otomatis. Migrasi harus dijalankan dari host atau job terpisah sebelum API menerima traffic.

## Database

Skema utama:

- `stores`, `store_settings`, `receipt_settings`, `store_hours`, `holidays`
- `staff`
- `categories`, `ingredients`, `ingredient_units`, `products`, `product_channels`, `recipe_items`, `modifiers`, `product_modifiers`, `modifier_effects`
- `tables`, `table_tokens`, `table_sessions`
- `orders`, `order_items`, `order_item_modifiers`, `order_ingredients`, `payments`, `order_status_history`
- `service_requests`, `order_sequences`, `channel_syncs`, `audit_logs`, `stock_movements`

ERD ringkas:

```mermaid
erDiagram
    STORE ||--|| STORE_SETTING : memiliki
    STORE ||--|| RECEIPT_SETTING : memiliki
    STORE ||--o{ STORE_HOUR : jam
    STORE ||--o{ HOLIDAY : libur
    STORE ||--o{ STAFF : staf
    STORE ||--o{ CATEGORY : kategori
    STORE ||--o{ INGREDIENT : bahan
    STORE ||--o{ PRODUCT : produk
    STORE ||--o{ MODIFIER : modifier
    STORE ||--o{ TABLE : meja
    STORE ||--o{ ORDER : pesanan
    STORE ||--o{ AUDIT_LOG : audit

    CATEGORY ||--o{ PRODUCT : berisi
    PRODUCT ||--o{ PRODUCT_CHANNEL_PUBLICATION : publikasi
    PRODUCT ||--o{ RECIPE_ITEM : resep
    INGREDIENT ||--o{ RECIPE_ITEM : dipakai
    INGREDIENT ||--o{ INGREDIENT_UNIT : satuan
    INGREDIENT ||--o{ STOCK_MOVEMENT : mutasi
    MODIFIER ||--o{ MODIFIER_EFFECT : efek
    PRODUCT ||--o{ PRODUCT_MODIFIER : modifier
    MODIFIER ||--o{ PRODUCT_MODIFIER : dipakai

    TABLE ||--o{ TABLE_TOKEN : token
    TABLE ||--o{ TABLE_SESSION : sesi
    TABLE_SESSION ||--o{ ORDER : pesanan
    TABLE_SESSION ||--o{ SERVICE_REQUEST : permintaan

    ORDER ||--o{ ORDER_ITEM : item
    ORDER_ITEM ||--o{ ORDER_ITEM_MODIFIER : modifier
    ORDER ||--o{ ORDER_INGREDIENT : bahan
    ORDER ||--o{ PAYMENT : pembayaran
    ORDER ||--o{ ORDER_STATUS_HISTORY : riwayat
    ORDER ||--o{ STOCK_MOVEMENT : referensi
```

### Alur stok

1. Saat order dibuat, kebutuhan bahan dihitung dari resep + modifier.
2. Baris `ingredients` dikunci dengan `SELECT ... FOR UPDATE` di transaksi serializable.
3. Stok dicek berdasarkan `currentStock - reservedStock`.
4. Saat order dibuat, `reservedStock` bertambah dan `stock_movements` tipe `RESERVE` dicatat.
5. Saat order dikonfirmasi, stok fisik berkurang, reservasi dilepas, `CONSUMPTION` dicatat, dan HPP order disimpan (`orders.hpp_amount`).
6. Saat order dibatalkan sebelum konfirmasi, reservasi dilepas (`RELEASE`).
7. Saat order dibatalkan setelah konfirmasi dengan opsi `returnStock`, stok dikembalikan (`REVERSAL`).

## API

Base URL:

```text
http://localhost:4000/api/v1
```

Dokumentasi interaktif:

```text
http://localhost:4000/docs
```

Autentikasi:

```http
POST /api/v1/auth/staff/login
Content-Type: application/json

{
  "staffId": "<uuid-staf>",
  "pin": "1234"
}
```

Gunakan token:

```http
Authorization: Bearer <token>
```

Endpoint publik (tanpa login) ada di prefix `/api/v1/public/*`, termasuk menu, pembuatan order pelanggan, pembayaran simulasi QRIS, dan service request.

Format respons konsisten:

```json
{
  "success": true,
  "data": {},
  "meta": {
    "page": 1,
    "limit": 20,
    "total": 100,
    "totalPages": 5
  }
}
```

Error:

```json
{
  "success": false,
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Validasi input gagal.",
    "details": {}
  }
}
```

Kode error utama: `VALIDATION_ERROR`, `UNAUTHORIZED`, `FORBIDDEN`, `NOT_FOUND`, `CONFLICT`, `INSUFFICIENT_STOCK`, `INVALID_ORDER_STATE`, `TABLE_UNAVAILABLE`, `CHANNEL_DISABLED`, `STORE_CLOSED`, `RATE_LIMITED`, `PLAN_LIMIT`, `FEATURE_NOT_IN_PLAN`, `SUBSCRIPTION_SUSPENDED`, `SUBSCRIPTION_TERMINATED`, `INTERNAL_ERROR`.

### Billing manual transfer

Tenant (Pemilik) memakai endpoint `/api/v1/billing/*`, admin internal memakai
`/api/v1/admin/invoices/*` dan `/api/v1/admin/bank-accounts/*`.

- Tagihan punya `baseAmount`, `uniqueCode` (3 digit), dan `totalAmount` = dasar + kode unik.
- Bukti transfer diunggah ke `POST /billing/invoices/:id/proof` sebagai body biner
  (`Content-Type: image/jpeg|image/png|application/pdf`, header `x-file-name`), maks 5 MB.
- Verifikasi `POST /admin/invoices/:id/verify` idempoten: perpanjangan hanya terjadi sekali.
- Penolakan `POST /admin/invoices/:id/reject` mengembalikan status ke `UNPAID` dan mengirim notifikasi.
- Job siklus langganan: pengingat tagihan, overdue → grace 7 hari → suspended → terminated,
  pembuatan tagihan perpanjangan, dan penerapan perubahan paket terjadwal.
  Jalankan manual lewat `POST /admin/jobs/subscription-lifecycle` (ADMIN).

Status tenant: `TRIAL` → `ACTIVE` → `OVERDUE` (grace 7 hari, tetap bisa transaksi) →
`SUSPENDED` (baca saja 30 hari, billing tetap bisa) → `TERMINATED` (retensi 60 hari sejak layanan berakhir).

## Seed data

Seed membuat:

- Tenant **Kopi Sore** + 10 tenant demo
- 3 paket (Starter/Growth/Pro) dan 6 fitur
- Admin internal dari environment bootstrap
- 2 rekening penerima placeholder (ganti sebelum produksi)
- 7 hari jam operasional
- 4 staf demo (PIN dari `SEED_OWNER_PIN`)
- 4 kategori
- 10 bahan + satuan pembelian
- 13 produk + resep + 2 modifier
- 8 meja + token QR (Meja 08 nonaktif)
- 3 channel sync
- Sequence order: POS-1024, QR-2001, WEB-3001
- Saldo awal stok

Seed bersifat idempotent untuk data master, tetapi **tidak mereset** stok berjalan, PIN yang sudah diubah, sequence order, atau transaksi.

## Import / Export CSV Produk & HPP

Fitur ini tersedia di **Pengaturan → Data dan sistem → Import / Export CSV Produk & HPP**.

- **Export CSV** mengunduh semua produk beserta resep, HPP, margin, kapasitas, dan status stok.
- **Unduh template** menghasilkan file contoh yang siap diedit.
- **Import CSV** membuat produk baru atau memperbarui produk yang namanya sudah ada.

### Format CSV

Gunakan file **UTF-8** dengan pemisah koma (`,`). Satu baris mewakili satu produk lengkap dengan resepnya.

Header yang dipakai:

```csv
product_name,description,category,price,image_url,is_tracked,channels,recipe,hpp,margin_percent,capacity,stock_status
```

Kolom wajib saat import:

| Kolom            | Wajib            | Keterangan                                                     |
| ---------------- | ---------------- | -------------------------------------------------------------- |
| `product_name`   | ya               | Nama produk. Jika sudah ada, produk akan diperbarui.           |
| `description`    | tidak            | Deskripsi produk.                                              |
| `category`       | ya               | Nama kategori. Kategori baru dibuat otomatis jika belum ada.   |
| `price`          | ya               | Harga jual, angka lebih dari 0. Contoh: `25000` atau `25.000`. |
| `image_url`      | tidak            | URL gambar produk.                                             |
| `is_tracked`     | tidak            | `true`/`false`, `1`/`0`, `ya`/`tidak`. Default `true`.         |
| `channels`       | tidak            | `POS`, `QR`, `WEB`, dipisahkan `                               | `. Default semua kanal. |
| `recipe`         | ya untuk tracked | Daftar bahan: `Nama Bahan=Qty`, dipisahkan `;`.                |
| `hpp`            | tidak            | Hanya untuk export. Diabaikan saat import.                     |
| `margin_percent` | tidak            | Hanya untuk export. Diabaikan saat import.                     |
| `capacity`       | tidak            | Hanya untuk export. Diabaikan saat import.                     |
| `stock_status`   | tidak            | Hanya untuk export. Diabaikan saat import.                     |

### Aturan penting

1. **Bahan pada resep harus sudah ada** di menu Inventory. Import tidak membuat bahan baru otomatis.
2. Nama bahan dicocokkan tanpa membedakan huruf besar/kecil.
3. Produk dengan `is_tracked=true` **wajib memiliki minimal satu bahan**.
4. Produk dengan `is_tracked=false` boleh memiliki `recipe` kosong.
5. `hpp`, `margin_percent`, `capacity`, dan `stock_status` dihitung ulang oleh server dari resep dan stok saat ini.
6. Satu bahan tidak boleh muncul dua kali dalam satu resep.
7. Jika nama produk sudah ada, data produk dan resepnya akan diganti dengan isi CSV.
8. Field yang mengandung koma, tanda kutip, atau baris baru harus dibungkus tanda kutip ganda. Tanda kutip di dalam field ditulis dua kali (`""`).
9. Import membutuhkan izin `manage_products` (Owner/Manager).

### Contoh CSV

```csv
product_name,description,category,price,image_url,is_tracked,channels,recipe,hpp,margin_percent,capacity,stock_status
Café Latte Baru,Latte dengan oat milk,Coffee,30000,,true,POS|QR|WEB,Biji kopi=18; Susu segar=150; Cup dan tutup=1,,,,
Teh Botol,Teh kemasan siap minum,Drinks,15000,,false,POS,,,,,,
```

Penjelasan contoh:

- `Café Latte Baru` dilacak stoknya, punya tiga bahan resep, dan tampil di POS, QR, serta Web.
- `Teh Botol` tidak dilacak stoknya, resepnya kosong, dan hanya tampil di POS.
- Kolom HPP/margin/kapasitas/status dibiarkan kosong karena akan dihitung server.

### Cara import

1. Buka **Pengaturan → Data dan sistem**.
2. Klik **Unduh template** jika belum punya format.
3. Isi CSV sesuai aturan di atas.
4. Klik **Import CSV**, pilih file.
5. Periksa ringkasan hasil: jumlah berhasil dan daftar baris yang gagal.
6. Buka **Produk & HPP** untuk memeriksa HPP, margin, kapasitas, dan resep hasil import.

Jika ada baris yang gagal, produk lain yang valid tetap diproses. Perbaiki baris yang gagal lalu import ulang file yang sama.

## Testing

```bash
pnpm test
```

Cakupan saat ini:

- Shared: uang, total order, stok, kapasitas, HPP, tanggal, transisi status,
  routing subdomain (`resolveHost`).
- UI: komponen Button.
- API: health, 404 envelope, auth guard, validasi login, cookie host-only,
  isolasi tenant, billing.
- Web: helper format/tone/initials.
- Billing: validasi tipe bukti transfer dan perhitungan kode unik.

### End-to-end Playwright

Test case sumber: `docs/test-cases-pos-saas-100.xlsx` (100 kasus).
Pastikan database sudah dimigrasi + di-seed dan API/proxy/POS/admin berjalan,
lalu:

```bash
npx playwright install chromium   # sekali saja
pnpm test:e2e
```

Hasil terbaru ditulis ke `e2e/results.json`; status setiap TC juga diperbarui
pada sheet **Test Cases** dan ringkasan di **Hasil Eksekusi** dalam file Excel.
Untuk lokal, jalankan API dengan `AUTH_RATE_LIMIT_MAX=1000` agar rate limit
login tidak mengganggu eksekusi berurutan.

## Catatan produksi

- Pembayaran QRIS saat ini **simulasi**, belum terhubung payment gateway.
- API dan web memakai JWT; untuk produksi gunakan HTTPS, secret kuat, rotasi token, dan pembatasan akses jaringan.
- `ENABLE_DEV_ROUTES` tidak berpengaruh saat `NODE_ENV=production`; endpoint `/dev/*` tidak didaftarkan.
- Logo disimpan sebagai data URL di database (`stores.logo_url` bertipe `Text`).
- Metode pembayaran dapat diaktifkan/nonaktifkan di Pengaturan; Tunai selalu aktif.
- Endpoint simulasi QR/race tersedia untuk development.
- Tidak ada endpoint reset data demo di UI untuk menghindari penghapusan data produksi. Gunakan `docker compose down -v` + migrate + seed untuk reset lokal.
- Ekspor JSON tersedia dari Pengaturan → Data.
- Audit log mencatat perubahan sensitif seperti stok, resep, publikasi, refund, pembatalan, pengaturan, staf, dan QR.

## Troubleshooting

### `pnpm: command not found`

```bash
npm install -g pnpm@9.9.0
```

### Prisma: Environment variable not found: DATABASE_URL

Pastikan `.env` ada di root:

```bash
cp .env.example .env
```

Root script `db:migrate`, `db:seed`, dan `db:generate` memakai `dotenv-cli` untuk membaca root `.env`.

### Port 3000/4000/5432 sudah dipakai

Ubah port di `.env`:

```env
WEB_PORT=3100
API_PORT=4100
MARIADB_PORT=3307
DATABASE_URL=mysql://pos:pos@localhost:3307/pos
NEXT_PUBLIC_API_URL=http://localhost:4100/api/v1
CORS_ORIGIN=http://localhost:3100
PUBLIC_APP_URL=http://localhost:3100
```

### Database tidak bisa dihubungi

```bash
docker compose ps
docker compose logs db
```

Pastikan `DATABASE_URL` memakai host `localhost` saat perintah dijalankan dari host. Saat API berjalan di docker-compose, compose otomatis memakai host `db`.

### Reset database lokal

```bash
docker compose down -v
docker compose up -d db
pnpm db:migrate && pnpm db:seed
```

## Definition of Done

Perintah berikut harus berjalan tanpa error:

```bash
cp .env.example .env
docker compose up -d db
pnpm install
pnpm db:migrate && pnpm db:seed
pnpm dev
```

Checklist:

- [x] Web berjalan di `http://localhost:3000`
- [x] API berjalan di `http://localhost:4000`
- [x] Swagger tersedia di `http://localhost:4000/docs`
- [x] Data berasal dari database (MariaDB)
- [x] Login staf dengan PIN `1234`
- [x] POS dapat membuat order dan mengurangi stok
- [x] QR meja dan website pelanggan dapat membuat order
- [x] Pembatalan melepas reservasi stok
- [x] Laporan, inventory, produk, pengaturan, dan audit berfungsi
- [x] Seed idempotent
- [x] Docker full stack tersedia
