import { randomInt } from 'node:crypto';

import {
  UNIQUE_CODE_MAX,
  UNIQUE_CODE_MIN,
  type SubscriptionPaymentMethod,
} from '@pos/shared';

import { internalError } from '../../lib/errors';

export interface PaymentIntent {
  providerRef: string;
  uniqueCode: number;
  totalAmount: number;
}

export interface PaymentProvider {
  readonly method: SubscriptionPaymentMethod;
  createPaymentIntent(input: {
    invoiceNo: string;
    baseAmount: number;
    isUniqueCodeTaken: (code: number) => Promise<boolean>;
  }): Promise<PaymentIntent>;
  verifyPayment(input: { providerRef: string | null }): Promise<{ verified: boolean }>;
}

class ManualTransferProvider implements PaymentProvider {
  readonly method = 'MANUAL_TRANSFER' as const;

  async createPaymentIntent(input: {
    invoiceNo: string;
    baseAmount: number;
    isUniqueCodeTaken: (code: number) => Promise<boolean>;
  }): Promise<PaymentIntent> {
    let selected: number | null = null;

    for (let attempt = 0; attempt < 50; attempt += 1) {
      const candidate = randomInt(UNIQUE_CODE_MIN, UNIQUE_CODE_MAX + 1);
      if (!(await input.isUniqueCodeTaken(candidate))) {
        selected = candidate;
        break;
      }
    }

    if (selected === null) {
      for (let candidate = UNIQUE_CODE_MIN; candidate <= UNIQUE_CODE_MAX; candidate += 1) {
        if (!(await input.isUniqueCodeTaken(candidate))) {
          selected = candidate;
          break;
        }
      }
    }

    if (selected === null) {
      throw internalError('Kode unik pembayaran sudah habis. Coba lagi nanti.');
    }


    return {
      providerRef: `MANUAL-${input.invoiceNo}`,
      uniqueCode: selected,
      totalAmount: Math.round((input.baseAmount + selected) * 100) / 100,
    };
  }

  async verifyPayment(): Promise<{ verified: boolean }> {
    return { verified: true };
  }
}

const manualTransfer = new ManualTransferProvider();

export function getPaymentProvider(method: SubscriptionPaymentMethod): PaymentProvider {
  if (method === 'MANUAL_TRANSFER') {
    return manualTransfer;
  }

  throw internalError(`Metode pembayaran ${method} belum tersedia.`);
}
