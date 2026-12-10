import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const strict = process.env.LANDING_STRICT === '1';

if (!strict) {
  console.log('Pemeriksaan konten landing dilewati: LANDING_STRICT tidak aktif.');
  process.exit(0);
}

const forbidden = [
  'info@lokadigital.com',
  '085703826667',
  'ISI SENDIRI',
  'EMAIL_ANDA',
  'NOMOR_TELEPON',
  'NAMA_BADAN_USAHA',
  'ALAMAT_USAHA',
  'KOTA_DOMISILI',
  'JAM_OPERASIONAL',
];
const files =
  process.argv.length > 2
    ? process.argv.slice(2)
    : // Beranda dirender per request (flag SELF_SIGNUP_ENABLED), jadi periksa bundel server halaman.
      ['.next/server/app/page.js', '.next/server/app/legal/privacy/page.js'];

let failed = false;
for (const file of files) {
  const path = resolve(file);
  if (!existsSync(path)) {
    console.error(`Pemeriksaan konten gagal: file rendered tidak ditemukan (${file}).`);
    failed = true;
    continue;
  }
  const content = readFileSync(path, 'utf8');
  for (const text of forbidden) {
    if (content.includes(text)) {
      console.error(`Konten terlarang "${text}" masih ada di ${file}.`);
      failed = true;
    }
  }
}

if (failed) process.exit(1);
console.log('Pemeriksaan konten landing lulus: tidak ada email/telepon lama atau ISI SENDIRI.');
