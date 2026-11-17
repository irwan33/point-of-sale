import { describe, expect, it } from 'vitest';

import { assertProofBuffer, detectProofType } from '../src/lib/storage';
import { getPaymentProvider } from '../src/modules/billing/provider';

const PNG_HEADER = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]);
const JPEG_HEADER = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00]);
const PDF_HEADER = Buffer.from('%PDF-1.4\n', 'ascii');

describe('invoice proof validation', () => {
  it('detects supported file signatures', () => {
    expect(detectProofType(PNG_HEADER)).toEqual({ mimeType: 'image/png', extension: 'png' });
    expect(detectProofType(JPEG_HEADER)).toEqual({ mimeType: 'image/jpeg', extension: 'jpg' });
    expect(detectProofType(PDF_HEADER)).toEqual({
      mimeType: 'application/pdf',
      extension: 'pdf',
    });
  });

  it('rejects unsupported files', () => {
    expect(detectProofType(Buffer.from('hello world'))).toBeNull();
    expect(() => assertProofBuffer(Buffer.from('hello world'))).toThrow(
      'Bukti pembayaran harus berupa gambar JPG/PNG atau PDF.',
    );
  });

  it('rejects files above 5 MB', () => {
    const oversized = Buffer.alloc(5 * 1024 * 1024 + 1);
    PNG_HEADER.copy(oversized);
    expect(() => assertProofBuffer(oversized)).toThrow('Ukuran bukti pembayaran maksimal 5 MB.');
  });

  it('rejects a declared mime type that does not match the content', () => {
    expect(() => assertProofBuffer(PNG_HEADER, 'application/pdf')).toThrow(
      'Tipe berkas tidak sesuai dengan isi bukti pembayaran.',
    );
  });
});

describe('manual transfer provider', () => {
  it('creates a 3 digit unique code and total including the code', async () => {
    const provider = getPaymentProvider('MANUAL_TRANSFER');
    const intent = await provider.createPaymentIntent({
      invoiceNo: 'INV-TEST-00001',
      baseAmount: 99_000,
      isUniqueCodeTaken: async () => false,
    });

    expect(intent.uniqueCode).toBeGreaterThanOrEqual(100);
    expect(intent.uniqueCode).toBeLessThanOrEqual(999);
    expect(intent.totalAmount).toBe(99_000 + intent.uniqueCode);
    expect(intent.providerRef).toBe('MANUAL-INV-TEST-00001');
    await expect(provider.verifyPayment({ providerRef: intent.providerRef })).resolves.toEqual({
      verified: true,
    });
  });

  it('retries when a unique code is already used', async () => {
    const provider = getPaymentProvider('MANUAL_TRANSFER');
    let firstCall = true;
    const intent = await provider.createPaymentIntent({
      invoiceNo: 'INV-TEST-00002',
      baseAmount: 249_000,
      isUniqueCodeTaken: async () => {
        if (firstCall) {
          firstCall = false;
          return true;
        }
        return false;
      },
    });

    expect(intent.uniqueCode).toBeGreaterThanOrEqual(100);
    expect(firstCall).toBe(false);
  });
});
