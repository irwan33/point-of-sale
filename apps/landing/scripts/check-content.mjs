import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const forbidden = [
  'info@lokadigital.com',
  '085703826667',
  'ISI SENDIRI',
  'EMAIL_ANDA',
  'NOMOR_TELEPON',
];

function collectRendered(dir) {
  const files = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) files.push(...collectRendered(path));
    else if (/\.(html|rsc)$/.test(entry.name)) files.push(path);
  }
  return files.sort();
}

const files =
  process.argv.length > 2
    ? process.argv.slice(2)
    : collectRendered('.next/server/app');

let failed = false;
if (files.length === 0) {
  console.error('Pemeriksaan konten gagal: tidak ada file rendered.');
  failed = true;
}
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
