import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

const root = fileURLToPath(new URL('../../../', import.meta.url));

describe('PIN OWNER produksi', () => {
  it('tidak punya PIN default di env contoh', () => {
    const env = readFileSync(`${root}.env.example`, 'utf8');
    expect(env).toMatch(/SEED_OWNER_PIN=\s*$/m);
    expect(env).not.toMatch(/SEED_OWNER_PIN=2468/);
  });

  it('seed menolak PIN lemah di produksi', () => {
    for (const file of ['packages/db/prisma/seed.ts', 'packages/db/prisma/seed-minimal.ts']) {
      const source = readFileSync(`${root}${file}`, 'utf8');
      expect(source).toContain("process.env.NODE_ENV === 'production'");
      expect(source).toContain("'2468'");
      expect(source).toContain('PIN default/lemah ditolak di produksi');
    }
  });
});
