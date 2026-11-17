import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

const root = fileURLToPath(new URL('../../../', import.meta.url));
const allowed = new Set(['packages/db/src/ingredient-cost.ts']);

function sourceFiles(dir: string): string[] {
  const files: string[] = [];
  for (const entry of readdirSync(dir)) {
    if (['node_modules', 'dist', '.next', '.turbo', 'backups'].includes(entry)) continue;
    const full = join(dir, entry);
    const stat = statSync(full);
    if (stat.isDirectory()) {
      files.push(...sourceFiles(full));
    } else if (entry.endsWith('.ts') && !entry.endsWith('.d.ts')) {
      files.push(full);
    }
  }
  return files;
}

describe('penulisan biaya bahan', () => {
  it('hanya boleh lewat createIngredientWithCost/writeIngredientCost', () => {
    const violations: string[] = [];

    for (const file of sourceFiles(root)) {
      const rel = relative(root, file);
      if (allowed.has(rel) || rel.includes('/prisma/migrations/')) continue;

      const content = readFileSync(file, 'utf8');
      if (/(?:SET|set)\s+["']?cost_per_base_unit["']?\s*=/.test(content)) {
        violations.push(`${rel}: raw SQL menulis cost_per_base_unit`);
      }

      const callPattern = /ingredient\.(create|update|upsert)\s*\(/g;
      let match: RegExpExecArray | null;
      while ((match = callPattern.exec(content)) !== null) {
        const slice = content.slice(match.index, match.index + 1_500);
        if (/costPerBaseUnit\s*:/.test(slice)) {
          violations.push(`${rel}: ${match[0]} menulis costPerBaseUnit langsung`);
          break;
        }
      }
    }

    expect(violations).toEqual([]);
  });
});
