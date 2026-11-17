'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { z } from 'zod';
import {
  Badge,
  Button,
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
import { useState } from 'react';

import { useAdminAuth } from '@/components/admin/admin-auth-provider';
import { adminFetch, getAdminErrorMessage } from '@/lib/api';
import type { BankAccountDto } from '@/lib/types';

interface AccountForm {
  id: string | null;
  bankName: string;
  accountNumber: string;
  accountHolderName: string;
  sortOrder: string;
  isActive: 'true' | 'false';
}

const emptyForm: AccountForm = {
  id: null,
  bankName: '',
  accountNumber: '',
  accountHolderName: '',
  sortOrder: '0',
  isActive: 'true',
};

const formSchema = z.object({
  bankName: z.string().trim().min(2),
  accountNumber: z.string().trim().min(4),
  accountHolderName: z.string().trim().min(2),
});

export default function AdminBankAccountsPage() {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const { admin } = useAdminAuth();
  const [form, setForm] = useState<AccountForm>(emptyForm);
  const [open, setOpen] = useState(false);
  const canManage = admin?.role === 'ADMIN' || admin?.role === 'FINANCE';
  const canDelete = admin?.role === 'ADMIN';

  const accountsQuery = useQuery({
    queryKey: ['admin', 'bank-accounts'],
    queryFn: () => adminFetch<BankAccountDto[]>('/admin/bank-accounts'),
  });

  const accounts = accountsQuery.data ?? [];

  function openCreate() {
    setForm(emptyForm);
    setOpen(true);
  }

  function openEdit(account: BankAccountDto) {
    setForm({
      id: account.id,
      bankName: account.bankName,
      accountNumber: account.accountNumber,
      accountHolderName: account.accountHolderName,
      sortOrder: String(account.sortOrder),
      isActive: account.isActive ? 'true' : 'false',
    });
    setOpen(true);
  }

  const saveMutation = useMutation({
    mutationFn: async () => {
      const parsed = formSchema.safeParse(form);
      if (!parsed.success) {
        throw new Error('Lengkapi nama bank, nomor rekening, dan nama pemilik.');
      }

      const body = {
        bankName: form.bankName,
        accountNumber: form.accountNumber,
        accountHolderName: form.accountHolderName,
        sortOrder: Number(form.sortOrder) || 0,
        isActive: form.isActive === 'true',
      };

      if (form.id) {
        return adminFetch<BankAccountDto>(`/admin/bank-accounts/${form.id}`, {
          method: 'PATCH',
          body,
        });
      }

      return adminFetch<BankAccountDto>('/admin/bank-accounts', { method: 'POST', body });
    },
    onSuccess: () => {
      toast('Rekening disimpan.', 'success');
      setOpen(false);
      void queryClient.invalidateQueries({ queryKey: ['admin', 'bank-accounts'] });
    },
    onError: (error) => toast(getAdminErrorMessage(error), 'error'),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) =>
      adminFetch(`/admin/bank-accounts/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      toast('Rekening dihapus.', 'success');
      void queryClient.invalidateQueries({ queryKey: ['admin', 'bank-accounts'] });
    },
    onError: (error) => toast(getAdminErrorMessage(error), 'error'),
  });

  return (
    <div>
      <PageHeader
        title="Rekening penerima"
        description="Rekening tujuan transfer yang ditampilkan pada halaman tagihan tenant."
        actions={
          <Button size="sm" variant="dark" onClick={openCreate} disabled={!canManage}>
            + Rekening
          </Button>
        }
      />

      {accountsQuery.isLoading ? (
        <LoadingState />
      ) : accountsQuery.isError ? (
        <ErrorState
          title="Gagal memuat rekening"
          action={<Button size="sm" onClick={() => accountsQuery.refetch()}>Coba lagi</Button>}
        />
      ) : accounts.length === 0 ? (
        <EmptyState
          title="Belum ada rekening"
          description="Tambahkan rekening agar tenant dapat mentransfer pembayaran."
        />
      ) : (
        <Table>
          <thead>
            <tr>
              <Th>Bank</Th>
              <Th>Nomor rekening</Th>
              <Th>Pemilik</Th>
              <Th>Status</Th>
              <Th align="right">Urutan</Th>
              <Th />
            </tr>
          </thead>
          <tbody>
            {accounts.map((account) => (
              <Tr key={account.id}>
                <Td>
                  <b className="text-[11px]">{account.bankName}</b>
                </Td>
                <Td>
                  <span className="font-mono text-[11px]">{account.accountNumber}</span>
                </Td>
                <Td>{account.accountHolderName}</Td>
                <Td>
                  <Badge tone={account.isActive ? 'ok' : 'muted'}>
                    {account.isActive ? 'Aktif' : 'Nonaktif'}
                  </Badge>
                </Td>
                <Td align="right">{account.sortOrder}</Td>
                <Td align="right">
                  <div className="flex justify-end gap-1">
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => openEdit(account)}
                      disabled={!canManage}
                    >
                      Ubah
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => deleteMutation.mutate(account.id)}
                      disabled={!canDelete || deleteMutation.isPending}
                    >
                      Hapus
                    </Button>
                  </div>
                </Td>
              </Tr>
            ))}
          </tbody>
        </Table>
      )}

      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title={form.id ? 'Ubah rekening' : 'Rekening baru'}
        size="sm"
        footer={
          <>
            <Button variant="ghost" onClick={() => setOpen(false)} className="flex-1">
              Batal
            </Button>
            <Button
              variant="dark"
              onClick={() => saveMutation.mutate()}
              disabled={saveMutation.isPending}
              className="flex-1"
            >
              {saveMutation.isPending ? 'Menyimpan...' : 'Simpan'}
            </Button>
          </>
        }
      >
        <div className="space-y-2">
          <Field label="Nama bank">
            <Input
              value={form.bankName}
              onChange={(event) =>
                setForm((current) => ({ ...current, bankName: event.target.value }))
              }
              placeholder="BCA"
            />
          </Field>
          <Field label="Nomor rekening">
            <Input
              value={form.accountNumber}
              onChange={(event) =>
                setForm((current) => ({ ...current, accountNumber: event.target.value }))
              }
            />
          </Field>
          <Field label="Nama pemilik rekening">
            <Input
              value={form.accountHolderName}
              onChange={(event) =>
                setForm((current) => ({ ...current, accountHolderName: event.target.value }))
              }
            />
          </Field>
          <div className="grid grid-cols-2 gap-2">
            <Field label="Urutan">
              <Input
                type="number"
                min={0}
                value={form.sortOrder}
                onChange={(event) =>
                  setForm((current) => ({ ...current, sortOrder: event.target.value }))
                }
              />
            </Field>
            <Field label="Status">
              <Select
                value={form.isActive}
                onChange={(event) =>
                  setForm((current) => ({
                    ...current,
                    isActive: event.target.value as 'true' | 'false',
                  }))
                }
              >
                <option value="true">Aktif</option>
                <option value="false">Nonaktif</option>
              </Select>
            </Field>
          </div>
        </div>
      </Modal>
    </div>
  );
}
