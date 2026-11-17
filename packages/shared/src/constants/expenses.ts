export const EXPENSE_CATEGORIES = ['GAJI', 'SEWA', 'UTILITAS', 'PENYUSUTAN', 'LAINNYA'] as const;

export type ExpenseCategory = (typeof EXPENSE_CATEGORIES)[number];

export const EXPENSE_CATEGORY_LABELS: Record<ExpenseCategory, string> = {
  GAJI: 'Gaji',
  SEWA: 'Sewa',
  UTILITAS: 'Utilitas',
  PENYUSUTAN: 'Penyusutan',
  LAINNYA: 'Beban lainnya',
};

export const EXPENSE_PAYMENT_METHODS = ['CASH', 'TRANSFER', 'LAINNYA'] as const;

export type ExpensePaymentMethod = (typeof EXPENSE_PAYMENT_METHODS)[number];

export const EXPENSE_PAYMENT_METHOD_LABELS: Record<ExpensePaymentMethod, string> = {
  CASH: 'Tunai',
  TRANSFER: 'Transfer',
  LAINNYA: 'Lainnya',
};

export const EXPENSE_OLD_EDIT_DAYS = 7;
