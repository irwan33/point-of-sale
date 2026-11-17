'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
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
  Table,
  Td,
  Th,
  Tr,
  useToast,
} from '@pos/ui';
import Link from 'next/link';
import { useState } from 'react';

import { useAuth } from '@/components/providers/auth-provider';
import { apiFetch, getApiErrorMessage } from '@/lib/api';
import type { PeriodCloseDto } from '@/lib/types';

function monthNow(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
}

export default function PeriodClosePage() {
  const { staff } = useAuth();
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const canView = Boolean(
    staff && ['OWNER', 'MANAGER'].includes(staff.role) && staff.permissions.includes('view_reports'),
  );
  const canWrite = Boolean(staff?.permissions.includes('manage_period_close'));

  const [open, setOpen] = useState(false);
  const [yearMonth, setYearMonth] = useState(monthNow());
  const [note, setNote] = useState('');
  const [skipReason, setSkipReason] = useState('');
  const [skipPendingReason, setSkipPendingReason] = useState('');
  const [reopenTarget, setReopenTarget] = useState<PeriodCloseDto | null>(null);
  const [reopenReason, setReopenReason] = useState('');
  const [reopenPin, setReopenPin] = useState('');

  const closesQuery = useQuery({
    queryKey: ['period-closes'],
    queryFn: () => apiFetch<PeriodCloseDto[]>('/period-closes'),
    enabled: canView,
  });

  function invalidate() {
    void queryClient.invalidateQueries({ queryKey: ['period-closes'] });
    void queryClient.invalidateQueries({ queryKey: ['reports', 'financial'] });
  }

  const closeMutation = useMutation({
    mutationFn: () =>
      apiFetch<PeriodCloseDto>('/period-closes', {
        method: 'POST',
        body: {
          yearMonth,
          note,
          ...(skipReason ? { skipCashCountReason: skipReason } : {}),
          ...(skipPendingReason ? { skipPendingOrdersReason: skipPendingReason } : {}),
        },
      }),
    onSuccess: () => {
      toast('Periode ditutup.', 'success');
      setOpen(false);
      setNote('');
      setSkipReason('');
      setSkipPendingReason('');
      invalidate();
    },
    onError: (error) => toast(getApiErrorMessage(error), 'error'),
  });

  const reopenMutation = useMutation({
    mutationFn: () => {
      if (!reopenTarget) throw new Error('Periode tidak ditemukan.');
      return apiFetch<PeriodCloseDto>(`/period-closes/${reopenTarget.id}/reopen`, {
        method: 'POST',
        body: { reason: reopenReason, pin: reopenPin },
      });
    },
    onSuccess: () => {
      toast('Periode dibuka kembali.', 'success');
      setReopenTarget(null);
      setReopenReason('');
      setReopenPin('');
      invalidate();
    },
    onError: (error) => toast(getApiErrorMessage(error), 'error'),
  });

  if (!canView) {
    return <ErrorState title="Akses ditolak" description="Penutupan periode hanya untuk Pemilik dan Manajer." />;
  }

  const closes = closesQuery.data ?? [];

  return (
    <div className="mx-auto w-full max-w-5xl">
      <PageHeader
        title="Penutupan Periode"
        description="Periode tertutup menolak transaksi bertanggal pada bulan tersebut sampai dibuka kembali."
        actions={
          <>
            <Link href="/app/finance">
              <Button size="sm" variant="ghost">Kembali ke Laporan</Button>
            </Link>
            {canWrite && (
              <Button size="sm" variant="dark" onClick={() => setOpen(true)}>
                Tutup Periode
              </Button>
            )}
          </>
        }
      />

      {closesQuery.isLoading ? (
        <Card className="p-4"><LoadingState label="Memuat periode..." /></Card>
      ) : closesQuery.isError ? (
        <Card className="p-4">
          <ErrorState
            description={getApiErrorMessage(closesQuery.error)}
            action={<Button size="sm" onClick={() => void closesQuery.refetch()}>Coba lagi</Button>}
          />
        </Card>
      ) : closes.length === 0 ? (
        <EmptyState title="Belum ada periode ditutup" description="Tutup periode setelah laporan seimbang dan kas fisik dicocokkan." />
      ) : (
        <Card className="overflow-hidden">
          <Table>
            <thead>
              <tr>
                <Th>Periode</Th>
                <Th>Status</Th>
                <Th>Ditutup</Th>
                <Th>Catatan</Th>
                <Th />
              </tr>
            </thead>
            <tbody>
              {closes.map((close) => (
                <Tr key={close.id}>
                  <Td><b className="text-[11px]">{close.yearMonth}</b></Td>
                  <Td>
                    <Badge tone={close.isClosed ? 'ok' : 'muted'}>
                      {close.isClosed ? 'Ditutup' : 'Dibuka kembali'}
                    </Badge>
                  </Td>
                  <Td>
                    {close.closedByName ?? '-'}
                    <span className="block text-[9px] text-muted">{new Date(close.closedAt).toLocaleString('id-ID')}</span>
                  </Td>
                  <Td>
                    {close.note || '-'}
                    {close.reopenReason && (
                      <span className="block text-[9px] text-muted">Reopen: {close.reopenReason}</span>
                    )}
                  </Td>
                  <Td align="right">
                    {canWrite && close.isClosed && (
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => {
                          setReopenTarget(close);
                          setReopenReason('');
                        }}
                      >
                        Buka kembali
                      </Button>
                    )}
                  </Td>
                </Tr>
              ))}
            </tbody>
          </Table>
        </Card>
      )}

      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title="Tutup periode"
        size="sm"
        footer={
          <>
            <Button variant="ghost" onClick={() => setOpen(false)} className="flex-1">Batal</Button>
            <Button variant="dark" onClick={() => closeMutation.mutate()} disabled={closeMutation.isPending} className="flex-1">
              Tutup
            </Button>
          </>
        }
      >
        <div className="space-y-2">
          <Field label="Bulan (YYYY-MM)">
            <Input value={yearMonth} onChange={(event) => setYearMonth(event.target.value)} placeholder="2026-11" />
          </Field>
          <Field label="Catatan">
            <Input value={note} onChange={(event) => setNote(event.target.value)} />
          </Field>
          <Field label="Alasan lewati CashCount (opsional)">
            <Input value={skipReason} onChange={(event) => setSkipReason(event.target.value)} placeholder="Contoh: kas fisik belum tersedia" />
          </Field>
          <Field label="Alasan lewati pesanan pending (opsional, OWNER)">
            <Input value={skipPendingReason} onChange={(event) => setSkipPendingReason(event.target.value)} placeholder="Contoh: pesanan uji akan dibatalkan besok" />
          </Field>
        </div>
      </Modal>

      <Modal
        open={Boolean(reopenTarget)}
        onClose={() => setReopenTarget(null)}
        title="Buka kembali periode"
        size="sm"
        footer={
          <>
            <Button variant="ghost" onClick={() => setReopenTarget(null)} className="flex-1">Batal</Button>
            <Button
              variant="dark"
              onClick={() => reopenMutation.mutate()}
              disabled={reopenReason.trim().length < 3 || !/^\d{4}$/.test(reopenPin)}
              className="flex-1"
            >
              Buka
            </Button>
          </>
        }
      >
        <Field label="Alasan wajib">
          <Input value={reopenReason} onChange={(event) => setReopenReason(event.target.value)} />
        </Field>
        <Field label="PIN OWNER" hint="Wajib untuk membuka kembali periode">
          <Input
            type="password"
            inputMode="numeric"
            maxLength={4}
            value={reopenPin}
            onChange={(event) => setReopenPin(event.target.value.replace(/\D/g, ''))}
          />
        </Field>
      </Modal>
    </div>
  );
}
