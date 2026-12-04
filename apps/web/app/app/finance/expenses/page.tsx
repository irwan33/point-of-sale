'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  EXPENSE_CATEGORIES,
  EXPENSE_CATEGORY_LABELS,
  EXPENSE_PAYMENT_METHODS,
  EXPENSE_PAYMENT_METHOD_LABELS,
  type ExpenseCategory,
  type ExpensePaymentMethod,
} from '@pos/shared';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  ErrorState,
  Field,
  Input,
  LoadingState,
  Modal,
  PageHeader,
  Select,
  Table,
  Td,
  Th,
  Tr,
  useToast,
  cn,
} from '@pos/ui';
import Link from 'next/link';
import { useMemo, useState } from 'react';

import { useAuth } from '@/components/providers/auth-provider';
import { apiFetch, buildQuery, getApiErrorMessage } from '@/lib/api';
import { hasFeature, useEntitlements } from '@/lib/entitlements';
import { confirmNegativeCash } from '@/lib/negative-cash';
import type { ExpenseDto, ExpenseListResponse } from '@/lib/types';

function pad(value: number): string {
  return String(value).padStart(2, '0');
}

function dateString(date: Date): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function todayString(): string {
  return dateString(new Date());
}

function monthStartString(): string {
  const now = new Date();
  return dateString(new Date(now.getFullYear(), now.getMonth(), 1));
}

function formatDate(value: string): string {
  const date = new Date(`${value}T00:00:00`);
  if (Number.isNaN(date.getTime())) {
    return value;
  }
  return new Intl.DateTimeFormat('id-ID', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(date);
}

function money(value: number): string {
  return `Rp ${Math.abs(Math.round(value)).toLocaleString('id-ID')}`;
}

function isOlderThanSevenDays(value: string, today: string): boolean {
  const date = new Date(`${value}T00:00:00.000Z`);
  const limit = new Date(`${today}T00:00:00.000Z`);
  limit.setUTCDate(limit.getUTCDate() - 7);
  return date < limit;
}

interface CreateDraft {
  date: string;
  category: ExpenseCategory;
  amount: string;
  paymentMethod: ExpensePaymentMethod;
  description: string;
}

const emptyDraft = (): CreateDraft => ({
  date: todayString(),
  category: 'GAJI',
  amount: '',
  paymentMethod: 'TRANSFER',
  description: '',
});

export default function ExpensesPage() {
  const { staff } = useAuth();
  const entitlements = useEntitlements().data;
  // BELANJA_BAHAN hanya untuk paket tanpa modul Pembelian (BASIC); paket lain mencatat bahan lewat Pembelian.
  const categories = EXPENSE_CATEGORIES.filter(
    (item) => item !== 'BELANJA_BAHAN' || (entitlements !== undefined && !hasFeature(entitlements, 'buy')),
  );
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const canView = Boolean(
    staff &&
      ['OWNER', 'MANAGER'].includes(staff.role) &&
      staff.permissions.includes('manage_expenses'),
  );
  const isOwner = staff?.role === 'OWNER';

  const today = todayString();
  const [from, setFrom] = useState(monthStartString());
  const [to, setTo] = useState(today);
  const [category, setCategory] = useState<'' | ExpenseCategory>('');
  const [createOpen, setCreateOpen] = useState(false);
  const [draft, setDraft] = useState<CreateDraft>(emptyDraft);
  const [voidTarget, setVoidTarget] = useState<ExpenseDto | null>(null);
  const [voidReason, setVoidReason] = useState('');

  const queryString = useMemo(
    () => buildQuery({ from, to, category, limit: 100 }),
    [from, to, category],
  );

  const expensesQuery = useQuery({
    queryKey: ['expenses', queryString],
    queryFn: () => apiFetch<ExpenseListResponse>(`/expenses${queryString}`),
    enabled: canView,
  });

  const createMutation = useMutation({
    mutationFn: async () => {
      const amount = Number(draft.amount);
      if (!Number.isInteger(amount) || amount <= 0) {
        throw new Error('Nominal harus bilangan bulat lebih dari 0.');
      }
      if (
        draft.paymentMethod === 'CASH' &&
        !(await confirmNegativeCash(amount, 'beban tunai', hasFeature(entitlements, 'bal')))
      ) {
        throw new Error('Dibatalkan.');
      }
      return apiFetch<ExpenseDto>('/expenses', {
        method: 'POST',
        body: {
          date: draft.date,
          category: draft.category,
          amount,
          paymentMethod: draft.paymentMethod,
          description: draft.description,
        },
      });
    },
    onSuccess: () => {
      toast('Beban dicatat.', 'success');
      setCreateOpen(false);
      setDraft(emptyDraft());
      void queryClient.invalidateQueries({ queryKey: ['expenses'] });
      void queryClient.invalidateQueries({ queryKey: ['reports', 'financial'] });
    },
    onError: (error) => toast(getApiErrorMessage(error), 'error'),
  });

  const voidMutation = useMutation({
    mutationFn: async () => {
      if (!voidTarget) {
        throw new Error('Beban tidak ditemukan.');
      }
      return apiFetch<ExpenseDto>(`/expenses/${voidTarget.id}/void`, {
        method: 'POST',
        body: { reason: voidReason },
      });
    },
    onSuccess: () => {
      toast('Beban di-void.', 'success');
      setVoidTarget(null);
      setVoidReason('');
      void queryClient.invalidateQueries({ queryKey: ['expenses'] });
      void queryClient.invalidateQueries({ queryKey: ['reports', 'financial'] });
    },
    onError: (error) => toast(getApiErrorMessage(error), 'error'),
  });

  if (!canView) {
    return (
      <ErrorState
        title="Akses ditolak"
        description="Modul Beban Operasional hanya dapat diakses oleh Pemilik dan Manajer."
      />
    );
  }

  const data = expensesQuery.data;
  const totals = new Map((data?.totals ?? []).map((row) => [row.category, row]));
  const activeTotal = (data?.totals ?? []).reduce((sum, row) => sum + row.amount, 0);

  return (
    <div className="mx-auto w-full max-w-6xl">
      <PageHeader
        title="Beban Operasional"
        description="Catat beban kas dan non-kas. Beban void tidak dihitung di laporan."
        actions={
          <>
            <Link href="/app/finance">
              <Button size="sm" variant="ghost">
                Kembali ke Laporan
              </Button>
            </Link>
            <Button size="sm" variant="dark" onClick={() => setCreateOpen(true)}>
              + Tambah Beban
            </Button>
          </>
        }
      />

      <Card className="mb-3 p-3">
        <div className="flex flex-wrap items-end gap-2">
          <Field label="Dari">
            <Input type="date" value={from} onChange={(event) => setFrom(event.target.value)} />
          </Field>
          <Field label="Sampai">
            <Input type="date" value={to} onChange={(event) => setTo(event.target.value)} />
          </Field>
          <Field label="Kategori" className="min-w-[170px]">
            <Select
              value={category}
              onChange={(event) => setCategory(event.target.value as '' | ExpenseCategory)}
            >
              <option value="">Semua kategori</option>
              {categories.map((item) => (
                <option key={item} value={item}>
                  {EXPENSE_CATEGORY_LABELS[item]}
                </option>
              ))}
            </Select>
          </Field>
          <Button
            size="sm"
            variant="ghost"
            className="ml-auto"
            onClick={() => void expensesQuery.refetch()}
          >
            Muat ulang
          </Button>
        </div>
      </Card>

      {(data?.items ?? []).some(
        (entry) => entry.category === 'PENYUSUTAN' && !entry.voidedAt,
      ) && (
        <div className="mb-3 rounded-lg border border-[#ecd9b6] bg-[#fdf8ed] px-3 py-2 text-[10px] text-low">
          Ada beban penyusutan manual lama. Penyusutan baru dihitung dari modul Aset Tetap; void
          data lama jika sudah dimigrasikan.
        </div>
      )}

      <div className="mb-3 grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
        {categories.map((item) => {
          const total = totals.get(item);
          return (
            <Card key={item} className="p-3">
              <span className="text-[9px] text-muted">{EXPENSE_CATEGORY_LABELS[item]}</span>
              <b className="block text-[12px] text-ink">{money(total?.amount ?? 0)}</b>
              <span className="text-[9px] text-muted">{total?.count ?? 0} transaksi</span>
            </Card>
          );
        })}
        <Card className="p-3">
          <span className="text-[9px] text-muted">Total aktif</span>
          <b className="block text-[12px] text-ink">{money(activeTotal)}</b>
          <span className="text-[9px] text-muted">tanpa beban void</span>
        </Card>
      </div>

      {expensesQuery.isLoading ? (
        <Card className="p-4">
          <LoadingState label="Memuat beban..." />
        </Card>
      ) : expensesQuery.isError ? (
        <Card className="p-4">
          <ErrorState
            description={getApiErrorMessage(expensesQuery.error)}
            action={
              <Button size="sm" onClick={() => void expensesQuery.refetch()}>
                Coba lagi
              </Button>
            }
          />
        </Card>
      ) : (data?.items ?? []).length === 0 ? (
        <EmptyState
          title="Belum ada beban"
          description="Tambahkan beban operasional untuk periode ini."
        />
      ) : (
        <Card className="overflow-hidden">
          <Table>
            <thead>
              <tr>
                <Th>Tanggal</Th>
                <Th>Kategori</Th>
                <Th>Keterangan</Th>
                <Th>Metode</Th>
                <Th align="right">Nominal</Th>
                <Th>Status</Th>
                <Th />
              </tr>
            </thead>
            <tbody>
              {(data?.items ?? []).map((expense) => {
                const voided = Boolean(expense.voidedAt);
                const old = isOlderThanSevenDays(expense.date, today);
                const canVoid = !voided && (isOwner || !old);
                return (
                  <Tr key={expense.id} className={cn(voided && 'text-muted')}>
                    <Td>{formatDate(expense.date)}</Td>
                    <Td>{expense.categoryLabel}</Td>
                    <Td>
                      <span className="block max-w-[260px] truncate">
                        {expense.description || '-'}
                      </span>
                      {expense.createdByName && (
                        <span className="text-[9px] text-muted">oleh {expense.createdByName}</span>
                      )}
                    </Td>
                    <Td>{expense.paymentMethodLabel}</Td>
                    <Td align="right">
                      <span className={cn(voided && 'line-through')}>{money(expense.amount)}</span>
                    </Td>
                    <Td>
                      {voided ? (
                        <Badge tone="out">Void</Badge>
                      ) : (
                        <Badge tone="ok">Aktif</Badge>
                      )}
                      {expense.voidReason && (
                        <span className="mt-1 block max-w-[180px] text-[9px] text-muted">
                          {expense.voidReason}
                        </span>
                      )}
                    </Td>
                    <Td align="right">
                      {!voided && canVoid && (
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => {
                            setVoidTarget(expense);
                            setVoidReason('');
                          }}
                        >
                          Void
                        </Button>
                      )}
                      {!voided && !canVoid && (
                        <span className="text-[9px] text-muted">OWNER</span>
                      )}
                    </Td>
                  </Tr>
                );
              })}
            </tbody>
          </Table>
        </Card>
      )}

      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Tambah beban"
        size="sm"
        footer={
          <>
            <Button variant="ghost" onClick={() => setCreateOpen(false)} className="flex-1">
              Batal
            </Button>
            <Button
              variant="dark"
              onClick={() => createMutation.mutate()}
              disabled={createMutation.isPending}
              className="flex-1"
            >
              {createMutation.isPending ? 'Menyimpan...' : 'Simpan'}
            </Button>
          </>
        }
      >
        <div className="space-y-2">
          <Field label="Tanggal dibayar">
            <Input
              type="date"
              value={draft.date}
              max={today}
              onChange={(event) => setDraft((current) => ({ ...current, date: event.target.value }))}
            />
          </Field>
          <Field label="Kategori">
            <Select
              value={draft.category}
              onChange={(event) =>
                setDraft((current) => ({
                  ...current,
                  category: event.target.value as ExpenseCategory,
                }))
              }
            >
              {categories.filter((item) => item !== 'PENYUSUTAN').map((item) => (
                <option key={item} value={item}>
                  {EXPENSE_CATEGORY_LABELS[item]}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Nominal (Rupiah)">
            <Input
              type="number"
              min={1}
              step={1}
              value={draft.amount}
              onChange={(event) =>
                setDraft((current) => ({ ...current, amount: event.target.value }))
              }
            />
          </Field>
          <Field label="Metode bayar">
            <Select
              value={draft.paymentMethod}
              onChange={(event) =>
                setDraft((current) => ({
                  ...current,
                  paymentMethod: event.target.value as ExpensePaymentMethod,
                }))
              }
            >
              {EXPENSE_PAYMENT_METHODS.map((item) => (
                <option key={item} value={item}>
                  {EXPENSE_PAYMENT_METHOD_LABELS[item]}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Keterangan (opsional)">
            <Input
              value={draft.description}
              onChange={(event) =>
                setDraft((current) => ({ ...current, description: event.target.value }))
              }
              placeholder="Contoh: gaji staf November"
            />
          </Field>
        </div>
      </Modal>

      <Modal
        open={Boolean(voidTarget)}
        onClose={() => setVoidTarget(null)}
        title="Void beban"
        description={
          voidTarget
            ? `${voidTarget.categoryLabel} · ${money(voidTarget.amount)} · ${formatDate(voidTarget.date)}`
            : undefined
        }
        size="sm"
        footer={
          <>
            <Button variant="ghost" onClick={() => setVoidTarget(null)} className="flex-1">
              Batal
            </Button>
            <Button
              variant="dark"
              onClick={() => voidMutation.mutate()}
              disabled={voidReason.trim().length < 3 || voidMutation.isPending}
              className="flex-1"
            >
              {voidMutation.isPending ? 'Memproses...' : 'Void'}
            </Button>
          </>
        }
      >
        <Field label="Alasan void">
          <Input
            value={voidReason}
            onChange={(event) => setVoidReason(event.target.value)}
            placeholder="Contoh: salah input nominal"
          />
        </Field>
      </Modal>
    </div>
  );
}
