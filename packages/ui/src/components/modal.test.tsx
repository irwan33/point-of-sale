import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it } from 'vitest';

import { Input } from './input';
import { Modal } from './modal';

function Harness({ labels }: { labels: string[] }) {
  const [open, setOpen] = useState(true);
  const [values, setValues] = useState<Record<string, string>>({});

  return (
    <Modal open={open} onClose={() => setOpen(false)} title="Form uji">
      <div className="space-y-2">
        {labels.map((label) => (
          <Input
            key={label}
            aria-label={label}
            value={values[label] ?? ''}
            onChange={(event) =>
              setValues((current) => ({ ...current, [label]: event.target.value }))
            }
          />
        ))}
      </div>
    </Modal>
  );
}

describe('Modal focus', () => {
  it('tidak kehilangan fokus saat mengetik abc pada field utama', async () => {
    const labels = [
      'Beban',
      'Pembelian supplier',
      'Pembelian item',
      'Modal dan Prive',
      'Aset Tetap',
      'Pinjaman dan angsuran',
      'Kas Fisik',
      'Penutupan Periode',
      'Inventory restock',
      'Batas biaya bahan',
      'PIN',
    ];
    const user = userEvent.setup();
    render(<Harness labels={labels} />);

    for (const label of labels) {
      const input = screen.getByLabelText(label);
      await user.click(input);
      await user.keyboard('abc');
      expect(input).toHaveValue('abc');
      expect(document.activeElement).toBe(input);
    }
  });
});
