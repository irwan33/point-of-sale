import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const files = process.argv.length > 2 ? process.argv.slice(2) : ['app/globals.css', 'app/landing.module.css', 'app/footer.module.css', 'app/legal/legal.module.css'];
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

// Tema terang: aksen kuning-hijau (--acid, --lime) hanya untuk isian, tidak boleh jadi teks di latar terang.
const acid = colorValue(tokens.get('acid') ?? '');
const lime = colorValue(tokens.get('lime') ?? '');
const paper = colorValue(tokens.get('paper') ?? '');
const soft = colorValue(tokens.get('paper-soft') ?? '');
const forbidden = new Set([acid, lime].flatMap((accent) => [`${accent}|${paper}`, `${accent}|${soft}`, `${accent}|#ffffff`]));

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

// Pasangan teks/latar yang benar-benar dipakai; ambang WCAG AA 4,5:1.
const requiredPairs = [
  ['text', 'paper'],
  ['text', 'paper-soft'],
  ['muted', 'paper'],
  ['muted', 'paper-soft'],
  ['accent-ink', 'paper'],
  ['accent-ink', 'paper-soft'],
  ['placeholder', 'paper'],
  ['night-text', 'night'],
  ['night-text', 'night-card'],
  ['night-muted', 'night-card'],
  ['acid', 'night'],
  ['acid', 'night-card'],
  ['ink', 'acid'],
  ['ink', 'lime'],
  ['paper', 'ink'],
];
for (const [fgName, bgName] of requiredPairs) {
  const fg = colorValue(tokens.get(fgName) ?? '');
  const bg = colorValue(tokens.get(bgName) ?? '');
  if (!fg || !bg) {
    violations.push(`token ${fgName}/${bgName} tidak ditemukan`);
    continue;
  }
  const ratio = (() => {
    const lum = (hex) => {
      const value = hex.replace('#', '');
      const channels = [0, 2, 4].map((index) => {
        const channel = Number.parseInt(value.slice(index, index + 2), 16) / 255;
        return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
    };
    const [light, dark] = [lum(fg), lum(bg)].sort((a, b) => b - a);
    return (light + 0.05) / (dark + 0.05);
  })();
  if (ratio < 4.5) violations.push(`pasangan ${fgName} di ${bgName} hanya ${ratio.toFixed(2)}:1`);
}

if (violations.length > 0) {
  console.error('Kontras terlarang ditemukan:');
  violations.forEach((violation) => console.error(`- ${violation}`));
  process.exit(1);
}

console.log('Kontras CSS lulus: semua pasangan teks/latar >= 4.5:1, tanpa aksen kuning-hijau sebagai teks di latar terang.');
