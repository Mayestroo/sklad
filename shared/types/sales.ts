import { Product } from './inventory';
import type { TranslatableField } from './i18n';

export type CounterpartyType =
  | 'CUSTOMER'
  | 'SUPPLIER'
  | 'BOTH'
  | 'SALES_AGENT'
  | 'DEALER';
export type SalesDocStatus = 'DRAFT' | 'POSTED' | 'CANCELLED';
export type SalesPaymentStatus = 'UNPAID' | 'PARTIALLY_PAID' | 'PAID';
export type SalesReturnStatus = 'NONE' | 'PARTIALLY_RETURNED' | 'FULLY_RETURNED';
export type SalesDispatchStatus = 'NOT_SHIPPED' | 'SHIPPED';
export type SalesReturnDocStatus = 'DRAFT' | 'POSTED' | 'CANCELLED';
export type SalesExpenseType =
  | 'DELIVERY'
  | 'LOADING'
  | 'COMMISSION'
  | 'MARKETING'
  | 'PACKAGING'
  | 'OTHER';

export interface SalesExpense {
  id: string;
  tenantId: string;
  docNumber: string;
  docDate: string;
  status: SalesDocStatus;
  expenseType: SalesExpenseType;
  counterpartyId?: string | null;
  invoiceId?: string | null;
  amount: number;
  currency: string;
  exchangeRate: number;
  vatRate: number;
  vatAmount: number;
  isPaid: boolean;
  cashAccountId?: string | null;
  comment?: string | null;
  createdById?: string | null;
  postedById?: string | null;
  postedAt?: string | null;
  createdAt: string;
  updatedAt: string;
  counterparty?: { id: string; name: string } | null;
  invoice?: { id: string; invoiceNumber: string; currency: string; totalAmount: number } | null;
  cashAccount?: { id: string; name: TranslatableField; currency: string; accountType: string } | null;
  createdBy?: { id: string; firstName: string; lastName: string } | null;
  postedBy?: { id: string; firstName: string; lastName: string } | null;
}
export type PaymentMethod = 'CASH' | 'BANK_TRANSFER' | 'CARD' | 'CLICK' | 'PAYME';
export type DealStageSlug = 'LEAD' | 'QUALIFICATION' | 'PROPOSAL' | 'NEGOTIATION' | 'WON' | 'LOST';

export interface Counterparty {
  id: string;
  tenantId: string;
  type: CounterpartyType;
  name: string;
  inn: string | null;          // STIR (9 digits in UZ)
  mfo: string | null;          // MFO (5 digits)
  bankAccount: string | null;
  bankName: string | null;
  phone: string | null;
  email: string | null;
  address: string | null;
  balancesByCurrency?: CounterpartyBalanceByCurrency[];
  createdAt: string;
  updatedAt: string;
}

export interface CounterpartyBalanceByCurrency {
  currency: string;
  customerDebt: number;
  supplierDebt: number;
  netBalance: number;
}

export interface SalesInvoiceItem {
  id: string;
  invoiceId: string;
  productId: string;
  quantity: number;
  unitPrice: number;
  discount: number;
  vatRate: number;
  vatAmount: number;
  totalPrice: number;
  unitCogs: number;
  lineCogs: number;
  lineGrossProfit: number;
  isBelowCost: boolean;
  product?: Product;
}

export interface SalesInvoice {
  id: string;
  tenantId: string;
  warehouseId: string;
  counterpartyId: string;
  invoiceNumber: string;
  status: SalesDocStatus;
  paymentStatus: SalesPaymentStatus;
  returnStatus: SalesReturnStatus;
  dispatchStatus?: SalesDispatchStatus;
  invoiceDate: string;
  currency: string;
  exchangeRate: number;
  contractNumber?: string;
  contractDate?: string;
  paymentTerms?: string;
  comment?: string;
  subtotalAmount: number;
  discountAmount: number;
  vatAmount: number;
  additionalChargeAmount: number;
  additionalChargeVatRate: number;
  additionalChargeVatAmount: number;
  totalAmount: number;
  paidAmount: number;
  totalCogs: number;
  grossProfit: number;
  createdById?: string;
  postedById?: string;
  postedAt?: string;
  dispatchedById?: string | null;
  dispatchedAt?: string | null;
  createdAt: string;
  updatedAt: string;
  counterparty?: Counterparty;
  warehouse?: {
    id: string;
    name: TranslatableField;
  };
  createdBy?: {
    id: string;
    firstName: string;
    lastName: string;
  };
  dispatchedBy?: {
    id: string;
    firstName: string;
    lastName: string;
  } | null;
  items?: SalesInvoiceItem[];
  payments?: SalesPayment[];
  returns?: SalesReturn[];
}

export interface SalesReturnItem {
  id: string;
  returnId: string;
  productId: string;
  quantity: number;
  unitPrice: number;
  vatRate: number;
  vatAmount: number;
  totalPrice: number;
  unitCogs: number;
  lineCogs: number;
  product?: Product;
}

export interface SalesReturn {
  id: string;
  tenantId: string;
  returnNumber: string;
  returnDate: string;
  invoiceId?: string;
  counterpartyId: string;
  warehouseId: string;
  currency: string;
  reason?: string;
  status: SalesReturnDocStatus;
  totalAmount: number;
  totalCogs: number;
  createdById?: string;
  createdAt: string;
  updatedAt: string;
  counterparty?: Counterparty;
  warehouse?: {
    id: string;
    name: TranslatableField;
  };
  invoice?: SalesInvoice;
  items?: SalesReturnItem[];
}

export interface PriceList {
  id: string;
  tenantId: string;
  name: TranslatableField;
  currency: string;
  isDefault: boolean;
  isActive: boolean;
  prices?: ProductPrice[];
}

export interface ProductPrice {
  id: string;
  priceListId: string;
  productId: string;
  price: number;
  product?: Product;
}

export interface SalesSummaryStats {
  monthlySalesTotal: number;
  monthlySalesCount: number;
  monthlyCogsTotal: number;
  monthlyGrossProfit: number;
  monthlyGrossProfitMargin: number;
  totalCustomerDebt: number;
  customersWithDebtCount: number;
  monthlyReturnsTotal: number;
  currency?: string;
  monthlySalesByCurrency?: Array<{ currency: string; amount: number }>;
  totalCustomerDebtByCurrency?: Array<{ currency: string; amount: number }>;
  monthlyReturnsByCurrency?: Array<{ currency: string; amount: number }>;
  monthlyGrossProfitByCurrency?: Array<{ currency: string; amount: number }>;
}

export interface SalesPayment {
  id: string;
  tenantId: string;
  counterpartyId: string;
  invoiceId?: string | null;
  paymentNumber: string;
  method: string;
  amount: number;
  comment?: string | null;
  createdAt: string;
}
