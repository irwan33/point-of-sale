import { z } from 'zod';

import { ORDER_CHANNELS } from '../constants/channels';
import {
  ONLINE_PLATFORMS,
  ORDER_STATUSES,
  ORDER_TYPES,
  PAYMENT_METHODS,
  PAYMENT_STATUSES,
} from '../constants/order';
import {
  MAX_DISCOUNT_PERCENT,
  MAX_ITEM_NOTE_LENGTH,
  MAX_MONEY_VALUE,
  MAX_ORDER_NOTE_LENGTH,
} from '../constants/limits';
import {
  customerPhoneSchema,
  dateSchema,
  idempotencyKeySchema,
  optionalBooleanQuerySchema,
  paginationQuerySchema,
  positiveMoneySchema,
  uuidSchema,
} from './common';

export const orderChannelSchema = z.enum(ORDER_CHANNELS);
export const orderTypeSchema = z.enum(ORDER_TYPES);
export const orderStatusSchema = z.enum(ORDER_STATUSES);
export const paymentStatusSchema = z.enum(PAYMENT_STATUSES);
export const paymentMethodSchema = z.enum(PAYMENT_METHODS);
export const publicPaymentModeSchema = z.enum(['CASHIER', 'NOW']);

export const orderLineSchema = z.object({
  productId: uuidSchema,
  quantity: z.number().int().positive().max(999),
  modifierIds: z.array(uuidSchema).max(20).default([]),
  note: z.string().trim().max(MAX_ITEM_NOTE_LENGTH).default(''),
});

export const SHIPPING_AMOUNT_MESSAGE = 'Ongkir harus Rupiah bulat';

// Ongkir titipan kurir: Rupiah bulat, tidak dibulatkan diam-diam.
export const shippingAmountSchema = z
  .number({ invalid_type_error: SHIPPING_AMOUNT_MESSAGE, required_error: SHIPPING_AMOUNT_MESSAGE })
  .int(SHIPPING_AMOUNT_MESSAGE)
  .min(0, SHIPPING_AMOUNT_MESSAGE)
  .max(MAX_MONEY_VALUE, SHIPPING_AMOUNT_MESSAGE);

export const orderCustomerSchema = z.object({
  name: z.string().trim().min(2, 'Nama minimal 2 karakter').max(80),
  phone: customerPhoneSchema,
});

export const createOrderSchema = z
  .object({
    idempotencyKey: idempotencyKeySchema,
    channel: orderChannelSchema,
    type: orderTypeSchema,
    tableId: uuidSchema.optional(),
    // Nomor meja dine-in yang diketik kasir (teks bebas); menggantikan pilihan meja di kasir.
    tableLabel: z.string().trim().min(1, 'Nomor meja wajib diisi').max(16, 'Nomor meja maksimal 16 huruf').optional(),
    tableSessionId: uuidSchema.optional(),
    onlinePlatform: z.enum(ONLINE_PLATFORMS).optional(),
    customer: orderCustomerSchema.optional(),
    note: z.string().trim().max(MAX_ORDER_NOTE_LENGTH).default(''),
    discountPercent: z.number().finite().min(0).max(MAX_DISCOUNT_PERCENT).default(0),
    paymentMethod: paymentMethodSchema.default('CASH'),
    complimentReason: z.string().trim().max(160).optional(),
    // Service fee online food diisi kasir (Rp atau %); menggantikan service toko, tidak dikenai pajak.
    serviceFee: z
      .object({ type: z.enum(['AMOUNT', 'PERCENT']), value: z.number().finite().min(0).max(MAX_MONEY_VALUE) })
      .optional(),
    // Persen layanan yang diubah kasir saat bayar (pesanan non-online); menimpa default toko, tetap kena pajak.
    serviceRate: z.number().finite().min(0).max(100).optional(),
    shippingAmount: shippingAmountSchema.default(0),
    // Jam penjualan di perangkat untuk pesanan kasir dari antrean offline (aplikasi mobile).
    offlineAt: z.string().datetime({ offset: true }).optional(),
    lines: z.array(orderLineSchema).min(1, 'Keranjang tidak boleh kosong').max(100),
  })
  .superRefine((value, context) => {
    if (value.paymentMethod === 'COMPLIMENT' && value.channel !== 'POS') {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Komplimen hanya bisa dipilih di kasir',
        path: ['paymentMethod'],
      });
    }

    if (value.paymentMethod === 'COMPLIMENT' && !value.complimentReason) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Alasan komplimen wajib diisi',
        path: ['complimentReason'],
      });
    }

    if (value.type === 'ONLINE' && (value.channel !== 'POS' || !value.onlinePlatform)) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Pesanan online food dibuat dari kasir dan wajib memilih platform',
        path: ['onlinePlatform'],
      });
    }

    if (value.serviceRate !== undefined && (value.type === 'ONLINE' || value.channel !== 'POS')) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Persen layanan hanya untuk pesanan kasir non-online',
        path: ['serviceRate'],
      });
    }

    if (value.serviceFee && value.type !== 'ONLINE') {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Service fee hanya untuk pesanan online food',
        path: ['serviceFee'],
      });
    }

    if (value.type === 'DELIVERY' && value.channel !== 'POS') {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Pesanan Delivery hanya dibuat dari kasir',
        path: ['type'],
      });
    }

    if (value.shippingAmount > 0 && (value.type !== 'DELIVERY' || value.channel !== 'POS')) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Ongkir hanya untuk pesanan Delivery di kasir',
        path: ['shippingAmount'],
      });
    }

    if (value.shippingAmount > 0 && value.paymentMethod === 'COMPLIMENT') {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Komplimen tidak memakai ongkir',
        path: ['shippingAmount'],
      });
    }

    if (value.serviceFee?.type === 'PERCENT' && value.serviceFee.value > 100) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Service fee maksimal 100%',
        path: ['serviceFee', 'value'],
      });
    }

    if (value.type !== 'ONLINE' && value.onlinePlatform) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Platform online hanya untuk pesanan online food',
        path: ['onlinePlatform'],
      });
    }

    if (value.type === 'DINE_IN' && !value.tableId && !value.tableLabel) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Pesanan dine-in wajib mengisi nomor meja',
        path: ['tableLabel'],
      });
    }

    if (value.tableLabel && value.tableId) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Isi nomor meja atau pilih meja, tidak keduanya',
        path: ['tableLabel'],
      });
    }

    if (value.tableLabel && (value.type !== 'DINE_IN' || value.channel !== 'POS')) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Nomor meja hanya untuk pesanan dine-in di kasir',
        path: ['tableLabel'],
      });
    }

    if (value.channel === 'WEBSITE' && !value.customer) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Pesanan website wajib mengisi nama dan nomor telepon',
        path: ['customer'],
      });
    }

    if (value.channel === 'WEBSITE' && !value.tableId) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Pesanan website wajib memilih nomor meja',
        path: ['tableId'],
      });
    }
  });

export const publicCreateOrderSchema = z
  .object({
    idempotencyKey: idempotencyKeySchema,
    channel: z.enum(['TABLE_QR', 'WEBSITE']),
    tableToken: z.string().trim().min(8).max(128).optional(),
    tableId: uuidSchema.optional(),
    customer: orderCustomerSchema.optional(),
    note: z.string().trim().max(MAX_ORDER_NOTE_LENGTH).default(''),
    paymentMode: publicPaymentModeSchema.default('CASHIER'),
    // Dipetakan hanya agar ongkir dari QR/website ditolak, bukan dibuang diam-diam.
    shippingAmount: z.unknown().optional(),
    lines: z.array(orderLineSchema).min(1, 'Keranjang tidak boleh kosong').max(100),
  })
  .superRefine((value, context) => {
    if (value.shippingAmount !== undefined && value.shippingAmount !== 0) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Ongkir hanya untuk pesanan Delivery di kasir',
        path: ['shippingAmount'],
      });
    }

    if (value.channel === 'TABLE_QR' && !value.tableToken) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Token QR meja wajib diisi',
        path: ['tableToken'],
      });
    }

    if (value.channel === 'WEBSITE' && !value.customer) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Nama dan nomor telepon wajib diisi',
        path: ['customer'],
      });
    }

    if (value.channel === 'WEBSITE' && !value.tableId) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Nomor meja wajib dipilih',
        path: ['tableId'],
      });
    }
  });

export const orderListQuerySchema = paginationQuerySchema
  .extend({
    channel: orderChannelSchema.optional(),
    status: orderStatusSchema.optional(),
    paymentStatus: paymentStatusSchema.optional(),
    tableId: uuidSchema.optional(),
    tableLabel: z.string().trim().min(1).max(16).optional(),
    tableSessionId: uuidSchema.optional(),
    q: z.string().trim().max(120).optional(),
    from: dateSchema.optional(),
    to: dateSchema.optional(),
    activeOnly: optionalBooleanQuerySchema,
  })
  .refine(
    (value) => !value.from || !value.to || value.from <= value.to,
    'Rentang tanggal tidak valid',
  );

export const updateOrderStatusSchema = z.object({
  status: orderStatusSchema,
  note: z.string().trim().max(200).default(''),
});

export const cancelOrderSchema = z.object({
  reason: z.string().trim().min(1, 'Alasan pembatalan wajib diisi').max(200),
  returnStock: z.boolean().default(false),
});

export const recordPaymentSchema = z.object({
  method: z.enum(['CASH', 'QRIS', 'CARD']),
  amount: positiveMoneySchema.optional(),
  reference: z.string().trim().max(120).optional(),
});

export const refundOrderSchema = z.object({
  reason: z.string().trim().min(1, 'Alasan refund wajib diisi').max(200),
});

export const publicSessionSchema = z.object({
  tableToken: z.string().trim().min(8).max(128),
});

export const publicServiceRequestSchema = z.object({
  tableToken: z.string().trim().min(8).max(128),
  sessionId: uuidSchema.optional(),
  type: z.enum(['WAITER', 'BILL']),
});

export const publicOrderLookupQuerySchema = z.object({
  token: z.string().trim().max(128).optional(),
  sessionId: uuidSchema.optional(),
});

export const publicOrderPaySchema = z.object({
  method: z.enum(['QRIS', 'CASH', 'CARD']).default('QRIS'),
});

export type OrderChannelInput = z.infer<typeof orderChannelSchema>;
export type OrderTypeInput = z.infer<typeof orderTypeSchema>;
export type OrderStatusInput = z.infer<typeof orderStatusSchema>;
export type PaymentStatusInput = z.infer<typeof paymentStatusSchema>;
export type PaymentMethodInput = z.infer<typeof paymentMethodSchema>;
export const addOrderItemsSchema = z.object({
  lines: z.array(orderLineSchema).min(1, 'Keranjang tidak boleh kosong').max(100),
});

// quantity 0 = hapus item.
export const updateOrderItemSchema = z.object({
  quantity: z.number().int().min(0).max(999),
  note: z.string().trim().max(MAX_ITEM_NOTE_LENGTH).default(''),
  reason: z.string().trim().min(1, 'Alasan wajib diisi').max(160),
});

export const orderItemParamSchema = z.object({
  orderNo: z.string().trim().min(3).max(32),
  itemId: uuidSchema,
});

export type UpdateOrderItemInput = z.infer<typeof updateOrderItemSchema>;
export type AddOrderItemsInput = z.infer<typeof addOrderItemsSchema>;
export type OrderLineInput = z.infer<typeof orderLineSchema>;
export type OrderCustomerInput = z.infer<typeof orderCustomerSchema>;
export type CreateOrderInput = z.infer<typeof createOrderSchema>;
export type PublicCreateOrderInput = z.infer<typeof publicCreateOrderSchema>;
export type OrderListQueryInput = z.infer<typeof orderListQuerySchema>;
export type UpdateOrderStatusInput = z.infer<typeof updateOrderStatusSchema>;
export type CancelOrderInput = z.infer<typeof cancelOrderSchema>;
export type RecordPaymentInput = z.infer<typeof recordPaymentSchema>;
export type RefundOrderInput = z.infer<typeof refundOrderSchema>;
export type PublicSessionInput = z.infer<typeof publicSessionSchema>;
export type PublicServiceRequestInput = z.infer<typeof publicServiceRequestSchema>;
export type PublicOrderLookupQueryInput = z.infer<typeof publicOrderLookupQuerySchema>;
export type PublicOrderPayInput = z.infer<typeof publicOrderPaySchema>;
