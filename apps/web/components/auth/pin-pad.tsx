'use client';

export const PIN_LENGTH = 4;
const KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '', '0', '⌫'];

/** Titik PIN + papan angka. PIN hanya ada di state komponen pemanggil, tidak pernah di storage. */
export function PinPad(props: {
  value: string;
  onChange: (value: string) => void;
  onComplete: (value: string) => void;
  disabled?: boolean;
}) {
  const { value, onChange, onComplete, disabled } = props;

  function press(key: string) {
    if (disabled) return;
    if (key === '⌫') {
      onChange(value.slice(0, -1));
      return;
    }
    if (value.length >= PIN_LENGTH) return;
    const next = `${value}${key}`;
    onChange(next);
    if (next.length === PIN_LENGTH) onComplete(next);
  }

  return (
    <>
      <div className="mb-3 flex justify-center gap-3" aria-label={`${value.length} dari ${PIN_LENGTH} digit PIN`} role="status">
        {Array.from({ length: PIN_LENGTH }, (_, index) => (
          <span
            key={index}
            data-testid="pin-dot"
            className={`h-3 w-3 rounded-full border ${
              index < value.length ? 'border-action bg-action' : 'border-[#bbb] bg-transparent'
            }`}
          />
        ))}
      </div>
      <div className="mx-auto grid max-w-[260px] grid-cols-3 gap-2">
        {KEYS.map((key, index) =>
          key === '' ? (
            <span key={`empty-${index}`} />
          ) : (
            <button
              key={key}
              type="button"
              onClick={() => press(key)}
              disabled={disabled}
              aria-label={key === '⌫' ? 'Hapus digit' : undefined}
              className="h-[50px] rounded-xl border border-line bg-surface shadow-soft text-[16px] font-semibold text-ink transition hover:border-action disabled:cursor-not-allowed disabled:opacity-40"
            >
              {key}
            </button>
          ),
        )}
      </div>
    </>
  );
}
