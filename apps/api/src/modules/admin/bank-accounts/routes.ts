import {
  bankAccountIdParamSchema,
  bankAccountSchema,
  updateBankAccountSchema,
} from '@pos/shared';

import { writeAdminAudit } from '../../../lib/admin-audit';
import { notFound } from '../../../lib/errors';
import { success } from '../../../lib/http';
import { prismaAdmin as prisma } from '../../../lib/prisma';
import type { AppInstance } from '../../../types';

function toBankAccount(account: {
  id: string;
  bankName: string;
  accountNumber: string;
  accountHolderName: string;
  isActive: boolean;
  sortOrder: number;
}) {
  return {
    id: account.id,
    bankName: account.bankName,
    accountNumber: account.accountNumber,
    accountHolderName: account.accountHolderName,
    isActive: account.isActive,
    sortOrder: account.sortOrder,
  };
}

export async function adminBankAccountRoutes(app: AppInstance): Promise<void> {
  app.get(
    '/admin/bank-accounts',
    {
      preHandler: [app.requireAdminRole()],
      schema: {
        tags: ['Admin'],
        summary: 'Daftar rekening penerima transfer',
        security: [{ bearerAuth: [] }],
      },
    },
    async () => {
      const accounts = await prisma.bankAccount.findMany({
        orderBy: [{ sortOrder: 'asc' }, { bankName: 'asc' }],
      });

      return success(accounts.map(toBankAccount));
    },
  );

  app.post(
    '/admin/bank-accounts',
    {
      preHandler: [app.requireAdminRole(['ADMIN', 'FINANCE'])],
      schema: {
        tags: ['Admin'],
        summary: 'Tambah rekening penerima',
        security: [{ bearerAuth: [] }],
        body: bankAccountSchema,
      },
    },
    async (request) => {
      const account = await prisma.bankAccount.create({ data: request.body });

      await writeAdminAudit({
        actor: request.admin,
        action: `Menambah rekening ${account.bankName}`,
        entityType: 'bank_account',
        entityId: account.id,
        after: toBankAccount(account),
      });

      return success(toBankAccount(account));
    },
  );

  app.patch(
    '/admin/bank-accounts/:id',
    {
      preHandler: [app.requireAdminRole(['ADMIN', 'FINANCE'])],
      schema: {
        tags: ['Admin'],
        summary: 'Ubah rekening penerima',
        security: [{ bearerAuth: [] }],
        params: bankAccountIdParamSchema,
        body: updateBankAccountSchema,
      },
    },
    async (request) => {
      const before = await prisma.bankAccount.findUnique({
        where: { id: request.params.id },
      });

      if (!before) {
        throw notFound('Rekening tidak ditemukan.');
      }

      const account = await prisma.bankAccount.update({
        where: { id: before.id },
        data: request.body,
      });

      await writeAdminAudit({
        actor: request.admin,
        action: `Mengubah rekening ${account.bankName}`,
        entityType: 'bank_account',
        entityId: account.id,
        before: toBankAccount(before),
        after: toBankAccount(account),
      });

      return success(toBankAccount(account));
    },
  );

  app.delete(
    '/admin/bank-accounts/:id',
    {
      preHandler: [app.requireAdminRole(['ADMIN'])],
      schema: {
        tags: ['Admin'],
        summary: 'Hapus rekening penerima',
        security: [{ bearerAuth: [] }],
        params: bankAccountIdParamSchema,
      },
    },
    async (request) => {
      const account = await prisma.bankAccount.findUnique({
        where: { id: request.params.id },
      });

      if (!account) {
        throw notFound('Rekening tidak ditemukan.');
      }

      await prisma.bankAccount.delete({ where: { id: account.id } });

      await writeAdminAudit({
        actor: request.admin,
        action: `Menghapus rekening ${account.bankName}`,
        entityType: 'bank_account',
        entityId: account.id,
        before: toBankAccount(account),
      });

      return success({ id: account.id });
    },
  );
}
