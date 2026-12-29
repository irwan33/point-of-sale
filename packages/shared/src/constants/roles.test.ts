import { describe, expect, it } from 'vitest';

import { STAFF_PERMISSIONS, STAFF_ROLES, STAFF_ROLE_TABS, roleCan } from './roles';

describe('financial report permissions', () => {
  it.each(STAFF_ROLES)('view_reports hanya untuk OWNER dan MANAGER (%s)', (role) => {
    const expected = role === 'OWNER' || role === 'MANAGER';
    expect(roleCan(role, 'view_reports')).toBe(expected);
  });

  it('role yang memiliki view_reports persis OWNER dan MANAGER', () => {
    const roles = STAFF_ROLES.filter((role) =>
      (STAFF_PERMISSIONS[role] as readonly string[]).includes('view_reports'),
    );

    expect(roles).toEqual(['OWNER', 'MANAGER']);
  });

  it.each(STAFF_ROLES)('manage_expenses hanya untuk OWNER dan MANAGER (%s)', (role) => {
    const expected = role === 'OWNER' || role === 'MANAGER';
    expect(roleCan(role, 'manage_expenses')).toBe(expected);
  });

  it.each(STAFF_ROLES)('manage_purchases hanya untuk OWNER dan MANAGER (%s)', (role) => {
    const expected = role === 'OWNER' || role === 'MANAGER';
    expect(roleCan(role, 'manage_purchases')).toBe(expected);
  });

  it.each(STAFF_ROLES)('manage_equity hanya untuk OWNER (%s)', (role) => {
    expect(roleCan(role, 'manage_equity')).toBe(role === 'OWNER');
  });

  it.each(STAFF_ROLES)('manage_fixed_assets hanya untuk OWNER (%s)', (role) => {
    expect(roleCan(role, 'manage_fixed_assets')).toBe(role === 'OWNER');
  });

  it.each(STAFF_ROLES)('manage_loans hanya untuk OWNER (%s)', (role) => {
    expect(roleCan(role, 'manage_loans')).toBe(role === 'OWNER');
  });

  it.each(STAFF_ROLES)('manage_cash_counts untuk OWNER dan MANAGER (%s)', (role) => {
    expect(roleCan(role, 'manage_cash_counts')).toBe(role === 'OWNER' || role === 'MANAGER');
  });

  it.each(STAFF_ROLES)('record_shipping_handover untuk OWNER, MANAGER, CASHIER (%s)', (role) => {
    expect(roleCan(role, 'record_shipping_handover')).toBe(role !== 'KITCHEN');
  });

  it.each(STAFF_ROLES)('manage_period_close hanya untuk OWNER (%s)', (role) => {
    expect(roleCan(role, 'manage_period_close')).toBe(role === 'OWNER');
  });

  it.each(STAFF_ROLES)('view_daily_closing untuk OWNER, MANAGER, CASHIER (%s)', (role) => {
    expect(roleCan(role, 'view_daily_closing')).toBe(role !== 'KITCHEN');
  });

  it.each(STAFF_ROLES)('refund_order untuk OWNER, MANAGER, CASHIER (%s)', (role) => {
    expect(roleCan(role, 'refund_order')).toBe(role !== 'KITCHEN');
  });

  it.each(STAFF_ROLES)('cancel_order untuk OWNER, MANAGER, CASHIER (%s)', (role) => {
    expect(roleCan(role, 'cancel_order')).toBe(role !== 'KITCHEN');
  });

  it.each(STAFF_ROLES)('toggle_outlet untuk OWNER, MANAGER, CASHIER (%s)', (role) => {
    expect(roleCan(role, 'toggle_outlet')).toBe(role !== 'KITCHEN');
  });

  it('tab Laporan tampil untuk kasir, tidak untuk dapur', () => {
    expect(STAFF_ROLE_TABS.CASHIER).toContain('rep');
    expect(STAFF_ROLE_TABS.KITCHEN).not.toContain('rep');
  });
});
