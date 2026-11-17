'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  PURCHASE_PAYMENT_METHODS,
  PURCHASE_PAYMENT_METHOD_LABELS,
  type PurchasePaymentMethod,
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
  useToast,
  cn,
} from '@pos/ui';
import Link from 'next/link';
import { useState } from 'react';

import { useAuth } from '@/components/providers/auth-provider';
import { apiFetch, getApiErrorMessage } from '@/lib/api';
import { confirmNegativeCash } from '@/lib/negative-cash';
import type { LoanDto } from '@/lib/types';

function pad(value: number): string {
  return String(value).padStart(2, '0');
}
function dateString(date: Date): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}
function formatDate(value: string): string {
  const date = new Date(`${value}T00:00:00`);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat('id-ID', { day: 'numeric', month: 'short', year: 'numeric' }).format(date);
}
function money(value: number): string {
  return `Rp ${Math.abs(Math.round(value)).toLocaleString('id-ID')}`;
}

interface LoanDraft {
  lender: string;
  principal: string;
  disbursementDate: string;
  annualRatePercent: string;
  tenorMonths: string;
  installmentMethod: 'POKOK_TETAP' | 'ANUITAS';
  accrueInterest: 'false' | 'true';
}
interface ScheduleRow {
  id: string;
  dueDate: string;
  principalAmount: string;
  interestAmount: string;
}
interface PaymentDraft {
  loan: LoanDto | null;
  installmentId: string | null;
  date: string;
  principalAmount: string;
  interestAmount: string;
  method: PurchasePaymentMethod;
}

const emptyLoan = (): LoanDraft => ({
  lender: '',
  principal: '',
  disbursementDate: dateString(new Date()),
  annualRatePercent: '0',
  tenorMonths: '12',
  installmentMethod: 'POKOK_TETAP',
  accrueInterest: 'false',
});

export default function LoansPage() {
  const { staff } = useAuth();
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const canView = Boolean(
    staff && ['OWNER', 'MANAGER'].includes(staff.role) && staff.permissions.includes('view_reports'),
  );
  const canWrite = Boolean(staff?.role === 'OWNER' && staff.permissions.includes('manage_loans'));

  const [createOpen, setCreateOpen] = useState(false);
  const [draft, setDraft] = useState<LoanDraft>(emptyLoan);
  const [payment, setPayment] = useState<PaymentDraft>({
    loan: null,
    installmentId: null,
    date: dateString(new Date()),
    principalAmount: '',
    interestAmount: '',
    method: 'TRANSFER',
  });
  const [voidTarget, setVoidTarget] = useState<LoanDto | null>(null);
  const [voidReason, setVoidReason] = useState('');
  const [scheduleTarget, setScheduleTarget] = useState<LoanDto | null>(null);
  const [scheduleRows, setScheduleRows] = useState<ScheduleRow[]>([]);

  const loansQuery = useQuery({
    queryKey: ['loans'],
    queryFn: () => apiFetch<LoanDto[]>('/loans?limit=100'),
    enabled: canView,
  });

  function invalidate() {
    void queryClient.invalidateQueries({ queryKey: ['loans'] });
    void queryClient.invalidateQueries({ queryKey: ['fixed-assets'] });
    void queryClient.invalidateQueries({ queryKey: ['reports', 'financial'] });
  }

  const createMutation = useMutation({
    mutationFn: () => {
      const principal = Number(draft.principal);
      const tenor = Number(draft.tenorMonths);
      if (!(principal > 0) || !(tenor > 0)) {
        throw new Error('Pokok dan tenor harus valid.');
      }
      return apiFetch<LoanDto>('/loans', {
        method: 'POST',
        body: {
          lender: draft.lender,
          principal,
          disbursementDate: draft.disbursementDate,
          annualRatePercent: Number(draft.annualRatePercent) || 0,
          tenorMonths: tenor,
          installmentMethod: draft.installmentMethod,
          accrueInterest: draft.accrueInterest === 'true',
        },
      });
    },
    onSuccess: () => {
      toast('Pinjaman dicatat.', 'success');
      setCreateOpen(false);
      setDraft(emptyLoan());
      invalidate();
    },
    onError: (error) => toast(getApiErrorMessage(error), 'error'),
  });

  const paymentMutation = useMutation({
    mutationFn: async () => {
      if (!payment.loan) throw new Error('Pinjaman tidak ditemukan.');
      const amount = (Number(payment.principalAmount) || 0) + (Number(payment.interestAmount) || 0);
      if (
        payment.method === 'CASH' &&
        !(await confirmNegativeCash(amount, 'pembayaran pinjaman tunai'))
      ) {
        throw new Error('Dibatalkan.');
      }
      return apiFetch<LoanDto>(`/loans/${payment.loan.id}/payments`, {
        method: 'POST',
        body: {
          date: payment.date,
          principalAmount: Number(payment.principalAmount) || 0,
          interestAmount: Number(payment.interestAmount) || 0,
          method: payment.method,
          ...(payment.installmentId ? { installmentId: payment.installmentId } : {}),
        },
      });
    },
    onSuccess: () => {
      toast('Pembayaran pinjaman dicatat.', 'success');
      setPayment({
        loan: null,
        installmentId: null,
        date: dateString(new Date()),
        principalAmount: '',
        interestAmount: '',
        method: 'TRANSFER',
      });
      invalidate();
    },
    onError: (error) => toast(getApiErrorMessage(error), 'error'),
  });

  const scheduleMutation = useMutation({
    mutationFn: () => {
      if (!scheduleTarget) throw new Error('Pinjaman tidak ditemukan.');
      return apiFetch<LoanDto>(`/loans/${scheduleTarget.id}/installments`, {
        method: 'PUT',
        body: {
          installments: scheduleRows.map((row) => ({
            dueDate: row.dueDate,
            principalAmount: Number(row.principalAmount) || 0,
            interestAmount: Number(row.interestAmount) || 0,
          })),
        },
      });
    },
    onSuccess: () => {
      toast('Jadwal angsuran diperbarui.', 'success');
      setScheduleTarget(null);
      setScheduleRows([]);
      invalidate();
    },
    onError: (error) => toast(getApiErrorMessage(error), 'error'),
  });

  const voidMutation = useMutation({
    mutationFn: () => {
      if (!voidTarget) throw new Error('Pinjaman tidak ditemukan.');
      return apiFetch<LoanDto>(`/loans/${voidTarget.id}/void`, {
        method: 'POST',
        body: { reason: voidReason },
      });
    },
    onSuccess: () => {
      toast('Pinjaman di-void.', 'success');
      setVoidTarget(null);
      setVoidReason('');
      invalidate();
    },
    onError: (error) => toast(getApiErrorMessage(error), 'error'),
  });

  if (!canView) {
    return <ErrorState title="Akses ditolak" description="Utang hanya dapat diakses Pemilik dan Manajer." />;
  }

  const loans = loansQuery.data ?? [];

  return (
    <div className="mx-auto w-full max-w-6xl">
      <PageHeader
        title="Utang Bank / Leasing"
        description="Pencairan pinjaman, pembayaran pokok, dan bunga. Jadwal angsuran dapat diubah selama belum ada pembayaran."
        actions={
          <>
            <Link href="/app/finance">
              <Button size="sm" variant="ghost">Kembali ke Laporan</Button>
            </Link>
            {canWrite && (
              <Button size="sm" variant="dark" onClick={() => setCreateOpen(true)}>
                + Pinjaman
              </Button>
            )}
          </>
        }
      />

      {loansQuery.isLoading ? (
        <Card className="p-4"><LoadingState label="Memuat pinjaman..." /></Card>
      ) : loansQuery.isError ? (
        <Card className="p-4">
          <ErrorState
            description={getApiErrorMessage(loansQuery.error)}
            action={<Button size="sm" onClick={() => void loansQuery.refetch()}>Coba lagi</Button>}
          />
        </Card>
      ) : loans.length === 0 ? (
        <EmptyState title="Belum ada pinjaman" description="Tambahkan utang bank atau leasing." />
      ) : (
        <div className="space-y-2">
          {loans.map((loan) => (
            <Card key={loan.id} className="overflow-hidden">
              <div className="flex flex-wrap items-start justify-between gap-2 border-b border-line px-4 py-3">
                <div>
                  <div className="flex items-center gap-2">
                    <b className="text-[13px] text-ink">{loan.lender}</b>
                    <Badge tone={loan.status === 'VOID' ? 'out' : loan.status === 'PAID' ? 'ok' : 'low'}>
                      {loan.statusLabel}
                    </Badge>
                  </div>
                  <p className="mt-0.5 text-[10px] text-muted">
                    Pencairan {formatDate(loan.disbursementDate)} · bunga {loan.annualRatePercent}% / tahun · tenor {loan.tenorMonths} bulan · {loan.installmentMethod === 'ANUITAS' ? 'anuitas' : 'pokok tetap'}
                    {loan.accrueInterest ? ' · bunga terutang aktif' : ' · basis kas'}
                  </p>
                </div>
                <div className="flex flex-wrap gap-1">
                  {canWrite && loan.status !== 'VOID' && (
                    <>
                      <Button
                        size="sm"
                        variant="dark"
                        onClick={() =>
                          setPayment({
                            loan,
                            date: dateString(new Date()),
                            installmentId: null,
                            principalAmount: String(loan.outstandingPrincipal),
                            interestAmount: '0',
                            method: 'TRANSFER',
                          })
                        }
                      >
                        Bayar
                      </Button>
                      {loan.payments.length === 0 && loan.installments.length > 0 && (
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => {
                            setScheduleTarget(loan);
                            setScheduleRows(
                              loan.installments.map((installment) => ({
                                id: installment.id,
                                dueDate: installment.dueDate,
                                principalAmount: String(installment.principalAmount),
                                interestAmount: String(installment.interestAmount),
                              })),
                            );
                          }}
                        >
                          Edit jadwal
                        </Button>
                      )}
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => {
                          setVoidTarget(loan);
                          setVoidReason('');
                        }}
                      >
                        Void
                      </Button>
                    </>
                  )}
                </div>
              </div>
              <div className="grid gap-3 px-4 py-3 sm:grid-cols-4">
                <div>
                  <span className="text-[9px] text-muted">Pokok</span>
                  <b className="block text-[12px] text-ink">{money(loan.principal)}</b>
                </div>
                <div>
                  <span className="text-[9px] text-muted">Sudah dibayar</span>
                  <b className="block text-[12px] text-ink">{money(loan.paidPrincipal)}</b>
                </div>
                <div>
                  <span className="text-[9px] text-muted">Sisa utang</span>
                  <b className="block text-[12px] text-ink">{money(loan.outstandingPrincipal)}</b>
                </div>
                <div>
                  <span className="text-[9px] text-muted">Bunga dibayar</span>
                  <b className="block text-[12px] text-ink">{money(loan.paidInterest)}</b>
                </div>
              </div>
              {loan.installments.length > 0 && (
                <div className="border-t border-line px-4 py-2">
                  <span className="text-[9px] font-semibold text-muted">Jadwal angsuran</span>
                  <div className="mt-1 space-y-1">
                    {loan.installments.map((installment) => (
                      <div key={installment.id} className="flex flex-wrap items-center justify-between gap-2 text-[10px]">
                        <span>{formatDate(installment.dueDate)}</span>
                        <span>pokok {money(installment.principalAmount)} · bunga {money(installment.interestAmount)}</span>
                        <Badge tone={installment.status === 'PAID' ? 'ok' : installment.status === 'VOID' ? 'out' : 'low'}>
                          {installment.status === 'PAID' ? 'Dibayar' : installment.status === 'VOID' ? 'Void' : 'Terjadwal'}
                        </Badge>
                        {canWrite && installment.status === 'SCHEDULED' && loan.status !== 'VOID' && (
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() =>
                              setPayment({
                                loan,
                                installmentId: installment.id,
                                date: dateString(new Date()),
                                principalAmount: String(installment.principalAmount),
                                interestAmount: String(installment.interestAmount),
                                method: 'TRANSFER',
                              })
                            }
                          >
                            Bayar
                          </Button>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}
              {loan.payments.length > 0 && (
                <div className="border-t border-line px-4 py-2">
                  <span className="text-[9px] font-semibold text-muted">Pembayaran</span>
                  <div className="mt-1 space-y-1">
                    {loan.payments.map((item) => (
                      <div key={item.id} className="flex justify-between text-[10px]">
                        <span className={cn(loan.voidedAt && 'text-muted')}>{formatDate(item.date)}</span>
                        <span>pokok {money(item.principalAmount)} · bunga {money(item.interestAmount)}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </Card>
          ))}
        </div>
      )}

      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Pinjaman baru"
        size="sm"
        footer={
          <>
            <Button variant="ghost" onClick={() => setCreateOpen(false)} className="flex-1">Batal</Button>
            <Button variant="dark" onClick={() => createMutation.mutate()} disabled={createMutation.isPending} className="flex-1">
              {createMutation.isPending ? 'Menyimpan...' : 'Simpan'}
            </Button>
          </>
        }
      >
        <div className="space-y-2">
          <Field label="Pemberi pinjaman">
            <Input value={draft.lender} onChange={(event) => setDraft((current) => ({ ...current, lender: event.target.value }))} />
          </Field>
          <Field label="Pokok pinjaman">
            <Input type="number" min={0} value={draft.principal} onChange={(event) => setDraft((current) => ({ ...current, principal: event.target.value }))} />
          </Field>
          <Field label="Tanggal pencairan">
            <Input type="date" value={draft.disbursementDate} max={dateString(new Date())} onChange={(event) => setDraft((current) => ({ ...current, disbursementDate: event.target.value }))} />
          </Field>
          <div className="grid grid-cols-2 gap-2">
            <Field label="Bunga / tahun (%)">
              <Input type="number" min={0} step="0.01" value={draft.annualRatePercent} onChange={(event) => setDraft((current) => ({ ...current, annualRatePercent: event.target.value }))} />
            </Field>
            <Field label="Tenor (bulan)">
              <Input type="number" min={1} value={draft.tenorMonths} onChange={(event) => setDraft((current) => ({ ...current, tenorMonths: event.target.value }))} />
            </Field>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <Field label="Metode angsuran">
              <Select value={draft.installmentMethod} onChange={(event) => setDraft((current) => ({ ...current, installmentMethod: event.target.value as 'POKOK_TETAP' | 'ANUITAS' }))}>
                <option value="POKOK_TETAP">Pokok tetap</option>
                <option value="ANUITAS">Anuitas</option>
              </Select>
            </Field>
            <Field label="Bunga terutang">
              <Select value={draft.accrueInterest} onChange={(event) => setDraft((current) => ({ ...current, accrueInterest: event.target.value as 'false' | 'true' }))}>
                <option value="false">Basis kas (default)</option>
                <option value="true">Akrual</option>
              </Select>
            </Field>
          </div>
        </div>
      </Modal>

      <Modal
        open={Boolean(payment.loan)}
        onClose={() => setPayment({ loan: null, installmentId: null, date: dateString(new Date()), principalAmount: '', interestAmount: '', method: 'TRANSFER' })}
        title="Bayar pinjaman"
        description={payment.loan ? `Sisa pokok ${money(payment.loan.outstandingPrincipal)}` : undefined}
        size="sm"
        footer={
          <>
            <Button
              variant="ghost"
              onClick={() => setPayment({ loan: null, installmentId: null, date: dateString(new Date()), principalAmount: '', interestAmount: '', method: 'TRANSFER' })}
              className="flex-1"
            >
              Batal
            </Button>
            <Button
              variant="dark"
              onClick={() => paymentMutation.mutate()}
              disabled={
                Number(payment.principalAmount) + Number(payment.interestAmount) <= 0 ||
                paymentMutation.isPending
              }
              className="flex-1"
            >
              Simpan
            </Button>
          </>
        }
      >
        <div className="space-y-2">
          <Field label="Tanggal bayar">
            <Input type="date" value={payment.date} max={dateString(new Date())} onChange={(event) => setPayment((current) => ({ ...current, date: event.target.value }))} />
          </Field>
          <div className="grid grid-cols-2 gap-2">
            <Field label="Pokok">
              <Input type="number" min={0} value={payment.principalAmount} onChange={(event) => setPayment((current) => ({ ...current, principalAmount: event.target.value }))} />
            </Field>
            <Field label="Bunga">
              <Input type="number" min={0} value={payment.interestAmount} onChange={(event) => setPayment((current) => ({ ...current, interestAmount: event.target.value }))} />
            </Field>
          </div>
          <Field label="Metode">
            <Select value={payment.method} onChange={(event) => setPayment((current) => ({ ...current, method: event.target.value as PurchasePaymentMethod }))}>
              {PURCHASE_PAYMENT_METHODS.map((method) => (
                <option key={method} value={method}>{PURCHASE_PAYMENT_METHOD_LABELS[method]}</option>
              ))}
            </Select>
          </Field>
        </div>
      </Modal>

      <Modal
        open={Boolean(scheduleTarget)}
        onClose={() => {
          setScheduleTarget(null);
          setScheduleRows([]);
        }}
        title="Ubah jadwal angsuran"
        description={
          scheduleTarget
            ? `Total pokok jadwal harus sama dengan pokok pinjaman ${money(scheduleTarget.principal)}`
            : undefined
        }
        size="md"
        footer={
          <>
            <Button
              variant="ghost"
              onClick={() => {
                setScheduleTarget(null);
                setScheduleRows([]);
              }}
              className="flex-1"
            >
              Batal
            </Button>
            <Button
              variant="dark"
              onClick={() => scheduleMutation.mutate()}
              disabled={
                scheduleRows.length === 0 ||
                scheduleMutation.isPending ||
                (scheduleTarget
                  ? Math.abs(
                      scheduleRows.reduce((total, row) => total + (Number(row.principalAmount) || 0), 0) -
                        scheduleTarget.principal,
                    ) > 0.01
                  : true)
              }
              className="flex-1"
            >
              {scheduleMutation.isPending ? 'Menyimpan...' : 'Simpan jadwal'}
            </Button>
          </>
        }
      >
        <div className="space-y-2">
          {scheduleRows.map((row, index) => (
            <div key={row.id} className="grid grid-cols-[1fr_1fr_1fr_auto] items-end gap-2">
              <Field label="Jatuh tempo">
                <Input
                  type="date"
                  value={row.dueDate}
                  onChange={(event) =>
                    setScheduleRows((current) =>
                      current.map((item, itemIndex) =>
                        itemIndex === index ? { ...item, dueDate: event.target.value } : item,
                      ),
                    )
                  }
                />
              </Field>
              <Field label="Pokok">
                <Input
                  type="number"
                  min={0}
                  value={row.principalAmount}
                  onChange={(event) =>
                    setScheduleRows((current) =>
                      current.map((item, itemIndex) =>
                        itemIndex === index ? { ...item, principalAmount: event.target.value } : item,
                      ),
                    )
                  }
                />
              </Field>
              <Field label="Bunga">
                <Input
                  type="number"
                  min={0}
                  value={row.interestAmount}
                  onChange={(event) =>
                    setScheduleRows((current) =>
                      current.map((item, itemIndex) =>
                        itemIndex === index ? { ...item, interestAmount: event.target.value } : item,
                      ),
                    )
                  }
                />
              </Field>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => setScheduleRows((current) => current.filter((_, itemIndex) => itemIndex !== index))}
              >
                Hapus
              </Button>
            </div>
          ))}
          <Button
            size="sm"
            variant="ghost"
            onClick={() =>
              setScheduleRows((current) => [
                ...current,
                {
                  id: crypto.randomUUID(),
                  dueDate: dateString(new Date()),
                  principalAmount: '0',
                  interestAmount: '0',
                },
              ])
            }
          >
            + Baris angsuran
          </Button>
          <p className="text-[10px] text-muted">
            Total pokok jadwal{' '}
            {money(scheduleRows.reduce((total, row) => total + (Number(row.principalAmount) || 0), 0))}
            {scheduleTarget
              ? ` dari ${money(scheduleTarget.principal)}`
              : ''}
          </p>
        </div>
      </Modal>

      <Modal
        open={Boolean(voidTarget)}
        onClose={() => setVoidTarget(null)}
        title="Void pinjaman"
        size="sm"
        footer={
          <>
            <Button variant="ghost" onClick={() => setVoidTarget(null)} className="flex-1">Batal</Button>
            <Button variant="dark" onClick={() => voidMutation.mutate()} disabled={voidReason.trim().length < 3 || voidMutation.isPending} className="flex-1">
              Void
            </Button>
          </>
        }
      >
        <Field label="Alasan void">
          <Input value={voidReason} onChange={(event) => setVoidReason(event.target.value)} placeholder="Contoh: pinjaman dibatalkan" />
        </Field>
      </Modal>
    </div>
  );
}
