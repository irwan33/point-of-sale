#!/usr/bin/env bash
# Build paket deploy untuk hosting cPanel (gateway: scripts/prod-gateway.mjs).
# Pakai: scripts/build-deploy.sh <file env produksi>  -> deploy/pos-deploy.tgz
# Build dilakukan di mesin lokal; server hanya memasang dependensi API/DB (lihat docs/deploy-cpanel.md).
set -euo pipefail

ENV_FILE="${1:?Pakai: scripts/build-deploy.sh <file env produksi, mis. .env.production>}"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"
[ -f "$ENV_FILE" ] || { echo "File env $ENV_FILE tidak ada." >&2; exit 1; }

# NEXT_PUBLIC_* dibakukan saat build, jadi build memakai env produksi.
pnpm exec dotenv -e "$ENV_FILE" -- pnpm build --force

for app in web admin-web landing; do
  out="apps/$app/.next/standalone/apps/$app"
  [ -f "$out/server.js" ] || { echo "Build standalone $app tidak ditemukan." >&2; exit 1; }
  rm -rf "$out/.next/static" "$out/public"
  cp -R "apps/$app/.next/static" "$out/.next/static"
  [ -d "apps/$app/public" ] && cp -R "apps/$app/public" "$out/public"
  # Rahasia tidak boleh ikut paket: env dibaca dari .env server saat runtime.
  find "apps/$app/.next/standalone" -name '.env*' -not -path '*/node_modules/*' -delete
done

# Landing jadi HTML statis (dilayani gateway): jalankan build standalone sebentar dan simpan halamannya.
# Env runtime landing (SELF_SIGNUP_ENABLED, AUTH_CENTRAL_URL) ikut dibakukan; ubah env -> build ulang.
site=apps/landing/static-site
rm -rf "$site" && mkdir -p "$site/legal"
cp -R apps/landing/public/. "$site/"
mkdir -p "$site/_next" && cp -R apps/landing/.next/static "$site/_next/static"
cp apps/landing/app/icon.svg "$site/icon.svg"
host="$(grep -E '^BASE_DOMAIN=' "$ENV_FILE" | cut -d= -f2-)"
pnpm exec dotenv -e "$ENV_FILE" -- env PORT=47199 HOSTNAME=127.0.0.1 \
  node apps/landing/.next/standalone/apps/landing/server.js > /dev/null 2>&1 &
landing_pid=$!
trap 'kill $landing_pid 2>/dev/null || true' EXIT
for _ in $(seq 1 60); do curl -s -o /dev/null http://127.0.0.1:47199/ && break; sleep 0.5; done
for page in "/:index.html" "/legal/privacy:legal/privacy.html" "/legal/terms:legal/terms.html"; do
  curl -fsS -H "Host: $host" "http://127.0.0.1:47199${page%%:*}" -o "$site/${page#*:}"
done
kill $landing_pid && wait $landing_pid 2>/dev/null || true
if grep -q 'localhost' "$site/index.html"; then
  echo "Landing statis masih berisi localhost; periksa AUTH_CENTRAL_URL di $ENV_FILE." >&2
  exit 1
fi

mkdir -p deploy
# Tanpa atribut file macOS: tar GNU di server menolak header LIBARCHIVE.xattr.
COPYFILE_DISABLE=1 tar --no-xattrs -czf deploy/pos-deploy.tgz \
  package.json pnpm-lock.yaml pnpm-workspace.yaml .npmrc turbo.json \
  apps/*/package.json packages/*/package.json \
  packages/shared/dist packages/db/dist packages/db/src packages/db/prisma packages/db/tsconfig.json \
  apps/api/dist \
  apps/web/.next/standalone apps/admin-web/.next/standalone apps/landing/static-site \
  scripts/prod-gateway.mjs scripts/proxy-core.mjs scripts/passenger-start.cjs scripts/tenant-proxy.mjs
echo "Paket siap: deploy/pos-deploy.tgz ($(du -h deploy/pos-deploy.tgz | cut -f1))"
