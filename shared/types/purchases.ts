import type { TranslatableField } from './i18n';
import type { SalesInvoiceItem } from './sales';
export type PurchaseDocStatus = 'DRAFT' | 'POSTED' | 'CANCELLED';

export type PurchasePaymentStatus = 'UNPAID' | 'PARTIALLY_PAID' | 'PAID';

export type PurchaseReturnStatus = 'NONE' | 'PARTIALLY_RETURNED' | 'FULLY_RETURNED';

export type ExpenseType = 'TRANSPORT' | 'CUSTOMS' | 'BROKER' | 'INSURANCE' | 'OTHER';

export type ExpenseAllocationMethod = 'BY_AMOUNT' | 'BY_QUANTITY' | 'BY_WEIGHT';

/** Mirrors the Prisma enum ReturnDocStatus. */
export type ReturnDocStatus = 'DRAFT' | 'UNDER_REVIEW' | 'POSTED' | 'CANCELLED';

export interface PurchaseReceiptItem {
  id: string;
  receiptId: string;
  productId: string;
  quantity: number;
  weight: number;
  unitPrice: number;
  discount: number;
  vatRate: number;
  vatAmount: number;
  totalPrice: number;
  allocatedExpenses: number;
  landedCost: number;
  /** Quantity already returned to the supplier. */
  returnedQuantity: number;
  product?: {
    id: string;
    name: TranslatableField;
    sku: string;
    unitOfMeasure: string;
    weight?: number;
    type?: string;
  };
}

export interface PurchaseExpense {
  id: string;
  tenantId: string;
  receiptId: string;
  expenseType: ExpenseType;
  supplierId?: string;
  amount: number;
  currency: string;
  allocationMethod: ExpenseAllocationMethod;
  comment?: string;
  createdAt: string;
  receipt?: PurchaseReceipt;
  supplier?: {
    id: string;
    name: string;
  };
}

export interface PurchaseReceipt {
  id: string;
  tenantId: string;
  docNumber: string;
  docDate: string;
  counterpartyId: string;
  warehouseId: string;
  currency: string;
  exchangeRate: number;
  contractNumber?: string;
  contractDate?: string;
  comment?: string;
  status: PurchaseDocStatus;
  paymentStatus: PurchasePaymentStatus;
  returnStatus: PurchaseReturnStatus;
  subtotalAmount: number;
  discountAmount: number;
  vatAmount: number;
  additionalExpensesTotal: number;
  totalAmount: number;
  paidAmount: number;
  gtdNumber?: string;
  gtdDate?: string;
  customsPost?: string;
  supplierDocNumber?: string | null;
  supplierDocDate?: string | null;
  paymentDueDate?: string | null;
  sourceFileName?: string | null;
  sourceFileHash?: string | null;
  createdById?: string;
  postedById?: string;
  postedAt?: string;
  createdAt: string;
  updatedAt: string;
  counterparty?: {
    id: string;
    name: string;
    inn?: string;
    phone?: string;
  };
  warehouse?: {
    id: string;
    name: TranslatableField;
  };
  createdBy?: {
    id: string;
    firstName: string;
    lastName: string;
  };
  items?: PurchaseReceiptItem[];
  expenses?: PurchaseExpense[];
  returns?: PurchaseReturn[];
}

export type BatchConsumerType =
  | 'SALES_INVOICE'
  | 'PRODUCTION'
  | 'STOCK_TRANSFER'
  | 'INVENTORY_DOCUMENT'
  | 'PURCHASE_RETURN'
  | 'UNKNOWN';

export interface PurchaseReceiptConsumer {
  type: BatchConsumerType;
  documentId: string | null;
  documentNumber: string | null;
  documentDate: string | null;
  status: string | null;
  docType?: string | null;
  productId: string;
  productName: TranslatableField | string | null;
  quantity: number;
  href: string | null;
  /** True when the consuming document type supports cancellation directly in the app. */
  cancellable: boolean;
}

export interface PurchaseReceiptDependencies {
  hasUsedBatches: boolean;
  usedItems: {
    productId: string;
    productName: TranslatableField | string | null;
    usedQuantity: number;
  }[];
  consumers: PurchaseReceiptConsumer[];
}

export interface PurchaseReturnItem {
  id: string;
  returnId: string;
  productId: string;
  quantity: number;
  unitPrice: number;
  vatRate?: number;
  vatAmount?: number;
  totalPrice: number;
  product?: {
    id: string;
    name: TranslatableField;
    sku: string;
    type?: string;
  };
}

export interface PurchaseReturn {
  id: string;
  tenantId: string;
  returnNumber: string;
  returnDate: string;
  receiptId?: string;
  counterpartyId: string;
  warehouseId: string;
  currency: string;
  /** UZS per unit of `currency`; a receipt-linked return carries the receipt's rate. */
  exchangeRate: number;
  actNumber?: string;
  reason?: string;
  comment?: string;
  status: ReturnDocStatus;
  totalAmount: number;
  createdAt: string;
  counterparty?: {
    id: string;
    name: string;
  };
  warehouse?: {
    id: string;
    name: TranslatableField;
  };
  receipt?: PurchaseReceipt;
  items?: PurchaseReturnItem[];
}

export interface CurrencyStatItem {
  currency: string;
  amount: number;
}

export interface PurchaseSummaryStats {
  monthlyPurchasesTotal: number;
  monthlyPurchasesCount: number;
  totalSupplierDebt: number;
  suppliersWithDebtCount: number;
  monthlyReturnsTotal: number;
  monthlyReturnsCount: number;
  activeSuppliersCount: number;
  currency?: string;
  monthlyPurchasesByCurrency?: CurrencyStatItem[];
  totalSupplierDebtByCurrency?: CurrencyStatItem[];
  monthlyReturnsByCurrency?: CurrencyStatItem[];
}

export interface AdditionalExpenseItem {
  id: string;
  expenseId: string;
  receiptItemId: string;
  productId: string;
  initialLandedCost: number;
  allocatedAmount: number;
  newLandedCost: number;
  soldQuantity: number;
  remainingQuantity: number;
  /** UZS. */
  cogsAdjustment: number;
  // Conversion snapshot (see convertAndAllocate). NULL on drafts saved before
  // it existed: such a draft must be saved again before posting.
  originalCurrency?: string | null;
  expenseRate?: number | null;
  receiptRate?: number | null;
  rateDate?: string | null;
  rateSource?: ExpenseRateSource | null;
  /** Share in the receipt currency. */
  receiptAmount?: number | null;
  /** Share in UZS. */
  baseAmount?: number | null;
  /** Receipt currency, per unit. */
  receiptUnitDelta?: number | null;
  /** UZS, per unit. */
  baseUnitDelta?: number | null;
  product?: {
    id: string;
    name: TranslatableField;
    sku: string;
    unitOfMeasure: string;
    weight?: number;
  };
  receiptItem?: PurchaseReceiptItem;
}

export interface AdditionalExpense {
  id: string;
  tenantId: string;
  docNumber: string;
  docDate: string;
  status: PurchaseDocStatus;
  expenseType: ExpenseType;
  counterpartyId: string;
  receiptId: string;
  amount: number;
  currency: string;
  exchangeRate: number;
  vatRate: number;
  vatAmount: number;
  allocationMethod: ExpenseAllocationMethod;
  isPaid: boolean;
  cashAccountId?: string;
  comment?: string;
  createdById?: string;
  postedById?: string;
  postedAt?: string;
  createdAt: string;
  updatedAt: string;
  counterparty?: {
    id: string;
    name: string;
    phone?: string;
    inn?: string;
  };
  receipt?: PurchaseReceipt;
  cashAccount?: {
    id: string;
    name: TranslatableField;
    currency: string;
  };
  createdBy?: {
    id: string;
    firstName: string;
    lastName: string;
  };
  postedBy?: {
    id: string;
    firstName: string;
    lastName: string;
  };
  items?: AdditionalExpenseItem[];
}

export interface BatchConsumption {
  id: string;
  tenantId: string;
  salesInvoiceItemId: string;
  batchId: string;
  quantity: number;
  unitCost: number;
  createdAt: string;
  salesInvoiceItem?: SalesInvoiceItem;
  batch?: { id: string };
}

export type ExpenseRateSource = 'SAME_CURRENCY' | 'DOCUMENT';

/** One allocation line; each amount is labelled with its currency. */
export interface AllocationPreviewItem {
  receiptItemId: string;
  productId: string;
  productName: TranslatableField;
  sku: string;
  unitOfMeasure: string;
  quantity: number;
  unitPrice: number;
  totalPrice: number;
  weight: number;
  /** Receipt currency, per unit. */
  initialLandedCost: number;
  /** Share in the expense currency. */
  allocatedAmount: number;
  /** Share in the receipt currency. */
  receiptAmount: number;
  /** Share in UZS. */
  baseAmount: number;
  /** Receipt currency, per unit. */
  receiptUnitDelta: number;
  /** UZS, per unit. */
  baseUnitDelta: number;
  /** Receipt currency, per unit. */
  newLandedCost: number;
  costIncreasePercent: number;
  soldQuantity: number;
  remainingQuantity: number;
  /** UZS. */
  cogsAdjustment: number;
  /** UZS. */
  stockAdjustment: number;
}

export interface AllocationPreviewResult {
  allocationMethod: ExpenseAllocationMethod;
  /** Expense currency. */
  currency: string;
  receiptCurrency: string;
  baseCurrency: 'UZS';
  expenseRate: number;
  receiptRate: number;
  rateDate: string;
  rateSource: ExpenseRateSource;
  /** Totals; each column of items adds up to its total exactly. */
  expenseAmount: number;
  receiptTotal: number;
  baseTotal: number;
  remainderReceiptItemId: string;
  items: AllocationPreviewItem[];
}

