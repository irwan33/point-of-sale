import {
  holidaySchema,
  idParamSchema,
  logoUploadSchema,
  outletStatusSchema,
  qrisImageUploadSchema,
  storeHoursSchema,
  updateReceiptSettingsSchema,
  updateStoreSchema,
  updateStoreSettingsSchema,
} from '@pos/shared';

import { actorFromUser } from '../../lib/actor';
import { writeAudit } from '../../lib/audit';
import { notFound } from '../../lib/errors';
import { success } from '../../lib/http';
import { prisma } from '../../lib/prisma';
import { serializeStore } from '../../lib/serialization';
import { getOperatingStatus, getStoreContext } from '../../lib/store';
import type { AppInstance } from '../../types';

export async function storeRoutes(app: AppInstance): Promise<void> {
  app.get(
    '/store',
    {
      preHandler: [app.authenticate],
      schema: {
        tags: ['Store'],
        summary: 'Ambil profil dan pengaturan toko',
        security: [{ bearerAuth: [] }],
      },
    },
    async () => {
      const store = await getStoreContext();
      return success(serializeStore(store));
    },
  );

  app.get(
    '/store/status',
    {
      preHandler: [app.authenticate],
      schema: {
        tags: ['Store'],
        summary: 'Status buka/tutup toko',
        security: [{ bearerAuth: [] }],
      },
    },
    async () => {
      const store = await getStoreContext();
      return success(getOperatingStatus(store));
    },
  );

  app.patch(
    '/store',
    {
      preHandler: [app.requirePermission('manage_store')],
      schema: {
        tags: ['Store'],
        summary: 'Perbarui profil toko',
        security: [{ bearerAuth: [] }],
        body: updateStoreSchema,
      },
    },
    async (request) => {
      const store = await getStoreContext();
      await prisma.store.update({
        where: { id: store.id },
        data: request.body,
      });
      await writeAudit(actorFromUser(request.user), 'Profil toko diperbarui', 'store', store.id);
      return success(serializeStore(await getStoreContext()));
    },
  );

  app.post(
    '/store/logo',
    {
      preHandler: [app.requirePermission('manage_store')],
      schema: {
        tags: ['Store'],
        summary: 'Simpan logo toko sebagai data URL',
        security: [{ bearerAuth: [] }],
        body: logoUploadSchema,
      },
    },
    async (request) => {
      const store = await getStoreContext();
      await prisma.store.update({
        where: { id: store.id },
        data: { logoUrl: request.body.dataUrl },
      });
      await writeAudit(actorFromUser(request.user), 'Logo toko diubah', 'store', store.id);
      return success(serializeStore(await getStoreContext()));
    },
  );

  // Foto QRIS toko: kasir membaca untuk ditampilkan di layar pembayaran; mengubah butuh izin pengaturan.
  app.get(
    '/store/qris',
    {
      preHandler: [app.authenticate],
      schema: { tags: ['Store'], summary: 'Foto QRIS toko', security: [{ bearerAuth: [] }] },
    },
    async () => {
      const store = await getStoreContext();
      const settings = await prisma.storeSetting.findUnique({
        where: { storeId: store.id },
        select: { qrisImageUrl: true },
      });
      return success({ imageUrl: settings?.qrisImageUrl ?? null });
    },
  );

  app.post(
    '/store/qris',
    {
      preHandler: [app.requirePermission('manage_settings')],
      schema: {
        tags: ['Store'],
        summary: 'Simpan foto QRIS toko sebagai data URL',
        security: [{ bearerAuth: [] }],
        body: qrisImageUploadSchema,
      },
    },
    async (request) => {
      const store = await getStoreContext();
      const settings = await prisma.storeSetting.update({
        where: { storeId: store.id },
        data: { qrisImageUrl: request.body.dataUrl },
        select: { id: true, qrisImageUrl: true },
      });
      await writeAudit(actorFromUser(request.user), 'Foto QRIS diubah', 'store_settings', settings.id);
      return success({ imageUrl: settings.qrisImageUrl });
    },
  );

  app.delete(
    '/store/qris',
    {
      preHandler: [app.requirePermission('manage_settings')],
      schema: { tags: ['Store'], summary: 'Hapus foto QRIS toko', security: [{ bearerAuth: [] }] },
    },
    async (request) => {
      const store = await getStoreContext();
      const settings = await prisma.storeSetting.update({
        where: { storeId: store.id },
        data: { qrisImageUrl: null },
        select: { id: true },
      });
      await writeAudit(actorFromUser(request.user), 'Foto QRIS dihapus', 'store_settings', settings.id);
      return success({ imageUrl: null });
    },
  );

  app.put(
    '/store/hours',
    {
      preHandler: [app.requirePermission('manage_settings')],
      schema: {
        tags: ['Store'],
        summary: 'Ganti seluruh jam operasional',
        security: [{ bearerAuth: [] }],
        body: storeHoursSchema,
      },
    },
    async (request) => {
      const store = await getStoreContext();

      await prisma.$transaction(async (tx) => {
        await tx.storeHour.deleteMany({ where: { storeId: store.id } });
        await tx.storeHour.createMany({
          data: request.body.map((hour) => ({
            tenantId: store.tenantId,
            storeId: store.id,
            dayOfWeek: hour.dayOfWeek,
            isOpen: hour.isOpen,
            openTime: hour.openTime,
            closeTime: hour.closeTime,
          })),
        });
      });

      await writeAudit(actorFromUser(request.user), 'Jam operasional diubah', 'store', store.id);
      return success(serializeStore(await getStoreContext()).hours);
    },
  );

  app.post(
    '/store/holidays',
    {
      preHandler: [app.requirePermission('manage_settings')],
      schema: {
        tags: ['Store'],
        summary: 'Tambah hari libur khusus',
        security: [{ bearerAuth: [] }],
        body: holidaySchema,
      },
    },
    async (request) => {
      const store = await getStoreContext();
      const holiday = await prisma.holiday.create({
        data: {
          tenantId: store.tenantId,
          storeId: store.id,
          date: new Date(`${request.body.date}T00:00:00.000Z`),
          note: request.body.note,
        },
      });

      await writeAudit(
        actorFromUser(request.user),
        `Hari libur ${request.body.date} ditambahkan`,
        'holiday',
        holiday.id,
      );

      return success({
        id: holiday.id,
        date: holiday.date.toISOString().slice(0, 10),
        note: holiday.note,
      });
    },
  );

  app.delete(
    '/store/holidays/:id',
    {
      preHandler: [app.requirePermission('manage_settings')],
      schema: {
        tags: ['Store'],
        summary: 'Hapus hari libur khusus',
        security: [{ bearerAuth: [] }],
        params: idParamSchema,
      },
    },
    async (request) => {
      const store = await getStoreContext();
      const holiday = await prisma.holiday.findFirst({
        where: { id: request.params.id, storeId: store.id },
      });

      if (!holiday) {
        throw notFound('Hari libur tidak ditemukan.');
      }

      await prisma.holiday.delete({ where: { id: holiday.id } });
      await writeAudit(
        actorFromUser(request.user),
        `Hari libur ${holiday.date.toISOString().slice(0, 10)} dihapus`,
        'holiday',
        holiday.id,
      );

      return success({ id: holiday.id });
    },
  );

  app.patch(
    '/store/outlet',
    {
      preHandler: [app.requirePermission('toggle_outlet')],
      schema: {
        tags: ['Store'],
        summary: 'Buka atau tutup outlet secara manual (menghentikan semua pemesanan)',
        security: [{ bearerAuth: [] }],
        body: outletStatusSchema,
      },
    },
    async (request) => {
      const store = await getStoreContext();
      const settings = await prisma.storeSetting.update({
        where: { storeId: store.id },
        data: { outletClosed: !request.body.open },
      });

      await writeAudit(
        actorFromUser(request.user),
        request.body.open ? 'Outlet dibuka' : 'Outlet ditutup',
        'store_settings',
        settings.id,
      );

      return success(serializeStore(await getStoreContext()));
    },
  );

  app.patch(
    '/store/settings',
    {
      preHandler: [app.requirePermission('manage_settings')],
      schema: {
        tags: ['Store'],
        summary: 'Perbarui pengaturan toko',
        security: [{ bearerAuth: [] }],
        body: updateStoreSettingsSchema,
      },
    },
    async (request) => {
      const store = await getStoreContext();
      const settings = await prisma.storeSetting.update({
        where: { storeId: store.id },
        data: request.body,
      });

      await writeAudit(
        actorFromUser(request.user),
        'Pengaturan toko diubah',
        'store_settings',
        settings.id,
        request.body,
      );

      return success(serializeStore(await getStoreContext()).settings);
    },
  );

  app.patch(
    '/store/receipt',
    {
      preHandler: [app.requirePermission('manage_settings')],
      schema: {
        tags: ['Store'],
        summary: 'Perbarui pengaturan struk',
        security: [{ bearerAuth: [] }],
        body: updateReceiptSettingsSchema,
      },
    },
    async (request) => {
      const store = await getStoreContext();
      const receipt = await prisma.receiptSetting.update({
        where: { storeId: store.id },
        data: request.body,
      });

      await writeAudit(
        actorFromUser(request.user),
        'Pengaturan struk diubah',
        'receipt_settings',
        receipt.id,
      );

      return success({
        header: receipt.header,
        footer: receipt.footer,
        showLogo: receipt.showLogo,
        showAddress: receipt.showAddress,
        showPhone: receipt.showPhone,
        paperWidth: receipt.paperWidth,
      });
    },
  );
}
