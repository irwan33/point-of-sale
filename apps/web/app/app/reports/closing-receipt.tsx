import type { DailyClosing, StoreDto } from '@/lib/types';

const num = (value: number) => Math.round(value).toLocaleString('id-ID');
const stamp = (value: Date) =>
  `${value.toLocaleDateString('id-ID', { day: '2-digit', month: 'short', year: 'numeric' })}, ${value
    .toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit', hour12: false })
    .replace('.', ':')}`;

function Line({ label, value, bold }: { label: string; value: string | number; bold?: boolean }) {
  return (
    <div className={bold ? 'flex justify-between gap-2 font-bold' : 'flex justify-between gap-2'}>
      <span>{label}</span>
      <span className="whitespace-nowrap text-right">{value}</span>
    </div>
  );
}

function Info({ label, value }: { label: string; value: string }) {
  return (
    <div className="grid grid-cols-[11ch_2ch_1fr] whitespace-nowrap">
      <span>{label}</span>
      <span>:</span>
      <span>{value}</span>
    </div>
  );
}

const Rule = () => <hr className="my-2 border-dashed border-[#888]" />;

// Format mengikuti struk "Laporan Tutup Kasir" contoh pemilik (kertas thermal).
export function ClosingReceipt({
  data,
  store,
  cashier,
  opening,
  counted,
  printedAt,
  className = 'mx-auto w-full max-w-[280px] rounded border border-dashed border-[#bbb]',
}: {
  data: DailyClosing;
  store: StoreDto | undefined;
  cashier: string;
  opening: number;
  counted: number | null;
  printedAt: Date;
  className?: string;
}) {
  const cash = data.methods.find((item) => item.method === 'CASH')?.amount ?? 0;
  const expected = opening + cash;
  const opened = data.firstOrderAt ? stamp(new Date(data.firstOrderAt)) : '-';
  const header = (title: string) => (
    <>
      <div className="text-center font-bold">
        LAPORAN TUTUP KASIR
        <br />
        {title}
      </div>
      <div className="mt-2">
        <Info label="Kasir" value={cashier} />
        <Info label="Waktu Buka" value={opened} />
        <Info label="Waktu Tutup" value={stamp(printedAt)} />
      </div>
    </>
  );
  // Produk terjual dikelompokkan per kategori (A-Z), item di dalamnya A-Z, dengan subtotal qty kategori.
  const byCategory = new Map<string, DailyClosing['rows']>();
  for (const row of data.rows)
    byCategory.set(row.category, [...(byCategory.get(row.category) ?? []), row]);
  const groups = [...byCategory.entries()]
    .sort(([a], [b]) => a.localeCompare(b, 'id'))
    .map(([category, rows]) => ({
      category,
      rows: [...rows].sort((a, b) => a.name.localeCompare(b.name, 'id')),
      quantity: rows.reduce((sum, row) => sum + row.quantity, 0),
    }));

  return (
    <div
      className={`${className} bg-white p-3 font-mono text-[10px] print:px-1 leading-snug text-black`}
    >
      {store && (
        <div className="text-center">
          <b className="block">{store.name}</b>
          {store.address && <div>{store.address}</div>}
          {store.city && <div>{store.city}</div>}
          {store.phone && <div>{store.phone}</div>}
        </div>
      )}
      <Rule />
      {header('TRANSAKSI PENJUALAN')}
      <Rule />
      <Line label="Modal Awal" value={num(opening)} />
      <Rule />
      {data.methods.map((item) => (
        <Line key={item.method} label={item.label} value={num(item.amount)} />
      ))}
      <Line label="Total Penerimaan" value={num(data.totalAmount)} bold />
      <Rule />
      <Line label="Saldo Akhir" value={num(opening + data.totalAmount)} bold />
      <Rule />
      <Line label="Transaksi Selesai" value={data.transactions} />
      <Line label="Transaksi Belum Terbayar" value={data.unpaidCount} />
      <Rule />
      <Line label="Total Tunai Sistem" value={num(expected)} />
      <Line label="Total Tunai Aktual" value={counted === null ? '-' : num(counted)} />
      <Line
        label="Selisih"
        value={
          counted === null
            ? '-'
            : counted - expected < 0
              ? `(${num(expected - counted)})`
              : num(counted - expected)
        }
        bold
      />

      <div className="my-4 border-t-2 border-dashed border-[#888]" />

      {header('PENJUALAN MENU')}
      <Rule />
      <div className="mb-1">Produk Terjual</div>
      {groups.length === 0 && <div>-</div>}
      {groups.map((group) => (
        <div key={group.category} className="mt-2">
          <Line label={`[${group.category.toUpperCase()}]`} value={group.quantity} bold />
          {group.rows.map((row) => (
            <Line key={row.name} label={row.name} value={row.quantity} />
          ))}
        </div>
      ))}
      <Rule />
      <Line label="Total Item" value={data.items} bold />
    </div>
  );
}
