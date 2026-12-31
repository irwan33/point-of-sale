'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { TABLE_AREAS, TABLE_AREA_LABELS, formatIDR, type TableArea } from '@pos/shared';
import {
  Button,
  EmptyState,
  ErrorState,
  Field,
  Input,
  LoadingState,
  Modal,
  cn,
  Select,
  useToast,
} from '@pos/ui';
import Link from 'next/link';
import { useState } from 'react';

import { OrderDetailModal } from '@/components/staff/order-detail-modal';
import { apiFetch, getApiErrorMessage } from '@/lib/api';
import { apiFetchAll } from '@/lib/api-all';
import type { OrderDto, TableDto, TableQrDto } from '@/lib/types';

interface TableForm {
  name: string;
  area: TableArea;
}

const emptyTableForm: TableForm = {
  name: '',
  area: 'INDOOR',
};

export default function TablesPage() {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [addOpen, setAddOpen] = useState(false);
  const [tableForm, setTableForm] = useState<TableForm>(emptyTableForm);
  const [qrTable, setQrTable] = useState<TableDto | null>(null);
  const [ordersTable, setOrdersTable] = useState<TableDto | null>(null);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [selectedOrder, setSelectedOrder] = useState<string | null>(null);
  const [areaFilter, setAreaFilter] = useState<'' | TableArea>('');

  const tablesQuery = useQuery({
    queryKey: ['tables', 'manage'],
    queryFn: () => apiFetchAll<TableDto>('/tables?limit=100'),
  });

  const qrQuery = useQuery({
    queryKey: ['table-qr', qrTable?.id],
    queryFn: () =>
      apiFetch<{ dataUrl: string; url: string; token: string }>(`/tables/${qrTable?.id}/qr`),
    enabled: Boolean(qrTable),
  });

  const tableOrdersQuery = useQuery({
    queryKey: ['table-orders', ordersTable?.id],
    queryFn: () => apiFetch<OrderDto[]>(`/tables/${ordersTable?.id}/orders`),
    enabled: Boolean(ordersTable),
  });

  const sheetQuery = useQuery({
    queryKey: ['table-qr-sheet'],
    queryFn: () => apiFetch<TableQrDto[]>('/tables/qr-sheet'),
    enabled: sheetOpen,
  });

  const tables = tablesQuery.data ?? [];

  function invalidateTables() {
    void queryClient.invalidateQueries({ queryKey: ['tables'] });
    void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
    void queryClient.invalidateQueries({ queryKey: ['orders'] });
  }

  const addMutation = useMutation({
    mutationFn: async () =>
      apiFetch<TableDto>('/tables', {
        method: 'POST',
        body: {
          name: tableForm.name,
          area: tableForm.area,
          isActive: true,
        },
      }),
    onSuccess: () => {
      toast('Meja ditambahkan.', 'success');
      setAddOpen(false);
      setTableForm(emptyTableForm);
      invalidateTables();
    },
    onError: (error) => toast(getApiErrorMessage(error), 'error'),
  });

  const toggleMutation = useMutation({
    mutationFn: async (table: TableDto) =>
      apiFetch<TableDto>(`/tables/${table.id}/toggle`, { method: 'PATCH' }),
    onSuccess: () => {
      toast('Status meja diperbarui.', 'success');
      invalidateTables();
    },
    onError: (error) => toast(getApiErrorMessage(error), 'error'),
  });

  const regenerateMutation = useMutation({
    mutationFn: async (table: TableDto) =>
      apiFetch<{ dataUrl: string; url: string; token: string }>(
        `/tables/${table.id}/regenerate-qr`,
        { method: 'POST' },
      ),
    onSuccess: () => {
      toast('QR baru dibuat. Kode lama tidak valid lagi.', 'success');
      void queryClient.invalidateQueries({ queryKey: ['table-qr'] });
      invalidateTables();
    },
    onError: (error) => toast(getApiErrorMessage(error), 'error'),
  });

  const serveMutation = useMutation({
    mutationFn: async (table: TableDto) =>
      apiFetch(`/tables/${table.id}/serve-requests`, {
        method: 'POST',
        body: {},
      }),
    onSuccess: () => {
      toast('Permintaan meja dilayani.', 'success');
      invalidateTables();
    },
    onError: (error) => toast(getApiErrorMessage(error), 'error'),
  });

  const payMutation = useMutation({
    mutationFn: async (table: TableDto) =>
      apiFetch<OrderDto[]>(`/tables/${table.id}/pay`, { method: 'POST' }),
    onSuccess: () => {
      toast('Semua pesanan meja dilunasi.', 'success');
      invalidateTables();
    },
    onError: (error) => toast(getApiErrorMessage(error), 'error'),
  });

  const closeSessionMutation = useMutation({
    mutationFn: async (table: TableDto) =>
      apiFetch(`/tables/${table.id}/session/close`, { method: 'POST' }),
    onSuccess: () => {
      toast('Sesi meja ditutup.', 'success');
      invalidateTables();
    },
    onError: (error) => toast(getApiErrorMessage(error), 'error'),
  });

  const occupied = (table: TableDto) =>
    table.isActive && (Boolean(table.session) || table.currentOrderCount > 0);
  const visibleTables = tables.filter((table) => !areaFilter || table.area === areaFilter);
  const occupiedCount = tables.filter(occupied).length;
  const inactiveCount = tables.filter((table) => !table.isActive).length;
  const emptyCount = tables.length - occupiedCount - inactiveCount;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-[26px] font-bold tracking-tight text-ink">Meja & QR</h1>
          <p className="mt-0.5 text-[13px] text-muted">
            Pantau status meja, pesanan aktif, dan kelola kode QR tiap meja.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setSheetOpen(true)}
            className="flex items-center gap-2 rounded-full border border-line bg-surface px-4 py-2 text-[13px] font-semibold text-[#4a3fa8] shadow-soft transition hover:border-[#cfc7f2]"
          >
            <Icon path="M7 8V3h10v5M6 17H4v-7h16v7h-2M7 14h10v7H7z" /> Cetak Semua QR
          </button>
          <button
            type="button"
            onClick={() => setAddOpen(true)}
            className="flex items-center gap-2 rounded-full bg-gradient-to-b from-[#8b7ce8] to-action shadow-lift px-4 py-2 text-[13px] font-semibold text-white hover:bg-hover"
          >
            <span aria-hidden="true">+</span> Tambah Meja
          </button>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex gap-2" aria-label="Filter area">
          {(
            [['', 'Semua'], ...TABLE_AREAS.map((area) => [area, TABLE_AREA_LABELS[area]])] as Array<
              ['' | TableArea, string]
            >
          ).map(([value, label]) => (
            <button
              key={value || 'all'}
              type="button"
              aria-pressed={areaFilter === value}
              onClick={() => setAreaFilter(value)}
              className={cn(
                'rounded-full px-4 py-2 text-[14px] font-semibold transition',
                areaFilter === value ? 'bg-action text-white' : 'bg-surface text-ink hover:bg-soft',
              )}
            >
              {label}
            </button>
          ))}
        </div>
        <span className="text-[12px] text-muted">
          {occupiedCount} terisi · {emptyCount} kosong · {inactiveCount} nonaktif
        </span>
      </div>

      {tablesQuery.isLoading && <LoadingState label="Memuat meja..." />}
      {tablesQuery.isError && (
        <ErrorState
          description={getApiErrorMessage(tablesQuery.error)}
          action={
            <Button size="sm" onClick={() => void tablesQuery.refetch()}>
              Coba lagi
            </Button>
          }
        />
      )}

      {!tablesQuery.isLoading && !tablesQuery.isError && tables.length === 0 && (
        <EmptyState title="Belum ada meja" description="Tambahkan meja pertama." />
      )}

      {visibleTables.length > 0 && (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 min-[1180px]:grid-cols-4">
          {visibleTables.map((table) => {
            const busy = occupied(table);
            // Status butuh perhatian (bill, panggil, konfirmasi, bayar) memakai label API; selain itu Terisi/Kosong.
            const attention = [
              'BILL',
              'CALL',
              'PENDING_CONFIRMATION',
              'UNPAID',
              'READY_TO_CLOSE',
            ].includes(table.status.code);
            const pill = !table.isActive
              ? { label: 'Nonaktif', className: 'bg-[#fbe4e4] text-out' }
              : attention
                ? { label: table.status.label, className: 'bg-[#fdf1cf] text-[#8a5a00]' }
                : busy
                  ? { label: 'Terisi', className: 'bg-[#e3f3ea] text-ok' }
                  : { label: 'Kosong', className: 'bg-soft text-muted' };
            const detail = !table.isActive
              ? 'Meja ditutup'
              : busy
                ? `${table.currentOrderCount} pesanan · ${formatIDR(table.currentTotal)}`
                : 'Siap digunakan';

            return (
              <div
                key={table.id}
                className={cn('rounded-2xl p-4', table.isActive ? 'bg-surface' : 'bg-[#efefed]')}
              >
                <div className="flex items-start justify-between gap-2">
                  <h2 className="text-[17px] font-semibold text-ink">{table.name}</h2>
                  <span
                    className={cn(
                      'rounded-full px-2.5 py-1 text-[11px] font-semibold',
                      pill.className,
                    )}
                  >
                    {pill.label}
                  </span>
                </div>
                <p className="mt-1 text-[12px] text-muted">
                  {table.areaLabel} · {detail}
                </p>

                {table.requests.length > 0 && (
                  <div className="mt-2 flex flex-wrap items-center gap-1.5">
                    {table.requests.map((request) => (
                      <span
                        key={request.id}
                        className="rounded-full bg-[#fdf1cf] px-2.5 py-0.5 text-[11px] font-semibold text-[#8a5a00]"
                      >
                        {request.typeLabel}
                      </span>
                    ))}
                    <button
                      type="button"
                      onClick={() => serveMutation.mutate(table)}
                      disabled={serveMutation.isPending}
                      className="text-[12px] font-semibold text-ink underline"
                    >
                      Layani
                    </button>
                  </div>
                )}

                <div className="mt-3 flex items-center gap-2 border-t border-line pt-3">
                  <button
                    type="button"
                    onClick={() => setQrTable(table)}
                    className="flex flex-1 items-center justify-center gap-2 rounded-full bg-soft py-2.5 text-[14px] font-semibold text-ink hover:bg-accent"
                  >
                    <Icon path="M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h2v2h-2zM18 18h2v2h-2zM14 18h2M18 14h2" />
                    Kelola QR
                  </button>
                  {busy ? (
                    <button
                      type="button"
                      onClick={() => setOrdersTable(table)}
                      className="rounded-full bg-gradient-to-b from-[#8b7ce8] to-action shadow-lift px-4 py-2.5 text-[14px] font-semibold text-white hover:bg-hover"
                    >
                      Pesanan
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => toggleMutation.mutate(table)}
                      disabled={toggleMutation.isPending}
                      aria-label={
                        table.isActive ? `Nonaktifkan ${table.name}` : `Aktifkan ${table.name}`
                      }
                      title={table.isActive ? 'Nonaktifkan meja' : 'Aktifkan meja'}
                      className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-soft text-ink hover:bg-accent disabled:opacity-60"
                    >
                      <Icon
                        path={
                          table.isActive
                            ? 'M3 3l18 18M10.6 6.1A9.8 9.8 0 0 1 12 6c5 0 9 6 9 6a16 16 0 0 1-2.6 3.2M6.6 6.6C4.4 8.1 3 12 3 12s4 6 9 6a8.7 8.7 0 0 0 4.4-1.2M9.9 9.9a3 3 0 0 0 4.2 4.2'
                            : 'M3 12s4-6 9-6 9 6 9 6-4 6-9 6-9-6-9-6zM12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z'
                        }
                      />
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      <Modal
        open={addOpen}
        onClose={() => setAddOpen(false)}
        title="Meja baru"
        size="sm"
        footer={
          <>
            <Button variant="ghost" onClick={() => setAddOpen(false)} className="flex-1">
              Batal
            </Button>
            <Button
              variant="dark"
              className="flex-1"
              onClick={() => addMutation.mutate()}
              disabled={addMutation.isPending || !tableForm.name}
            >
              Simpan
            </Button>
          </>
        }
      >
        <div className="space-y-2">
          <Field label="Nama meja">
            <Input
              value={tableForm.name}
              onChange={(event) =>
                setTableForm((current) => ({ ...current, name: event.target.value }))
              }
              placeholder="Meja 09"
            />
          </Field>
          <Field label="Area">
            <Select
              value={tableForm.area}
              onChange={(event) =>
                setTableForm((current) => ({
                  ...current,
                  area: event.target.value as TableArea,
                }))
              }
            >
              {TABLE_AREAS.map((area) => (
                <option key={area} value={area}>
                  {TABLE_AREA_LABELS[area]}
                </option>
              ))}
            </Select>
          </Field>
        </div>
      </Modal>

      <Modal
        open={Boolean(qrTable)}
        onClose={() => setQrTable(null)}
        title={qrTable?.name}
        description="Pelanggan memindai kode ini untuk membuka menu meja."
        size="sm"
        footer={
          <>
            <Button variant="ghost" onClick={() => setQrTable(null)} className="flex-1">
              Tutup
            </Button>
            {qrTable && (
              <Button
                variant="dark"
                onClick={() => regenerateMutation.mutate(qrTable)}
                disabled={regenerateMutation.isPending}
                className="flex-1"
              >
                Ganti QR
              </Button>
            )}
          </>
        }
      >
        {qrQuery.isLoading && <LoadingState label="Membuat QR..." />}
        {qrQuery.isError && <ErrorState description={getApiErrorMessage(qrQuery.error)} />}
        {qrQuery.data && (
          <div className="text-center">
            <div className="mx-auto w-[220px] rounded-xl border border-line p-3">
              <img src={qrQuery.data.dataUrl} alt={`QR ${qrTable?.name}`} className="w-full" />
            </div>
            <p className="mt-2 break-all text-[10px] text-muted">{qrQuery.data.url}</p>
            <div className="mt-3 flex justify-center gap-3 text-[12px]">
              {qrTable?.token && (
                <Link
                  href={`/m/${qrTable.token}`}
                  target="_blank"
                  className="font-semibold underline"
                >
                  Pratinjau menu
                </Link>
              )}
              {qrTable && (
                <button
                  type="button"
                  onClick={() => {
                    toggleMutation.mutate(qrTable);
                    setQrTable(null);
                  }}
                  className="font-semibold text-muted underline"
                >
                  {qrTable.isActive ? 'Nonaktifkan meja' : 'Aktifkan meja'}
                </button>
              )}
            </div>
          </div>
        )}
      </Modal>

      <Modal
        open={Boolean(ordersTable)}
        onClose={() => setOrdersTable(null)}
        title={ordersTable ? `Pesanan ${ordersTable.name}` : 'Pesanan meja'}
        size="lg"
        footer={
          <>
            <Button variant="ghost" onClick={() => setOrdersTable(null)} className="flex-1">
              Tutup
            </Button>
            {ordersTable && ordersTable.unpaidTotal > 0 && (
              <Button
                className="flex-1"
                onClick={() => payMutation.mutate(ordersTable)}
                disabled={payMutation.isPending}
              >
                Lunasi {formatIDR(ordersTable.unpaidTotal)}
              </Button>
            )}
            {ordersTable?.session && (
              <Button
                variant="danger"
                className="flex-1"
                onClick={() => closeSessionMutation.mutate(ordersTable)}
                disabled={closeSessionMutation.isPending}
              >
                Tutup sesi
              </Button>
            )}
          </>
        }
      >
        {tableOrdersQuery.isLoading && <LoadingState label="Memuat pesanan meja..." />}
        {tableOrdersQuery.isError && (
          <ErrorState description={getApiErrorMessage(tableOrdersQuery.error)} />
        )}
        {tableOrdersQuery.data && tableOrdersQuery.data.length === 0 && (
          <EmptyState title="Belum ada pesanan" />
        )}
        {tableOrdersQuery.data?.map((order) => (
          <div
            key={order.id}
            className="flex items-center justify-between gap-3 border-b border-line py-2.5 last:border-0"
          >
            <div>
              <b className="text-[11px]">{order.orderNo}</b>
              <div className="text-[10px] text-muted">
                {order.items.map((item) => `${item.quantity}× ${item.name}`).join(', ')}
              </div>
              <div className="text-[10px] text-muted">
                {order.statusLabel} · {order.paymentStatusLabel} · {formatIDR(order.total)}
              </div>
            </div>
            <Button size="sm" onClick={() => setSelectedOrder(order.orderNo)}>
              Buka
            </Button>
          </div>
        ))}
      </Modal>

      <Modal
        open={sheetOpen}
        onClose={() => setSheetOpen(false)}
        title="Cetak QR meja"
        description="Satu QR per meja aktif. Tempel di meja yang sesuai."
        size="xl"
        footer={
          <>
            <Button variant="ghost" onClick={() => setSheetOpen(false)} className="flex-1">
              Tutup
            </Button>
            <Button variant="dark" onClick={() => window.print()} className="flex-1">
              Cetak
            </Button>
          </>
        }
      >
        {sheetQuery.isLoading && <LoadingState label="Menyiapkan QR..." />}
        {sheetQuery.isError && <ErrorState description={getApiErrorMessage(sheetQuery.error)} />}
        <div className="grid gap-3 sm:grid-cols-3">
          {sheetQuery.data?.map((item) => (
            <div key={item.id} className="rounded-xl border border-line p-2.5 text-center">
              <b className="text-[11px]">{item.name}</b>
              {item.dataUrl && (
                <img src={item.dataUrl} alt={`QR ${item.name}`} className="mx-auto my-2 w-28" />
              )}
              <div className="break-all text-[9px] text-muted">{item.url ?? '-'}</div>
            </div>
          ))}
        </div>
      </Modal>

      <OrderDetailModal
        orderNo={selectedOrder}
        open={Boolean(selectedOrder)}
        onClose={() => setSelectedOrder(null)}
        onChanged={() => {
          void tableOrdersQuery.refetch();
          void tablesQuery.refetch();
        }}
      />
    </div>
  );
}

function Icon({ path }: { path: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      aria-hidden="true"
      className="h-4 w-4 shrink-0"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={path} />
    </svg>
  );
}
