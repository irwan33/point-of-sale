'use client';

/** Opsi "Ganti seluruh menu" untuk kartu impor CSV (Basic dan Expert): hapus permanen menu yang tidak ada di berkas. */
export function ReplaceAllToggle({
  checked,
  onChange,
  disabled,
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled: boolean;
}) {
  return (
    <label className="mt-3 flex items-start gap-2 text-[13px] text-ink">
      <input
        type="checkbox"
        aria-label="Ganti seluruh menu"
        checked={checked}
        disabled={disabled}
        onChange={(event) => onChange(event.target.checked)}
        className="mt-0.5 h-4 w-4 shrink-0"
      />
      <span>
        <b>Ganti seluruh menu.</b> Menu yang tidak ada di berkas dihapus permanen. Riwayat pesanan tetap utuh.
      </span>
    </label>
  );
}

export function ReplaceAllWarning({
  count,
  names,
  confirmed,
  onConfirm,
}: {
  count: number;
  names: readonly string[];
  confirmed: boolean;
  onConfirm: (confirmed: boolean) => void;
}) {
  if (count === 0) return <p className="mt-2 text-[13px] text-muted">Tidak ada menu lama yang akan dihapus.</p>;
  return (
    <div role="alert" className="mt-2 rounded-lg border border-[#e3b4ae] bg-[#fbf3f3] p-3 text-[13px] text-out">
      <p className="font-semibold">{count} menu akan dihapus permanen dan tidak bisa dikembalikan:</p>
      <ul aria-label="Menu yang akan dihapus" className="mt-1 max-h-48 list-disc space-y-0.5 overflow-y-auto pl-5">
        {names.map((name) => (
          <li key={name}>{name}</li>
        ))}
      </ul>
      {count > names.length && <p className="mt-1">dan {count - names.length} menu lainnya.</p>}
      <label className="mt-2 flex items-start gap-2 text-ink">
        <input
          type="checkbox"
          aria-label="Saya mengerti menu ini dihapus permanen"
          checked={confirmed}
          onChange={(event) => onConfirm(event.target.checked)}
          className="mt-0.5 h-4 w-4 shrink-0"
        />
        <span>Saya mengerti, menu di atas dihapus permanen.</span>
      </label>
    </div>
  );
}
