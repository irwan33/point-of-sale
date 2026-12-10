import { withConnectionLimit } from '@pos/db';
import { describe, expect, it } from 'vitest';

describe('batas pool koneksi database', () => {
  it('menambah connection_limit=3 tanpa merusak password ter-encode', () => {
    expect(withConnectionLimit('mysql://u:p%40%2A@h:3306/db', '3')).toBe(
      'mysql://u:p%40%2A@h:3306/db?connection_limit=3',
    );
  });

  it('tidak menimpa connection_limit yang sudah ada dan membiarkan URL kosong', () => {
    expect(withConnectionLimit('mysql://u:p@h/db?connection_limit=9', '3')).toBe(
      'mysql://u:p@h/db?connection_limit=9',
    );
    expect(withConnectionLimit(undefined, '3')).toBeUndefined();
  });
});
