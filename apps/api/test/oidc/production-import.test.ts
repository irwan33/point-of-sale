import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

const repoRoot = fileURLToPath(new URL('../../../../', import.meta.url));

function sourceFiles(dir: string): string[] {
  const files: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name === '.next' || entry.name === 'dist') continue;
    const path = join(dir, entry.name);
    if (entry.isDirectory()) files.push(...sourceFiles(path));
    else if (/\.(ts|tsx|js|mjs)$/.test(entry.name)) files.push(path);
  }
  return files;
}

describe('batas keamanan penyedia OIDC palsu', () => {
  it('tidak diimpor atau diaktifkan dari source aplikasi', () => {
    const roots = [
      'apps/api/src',
      'apps/web/app',
      'apps/web/lib',
      'apps/admin-web/app',
      'apps/landing/app',
      'apps/landing/components',
      'apps/landing/content',
    ];
    const offenders: string[] = [];
    for (const root of roots) {
      for (const file of sourceFiles(join(repoRoot, root))) {
        const content = readFileSync(file, 'utf8');
        if (/fake-provider|test\/oidc|createFakeOidcProvider/.test(content)) offenders.push(file);
      }
    }
    expect(offenders).toEqual([]);
  });

  it('tidak membaca variabel lingkungan untuk aktivasi', () => {
    const source = readFileSync(join(repoRoot, 'apps/api/test/oidc/fake-provider.ts'), 'utf8');
    expect(source).not.toContain('process.env');
  });
});
