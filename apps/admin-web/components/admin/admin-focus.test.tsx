import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React, { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { useDebouncedValue } from '@/lib/use-debounced-value';
import { Field, Input, Modal } from '@pos/ui';

function AdminFormHarness() {
  const [values, setValues] = useState<Record<string, string>>({});
  const fields = [
    'Nama tenant',
    'Slug subdomain',
    'Nama pemilik',
    'Masa trial (hari)',
    'Nama bank',
    'Nomor rekening',
    'Tenant tagihan',
    'Jumlah tagihan',
  ];

  return (
    <Modal open onClose={() => undefined} title="Form admin">
      <div className="space-y-2">
        {fields.map((label) => (
          <Field key={label} label={label}>
            <Input
              aria-label={label}
              inputMode={label.includes('hari') || label.includes('Jumlah') ? 'numeric' : 'text'}
              value={values[label] ?? ''}
              onChange={(event) =>
                setValues((current) => ({ ...current, [label]: event.target.value }))
              }
            />
          </Field>
        ))}
      </div>
    </Modal>
  );
}

function AdminSearchHarness() {
  const [q, setQ] = useState('');
  const debouncedQ = useDebouncedValue(q, 300);
  return (
    <div>
      <Input aria-label="Cari tenant" value={q} onChange={(event) => setQ(event.target.value)} />
      <span data-testid="debounced">{debouncedQ}</span>
    </div>
  );
}

describe('fokus form admin', () => {
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  it('mengetik abc pada field teks tanpa kehilangan fokus', async () => {
    const user = userEvent.setup();
    render(<AdminFormHarness />);

    for (const label of ['Nama tenant', 'Slug subdomain', 'Nama pemilik', 'Nama bank', 'Nomor rekening', 'Tenant tagihan']) {
      const input = screen.getByRole('textbox', { name: label });
      await user.click(input);
      await user.keyboard('abc');
      expect(input).toHaveValue('abc');
      expect(document.activeElement).toBe(input);
    }
  });

  it('mengetik angka pada field numerik tanpa kehilangan fokus', async () => {
    const user = userEvent.setup();
    render(<AdminFormHarness />);

    for (const label of ['Masa trial (hari)', 'Jumlah tagihan']) {
      const input = screen.getByRole('textbox', { name: label });
      await user.click(input);
      await user.keyboard('123');
      expect(input).toHaveValue('123');
      expect(document.activeElement).toBe(input);
    }
  });

  it('filter pencarian memakai debounce dan fokus tetap di input', async () => {
    const user = userEvent.setup();
    render(<AdminSearchHarness />);
    const input = screen.getByRole('textbox', { name: 'Cari tenant' });

    await user.click(input);
    await user.keyboard('abc');
    expect(input).toHaveValue('abc');
    expect(document.activeElement).toBe(input);
    expect(screen.getByTestId('debounced')).toHaveTextContent('');
    await waitFor(() => expect(screen.getByTestId('debounced')).toHaveTextContent('abc'), {
      timeout: 1_000,
    });
  });
});
