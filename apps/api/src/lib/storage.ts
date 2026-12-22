import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readFile, unlink, writeFile } from 'node:fs/promises';
import { dirname, resolve, sep } from 'node:path';

import {
  INVOICE_PROOF_EXTENSIONS,
  INVOICE_PROOF_MAX_BYTES,
  INVOICE_PROOF_MIME_TYPES,
  type InvoiceProofMimeType,
} from '@pos/shared';

import { getEnv } from '../env';
import { badRequest } from './errors';

export interface DetectedProofType {
  mimeType: InvoiceProofMimeType;
  extension: string;
}

function startsWith(buffer: Buffer, bytes: readonly number[]): boolean {
  if (buffer.length < bytes.length) {
    return false;
  }

  return bytes.every((byte, index) => buffer[index] === byte);
}

export function detectProofType(buffer: Buffer): DetectedProofType | null {
  if (startsWith(buffer, [0xff, 0xd8, 0xff])) {
    return { mimeType: 'image/jpeg', extension: 'jpg' };
  }

  if (startsWith(buffer, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) {
    return { mimeType: 'image/png', extension: 'png' };
  }

  if (buffer.subarray(0, 5).toString('ascii') === '%PDF-') {
    return { mimeType: 'application/pdf', extension: 'pdf' };
  }

  return null;
}

export function assertProofBuffer(buffer: Buffer, declaredMimeType?: string): DetectedProofType {
  if (buffer.length === 0) {
    throw badRequest('Berkas bukti pembayaran kosong.');
  }

  if (buffer.length > INVOICE_PROOF_MAX_BYTES) {
    throw badRequest('Ukuran bukti pembayaran maksimal 5 MB.');
  }

  const detected = detectProofType(buffer);
  if (!detected) {
    throw badRequest('Bukti pembayaran harus berupa gambar JPG/PNG atau PDF.');
  }

  if (
    declaredMimeType &&
    (INVOICE_PROOF_MIME_TYPES as readonly string[]).includes(declaredMimeType) &&
    declaredMimeType !== detected.mimeType
  ) {
    throw badRequest('Tipe berkas tidak sesuai dengan isi bukti pembayaran.');
  }

  return detected;
}

function storageRoot(): string {
  return resolve(process.cwd(), getEnv().STORAGE_DIR);
}

function resolveKey(storageKey: string): string {
  const root = storageRoot();
  const target = resolve(root, storageKey);
  if (target !== root && !target.startsWith(`${root}${sep}`)) {
    throw badRequest('Lokasi berkas tidak valid.');
  }

  return target;
}

export interface StoredProof {
  storageKey: string;
  originalName: string;
  mimeType: InvoiceProofMimeType;
  sizeBytes: number;
  sha256: string;
}

export async function storeInvoiceProof(input: {
  tenantId: string;
  invoiceId: string;
  originalName: string;
  buffer: Buffer;
  declaredMimeType?: string;
}): Promise<StoredProof> {
  const detected = assertProofBuffer(input.buffer, input.declaredMimeType);
  const extension = INVOICE_PROOF_EXTENSIONS[detected.mimeType] ?? detected.extension;
  const storageKey = `${input.tenantId}/${input.invoiceId}/${randomUUID()}.${extension}`;
  const target = resolveKey(storageKey);

  await mkdir(dirname(target), { recursive: true });
  await writeFile(target, input.buffer, { mode: 0o640 });

  return {
    storageKey,
    originalName: input.originalName.slice(0, 255),
    mimeType: detected.mimeType,
    sizeBytes: input.buffer.length,
    sha256: createHash('sha256').update(input.buffer).digest('hex'),
  };
}

export async function readInvoiceProof(storageKey: string): Promise<Buffer> {
  return readFile(resolveKey(storageKey));
}

export async function removeInvoiceProof(storageKey: string): Promise<void> {
  try {
    await unlink(resolveKey(storageKey));
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code !== 'ENOENT') {
      throw error;
    }
  }
}

export function getStorageRoot(): string {
  return storageRoot();
}

const PRODUCT_IMAGE_MAX_BYTES = 2 * 1024 * 1024;
const PRODUCT_IMAGE_TYPES = { jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp' } as const;
type ProductImageExtension = keyof typeof PRODUCT_IMAGE_TYPES;
const PRODUCT_IMAGE_NAME = /^[0-9a-f-]{36}\.(jpg|png|webp)$/;
const UUID = /^[0-9a-f-]{36}$/;

function detectProductImage(buffer: Buffer): ProductImageExtension | null {
  const proof = detectProofType(buffer);
  if (proof?.mimeType === 'image/jpeg') return 'jpg';
  if (proof?.mimeType === 'image/png') return 'png';
  if (buffer.subarray(0, 4).toString('ascii') === 'RIFF' && buffer.subarray(8, 12).toString('ascii') === 'WEBP') return 'webp';
  return null;
}

/** Gambar produk publik (menu QR, website): nama UUID acak, path relatif ke host tenant. */
export async function storeProductImage(tenantId: string, buffer: Buffer): Promise<string> {
  if (buffer.length === 0) throw badRequest('Berkas gambar kosong.');
  if (buffer.length > PRODUCT_IMAGE_MAX_BYTES) throw badRequest('Ukuran gambar maksimal 2 MB.');
  const extension = detectProductImage(buffer);
  if (!extension) throw badRequest('Gambar harus berupa JPG, PNG, atau WebP.');
  const name = `${randomUUID()}.${extension}`;
  const target = resolveKey(`product-images/${tenantId}/${name}`);
  await mkdir(dirname(target), { recursive: true });
  await writeFile(target, buffer, { mode: 0o640 });
  return `/api/v1/media/products/${tenantId}/${name}`;
}

/** null bila nama tidak sah atau berkas tidak ada. */
export async function readProductImage(tenantId: string, name: string): Promise<{ buffer: Buffer; mimeType: string } | null> {
  const match = PRODUCT_IMAGE_NAME.exec(name);
  if (!UUID.test(tenantId) || !match) return null;
  try {
    const buffer = await readFile(resolveKey(`product-images/${tenantId}/${name}`));
    return { buffer, mimeType: PRODUCT_IMAGE_TYPES[match[1] as ProductImageExtension] };
  } catch {
    return null;
  }
}
