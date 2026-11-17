'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  PURCHASE_PAYMENT_METHODS,
  PURCHASE_PAYMENT_METHOD_LABELS,
  PURCHASE_STATUS_LABELS,
  PURCHASE_STATUSES,
  type PurchasePaymentMethod,
  type PurchaseStatus,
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
} from '@pos/ui';
import Link from 'next/link';
import { useMemo, useState } from 'react';

import { useAuth } from '@/components/providers/auth-provider';
import { apiFetch, buildQuery, getApiErrorMessage } from '@/lib/api';
import { confirmNegativeCash } from '@/lib/negative-cash';
import type {
  IngredientDto,
  PurchaseDto,
  PurchaseListResponse,
  SupplierDto,
} from '@/lib/types';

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

function statusTone(status: string) {
  if (status === 'PAID') return 'ok' as const;
  if (status === 'PARTIAL') return 'low' as const;
  if (status === 'VOID') return 'out' as const;
  return 'muted' as const;
}

interface ItemDraft {
  key: string;
  ingredientId: string;
  unit: string;
  quantity: string;
  unitCost: string;
}

function newItem(): ItemDraft {
  return {
    key: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    ingredientId: '',
    unit: '',
    quantity: '1',
    unitCost: '',
  };
}

interface PaymentDraft {
  purchase: PurchaseDto | null;
  date: string;
  amount: string;
  method: PurchasePaymentMethod;
}

interface SupplierDraft {
  name: string;
  contact: string;
}

export default function PurchasesPage() {
  const { staff } = useAuth();
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const canView = Boolean(
    staff &&
      ['OWNER', 'MANAGER'].includes(staff.role) &&
      staff.permissions.includes('manage_purchases'),
  );

  const today = todayString();
  const [from, setFrom] = useState(monthStartString());
  const [to, setTo] = useState(today);
  const [supplierFilter, setSupplierFilter] = useState('');
  const [status, setStatus] = useState<'' | PurchaseStatus>('');
  const [createOpen, setCreateOpen] = useState(false);
  const [supplierId, setSupplierId] = useState('');
  const [date, setDate] = useState(today);
  const [reference, setReference] = useState('');
  const [items, setItems] = useState<ItemDraft[]>([newItem()]);
  const [payment, setPayment] = useState<PaymentDraft>({
    purchase: null,
    date: today,
    amount: '',
    method: 'TRANSFER',
  });
  const [refund, setRefund] = useState<PaymentDraft>({
    purchase: null,
    date: today,
    amount: '',
    method: 'TRANSFER',
  });
  const [voidTarget, setVoidTarget] = useState<PurchaseDto | null>(null);
  const [voidReason, setVoidReason] = useState('');
  const [supplierOpen, setSupplierOpen] = useState(false);
  const [supplierDraft, setSupplierDraft] = useState<SupplierDraft>({ name: '', contact: '' });

  const queryString = useMemo(
    () => buildQuery({ from, to, supplierId: supplierFilter, status, limit: 100 }),
    [from, to, supplierFilter, status],
  );

  const purchasesQuery = useQuery({
    queryKey: ['purchases', queryString],
    queryFn: () => apiFetch<PurchaseListResponse>(`/purchases${queryString}`),
    enabled: canView,
  });

  const suppliersQuery = useQuery({
    queryKey: ['suppliers'],
    queryFn: () => apiFetch<SupplierDto[]>('/suppliers'),
    enabled: canView,
  });

  const ingredientsQuery = useQuery({
    queryKey: ['ingredients', 'purchases'],
    queryFn: () => apiFetch<IngredientDto[]>('/ingredients?limit=200&active=true'),
    enabled: createOpen,
  });

  const suppliers = suppliersQuery.data ?? [];
  const ingredients = ingredientsQuery.data ?? [];
  const purchases = purchasesQuery.data?.items ?? [];

  function invalidateAll() {
    void queryClient.invalidateQueries({ queryKey: ['purchases'] });
    void queryClient.invalidateQueries({ queryKey: ['reports', 'financial'] });
    void queryClient.invalidateQueries({ queryKey: ['ingredients'] });
    void queryClient.invalidateQueries({ queryKey: ['products'] });
  }

  const createMutation = useMutation({
    mutationFn: async () => {
      const payloadItems = items.map((item) => ({
        ingredientId: item.ingredientId,
        quantity: Number(item.quantity),
        unit: item.unit,
        unitCost: Number(item.unitCost),
      }));

      if (!supplierId) {
        throw new Error('Pilih supplier.');
      }
      if (payloadItems.some((item) => !item.ingredientId || !item.unit)) {
        throw new Error('Lengkapi bahan dan satuan pada setiap item.');
      }
      if (payloadItems.some((item) => !(item.quantity > 0) || !(item.unitCost > 0))) {
        throw new Error('Jumlah dan harga satuan harus lebih dari 0.');
      }

      const deviations = payloadItems
        .map((item) => {
          const ingredient = ingredients.find((row) => row.id === item.ingredientId);
          if (!ingredient) return null;
          const factor =
            item.unit === ingredient.baseUnit
              ? 1
              : (ingredient.units.find((unit) => unit.name === item.unit)?.conversionFactor ?? 1);
          const averagePerInputUnit = ingredient.costPerBaseUnit * factor;
          if (averagePerInputUnit <= 0) return null;
          const ratio = item.unitCost / averagePerInputUnit;
          return ratio > 3 || ratio < 1 / 3
            ? `${ingredient.name}: ${money(item.unitCost)}/${item.unit} vs rata-rata ${money(averagePerInputUnit)}/${item.unit} (${ratio.toFixed(2)}x)`
            : null;
        })
        .filter((value): value is string => Boolean(value));

      if (
        deviations.length > 0 &&
        !window.confirm(
          `Harga satuan menyimpang dari rata-rata bahan (lebih dari 3x atau kurang dari 1/3):\n${deviations.join('\n')}\n\nTetap simpan?`,
        )
      ) {
        throw new Error('Pembelian dibatalkan karena harga menyimpang.');
      }

      return apiFetch<PurchaseDto>('/purchases', {
        method: 'POST',
        body: {
          supplierId,
          date,
          ...(reference ? { reference } : {}),
          items: payloadItems,
        },
      });
    },
    onSuccess: () => {
      toast('Pembelian dibuat.', 'success');
      setCreateOpen(false);
      setItems([newItem()]);
      setSupplierId('');
      setReference('');
      invalidateAll();
    },
    onError: (error) => toast(getApiErrorMessage(error), 'error'),
  });

  const paymentMutation = useMutation({
    mutationFn: async () => {
      if (!payment.purchase) {
        throw new Error('Pembelian tidak ditemukan.');
      }
      const amount = Number(payment.amount) || 0;
      if (
        payment.method === 'CASH' &&
        !(await confirmNegativeCash(amount, 'pembayaran pembelian tunai'))
      ) {
        throw new Error('Dibatalkan.');
      }
      return apiFetch<PurchaseDto>(`/purchases/${payment.purchase.id}/payments`, {
        method: 'POST',
        body: {
          date: payment.date,
          amount: Number(payment.amount),
          method: payment.method,
        },
      });
    },
    onSuccess: () => {
      toast('Pembayaran dicatat.', 'success');
      setPayment({ purchase: null, date: today, amount: '', method: 'TRANSFER' });
      invalidateAll();
    },
    onError: (error) => toast(getApiErrorMessage(error), 'error'),
  });

  const refundMutation = useMutation({
    mutationFn: async () => {
      if (!refund.purchase) {
        throw new Error('Pembelian tidak ditemukan.');
      }
      return apiFetch<PurchaseDto>(`/purchases/${refund.purchase.id}/refunds`, {
        method: 'POST',
        body: {
          date: refund.date,
          amount: Number(refund.amount),
          method: refund.method,
        },
      });
    },
    onSuccess: () => {
      toast('Pengembalian dana dicatat.', 'success');
      setRefund({ purchase: null, date: today, amount: '', method: 'TRANSFER' });
      invalidateAll();
    },
    onError: (error) => toast(getApiErrorMessage(error), 'error'),
  });

  const voidMutation = useMutation({
    mutationFn: async () => {
      if (!voidTarget) {
        throw new Error('Pembelian tidak ditemukan.');
      }
      return apiFetch<PurchaseDto>(`/purchases/${voidTarget.id}/void`, {
        method: 'POST',
        body: { reason: voidReason },
      });
    },
    onSuccess: () => {
      toast('Pembelian di-void.', 'success');
      setVoidTarget(null);
      setVoidReason('');
      invalidateAll();
    },
    onError: (error) => toast(getApiErrorMessage(error), 'error'),
  });

  const supplierMutation = useMutation({
    mutationFn: () =>
      apiFetch<SupplierDto>('/suppliers', {
        method: 'POST',
        body: supplierDraft,
      }),
    onSuccess: (supplier) => {
      toast('Supplier ditambahkan.', 'success');
      setSupplierOpen(false);
      setSupplierDraft({ name: '', contact: '' });
      setSupplierId(supplier.id);
      void queryClient.invalidateQueries({ queryKey: ['suppliers'] });
    },
    onError: (error) => toast(getApiErrorMessage(error), 'error'),
  });

  function updateItem(key: string, patch: Partial<ItemDraft>) {
    setItems((current) =>
      current.map((item) => (item.key === key ? { ...item, ...patch } : item)),
    );
  }

  function selectIngredient(key: string, ingredientId: string) {
    const ingredient = ingredients.find((row) => row.id === ingredientId);
    updateItem(key, {
      ingredientId,
      unit: ingredient?.baseUnit ?? '',
      unitCost: ingredient ? String(ingredient.costPerBaseUnit) : '',
    });
  }

  function itemTotal(item: ItemDraft): number {
    const quantity = Number(item.quantity);
    const unitCost = Number(item.unitCost);
    return Number.isFinite(quantity) && Number.isFinite(unitCost) ? quantity * unitCost : 0;
  }

  const draftTotal = items.reduce((total, item) => total + itemTotal(item), 0);

  if (!canView) {
    return (
      <ErrorState
        title="Akses ditolak"
        description="Modul Pembelian hanya dapat diakses oleh Pemilik dan Manajer."
      />
    );
  }

  const summary = purchasesQuery.data?.summary;

  return (
    <div className="mx-auto w-full max-w-6xl">
      <PageHeader
        title="Pembelian Stok"
        description="Pembelian, pembayaran pemasok, dan utang usaha. Pembelian void tidak dihitung laporan."
        actions={
          <>
            <Link href="/app/finance">
              <Button size="sm" variant="ghost">
                Kembali ke Laporan
              </Button>
            </Link>
            <Button size="sm" variant="dark" onClick={() => setCreateOpen(true)}>
              + Pembelian
            </Button>
          </>
        }
      />

      <div className="mb-3 grid gap-2 sm:grid-cols-3">
        <Card className="p-3">
          <span className="text-[9px] text-muted">Total pembelian</span>
          <b className="block text-[14px] text-ink">{money(summary?.totalAmount ?? 0)}</b>
        </Card>
        <Card className="p-3">
          <span className="text-[9px] text-muted">Sudah dibayar</span>
          <b className="block text-[14px] text-ink">{money(summary?.paidAmount ?? 0)}</b>
        </Card>
        <Card className="p-3">
          <span className="text-[9px] text-muted">Utang usaha (sisa)</span>
          <b className="block text-[14px] text-ink">{money(summary?.outstanding ?? 0)}</b>
        </Card>
      </div>

      <Card className="mb-3 p-3">
        <div className="flex flex-wrap items-end gap-2">
          <Field label="Dari">
            <Input type="date" value={from} onChange={(event) => setFrom(event.target.value)} />
          </Field>
          <Field label="Sampai">
            <Input type="date" value={to} onChange={(event) => setTo(event.target.value)} />
          </Field>
          <Field label="Supplier" className="min-w-[180px]">
            <Select value={supplierFilter} onChange={(event) => setSupplierFilter(event.target.value)}>
              <option value="">Semua supplier</option>
              {suppliers.map((supplier) => (
                <option key={supplier.id} value={supplier.id}>
                  {supplier.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Status" className="min-w-[150px]">
            <Select
              value={status}
              onChange={(event) => setStatus(event.target.value as '' | PurchaseStatus)}
            >
              <option value="">Semua status</option>
              {PURCHASE_STATUSES.map((item) => (
                <option key={item} value={item}>
                  {PURCHASE_STATUS_LABELS[item]}
                </option>
              ))}
            </Select>
          </Field>
          <Button size="sm" variant="ghost" className="ml-auto" onClick={() => suppliersQuery.refetch()}>
            Muat supplier
          </Button>
        </div>
      </Card>

      {purchasesQuery.isLoading ? (
        <Card className="p-4">
          <LoadingState label="Memuat pembelian..." />
        </Card>
      ) : purchasesQuery.isError ? (
        <Card className="p-4">
          <ErrorState
            description={getApiErrorMessage(purchasesQuery.error)}
            action={
              <Button size="sm" onClick={() => void purchasesQuery.refetch()}>
                Coba lagi
              </Button>
            }
          />
        </Card>
      ) : purchases.length === 0 ? (
        <EmptyState title="Belum ada pembelian" description="Tambahkan pembelian stok untuk periode ini." />
      ) : (
        <Card className="overflow-hidden">
          <Table>
            <thead>
              <tr>
                <Th>Tanggal</Th>
                <Th>Supplier / Nota</Th>
                <Th>Status</Th>
                <Th align="right">Total</Th>
                <Th align="right">Dibayar</Th>
                <Th align="right">Sisa</Th>
                <Th />
              </tr>
            </thead>
            <tbody>
              {purchases.map((purchase) => {
                const voided = purchase.status === 'VOID';
                return (
                  <Tr key={purchase.id} className={voided ? 'text-muted' : undefined}>
                    <Td>{formatDate(purchase.date)}</Td>
                    <Td>
                      <b className="block text-[11px]">{purchase.supplier.name}</b>
                      <span className="text-[9px] text-muted">
                        {purchase.reference || purchase.id.slice(0, 8)} · {purchase.items.length} item
                      </span>
                      <span className="mt-0.5 block text-[9px] text-muted">
                        {purchase.items
                          .slice(0, 2)
                          .map((item) => `${item.ingredientName} ${item.quantity} ${item.unit}`)
                          .join(', ')}
                        {purchase.items.length > 2 ? '…' : ''}
                      </span>
                    </Td>
                    <Td>
                      <Badge tone={statusTone(purchase.status)}>{purchase.statusLabel}</Badge>
                      {purchase.voidReason && (
                        <span className="mt-1 block max-w-[180px] text-[9px] text-muted">
                          {purchase.voidReason}
                        </span>
                      )}
                    </Td>
                    <Td align="right">{money(purchase.totalAmount)}</Td>
                    <Td align="right">
                      {money(purchase.paidAmount)}
                      {purchase.refundedAmount > 0 && (
                        <span className="block text-[9px] text-muted">
                          refund {money(purchase.refundedAmount)}
                        </span>
                      )}
                    </Td>
                    <Td align="right">{money(purchase.remainingAmount)}</Td>
                    <Td align="right">
                      <div className="flex justify-end gap-1">
                        {!voided && purchase.remainingAmount > 0 && (
                          <Button
                            size="sm"
                            variant="dark"
                            onClick={() =>
                              setPayment({
                                purchase,
                                date: today,
                                amount: String(purchase.remainingAmount),
                                method: 'TRANSFER',
                              })
                            }
                          >
                            Bayar
                          </Button>
                        )}
                        {!voided && purchase.netPaidAmount > 0 && (
                          <Button
                            size="sm"
                            variant="soft"
                            onClick={() =>
                              setRefund({
                                purchase,
                                date: today,
                                amount: String(purchase.netPaidAmount),
                                method: 'TRANSFER',
                              })
                            }
                          >
                            Refund
                          </Button>
                        )}
                        {!voided && purchase.netPaidAmount <= 0 && (
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => {
                              setVoidTarget(purchase);
                              setVoidReason('');
                            }}
                          >
                            Void
                          </Button>
                        )}
                      </div>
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
        title="Pembelian stok"
        size="xl"
        footer={
          <>
            <Button variant="ghost" onClick={() => setCreateOpen(false)} className="flex-1">
              Batal
            </Button>
            <Button
              variant="dark"
              onClick={() => createMutation.mutate()}
              disabled={createMutation.isPending || draftTotal <= 0}
              className="flex-1"
            >
              {createMutation.isPending ? 'Menyimpan...' : `Simpan · ${money(draftTotal)}`}
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          <div className="grid gap-2 sm:grid-cols-3">
            <Field label="Supplier">
              <div className="flex gap-1">
                <Select value={supplierId} onChange={(event) => setSupplierId(event.target.value)}>
                  <option value="">Pilih supplier</option>
                  {suppliers.map((supplier) => (
                    <option key={supplier.id} value={supplier.id}>
                      {supplier.name}
                    </option>
                  ))}
                </Select>
                <Button
                  size="sm"
                  variant="ghost"
                  type="button"
                  onClick={() => setSupplierOpen(true)}
                >
                  +
                </Button>
              </div>
            </Field>
            <Field label="Tanggal pembelian">
              <Input
                type="date"
                value={date}
                max={today}
                onChange={(event) => setDate(event.target.value)}
              />
            </Field>
            <Field label="Nota / referensi">
              <Input
                value={reference}
                onChange={(event) => setReference(event.target.value)}
                placeholder="Opsional"
              />
            </Field>
          </div>

          <div className="space-y-2">
            {items.map((item, index) => {
              const ingredient = ingredients.find((row) => row.id === item.ingredientId);
              const unitOptions = ingredient
                ? [
                    { name: ingredient.baseUnit, factor: 1 },
                    ...ingredient.units.map((unit) => ({
                      name: unit.name,
                      factor: unit.conversionFactor,
                    })),
                  ]
                : [];
              return (
                <Card key={item.key} className="p-2.5">
                  <div className="grid gap-2 sm:grid-cols-[1.4fr_0.7fr_0.6fr_0.8fr_auto]">
                    <Field label={`Bahan #${index + 1}`}>
                      <Select
                        value={item.ingredientId}
                        onChange={(event) => selectIngredient(item.key, event.target.value)}
                      >
                        <option value="">Pilih bahan</option>
                        {ingredients.map((row) => (
                          <option key={row.id} value={row.id}>
                            {row.name}
                          </option>
                        ))}
                      </Select>
                    </Field>
                    <Field label="Satuan">
                      <Select
                        value={item.unit}
                        onChange={(event) => updateItem(item.key, { unit: event.target.value })}
                      >
                        <option value="">-</option>
                        {unitOptions.map((unit) => (
                          <option key={unit.name} value={unit.name}>
                            {unit.name}
                          </option>
                        ))}
                      </Select>
                    </Field>
                    <Field label="Jumlah">
                      <Input
                        type="number"
                        min={0}
                        step="0.0001"
                        value={item.quantity}
                        onChange={(event) => updateItem(item.key, { quantity: event.target.value })}
                      />
                    </Field>
                    <Field label="Harga / satuan">
                      <Input
                        type="number"
                        min={0}
                        step="0.01"
                        value={item.unitCost}
                        onChange={(event) => updateItem(item.key, { unitCost: event.target.value })}
                      />
                    </Field>
                    <div className="flex items-end justify-between gap-2 sm:flex-col sm:items-end">
                      <b className="pb-2 text-[11px] text-ink">{money(itemTotal(item))}</b>
                      {items.length > 1 && (
                        <Button
                          size="sm"
                          variant="ghost"
                          type="button"
                          onClick={() =>
                            setItems((current) => current.filter((row) => row.key !== item.key))
                          }
                        >
                          Hapus
                        </Button>
                      )}
                    </div>
                  </div>
                </Card>
              );
            })}
          </div>

          <div className="flex items-center justify-between">
            <Button
              size="sm"
              variant="ghost"
              type="button"
              onClick={() => setItems((current) => [...current, newItem()])}
            >
              + Item
            </Button>
            <b className="text-[13px] text-ink">Total {money(draftTotal)}</b>
          </div>

          {suppliers.length === 0 && (
            <p className="text-[10px] text-muted">Belum ada supplier. Tambahkan supplier terlebih dahulu.</p>
          )}
        </div>
      </Modal>

      <Modal
        open={Boolean(payment.purchase)}
        onClose={() => setPayment({ purchase: null, date: today, amount: '', method: 'TRANSFER' })}
        title="Catat pembayaran"
        description={
          payment.purchase
            ? `${payment.purchase.supplier.name} · sisa ${money(payment.purchase.remainingAmount)}`
            : undefined
        }
        size="sm"
        footer={
          <>
            <Button
              variant="ghost"
              onClick={() => setPayment({ purchase: null, date: today, amount: '', method: 'TRANSFER' })}
              className="flex-1"
            >
              Batal
            </Button>
            <Button
              variant="dark"
              onClick={() => paymentMutation.mutate()}
              disabled={Number(payment.amount) <= 0 || paymentMutation.isPending}
              className="flex-1"
            >
              {paymentMutation.isPending ? 'Menyimpan...' : 'Simpan'}
            </Button>
          </>
        }
      >
        <div className="space-y-2">
          <Field label="Tanggal bayar">
            <Input
              type="date"
              value={payment.date}
              max={today}
              onChange={(event) =>
                setPayment((current) => ({ ...current, date: event.target.value }))
              }
            />
          </Field>
          <Field label="Nominal">
            <Input
              type="number"
              min={0}
              step="0.01"
              value={payment.amount}
              onChange={(event) =>
                setPayment((current) => ({ ...current, amount: event.target.value }))
              }
            />
          </Field>
          <Field label="Metode">
            <Select
              value={payment.method}
              onChange={(event) =>
                setPayment((current) => ({
                  ...current,
                  method: event.target.value as PurchasePaymentMethod,
                }))
              }
            >
              {PURCHASE_PAYMENT_METHODS.map((method) => (
                <option key={method} value={method}>
                  {PURCHASE_PAYMENT_METHOD_LABELS[method]}
                </option>
              ))}
            </Select>
          </Field>
        </div>
      </Modal>

      <Modal
        open={Boolean(refund.purchase)}
        onClose={() => setRefund({ purchase: null, date: today, amount: '', method: 'TRANSFER' })}
        title="Pengembalian dana dari pemasok"
        description={
          refund.purchase
            ? `${refund.purchase.supplier.name} · dapat dikembalikan ${money(refund.purchase.netPaidAmount)}`
            : undefined
        }
        size="sm"
        footer={
          <>
            <Button
              variant="ghost"
              onClick={() => setRefund({ purchase: null, date: today, amount: '', method: 'TRANSFER' })}
              className="flex-1"
            >
              Batal
            </Button>
            <Button
              variant="dark"
              onClick={() => refundMutation.mutate()}
              disabled={Number(refund.amount) <= 0 || refundMutation.isPending}
              className="flex-1"
            >
              {refundMutation.isPending ? 'Menyimpan...' : 'Simpan'}
            </Button>
          </>
        }
      >
        <div className="space-y-2">
          <Field label="Tanggal refund">
            <Input
              type="date"
              value={refund.date}
              max={today}
              onChange={(event) =>
                setRefund((current) => ({ ...current, date: event.target.value }))
              }
            />
          </Field>
          <Field label="Nominal">
            <Input
              type="number"
              min={0}
              step="0.01"
              value={refund.amount}
              onChange={(event) =>
                setRefund((current) => ({ ...current, amount: event.target.value }))
              }
            />
          </Field>
          <Field label="Metode">
            <Select
              value={refund.method}
              onChange={(event) =>
                setRefund((current) => ({
                  ...current,
                  method: event.target.value as PurchasePaymentMethod,
                }))
              }
            >
              {PURCHASE_PAYMENT_METHODS.map((method) => (
                <option key={method} value={method}>
                  {PURCHASE_PAYMENT_METHOD_LABELS[method]}
                </option>
              ))}
            </Select>
          </Field>
        </div>
      </Modal>

      <Modal
        open={Boolean(voidTarget)}
        onClose={() => setVoidTarget(null)}
        title="Void pembelian"
        description={
          voidTarget
            ? `${voidTarget.supplier.name} · ${money(voidTarget.totalAmount)} · ${formatDate(voidTarget.date)}`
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
            placeholder="Contoh: nota batal"
          />
        </Field>
      </Modal>

      <Modal
        open={supplierOpen}
        onClose={() => setSupplierOpen(false)}
        title="Supplier baru"
        size="sm"
        footer={
          <>
            <Button variant="ghost" onClick={() => setSupplierOpen(false)} className="flex-1">
              Batal
            </Button>
            <Button
              variant="dark"
              onClick={() => supplierMutation.mutate()}
              disabled={supplierDraft.name.trim().length < 2 || supplierMutation.isPending}
              className="flex-1"
            >
              Simpan
            </Button>
          </>
        }
      >
        <div className="space-y-2">
          <Field label="Nama supplier">
            <Input
              value={supplierDraft.name}
              onChange={(event) =>
                setSupplierDraft((current) => ({ ...current, name: event.target.value }))
              }
            />
          </Field>
          <Field label="Kontak (opsional)">
            <Input
              value={supplierDraft.contact}
              onChange={(event) =>
                setSupplierDraft((current) => ({ ...current, contact: event.target.value }))
              }
            />
          </Field>
        </div>
      </Modal>
    </div>
  );
}
