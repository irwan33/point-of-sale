import { render, screen } from '@testing-library/react';
import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';

import { Button } from './button';
import { Input } from './input';
import { Table, Td, Th, Tr } from './table';

const require = createRequire(import.meta.url);
const fontScale = require('../../../config/tailwind/font-scale.cjs') as (api: {
  addUtilities: (utilities: Record<string, Record<string, string>>) => void;
}) => void;

describe('skala font dan kontrol', () => {
  it('menaikkan setiap ukuran teks tepat 2px', () => {
    const utilities: Record<string, Record<string, string>> = {};
    fontScale({ addUtilities: (value) => Object.assign(utilities, value) });

    expect(utilities['.text-\\[10px\\]']).toEqual({ fontSize: '12px', lineHeight: '1.4' });
    expect(utilities['.text-\\[16px\\]']).toEqual({ fontSize: '18px', lineHeight: '1.4' });
    expect(utilities['.text-\\[22px\\]']).toEqual({ fontSize: '24px', lineHeight: '1.4' });
  });

  it('Button, Input, dan tabel laporan memakai ukuran baru', () => {
    render(
      <div>
        <Button size="sm">Simpan</Button>
        <Button size="md">Batal</Button>
        <Button size="icon" aria-label="Tutup">×</Button>
        <Input aria-label="Beban" />
        <Table>
          <thead>
            <tr>
              <Th align="right">Nilai</Th>
            </tr>
          </thead>
          <tbody>
            <Tr>
              <Td align="right">1.234.000</Td>
            </Tr>
          </tbody>
        </Table>
      </div>,
    );

    expect(screen.getByRole('button', { name: 'Simpan' })).toHaveClass('h-[30px]');
    expect(screen.getByRole('button', { name: 'Batal' })).toHaveClass('h-[38px]');
    expect(screen.getByRole('button', { name: 'Tutup' })).toHaveClass('h-[30px]', 'w-[30px]');
    expect(screen.getByLabelText('Beban')).toHaveClass('min-h-[38px]');
    expect(screen.getByText('Nilai')).toHaveClass('text-right');
    expect(screen.getByText('1.234.000')).toHaveClass('text-right');
  });
});
