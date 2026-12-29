'use client';

import { MAX_ITEM_NOTE_LENGTH } from '@pos/shared';
import { Button, Input } from '@pos/ui';
import { useEffect, useRef, useState } from 'react';

// Catatan baris keranjang diubah langsung di baris, tanpa dialog bertumpuk di lembar order ponsel.
export function CartLineNote({
  name,
  note,
  onSave,
}: {
  name: string;
  note: string;
  onSave: (note: string) => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const editing = draft !== null;
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (editing) inputRef.current?.focus();
  }, [editing]);

  if (draft === null) {
    return (
      <button
        type="button"
        onClick={() => setDraft(note)}
        aria-label={`Catatan ${name}`}
        className="mt-0.5 min-h-[30px] text-[12px] font-semibold text-action underline"
      >
        {note ? 'Ubah catatan' : '+ Catatan'}
      </button>
    );
  }

  function save(value: string) {
    onSave(value.trim());
    setDraft(null);
  }

  return (
    <form
      className="mt-1 space-y-1.5"
      onSubmit={(event) => {
        event.preventDefault();
        save(draft);
      }}
    >
      <Input
        ref={inputRef}
        value={draft}
        maxLength={MAX_ITEM_NOTE_LENGTH}
        onChange={(event) => setDraft(event.target.value)}
        aria-label={`Isi catatan ${name}`}
        placeholder="Contoh: tanpa bawang"
      />
      <div className="flex flex-wrap gap-1.5">
        <Button type="submit" size="sm" variant="dark">
          Simpan
        </Button>
        {note && (
          <Button size="sm" variant="danger" onClick={() => save('')}>
            Hapus
          </Button>
        )}
        <Button size="sm" variant="ghost" onClick={() => setDraft(null)}>
          Batal
        </Button>
      </div>
    </form>
  );
}
