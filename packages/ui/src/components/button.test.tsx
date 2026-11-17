import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { Button } from './button';

describe('Button', () => {
  it('renders its label and handles clicks', () => {
    const handleClick = vi.fn();
    render(<Button onClick={handleClick}>Simpan</Button>);

    const button = screen.getByRole('button', { name: 'Simpan' });
    fireEvent.click(button);

    expect(button).toHaveTextContent('Simpan');
    expect(handleClick).toHaveBeenCalledTimes(1);
  });

  it('is disabled when the disabled prop is set', () => {
    render(<Button disabled>Hapus</Button>);

    expect(screen.getByRole('button', { name: 'Hapus' })).toBeDisabled();
  });
});
