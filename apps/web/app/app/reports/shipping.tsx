'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { formatIDR, type ShippingHandover, type ShippingReport } from '@pos/shared';
import {
  Button,
  EmptyState,
  ErrorState,
  Field,
  Input,
  KpiCard,
  LoadingState,
  Modal,
  SectionCard,
  Table,
  Td,
  Th,
  Tr,
  useToast,
} from '@pos/ui';
import { useState } from 'react';

import { apiFetch, buildQuery, getApiErrorMessage } from '@/lib/api';
import { parseCsvRupiah } from '@/lib/csv-number';

const HANDOVER_AMOUNT_ERROR = 'Jumlah serah ongkir harus Rupiah bulat lebih dari 0';
const today = () => new Date().toLocaleDateString('en-CA');

/** Serah ongkir ke kurir (P-011b): kasir, pemilik, manajer (izin record_shipping_handover). */
export function ShippingHandoverCard() {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [amount, setAmount] = useState('');
  const [date, setDate] = useState(today);
  const [note, setNote] = useState('');
  const [touched, setTouched] = useState(false);

  let parsed: number | null = null;
  try {
    parsed = parseCsvRupiah(amount);
  } catch {
    parsed = null;
  }
  const amountError = touched && parsed === null ? HANDOVER_AMOUNT_ERROR : null;
  const dateError = date > today() ? 'Tanggal tidak boleh di masa depan' : null;

  const mutation = useMutation({
    mutationFn: () =>
      apiFetch<ShippingHandover>('/shipping-handovers', {
        method: 'POST',
        body: { date, amount: parsed, note: note.trim() },
      }),
    onSuccess: () => {
      toast('Serah ongkir ke kurir dicatat.', 'success');
      setAmount('');
      setNote('');
      setTouched(false);
      void queryClient.invalidateQueries({ queryKey: ['shipping'] });
    },
    // Isian tetap saat gagal (mis. koneksi putus atau melebihi saldo titipan) agar bisa dicoba lagi.
    onError: (error) => toast(getApiErrorMessage(error), 'error'),
  });

  return (
    <SectionCard
      title="Serah ongkir ke kurir"
      description="Catat saat uang ongkir diserahkan ke kurir agar kas laci tidak selisih."
    >
      <form
        className="grid gap-3 sm:grid-cols-[1fr_1fr_2fr_auto] sm:items-end"
        onSubmit={(event) => {
          event.preventDefault();
          setTouched(true);
          if (parsed !== null && !dateError && !mutation.isPending) mutation.mutate();
        }}
      >
        <Field label="Jumlah (Rp)" error={amountError}>
          <Input
            inputMode="numeric"
            value={amount}
            onChange={(event) => setAmount(event.target.value)}
            onBlur={() => setTouched(true)}
            placeholder="12.000"
            aria-invalid={Boolean(amountError)}
            className="h-11 text-[14px]"
          />
        </Field>
        <Field label="Tanggal" error={dateError}>
          <Input
            type="date"
            value={date}
            max={today()}
            onChange={(event) => setDate(event.target.value)}
            className="h-11 text-[14px]"
          />
        </Field>
        <Field label="Catatan (nama kurir)">
          <Input
            value={note}
            maxLength={120}
            onChange={(event) => setNote(event.target.value)}
            placeholder="Opsional"
            className="h-11 text-[14px]"
          />
        </Field>
        <Button type="submit" disabled={mutation.isPending} className="h-11">
          {mutation.isPending ? 'Menyimpan...' : 'Simpan'}
        </Button>
      </form>
    </SectionCard>
  );
}

/** Laporan ongkir per periode dan pembatalan serah: pemilik dan manajer. */
export function ShippingReportSection({ canVoid }: { canVoid: boolean }) {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [from, setFrom] = useState(() => `${today().slice(0, 8)}01`);
  const [to, setTo] = useState(today);
  const [voiding, setVoiding] = useState<ShippingHandover | null>(null);
  const [reason, setReason] = useState('');
  const query = buildQuery({ from: from || undefined, to: to || undefined });

  const reportQuery = useQuery({
    queryKey: ['shipping', 'report', query],
    queryFn: () => apiFetch<ShippingReport>(`/reports/shipping${query}`),
  });
  const handoversQuery = useQuery({
    queryKey: ['shipping', 'handovers', query],
    queryFn: () => apiFetch<ShippingHandover[]>(`/shipping-handovers${query}`),
  });

  const voidMutation = useMutation({
    mutationFn: (id: string) =>
      apiFetch<ShippingHandover>(`/shipping-handovers/${id}/void`, {
        method: 'POST',
        body: { reason: reason.trim() },
      }),
    onSuccess: () => {
      toast('Serah ongkir dibatalkan.', 'success');
      setVoiding(null);
      setReason('');
      void queryClient.invalidateQueries({ queryKey: ['shipping'] });
    },
    onError: (error) => toast(getApiErrorMessage(error), 'error'),
  });

  const report = reportQuery.data;
  const error = reportQuery.error ?? handoversQuery.error;

  return (
    <SectionCard title="Laporan ongkir" description="Ongkir titipan kurir; bukan penjualan.">
      <div className="mb-3 flex flex-wrap items-end gap-2">
        <Field label="Dari">
          <Input type="date" value={from} onChange={(event) => setFrom(event.target.value)} />
        </Field>
        <Field label="Sampai">
          <Input type="date" value={to} onChange={(event) => setTo(event.target.value)} />
        </Field>
      </div>

      {reportQuery.isLoading && <LoadingState label="Memuat laporan ongkir..." />}
      {error && (
        <ErrorState
          description={getApiErrorMessage(error)}
          action={
            <Button
              size="sm"
              onClick={() => {
                void reportQuery.refetch();
                void handoversQuery.refetch();
              }}
            >
              Coba lagi
            </Button>
          }
        />
      )}

      {report && !error && (
        <div className="space-y-3">
          <div className="grid gap-2 sm:grid-cols-3 lg:grid-cols-6">
            <KpiCard label="Saldo awal" value={formatIDR(report.openingBalance)} />
            <KpiCard label="Diterima" value={formatIDR(report.received)} />
            <KpiCard label="Dikembalikan" value={formatIDR(report.returned)} />
            <KpiCard label="Diserahkan" value={formatIDR(report.handedOver)} />
            <KpiCard label="Saldo akhir" value={formatIDR(report.closingBalance)} />
            <KpiCard label="Pesanan berongkir" value={report.orderCount} />
          </div>
          {report.closingBalance < 0 && (
            <p role="alert" className="rounded-lg bg-soft px-3 py-2 text-[12px] text-out">
              Saldo titipan negatif: ongkir yang dikembalikan melebihi yang belum diserahkan.
            </p>
          )}

          {report.days.length === 0 ? (
            <EmptyState title="Belum ada ongkir" description="Tidak ada ongkir atau serah pada periode ini." />
          ) : (
            <Table>
              <thead>
                <tr>
                  <Th>Tanggal</Th>
                  <Th align="right">Diterima</Th>
                  <Th align="right">Dikembalikan</Th>
                  <Th align="right">Diserahkan</Th>
                  <Th align="right">Pesanan</Th>
                </tr>
              </thead>
              <tbody>
                {report.days.map((day) => (
                  <Tr key={day.date}>
                    <Td>{day.date}</Td>
                    <Td align="right">{formatIDR(day.received)}</Td>
                    <Td align="right">{formatIDR(day.returned)}</Td>
                    <Td align="right">{formatIDR(day.handedOver)}</Td>
                    <Td align="right">{day.orderCount}</Td>
                  </Tr>
                ))}
              </tbody>
            </Table>
          )}

          {(handoversQuery.data ?? []).length > 0 && (
            <div>
              <h4 className="mb-1 text-[12px] font-bold text-ink">Catatan serah</h4>
              <ul className="divide-y divide-line">
                {(handoversQuery.data ?? []).map((item) => (
                  <li key={item.id} className="flex items-center justify-between gap-3 py-2 text-[12px]">
                    <span className={item.voidedAt ? 'text-muted line-through' : 'text-ink'}>
                      {item.date} · {formatIDR(item.amount)}
                      {item.note ? ` · ${item.note}` : ''}
                      {item.createdByName ? ` · ${item.createdByName}` : ''}
                    </span>
                    {item.voidedAt ? (
                      <span className="text-muted">Batal: {item.voidReason}</span>
                    ) : (
                      canVoid && (
                        <Button size="sm" variant="ghost" onClick={() => setVoiding(item)}>
                          Batalkan
                        </Button>
                      )
                    )}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}

      <Modal
        open={Boolean(voiding)}
        onClose={() => setVoiding(null)}
        title="Batalkan serah ongkir"
        description={voiding ? `${voiding.date} · ${formatIDR(voiding.amount)}` : undefined}
        size="sm"
        footer={
          <Button
            onClick={() => voiding && voidMutation.mutate(voiding.id)}
            disabled={voidMutation.isPending || reason.trim().length < 3}
          >
            Batalkan serah
          </Button>
        }
      >
        <Field label="Alasan (wajib)">
          <Input value={reason} maxLength={500} onChange={(event) => setReason(event.target.value)} />
        </Field>
      </Modal>
    </SectionCard>
  );
}
