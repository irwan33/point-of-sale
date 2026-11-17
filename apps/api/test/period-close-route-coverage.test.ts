import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import { FINANCE_DATE_PATHS, ORDER_MUTATION_PATHS, STOCK_MUTATION_PATH } from '../src/routes';

const root = fileURLToPath(new URL('../src/modules/', import.meta.url));

function routeFiles(dir: string): string[] {
  const files: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) {
      files.push(...routeFiles(full));
    } else if (entry === 'routes.ts') {
      files.push(full);
    }
  }
  return files;
}

interface MutationRoute {
  file: string;
  method: string;
  url: string;
}

function mutationRoutes(): MutationRoute[] {
  const routes: MutationRoute[] = [];
  for (const file of routeFiles(root)) {
    const content = readFileSync(file, 'utf8');
    const pattern = /app\.(post|put|patch|delete)\(\s*['"]([^'"]+)['"]/g;
    let match: RegExpExecArray | null;
    while ((match = pattern.exec(content)) !== null) {
      routes.push({
        file: relative(root, file),
        method: match[1]!.toUpperCase(),
        url: match[2]!,
      });
    }
  }
  return routes;
}

describe('guard periode tertutup untuk route mutasi', () => {
  it('mendaftar semua route mutasi finansial dan memastikan prefix guard-nya', () => {
    const routes = mutationRoutes();
    expect(routes.length).toBeGreaterThan(40);

    const financeRoutes = routes.filter((route) =>
      FINANCE_DATE_PATHS.some(
        (prefix) => route.url === prefix || route.url.startsWith(`${prefix}/`),
      ),
    );

    expect(financeRoutes.length).toBeGreaterThan(12);
    for (const route of financeRoutes) {
      const prefix = FINANCE_DATE_PATHS.find(
        (candidate) =>
          route.url === candidate || route.url.startsWith(`${candidate}/`),
      );
      expect(prefix, `${route.method} ${route.url} (${route.file})`).toBeTruthy();
    }
  });

  it('route pesanan dan mutasi stok memakai guard tanggal yang sama', () => {
    const routes = mutationRoutes();
    const orderRoutes = routes.filter((route) =>
      ORDER_MUTATION_PATHS.some((prefix) => route.url.startsWith(prefix)),
    );
    expect(orderRoutes.length).toBeGreaterThan(5);

    const stockRoutes = routes.filter(
      (route) =>
        route.url.startsWith('/ingredients') &&
        /\/(restock|adjustment|waste)$/.test(route.url),
    );
    expect(stockRoutes.length).toBe(3);
    for (const route of stockRoutes) {
      expect(STOCK_MUTATION_PATH.test(`/ingredients/00000000-0000-0000-0000-000000000000/${route.url.split('/').pop()}`)).toBe(true);
    }
  });

  it('route mutasi finansial yang ada saat ini semuanya tercakup', () => {
    const routes = mutationRoutes()
      .filter((route) =>
        FINANCE_DATE_PATHS.some(
          (prefix) => route.url === prefix || route.url.startsWith(`${prefix}/`),
        ),
      )
      .map((route) => `${route.method} ${route.url}`)
      .sort();

    expect(routes).toEqual(
      expect.arrayContaining([
        'POST /expenses',
        'PATCH /expenses/:id',
        'POST /expenses/:id/void',
        'POST /purchases',
        'POST /purchases/:id/payments',
        'POST /purchases/:id/refunds',
        'POST /purchases/:id/void',
        'POST /equity',
        'POST /equity/:id/void',
        'POST /fixed-assets',
        'POST /fixed-assets/:id/void',
        'POST /loans',
        'POST /loans/:id/payments',
        'PUT /loans/:id/installments',
        'POST /loans/:id/void',
        'POST /cash-counts',
        'POST /cash-counts/:id/void',
        'POST /cash-counts/:id/adjustment',
      ]),
    );
  });
});
