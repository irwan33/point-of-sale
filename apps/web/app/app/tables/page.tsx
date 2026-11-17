'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { TABLE_AREAS, TABLE_AREA_LABELS, formatIDR, type TableArea } from '@pos/shared';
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
} from '@pos/ui';
import Link from 'next/link';
import { useState } from 'react';

import { OrderDetailModal } from '@/components/staff/order-detail-modal';
import { apiFetch, getApiErrorMessage } from '@/lib/api';
import { formatDateTime, tableStatusTone } from '@/lib/format';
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

  const tablesQuery = useQuery({
    queryKey: ['tables', 'manage'],
    queryFn: () => apiFetch<TableDto[]>('/tables?limit=100'),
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

  return (
    <div>
      <PageHeader
        title="Meja & QR"
        description="Status meja, sesi, permintaan layanan, dan kode QR."
        actions={
          <>
            <Button size="sm" onClick={() => setSheetOpen(true)}>
              Cetak semua QR
            </Button>
            <Button size="sm" variant="dark" onClick={() => setAddOpen(true)}>
              + Meja
            </Button>
          </>
        }
      />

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

      {tables.length > 0 && (
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {tables.map((table) => (
            <Card
              key={table.id}
              className={`p-3 ${
                ['CALL', 'BILL', 'PENDING_CONFIRMATION'].includes(table.status.code)
                  ? 'border-action'
                  : ''
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <b className="text-[12px]">{table.name}</b>
                  <p className="text-[10px] text-muted">
                    {table.areaLabel} · {table.orderCount} pesanan
                    {table.unpaidTotal > 0
                      ? ` · belum dibayar ${formatIDR(table.unpaidTotal)}`
                      : ''}
                  </p>
                </div>
                <Badge tone={tableStatusTone(table.status.code)}>{table.status.label}</Badge>
              </div>

              {table.requests.length > 0 && (
                <div className="mt-2 flex flex-wrap gap-1">
                  {table.requests.map((request) => (
                    <Badge key={request.id} tone="low">
                      {request.typeLabel}
                    </Badge>
                  ))}
                </div>
              )}

              {table.session && (
                <p className="mt-2 text-[9px] text-faint">
                  Sesi dimulai {formatDateTime(table.session.startedAt)}
                </p>
              )}

              <div className="mt-2.5 flex flex-wrap gap-1.5">
                <Button size="sm" onClick={() => setOrdersTable(table)}>
                  Pesanan
                </Button>
                <Button size="sm" onClick={() => setQrTable(table)}>
                  QR
                </Button>
                {table.token && (
                  <Link href={`/m/${table.token}`} target="_blank">
                    <Button size="sm">Pratinjau menu</Button>
                  </Link>
                )}
                <Button
                  size="sm"
                  variant={table.isActive ? 'default' : 'dark'}
                  onClick={() => toggleMutation.mutate(table)}
                  disabled={toggleMutation.isPending}
                >
                  {table.isActive ? 'Nonaktifkan' : 'Aktifkan'}
                </Button>
                <Button
                  size="sm"
                  onClick={() => regenerateMutation.mutate(table)}
                  disabled={regenerateMutation.isPending}
                >
                  Ganti QR
                </Button>
                {table.requests.length > 0 && (
                  <Button
                    size="sm"
                    variant="dark"
                    onClick={() => serveMutation.mutate(table)}
                    disabled={serveMutation.isPending}
                  >
                    Layani
                  </Button>
                )}
                {table.unpaidTotal > 0 && (
                  <Button
                    size="sm"
                    onClick={() => payMutation.mutate(table)}
                    disabled={payMutation.isPending}
                  >
                    Lunasi
                  </Button>
                )}
                {table.session && (
                  <Button
                    size="sm"
                    variant="danger"
                    onClick={() => closeSessionMutation.mutate(table)}
                    disabled={closeSessionMutation.isPending}
                  >
                    Tutup sesi
                  </Button>
                )}
              </div>
            </Card>
          ))}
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
          </div>
        )}
      </Modal>

      <Modal
        open={Boolean(ordersTable)}
        onClose={() => setOrdersTable(null)}
        title={ordersTable ? `Pesanan ${ordersTable.name}` : 'Pesanan meja'}
        size="lg"
        footer={
          <Button variant="ghost" onClick={() => setOrdersTable(null)} className="flex-1">
            Tutup
          </Button>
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
            className="flex items-center justify-between gap-3 border-b border-[#f0f0ee] py-2.5 last:border-0"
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
