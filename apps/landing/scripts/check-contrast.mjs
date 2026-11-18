import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const files = process.argv.length > 2 ? process.argv.slice(2) : ['app/globals.css', 'app/hero.module.css'];
const source = files.map((file) => readFileSync(resolve(file), 'utf8')).join('\n');

const tokens = new Map();
for (const match of source.matchAll(/--([a-z0-9-]+)\s*:\s*([^;]+);/gi)) {
  tokens.set(match[1], match[2].trim());
}

function resolveValue(value, depth = 0) {
  if (depth > 10) return value;
  const varMatch = value.match(/var\(--([a-z0-9-]+)\)/i);
  if (!varMatch) return value;
  const next = tokens.get(varMatch[1]);
  if (!next) return value;
  return resolveValue(value.replace(varMatch[0], next), depth + 1);
}

function colorValue(value) {
  const resolved = resolveValue(value).toLowerCase();
  const hex = resolved.match(/#[0-9a-f]{3,8}/i);
  return hex?.[0] ?? null;
}

const acid = '#d2e823';
const paper = '#f3efe3';
const white = '#ffffff';
const forbidden = new Set([
  `${acid}|${paper}`,
  `${acid}|${white}`,
  `${white}|${acid}`,
  `${paper}|${acid}`,
]);

const violations = [];
for (const match of source.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
  const selector = match[1].trim().replace(/\s+/g, ' ');
  if (selector.startsWith('@')) continue;
  const body = match[2];
  const color = colorValue(body.match(/(?:^|;)\s*color\s*:\s*([^;]+)/i)?.[1] ?? '');
  const background = colorValue(
    body.match(/(?:^|;)\s*background(?:-color)?\s*:\s*([^;]+)/i)?.[1] ?? '',
  );
  if (color && background && forbidden.has(`${color}|${background}`)) {
    violations.push(`${selector} memakai teks ${color} di atas ${background}`);
  }
}

if (violations.length > 0) {
  console.error('Kontras terlarang ditemukan:');
  violations.forEach((violation) => console.error(`- ${violation}`));
  process.exit(1);
}

console.log('Kontras CSS lulus: tidak ada acid sebagai teks di krem/putih atau putih/krem di atas acid.');
