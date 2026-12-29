import { describe, expect, it } from 'vitest';

import { formatCsvDecimal, formatCsvRupiah, parseCsvDecimal, parseCsvRupiah, parseCsvWholeNumber } from './csv-number';

// Tabel uji mengikuti kriteria P-007a (produk/spesifikasi/P-007a-baca-angka.md).
describe('parseCsvRupiah', () => {
  it.each(['25000', '25.000', '25,000', 'Rp 25.000', 'Rp25.000', 'rp 25000', '25.000,00', '25000.00'])('%s terbaca 25000', (value) => {
    expect(parseCsvRupiah(value)).toBe(25000);
  });

  it('ribuan berulang', () => {
    expect(parseCsvRupiah('1.250.000')).toBe(1250000);
    expect(parseCsvRupiah('1,250,000')).toBe(1250000);
  });

  it.each(['12500,5', '25.5', '0', '-5', '', '  '])('%j ditolak', (value) => {
    expect(() => parseCsvRupiah(value)).toThrow('Harga harus Rupiah bulat lebih dari 0');
  });

  it.each(['25rb', '1e3', 'NaN', 'Infinity', '-1', '1 500', '1.2.3', '1.25.000', '1000000000001'])('%s ditolak', (value) => {
    expect(() => parseCsvRupiah(value)).toThrow();
  });
});

describe('parseCsvDecimal', () => {
  it.each([
    ['0,5', 0.5],
    ['0.5', 0.5],
    ['0.125', 0.125],
    ['0,125', 0.125],
    ['1.5', 1.5],
    ['18,5', 18.5],
    ['1.500,50', 1500.5],
    ['1,500.50', 1500.5],
    ['1.250.000', 1250000],
    ['1500', 1500],
    ['1234.567', 1234.567],
    ['0,0001', 0.0001],
  ])('%s terbaca %d', (value, expected) => {
    expect(parseCsvDecimal(value)).toBe(expected);
  });

  it.each([
    ['1.500', 'Tulis 1500 atau 1,5'],
    ['1,500', 'Tulis 1500 atau 1,5'],
    ['12.500', 'Tulis 12500 atau 12,5'],
    ['1.125', 'Tulis 1125 atau 1,125'],
  ])('%s ambigu', (value, message) => {
    expect(() => parseCsvDecimal(value)).toThrow(message);
  });

  it.each(['25rb', '1e3', 'NaN', 'Infinity', '-1', '1 500', '1.2.3', '0,12345', '.5', '5.', '', '1000000001'])('%j ditolak', (value) => {
    expect(() => parseCsvDecimal(value)).toThrow();
  });

  it('nol: ditolak bawaan, boleh bila allowZero', () => {
    expect(() => parseCsvDecimal('0')).toThrow();
    expect(parseCsvDecimal('0', { allowZero: true })).toBe(0);
  });
});

describe('penulis angka ekspor (P-007d)', () => {
  it.each([
    [0.5, '0,5'],
    [0.125, '0,1250'],
    [1.125, '1,1250'],
    [1000.123, '1000,1230'],
    [12.3456, '12,3456'],
    [18.5, '18,5'],
    [0.0001, '0,0001'],
    [1250000, '1250000'],
    [0, '0'],
  ])('%d ditulis %s dan terbaca kembali persis', (value, text) => {
    expect(formatCsvDecimal(value)).toBe(text);
    expect(parseCsvDecimal(text, { allowZero: true })).toBe(value);
  });

  it('Rupiah bulat tanpa ribuan', () => {
    expect(formatCsvRupiah(1250000)).toBe('1250000');
    expect(parseCsvRupiah(formatCsvRupiah(1250000))).toBe(1250000);
  });
});

// Tabel kriteria 2 P-008a (produk/spesifikasi/P-008a-periksa-dulu.md): HPP dan Stok Basic.
describe('parseCsvWholeNumber', () => {
  it.each([
    ['5.000', 5000],
    ['5000', 5000],
    ['5,000', 5000],
    ['0', 0],
    ['1500', 1500],
    ['1.000.000', 1000000],
  ])('Stok %s terbaca %d', (value, expected) => {
    expect(parseCsvWholeNumber(value, 'Stok')).toBe(expected);
  });

  it.each([
    ['5.000', 5000],
    ['5000', 5000],
    ['Rp 5.000', 5000],
    ['0', 0],
    ['1000000000', 1000000000],
  ])('HPP %s terbaca %d', (value, expected) => {
    expect(parseCsvWholeNumber(value, 'HPP')).toBe(expected);
  });

  it.each(['12,5', '25rb', '1e3', '-1', '1 500', '', '1000001'])('Stok %j ditolak dengan pesan Stok', (value) => {
    expect(() => parseCsvWholeNumber(value, 'Stok')).toThrow('Stok harus bilangan bulat 0 sampai 1.000.000.');
  });

  it.each(['12,5', '25rb', '1e3', '-1', '1 500', '', '1000000001'])('HPP %j ditolak dengan pesan HPP', (value) => {
    expect(() => parseCsvWholeNumber(value, 'HPP')).toThrow('HPP harus Rupiah bulat 0 sampai 1.000.000.000.');
  });

  it('Harga jual "0" tetap galat', () => {
    expect(() => parseCsvRupiah('0')).toThrow('Harga harus Rupiah bulat lebih dari 0');
  });
});
