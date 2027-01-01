import type {
  IngredientStatus,
  OrderChannel,
  OrderStatus,
  OrderType,
  PaymentMethod,
  PaymentStatus,
  ProductModifierGroup,
  StaffRole,
  TableArea,
} from '@pos/shared';

export type ProductStockStatus = 'AVAILABLE' | 'LOW' | 'OUT' | 'SETUP';
export type ProductChannel = 'POS' | 'QR' | 'WEB';
export type ChannelSyncStatus = 'OK' | 'FAIL';
export type QrPaymentMode = 'BOTH' | 'CASHIER' | 'NOW';

export interface OperatingStatus {
  isOpen: boolean;
  todayCloseTime: string | null;
  nextOpeningText: string | null;
}

export interface StaffDto {
  id: string;
  tenantId: string;
  name: string;
  role: StaffRole;
  roleLabel: string;
  permissions: readonly string[];
  isActive: boolean;
  mustChangePin: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface PublicStaff {
  id: string;
  name: string;
  role: StaffRole;
  roleLabel: string;
}

export interface StoreSettings {
  taxName: string;
  taxRate: number;
  serviceRate: number;
  rounding: number;
  reservationMinutes: number;
  qrPaymentMode: QrPaymentMode;
  autoConfirmQr: boolean;
  maxPendingPerTable: number;
  etaStepMinutes: number;
  showEta: boolean;
  soundOnNewOrder: boolean;
  webEnabled: boolean;
  qrEnabled: boolean;
  hoursEnabled: boolean;
  outletClosed: boolean;
  paymentMethods: Record<PaymentMethod, boolean>;
}

export interface ReceiptSettings {
  header: string;
  footer: string;
  showLogo: boolean;
  showAddress: boolean;
  showPhone: boolean;
  paperWidth: string;
}

export interface StoreHour {
  id?: string;
  dayOfWeek: number;
  isOpen: boolean;
  openTime: string;
  closeTime: string;
}

export interface Holiday {
  id: string;
  date: string;
  note: string;
}

export interface StoreDto {
  id: string;
  name: string;
  slug: string;
  tagline: string;
  address: string;
  city: string;
  phone: string;
  email: string;
  timezone: string;
  logoUrl: string | null;
  createdAt: string;
  updatedAt: string;
  operatingStatus: OperatingStatus;
  settings: StoreSettings;
  receipt: ReceiptSettings;
  hours: StoreHour[];
  holidays: Holiday[];
}

export interface PublicStore {
  name: string;
  slug: string;
  tagline: string;
  address: string;
  city: string;
  phone: string;
  timezone: string;
  logoUrl: string | null;
  operatingStatus: OperatingStatus;
  channels: {
    qr: boolean;
    web: boolean;
  };
  hoursEnabled: boolean;
  qrPaymentMode: QrPaymentMode;
  showEta: boolean;
  etaStepMinutes: number;
  pricing: {
    taxName: string;
    taxRate: number;
    serviceRate: number;
    rounding: number;
  };
}

export interface PublicTable {
  id: string;
  name: string;
  area: TableArea;
  areaLabel: string;
}

export interface PublicStoreResponse {
  store: PublicStore;
  tables: PublicTable[];
}

export interface CategoryDto {
  id: string;
  name: string;
  sortOrder: number;
  productCount: number;
}

export interface IngredientUnit {
  id: string;
  name: string;
  conversionFactor: number;
}

export interface IngredientDto {
  id: string;
  name: string;
  baseUnit: string;
  costPerBaseUnit: number;
  minCostPerBaseUnit: number | null;
  maxCostPerBaseUnit: number | null;
  minStock: number;
  currentStock: number;
  reservedStock: number;
  available: number;
  status: IngredientStatus;
  statusLabel: string;
  isActive: boolean;
  units: IngredientUnit[];
  createdAt: string;
  updatedAt: string;
}

export interface StockMovementDto {
  id: string;
  ingredientId: string;
  ingredientName: string;
  baseUnit: string;
  type: string;
  typeLabel: string;
  quantity: number;
  isPhysical: boolean;
  reference: string;
  reason: string;
  actorName: string;
  orderId: string | null;
  createdAt: string;
}

export interface ModifierEffectDto {
  id?: string;
  mode: 'ADD' | 'REPLACE';
  quantity: number;
  ingredientId: string;
  ingredientName?: string;
  replacesIngredientId: string | null;
  replacesIngredientName?: string | null;
}

export interface ModifierDto {
  id: string;
  name: string;
  price: number;
  isActive: boolean;
  effects: ModifierEffectDto[];
  /** Grup pilihan (P-010); null/kosong = tanpa grup. */
  groupId?: string | null;
  sortOrder?: number;
  createdAt?: string;
  updatedAt?: string;
}

export interface ProductRecipeLine {
  ingredientId: string;
  ingredientName: string;
  baseUnit: string;
  quantity: number;
  costPerUnit: number;
  available: number;
}

export interface ProductLimitingIngredient {
  ingredientId: string;
  ingredientName: string;
  baseUnit: string;
  available: number;
  requiredPerUnit: number;
  capacity: number;
}

export interface ProductDto {
  id: string;
  name: string;
  description: string;
  category: {
    id: string;
    name: string;
    sortOrder?: number;
  };
  /** Kategori tambahan (mis. Favorite); kategori utama tetap `category`. */
  extraCategories?: { id: string; name: string; sortOrder?: number }[];
  price: number;
  imageUrl: string;
  isTracked: boolean;
  isActive: boolean;
  /** HPP manual (Rupiah bulat), null = belum diisi. */
  costPrice: number | null;
  stockQty: number | null;
  publishedChannels: Record<ProductChannel, boolean>;
  recipe: ProductRecipeLine[];
  modifiers: ModifierDto[];
  modifierGroups?: ProductModifierGroup[];
  /** Minimal grup lebih besar dari pilihan aktif terpasang: produk tidak bisa dijual. */
  modifiersIncomplete?: boolean;
  hpp: number | null;
  marginPercent: number | null;
  capacity: number | null;
  stockStatus: ProductStockStatus;
  limitingIngredient: ProductLimitingIngredient | null;
  createdAt: string;
  updatedAt: string;
}

export interface PublicProductDto {
  id: string;
  name: string;
  description: string;
  category: {
    id: string;
    name: string;
  };
  price: number;
  imageUrl: string;
  stockStatus: ProductStockStatus;
  available: boolean;
  capacity: number | null;
  modifiers: ModifierDto[];
  modifierGroups?: ProductModifierGroup[];
  modifiersIncomplete?: boolean;
}

export interface PublicMenuResponse {
  store: PublicStore;
  channel: 'QR' | 'WEB';
  table: PublicTable | null;
  session: {
    id: string;
    startedAt: string;
  } | null;
  categories: Array<{
    id: string;
    name: string;
    productCount: number;
  }>;
  products: PublicProductDto[];
}

export interface OrderItemModifierDto {
  id: string;
  modifierId: string | null;
  name: string;
  price: number;
  /** Salinan nama grup saat dipesan; null untuk baris lama atau pilihan tanpa grup. */
  groupName?: string | null;
}

export interface OrderItemDto {
  id: string;
  productId: string | null;
  name: string;
  unitPrice: number;
  quantity: number;
  note: string;
  lineTotal: number;
  createdAt: string;
  modifiers: OrderItemModifierDto[];
}

export interface PaymentDto {
  id: string;
  method: PaymentMethod;
  methodLabel: string;
  amount: number;
  status: PaymentStatus;
  statusLabel: string;
  reference: string | null;
  paidAt: string | null;
  createdAt: string;
}

export interface OrderStatusHistoryDto {
  id: string;
  fromStatus: OrderStatus | null;
  fromStatusLabel: string | null;
  toStatus: OrderStatus;
  toStatusLabel: string;
  actorName: string;
  note: string;
  createdAt: string;
}

export interface OrderIngredientLineDto {
  id: string;
  ingredientId: string;
  ingredientName: string;
  baseUnit: string;
  reservedQuantity: number;
  consumedQuantity: number;
  status: string;
}

export interface OrderDto {
  id: string;
  orderNo: string;
  idempotencyKey: string;
  channel: OrderChannel;
  channelLabel: string;
  type: OrderType;
  typeLabel: string;
  tableId: string | null;
  tableName: string | null;
  tableSessionId: string | null;
  customerName: string | null;
  customerPhone: string | null;
  note: string;
  subtotal: number;
  discountPercent: number;
  discountAmount: number;
  serviceAmount: number;
  taxAmount: number;
  /** Ongkir titipan kurir (Delivery); bukan bagian layanan/pajak, sudah termasuk di total. */
  shippingAmount: number;
  roundingAmount: number;
  hppAmount: number;
  total: number;
  status: OrderStatus;
  statusLabel: string;
  paymentStatus: PaymentStatus;
  paymentStatusLabel: string;
  paymentMethod: PaymentMethod | null;
  paymentMethodLabel: string | null;
  cancelReason: string | null;
  canConfirm: boolean;
  canCancel: boolean;
  canAdvance: boolean;
  nextStatus: OrderStatus | null;
  nextStatusLabel: string | null;
  reservationExpiresAt: string | null;
  createdAt: string;
  updatedAt: string;
  confirmedAt: string | null;
  cancelledAt: string | null;
  items: OrderItemDto[];
  payments: PaymentDto[];
  statusHistory: OrderStatusHistoryDto[];
  ingredientLines: OrderIngredientLineDto[];
}

export interface PublicOrderDto {
  id: string;
  orderNo: string;
  channel: OrderChannel;
  channelLabel: string;
  type: OrderType;
  typeLabel: string;
  tableName: string | null;
  customerName: string | null;
  note: string;
  subtotal: number;
  discountPercent: number;
  discountAmount: number;
  serviceAmount: number;
  taxAmount: number;
  roundingAmount: number;
  total: number;
  status: OrderStatus;
  statusLabel: string;
  paymentStatus: PaymentStatus;
  paymentStatusLabel: string;
  paymentMethod: PaymentMethod | null;
  paymentMethodLabel: string | null;
  canCancel: boolean;
  createdAt: string;
  updatedAt: string;
  confirmedAt: string | null;
  cancelledAt: string | null;
  reservationExpiresAt: string | null;
  items: OrderItemDto[];
  payments: PaymentDto[];
  statusHistory: OrderStatusHistoryDto[];
}

export interface OrderSummaryDto {
  id: string;
  orderNo: string;
  channel: OrderChannel;
  channelLabel: string;
  type: OrderType;
  typeLabel: string;
  tableName: string | null;
  customerName: string | null;
  customerPhone: string | null;
  total: number;
  status: OrderStatus;
  statusLabel: string;
  paymentStatus: PaymentStatus;
  paymentStatusLabel: string;
  paymentMethod: PaymentMethod | null;
  paymentMethodLabel: string | null;
  itemSummary: string;
  /** Item tambahan yang belum diantar (setelah pesanan terakhir Siap/Selesai); null bila tidak ada. */
  pendingItemSummary: string | null;
  itemCount: number;
  lineCount: number;
  createdAt: string;
}

export interface TableDto {
  id: string;
  name: string;
  area: TableArea;
  areaLabel: string;
  isActive: boolean;
  token: string | null;
  url: string | null;
  session: {
    id: string;
    status: string;
    startedAt: string;
    endedAt: string | null;
  } | null;
  status: {
    code: string;
    label: string;
  };
  orderCount: number;
  pendingConfirmationCount: number;
  unpaidTotal: number;
  /** Pesanan yang sedang berjalan (sesi terbuka atau belum dibayar) dan totalnya. */
  currentOrderCount: number;
  currentTotal: number;
  requests: Array<{
    id: string;
    type: 'WAITER' | 'BILL';
    typeLabel: string;
    createdAt: string;
  }>;
  createdAt: string;
  updatedAt: string;
}

export interface ServiceRequestDto {
  id: string;
  tableId: string;
  tableName: string;
  tableSessionId: string | null;
  type: 'WAITER' | 'BILL';
  typeLabel: string;
  status: 'PENDING' | 'DONE';
  createdAt: string;
  handledAt: string | null;
}

export interface DashboardData {
  kpis: {
    revenueToday: number;
    paidCount: number;
    activeOrders: number;
    badProducts: number;
    paymentMethods: Array<{ method: string; label: string; count: number }>;
  };
  activeOrders: OrderSummaryDto[];
  pendingOrders: OrderDto[];
  lowIngredients: IngredientDto[];
  badProducts: Array<{
    id: string;
    name: string;
    categoryName: string;
    reason: string;
  }>;
  serviceRequests: Array<{
    id: string;
    tableId: string;
    tableName: string;
    type: 'WAITER' | 'BILL';
    typeLabel: string;
    createdAt: string;
  }>;
}

export interface IngredientAuditMovement {
  id: string;
  date: string;
  type: string;
  typeLabel: string;
  quantity: number;
  unit: string;
  unitCost: number | null;
  value: number | null;
  runningAverage: number;
  reference: string;
  reason: string;
  inputUnit: string | null;
  inputQuantity: number | null;
  inputUnitCost: number | null;
  inputLineTotal: number | null;
}

export interface IngredientCostAuditItem {
  id: string;
  name: string;
  baseUnit: string;
  currentCost: number;
  currentStock: number;
  units: Array<{ name: string; conversionFactor: number }>;
  minCostPerBaseUnit: number | null;
  maxCostPerBaseUnit: number | null;
  outsideCostBounds: boolean;
  anomaly: boolean;
  replayedCost: number;
  costDifference: number;
  costMismatch: boolean;
  purchaseSpikes: Array<{
    date: string;
    reference: string;
    previousUnitCost: number;
    unitCost: number;
    ratio: number;
  }>;
  movements: IngredientAuditMovement[];
}

export interface IngredientCostAuditResponse {
  generatedAt: string;
  timezone: string;
  ingredients: IngredientCostAuditItem[];
  anomalies: IngredientCostAuditItem[];
  ingredientsWithoutCostBounds: Array<{
    id: string;
    name: string;
    baseUnit: string;
    currentCost: number;
  }>;
  purchaseSpikes: Array<{
    ingredientId: string;
    ingredientName: string;
    date: string;
    reference: string;
    previousUnitCost: number;
    unitCost: number;
    ratio: number;
  }>;
  costMismatches: IngredientCostAuditItem[];
  productsWithoutRecipe: Array<{
    id: string;
    name: string;
    orderCount: number;
    affectedRevenue: number;
  }>;
  productsWithUntrackedRecipe: Array<{
    id: string;
    name: string;
  }>;
  zeroHppOrders: Array<{
    id: string;
    orderNo: string;
    total: number;
    createdAt: string;
  }>;
}

export interface HppBackfillDryRunResponse {
  generatedAt: string;
  dryRun: boolean;
  orders: Array<{
    orderId: string;
    orderNo: string;
    confirmedAt: string | null;
    oldHpp: number;
    newHpp: number;
    difference: number;
  }>;
  summary: {
    orderCount: number;
    oldHpp: number;
    newHpp: number;
    difference: number;
    grossProfitImpact: number;
    inventoryImpact: number;
    note: string;
  };
}

export interface PeriodCloseDto {
  id: string;
  yearMonth: string;
  closedAt: string;
  closedByName: string | null;
  note: string;
  isClosed: boolean;
  reopenedAt: string | null;
  reopenedByName: string | null;
  reopenReason: string | null;
}

export interface CashCountDto {
  id: string;
  date: string;
  source: string;
  sourceLabel: string;
  countedAmount: number;
  systemAmount: number;
  difference: number;
  status: 'MATCH' | 'DIFF';
  note: string;
  adjustmentExpenseId: string | null;
  adjustmentOtherIncomeId: string | null;
  createdByName: string | null;
  createdAt: string;
  voidedAt: string | null;
  voidedByName: string | null;
  voidReason: string | null;
}

export interface FixedAssetDto {
  id: string;
  name: string;
  acquisitionDate: string;
  cost: number;
  usefulLifeMonths: number;
  salvageValue: number;
  method: string;
  fundingSource: string;
  fundingSourceLabel: string;
  status: string;
  statusLabel: string;
  loan: { id: string; lender: string } | null;
  equityEntry: { id: string; type: string; amount: number; voidedAt: string | null } | null;
  monthlyDepreciation: number;
  accumulatedDepreciation: number;
  netBookValue: number;
  createdById: string | null;
  createdByName: string | null;
  createdAt: string;
  voidedAt: string | null;
  voidedById: string | null;
  voidedByName: string | null;
  voidReason: string | null;
}

export interface LoanPaymentDto {
  id: string;
  date: string;
  principalAmount: number;
  interestAmount: number;
  method: string;
  installmentId: string | null;
  varianceAmount: number;
  createdAt: string;
}

export interface LoanInstallmentDto {
  id: string;
  dueDate: string;
  principalAmount: number;
  interestAmount: number;
  status: string;
  paidPrincipal: number;
  paidInterest: number;
}

export interface LoanDto {
  id: string;
  lender: string;
  principal: number;
  disbursementDate: string;
  annualRatePercent: number;
  tenorMonths: number;
  installmentMethod: string;
  accrueInterest: boolean;
  status: string;
  statusLabel: string;
  paidPrincipal: number;
  outstandingPrincipal: number;
  paidInterest: number;
  currentPortion: number | null;
  createdById: string | null;
  createdByName: string | null;
  createdAt: string;
  voidedAt: string | null;
  voidedById: string | null;
  voidedByName: string | null;
  voidReason: string | null;
  payments: LoanPaymentDto[];
  installments: LoanInstallmentDto[];
}

export interface OwnerEquityEntryDto {
  id: string;
  date: string;
  type: string;
  typeLabel: string;
  amount: number;
  paymentMethod: string;
  paymentMethodLabel: string;
  description: string;
  createdById: string | null;
  createdByName: string | null;
  createdAt: string;
  voidedAt: string | null;
  voidedById: string | null;
  voidedByName: string | null;
  voidReason: string | null;
}

export interface OwnerEquityListResponse {
  items: OwnerEquityEntryDto[];
  openingBalanceValue: number;
  openingBalanceApplied: { id: string; amount: number } | null;
}

export interface SupplierDto {
  id: string;
  name: string;
  contact: string;
  createdAt: string;
  updatedAt: string;
}

export interface PurchaseItemDto {
  id: string;
  ingredientId: string;
  ingredientName: string;
  baseUnit: string;
  quantity: number;
  unit: string;
  unitCost: number;
  lineTotal: number;
}

export interface PurchasePaymentDto {
  id: string;
  date: string;
  amount: number;
  method: string;
  methodLabel: string;
  createdById: string | null;
  createdByName: string | null;
  createdAt: string;
}

export interface PurchaseDto {
  id: string;
  date: string;
  reference: string | null;
  status: string;
  statusLabel: string;
  totalAmount: number;
  paidAmount: number;
  refundedAmount: number;
  netPaidAmount: number;
  remainingAmount: number;
  supplier: SupplierDto;
  createdById: string | null;
  createdByName: string | null;
  createdAt: string;
  voidedAt: string | null;
  voidedById: string | null;
  voidedByName: string | null;
  voidReason: string | null;
  items: PurchaseItemDto[];
  payments: PurchasePaymentDto[];
  refunds: PurchasePaymentDto[];
}

export interface PurchaseListResponse {
  items: PurchaseDto[];
  summary: {
    totalAmount: number;
    paidAmount: number;
    outstanding: number;
  };
}

export interface ExpenseDto {
  id: string;
  date: string;
  category: string;
  categoryLabel: string;
  description: string;
  amount: number;
  paymentMethod: string;
  paymentMethodLabel: string;
  createdById: string | null;
  createdByName: string | null;
  createdAt: string;
  voidedAt: string | null;
  voidedById: string | null;
  voidedByName: string | null;
  voidReason: string | null;
}

export interface ExpenseCategoryTotal {
  category: string;
  categoryLabel: string;
  count: number;
  amount: number;
}

export interface ExpenseListResponse {
  items: ExpenseDto[];
  totals: ExpenseCategoryTotal[];
}

export interface RevenuePoint {
  key: string;
  label: string;
  revenue: number;
  orderCount: number;
}

export interface BusinessesRevenue {
  totalToday: number;
  totalMonth: number;
  businesses: Array<{
    slug: string;
    name: string;
    current: boolean;
    outlets: number;
    revenueToday: number;
    revenueMonth: number;
    paidToday: number;
  }>;
}

export interface RevenueSeries {
  daily: RevenuePoint[];
  monthly: RevenuePoint[];
  totalToday: number;
  totalMonth: number;
  paidToday: number;
}

export interface FinancialReportMeta {
  from: string;
  to: string;
  asOf: string;
  timezone: string;
  generatedAt: string;
  periodOngoing: boolean;
  reconciliation: { id: string; date: string; difference: number } | null;
  periodClosed: { yearMonth: string; closedAt: string } | null;
  notes: string[];
}

export interface FinancialIncomeStatement {
  revenue: {
    beverages: number;
    food: number;
    otherIncome: number;
    refundPriorPeriod: number;
    total: number;
  };
  cogs: number;
  grossProfit: number;
  expenses: {
    salaries: number;
    rent: number;
    utilities: number;
    depreciation: number;
    other: number;
    total: number;
  };
  interestExpense: number;
  legacyManualDepreciationCount: number;
  zeroHppOrderCount: number;
  zeroHppRevenue: number;
  netProfit: number;
  grossMargin: number;
  netMargin: number;
  expenseDataAvailable: boolean;
}

export interface FinancialBalanceSheet {
  asOf: string;
  assets: {
    current: { cash: number; inventory: number; total: number };
    fixed: {
      equipment: number;
      accumulatedDepreciation: number;
      netBookValue: number;
      total: number;
    };
    total: number;
  };
  liabilities: {
    tradePayable: number;
    bankLoan: number;
    shortTerm: number | null;
    longTerm: number;
    unclassified: number;
    interestPayable: number;
    /** Titipan ongkir yang belum diserahkan ke kurir (P-011b). */
    shippingDeposit: number;
    currentPortion: number | null;
    total: number;
  };
  equity: { ownerCapital: number; retainedEarnings: number; total: number };
  totalLiabilitiesAndEquity: number;
  isBalanced: boolean;
  difference: number;
  equityStatus: 'READY';
  causes: string[];
  negativeCash: boolean;
  depreciationWarning: boolean;
  openingBalancePending: boolean;
}

export interface FinancialCashFlow {
  operating: {
    receipts: number;
    /** Ongkir yang dibayar pelanggan: titipan kurir, bukan penjualan (P-011b). */
    shippingReceived: number;
    shippingHandedOver: number;
    supplierPayments: number;
    /** Biaya kategori BELANJA_BAHAN (BASIC). */
    rawMaterials: number;
    salaries: number;
    other: number;
    interest: number;
    total: number;
  };
  investing: { equipmentPurchase: number; equipmentSale: number; total: number };
  financing: {
    debtReceived: number;
    debtPaid: number;
    capitalContribution: number;
    drawings: number;
    total: number;
  };
  netChange: number;
  /** null pada paket tanpa Neraca (BASIC): hanya arus kas bersih periode. */
  openingCash: number | null;
  closingCash: number | null;
  balanceSheetCash: number | null;
  cashAtPeriodEnd: number | null;
  isReconciled: boolean | null;
  supplierPaymentsAvailable: boolean;
  receivablesChange: number;
}

export interface FinancialReport {
  meta: FinancialReportMeta;
  income: FinancialIncomeStatement;
  /** null pada paket tanpa Neraca (BASIC). */
  balance: FinancialBalanceSheet | null;
  cashflow: FinancialCashFlow;
}

export interface ChannelSyncDto {
  id: string;
  channel: ProductChannel;
  channelLabel: string;
  status: ChannelSyncStatus;
  statusLabel: string;
  lastSyncedAt: string | null;
  updatedAt: string;
}

export interface AuditLogDto {
  id: string;
  actorStaffId: string | null;
  actorName: string;
  action: string;
  entityType: string;
  entityId: string | null;
  metadata: unknown;
  createdAt: string;
}

export interface ReportSummary {
  orderCount: number;
  confirmedCount: number;
  revenue: number;
  hpp: number;
  grossProfit: number;
}

export interface SalesByChannelRow {
  channel: OrderChannel;
  channelLabel: string;
  orderCount: number;
  total: number;
  paidTotal: number;
}

export interface TopProductRow {
  name: string;
  quantity: number;
}

export interface DailyClosing {
  date: string;
  totalAmount: number;
  transactions: number;
  unpaidCount: number;
  firstOrderAt: string | null;
  items: number;
  adjustment: number;
  methods: Array<{ method: 'QRIS' | 'CASH' | 'CARD' | 'COMPLIMENT'; label: string; amount: number; items: number; transactions: number }>;
  rows: Array<{
    name: string;
    category: string;
    unitPrice: number;
    imageUrl: string;
    quantity: number;
    subtotal: number;
    cells: Record<'QRIS' | 'CASH' | 'CARD' | 'COMPLIMENT', { amount: number; quantity: number }>;
  }>;
}

export interface WasteRow {
  id: string;
  ingredientId: string;
  ingredientName: string;
  baseUnit: string;
  type: string;
  typeLabel: string;
  quantity: number;
  reason: string;
  actorName: string;
  createdAt: string;
}

export interface IngredientUsageRow {
  ingredientId: string;
  ingredientName: string;
  baseUnit: string;
  used: number;
}

export interface StockReconciliationRow {
  ingredientId: string;
  ingredientName: string;
  baseUnit: string;
  book: number;
  physical: number;
  status: 'OK' | 'DIFF';
}

export interface TableQrDto {
  id: string;
  name: string;
  url: string | null;
  dataUrl: string | null;
}

export interface ReceiptResponse {
  order: OrderDto;
  store: {
    name: string;
    address: string;
    city: string;
    phone: string;
    email: string;
    logoUrl: string | null;
  };
  receipt: ReceiptSettings | null;
  printedAt: string;
}

export interface PublicOrderListResponse {
  orders: PublicOrderDto[];
}
