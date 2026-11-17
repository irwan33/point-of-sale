'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  OWNER_EQUITY_PAYMENT_METHODS,
  OWNER_EQUITY_PAYMENT_METHOD_LABELS,
  OWNER_EQUITY_TYPES,
  OWNER_EQUITY_TYPE_LABELS,
  type OwnerEquityPaymentMethod,
  type OwnerEquityType,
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
import { confirmNegativeCash } from '@/lib/negative-cash';
import type { OwnerEquityEntryDto, OwnerEquityListResponse } from '@/lib/types';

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

interface EntryDraft {
  date: string;
  type: OwnerEquityType;
  amount: string;
  paymentMethod: OwnerEquityPaymentMethod;
  description: string;
}

const emptyDraft = (): EntryDraft => ({
  date: todayString(),
  type: 'SETORAN_TUNAI',
  amount: '',
  paymentMethod: 'TRANSFER',
  description: '',
});

export default function EquityPage() {
  const { staff } = useAuth();
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const canView = Boolean(
    staff &&
      ['OWNER', 'MANAGER'].includes(staff.role) &&
      staff.permissions.includes('view_reports'),
  );
  const canWrite = Boolean(
    staff?.role === 'OWNER' && staff.permissions.includes('manage_equity'),
  );

  const today = todayString();
  const [from, setFrom] = useState(monthStartString());
  const [to, setTo] = useState(today);
  const [typeFilter, setTypeFilter] = useState<'' | OwnerEquityType>('');
  const [createOpen, setCreateOpen] = useState(false);
  const [draft, setDraft] = useState<EntryDraft>(emptyDraft);
  const [openingConfirmOpen, setOpeningConfirmOpen] = useState(false);
  const [voidTarget, setVoidTarget] = useState<OwnerEquityEntryDto | null>(null);
  const [voidReason, setVoidReason] = useState('');

  const queryString = useMemo(
    () => buildQuery({ from, to, type: typeFilter, limit: 100 }),
    [from, to, typeFilter],
  );

  const equityQuery = useQuery({
    queryKey: ['equity', queryString],
    queryFn: () => apiFetch<OwnerEquityListResponse>(`/equity${queryString}`),
    enabled: canView,
  });

  const data = equityQuery.data;
  const entries = data?.items ?? [];
  const activeEntries = entries.filter((entry) => !entry.voidedAt);
  const totalSetoran = activeEntries
    .filter((entry) => entry.type !== 'PRIVE')
    .reduce((total, entry) => total + entry.amount, 0);
  const totalPrive = activeEntries
    .filter((entry) => entry.type === 'PRIVE')
    .reduce((total, entry) => total + entry.amount, 0);

  function invalidate() {
    void queryClient.invalidateQueries({ queryKey: ['equity'] });
    void queryClient.invalidateQueries({ queryKey: ['reports', 'financial'] });
  }

  const createMutation = useMutation({
    mutationFn: async () => {
      const amount = Number(draft.amount);
      if (!(amount > 0)) {
        throw new Error('Nominal harus lebih dari 0.');
      }
      if (
        draft.type === 'PRIVE' &&
        draft.paymentMethod === 'CASH' &&
        !(await confirmNegativeCash(amount, 'prive tunai'))
      ) {
        throw new Error('Dibatalkan.');
      }
      return apiFetch<OwnerEquityEntryDto>('/equity', {
        method: 'POST',
        body: {
          date: draft.date,
          type: draft.type,
          amount,
          paymentMethod: draft.paymentMethod,
          description: draft.description,
        },
      });
    },
    onSuccess: () => {
      toast('Entri modal/prive disimpan.', 'success');
      setCreateOpen(false);
      setDraft(emptyDraft());
      invalidate();
    },
    onError: (error) => toast(getApiErrorMessage(error), 'error'),
  });

  const voidMutation = useMutation({
    mutationFn: () => {
      if (!voidTarget) {
        throw new Error('Entri tidak ditemukan.');
      }
      return apiFetch<OwnerEquityEntryDto>(`/equity/${voidTarget.id}/void`, {
        method: 'POST',
        body: { reason: voidReason },
      });
    },
    onSuccess: () => {
      toast('Entri di-void.', 'success');
      setVoidTarget(null);
      setVoidReason('');
      invalidate();
    },
    onError: (error) => toast(getApiErrorMessage(error), 'error'),
  });

  function openOpeningBalance() {
    if (!data) return;
    setOpeningConfirmOpen(false);
    setDraft({
      date: today,
      type: 'SETORAN_PERSEDIAAN_AWAL',
      amount: String(Math.round(data.openingBalanceValue)),
      paymentMethod: 'LAINNYA',
      description: 'Offset saldo awal persediaan',
    });
    setCreateOpen(true);
  }

  if (!canView) {
    return (
      <ErrorState
        title="Akses ditolak"
        description="Modul Modal & Prive hanya dapat dilihat oleh Pemilik dan Manajer."
      />
    );
  }

  return (
    <div className="mx-auto w-full max-w-6xl">
      <PageHeader
        title="Modal & Prive"
        description={
          canWrite
            ? 'Catat setoran modal, prive, dan offset saldo awal persediaan.'
            : 'Mode baca saja. Hanya Pemilik yang dapat mengubah data.'
        }
        actions={
          <>
            <Link href="/app/finance">
              <Button size="sm" variant="ghost">
                Kembali ke Laporan
              </Button>
            </Link>
            {canWrite && (
              <>
                <Button
                  size="sm"
                  variant="soft"
                  onClick={() => setOpeningConfirmOpen(true)}
                  disabled={!data || data.openingBalanceApplied !== null || data.openingBalanceValue <= 0}
                >
                  Terapkan Saldo Awal Persediaan
                </Button>
                <Button size="sm" variant="dark" onClick={() => setCreateOpen(true)}>
                  + Setoran / Prive
                </Button>
              </>
            )}
          </>
        }
      />

      <div className="mb-3 grid gap-2 sm:grid-cols-3">
        <Card className="p-3">
          <span className="text-[9px] text-muted">Total setoran (periode)</span>
          <b className="block text-[14px] text-ink">{money(totalSetoran)}</b>
        </Card>
        <Card className="p-3">
          <span className="text-[9px] text-muted">Total prive (periode)</span>
          <b className="block text-[14px] text-ink">{money(totalPrive)}</b>
        </Card>
        <Card className="p-3">
          <span className="text-[9px] text-muted">Saldo awal persediaan</span>
          <b className="block text-[14px] text-ink">{money(data?.openingBalanceValue ?? 0)}</b>
          <span className="text-[9px] text-muted">
            {data?.openingBalanceApplied ? 'Sudah diterapkan' : 'Belum diterapkan'}
          </span>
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
          <Field label="Tipe" className="min-w-[190px]">
            <Select
              value={typeFilter}
              onChange={(event) => setTypeFilter(event.target.value as '' | OwnerEquityType)}
            >
              <option value="">Semua tipe</option>
              {OWNER_EQUITY_TYPES.map((item) => (
                <option key={item} value={item}>
                  {OWNER_EQUITY_TYPE_LABELS[item]}
                </option>
              ))}
            </Select>
          </Field>
          <Button size="sm" variant="ghost" className="ml-auto" onClick={() => void equityQuery.refetch()}>
            Muat ulang
          </Button>
        </div>
      </Card>

      {equityQuery.isLoading ? (
        <Card className="p-4">
          <LoadingState label="Memuat modal & prive..." />
        </Card>
      ) : equityQuery.isError ? (
        <Card className="p-4">
          <ErrorState
            description={getApiErrorMessage(equityQuery.error)}
            action={
              <Button size="sm" onClick={() => void equityQuery.refetch()}>
                Coba lagi
              </Button>
            }
          />
        </Card>
      ) : entries.length === 0 ? (
        <EmptyState title="Belum ada entri" description="Catat setoran modal atau prive untuk periode ini." />
      ) : (
        <Card className="overflow-hidden">
          <Table>
            <thead>
              <tr>
                <Th>Tanggal</Th>
                <Th>Tipe</Th>
                <Th>Keterangan</Th>
                <Th align="right">Nominal</Th>
                <Th>Status</Th>
                <Th />
              </tr>
            </thead>
            <tbody>
              {entries.map((entry) => {
                const voided = Boolean(entry.voidedAt);
                return (
                  <Tr key={entry.id} className={cn(voided && 'text-muted')}>
                    <Td>{formatDate(entry.date)}</Td>
                    <Td>
                      <Badge tone={entry.type === 'PRIVE' ? 'low' : 'muted'}>
                        {entry.typeLabel}
                      </Badge>
                    </Td>
                    <Td>
                      <span className="block max-w-[260px] truncate">{entry.description || '-'}</span>
                      <span className="text-[9px] text-muted">
                        {entry.paymentMethodLabel}
                        {entry.createdByName ? ` · oleh ${entry.createdByName}` : ''}
                      </span>
                    </Td>
                    <Td align="right">
                      <span className={cn(voided && 'line-through')}>{money(entry.amount)}</span>
                    </Td>
                    <Td>
                      {voided ? <Badge tone="out">Void</Badge> : <Badge tone="ok">Aktif</Badge>}
                      {entry.voidReason && (
                        <span className="mt-1 block max-w-[180px] text-[9px] text-muted">
                          {entry.voidReason}
                        </span>
                      )}
                    </Td>
                    <Td align="right">
                      {canWrite && !voided && (
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => {
                            setVoidTarget(entry);
                            setVoidReason('');
                          }}
                        >
                          Void
                        </Button>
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
        open={openingConfirmOpen}
        onClose={() => setOpeningConfirmOpen(false)}
        title="Terapkan saldo awal persediaan sebagai modal"
        size="sm"
        footer={
          <>
            <Button variant="ghost" onClick={() => setOpeningConfirmOpen(false)} className="flex-1">
              Batal
            </Button>
            <Button variant="dark" onClick={openOpeningBalance} className="flex-1">
              Setuju & Terapkan
            </Button>
          </>
        }
      >
        <p className="text-[11px] leading-relaxed text-muted">
          <b className="text-ink">Mengasumsikan stok awal dibiayai pemilik.</b> Nominal otomatis
          sama dengan total OPENING_BALANCE ({money(data?.openingBalanceValue ?? 0)}) dan tidak
          masuk arus kas. Tindakan ini hanya dapat dilakukan sekali.
        </p>
      </Modal>

      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Setoran / prive"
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
          <Field label="Tanggal">
            <Input
              type="date"
              value={draft.date}
              max={today}
              onChange={(event) => setDraft((current) => ({ ...current, date: event.target.value }))}
            />
          </Field>
          <Field label="Tipe">
            <Select
              value={draft.type}
              onChange={(event) =>
                setDraft((current) => ({
                  ...current,
                  type: event.target.value as OwnerEquityType,
                  ...(event.target.value === 'SETORAN_PERSEDIAAN_AWAL'
                    ? {
                        amount: String(Math.round(data?.openingBalanceValue ?? 0)),
                        paymentMethod: 'LAINNYA' as OwnerEquityPaymentMethod,
                      }
                    : {}),
                }))
              }
            >
              {OWNER_EQUITY_TYPES.map((item) => (
                <option key={item} value={item}>
                  {OWNER_EQUITY_TYPE_LABELS[item]}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Nominal">
            <Input
              type="number"
              min={0}
              step="0.01"
              value={draft.amount}
              readOnly={draft.type === 'SETORAN_PERSEDIAAN_AWAL'}
              onChange={(event) =>
                setDraft((current) => ({ ...current, amount: event.target.value }))
              }
            />
          </Field>
          <Field label="Metode">
            <Select
              value={draft.paymentMethod}
              disabled={draft.type === 'SETORAN_PERSEDIAAN_AWAL'}
              onChange={(event) =>
                setDraft((current) => ({
                  ...current,
                  paymentMethod: event.target.value as OwnerEquityPaymentMethod,
                }))
              }
            >
              {OWNER_EQUITY_PAYMENT_METHODS.map((item) => (
                <option key={item} value={item}>
                  {OWNER_EQUITY_PAYMENT_METHOD_LABELS[item]}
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
            />
          </Field>
          {draft.type === 'SETORAN_PERSEDIAAN_AWAL' && (
            <p className="text-[10px] text-muted">
              Nominal otomatis dari total OPENING_BALANCE. Tidak masuk arus kas.
            </p>
          )}
        </div>
      </Modal>

      <Modal
        open={Boolean(voidTarget)}
        onClose={() => setVoidTarget(null)}
        title="Void entri"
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
            placeholder="Contoh: salah input"
          />
        </Field>
      </Modal>
    </div>
  );
}
