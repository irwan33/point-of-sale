import { describe, expect, it } from 'vitest';

import { buildCsvText, guardCsvText, parseCsvText, unguardCsvText } from './csv-file';

describe('parseCsvText', () => {
  it('titik koma dengan BOM, CRLF, nomor baris Excel tetap walau ada baris kosong', () => {
    const result = parseCsvText('\uFEFFNama menu;Harga jual\r\nEs Teh;5000\r\n;\r\nKopi;"1.000,5"\r\n');
    expect(result.delimiter).toBe(';');
    expect(result.records).toEqual([
      { line: 1, cells: ['Nama menu', 'Harga jual'] },
      { line: 2, cells: ['Es Teh', '5000'] },
      { line: 4, cells: ['Kopi', '1.000,5'] },
    ]);
  });

  it('tab', () => {
    const result = parseCsvText('a\tb\n1\t2');
    expect(result.delimiter).toBe('\t');
    expect(result.records[1]?.cells).toEqual(['1', '2']);
  });

  it('kutip berisi koma, kutip ganda, dan baris baru tetap satu sel dan satu baris Excel', () => {
    const result = parseCsvText('a,b\n"Kopi, ""susu""","baris1\nbaris2"\nx,y\n');
    expect(result.delimiter).toBe(',');
    expect(result.records[1]).toEqual({ line: 2, cells: ['Kopi, "susu"', 'baris1\nbaris2'] });
    expect(result.records[2]?.line).toBe(3);
  });

  it('pemisah di dalam kutip header tidak dihitung; seri = koma', () => {
    expect(parseCsvText('"a;b;c",d\n').delimiter).toBe(',');
    expect(parseCsvText('a,b;c\n').delimiter).toBe(',');
  });
});

describe('pengaman rumus', () => {
  it.each(['=SUM(A1)', '+62', '-5', '@kopi', "'Kopi", '\tTab', '\rCR'])('%j diberi kutip tunggal dan kembali persis', (value) => {
    expect(guardCsvText(value)).toBe(`'${value}`);
    expect(unguardCsvText(guardCsvText(value))).toBe(value);
  });

  it('teks biasa tidak diubah; kutip tunggal biasa tidak dibuang', () => {
    expect(guardCsvText('Kopi')).toBe('Kopi');
    expect(unguardCsvText("'Kopi")).toBe("'Kopi");
  });
});

describe('buildCsvText', () => {
  it('titik koma, BOM, kutip bila perlu, dan terbaca kembali', () => {
    const rows = [['Nama', 'Isi'], ['A;B', 'x "y"\nz']];
    const csv = buildCsvText(rows);
    expect(csv.startsWith('\uFEFFNama;Isi\r\n')).toBe(true);
    expect(parseCsvText(csv).records.map((record) => record.cells)).toEqual(rows);
  });
});
