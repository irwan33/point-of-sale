// Baca/tulis CSV untuk impor-ekspor menu (P-007b, P-007d).

export type CsvDelimiter = ',' | ';' | '\t';

export interface CsvRecord {
  /** Nomor baris di Excel (header = 1). Sel berisi baris baru tetap satu baris Excel. */
  line: number;
  cells: string[];
}

/** Pemisah dari baris header: hitung koma, titik koma, tab di luar kutip; terbanyak menang, seri = koma. */
function detectDelimiter(text: string): CsvDelimiter {
  const counts: Record<CsvDelimiter, number> = { ',': 0, ';': 0, '\t': 0 };
  let inQuotes = false;
  for (const char of text) {
    if (char === '"') {
      inQuotes = !inQuotes;
    } else if (!inQuotes && (char === '\n' || char === '\r')) {
      break;
    } else if (!inQuotes && char in counts) {
      counts[char as CsvDelimiter] += 1;
    }
  }
  if (counts[';'] > counts[','] && counts[';'] >= counts['\t']) return ';';
  if (counts['\t'] > counts[',']) return '\t';
  return ',';
}

/** Rekaman kosong dibuang, tetapi nomor baris Excel tetap dihitung. */
export function parseCsvText(input: string): { delimiter: CsvDelimiter; records: CsvRecord[] } {
  const text = input.replace(/^\uFEFF/, '');
  const delimiter = detectDelimiter(text);
  const records: CsvRecord[] = [];
  let cells: string[] = [];
  let field = '';
  let inQuotes = false;
  let line = 1;

  const endRecord = () => {
    cells.push(field);
    if (cells.some((cell) => cell.trim() !== '')) {
      records.push({ line, cells });
    }
    cells = [];
    field = '';
    line += 1;
  };

  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];
    if (inQuotes) {
      if (char !== '"') {
        field += char;
      } else if (text[index + 1] === '"') {
        field += '"';
        index += 1;
      } else {
        inQuotes = false;
      }
    } else if (char === '"') {
      inQuotes = true;
    } else if (char === delimiter) {
      cells.push(field);
      field = '';
    } else if (char === '\n') {
      endRecord();
    } else if (char !== '\r') {
      field += char;
    }
  }
  if (field !== '' || cells.length > 0) {
    endRecord();
  }

  return { delimiter, records };
}

const FORMULA_START = /^[=+\-@\t\r']/;

/** Pengaman rumus: sel teks berawalan = + - @ tab ' diberi kutip tunggal di depan. */
export function guardCsvText(value: string): string {
  return FORMULA_START.test(value) ? `'${value}` : value;
}

/** Kebalikan guardCsvText: buang tepat satu kutip tunggal bila sisanya berawalan karakter rumus. */
export function unguardCsvText(value: string): string {
  return value.startsWith("'") && FORMULA_START.test(value.slice(1)) ? value.slice(1) : value;
}

function quoteCell(value: string): string {
  return /[;"\r\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
}

/** CSV untuk Excel Indonesia: pemisah titik koma, BOM UTF-8, CRLF. */
export function buildCsvText(rows: readonly (readonly string[])[]): string {
  return `\uFEFF${rows.map((row) => row.map(quoteCell).join(';')).join('\r\n')}\r\n`;
}

export function downloadCsvText(filename: string, csv: string): void {
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8;' }));
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  URL.revokeObjectURL(url);
}
