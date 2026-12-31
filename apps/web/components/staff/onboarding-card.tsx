'use client';

import { useQuery } from '@tanstack/react-query';
import { Badge, Button, Card } from '@pos/ui';
import Link from 'next/link';

import { apiFetch } from '@/lib/api';
import { apiFetchAll } from '@/lib/api-all';
import { hasFeature, useEntitlements } from '@/lib/entitlements';
import type { CategoryDto, ExpenseListResponse, IngredientDto, ProductDto } from '@/lib/types';

interface Step {
  key: string;
  label: string;
  href: string;
  done: boolean;
}

/** Langkah awal sesuai paket: BASIC (kategori, menu, HPP, biaya), Expert (bahan, menu, resep, stok awal). Hilang bila semua selesai. */
export function OnboardingCard() {
  const entitlements = useEntitlements().data;
  const ready = Boolean(entitlements);
  const inventory = hasFeature(entitlements, 'inv');

  const products = useQuery({
    queryKey: ['products', 'onboarding'],
    queryFn: () => apiFetchAll<ProductDto>('/products?limit=100'),
    enabled: ready,
  });
  const categories = useQuery({
    queryKey: ['categories', 'onboarding'],
    queryFn: () => apiFetch<CategoryDto[]>('/categories?limit=1'),
    enabled: ready && !inventory,
  });
  const expenses = useQuery({
    queryKey: ['expenses', 'onboarding'],
    queryFn: () => apiFetch<ExpenseListResponse>('/expenses?limit=1'),
    enabled: ready && !inventory,
  });
  const ingredients = useQuery({
    queryKey: ['ingredients', 'onboarding'],
    queryFn: () => apiFetchAll<IngredientDto>('/ingredients?limit=100&active=true'),
    enabled: ready && inventory,
  });

  if (!ready || !products.data) return null;
  const menu = products.data;

  const steps: Step[] = inventory
    ? [
        { key: 'bahan', label: 'Tambah bahan', href: '/app/inventory', done: (ingredients.data ?? []).length > 0 },
        { key: 'menu', label: 'Buat menu', href: '/app/products', done: menu.length > 0 },
        { key: 'resep', label: 'Isi resep', href: '/app/products', done: menu.some((product) => product.recipe.length > 0) },
        { key: 'stok', label: 'Catat stok awal', href: '/app/inventory', done: (ingredients.data ?? []).some((item) => item.currentStock > 0) },
      ]
    : [
        { key: 'kategori', label: 'Buat kategori', href: '/app/products', done: (categories.data ?? []).length > 0 },
        { key: 'menu', label: 'Buat menu', href: '/app/products', done: menu.length > 0 },
        { key: 'hpp', label: 'Isi HPP menu', href: '/app/products', done: menu.length > 0 && menu.every((product) => product.costPrice !== null) },
        { key: 'biaya', label: 'Catat biaya operasional', href: '/app/finance/expenses', done: (expenses.data?.items ?? []).length > 0 },
      ];

  if (steps.every((step) => step.done)) return null;

  return (
    <Card className="mb-3 p-4" data-testid="onboarding-card" data-plan={inventory ? 'expert' : 'basic'}>
      <b className="text-[13px] text-ink">Langkah awal usaha</b>
      <ol className="mt-2 space-y-1.5">
        {steps.map((step, index) => (
          <li key={step.key} className="flex items-center justify-between gap-2 text-[11px]" data-testid={`onboarding-${step.key}`}>
            <span>
              {index + 1}. {step.label}
            </span>
            {step.done ? (
              <Badge tone="ok">Selesai</Badge>
            ) : (
              <Link href={step.href}>
                <Button size="sm">Mulai</Button>
              </Link>
            )}
          </li>
        ))}
      </ol>
    </Card>
  );
}
