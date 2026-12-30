/**
 * A sales order as GET /api/sales/orders/:id returns it, as far as the order
 * form and its modals (payment, dispatch, pick list, delivery note) read it.
 */
export interface SalesOrderItemDetail {
  id: string;
  productId: string;
  quantity: number | string;
  unitPrice: number | string;
  discount?: number | string;
  vatRate?: number | string | null;
  totalPrice?: number | string;
  readyQty?: number | string | null;
  shippedQty?: number | string | null;
  product?: {
    name?: string | Record<string, string>;
    sku?: string;
    barcode?: string;
    unitOfMeasure?: string;
  };
}

export interface SalesOrderInvoiceRef {
  id: string;
  invoiceNumber: string;
  invoiceDate: string | Date;
  status?: string;
  totalAmount: number | string;
  paidAmount?: number | string;
  paymentStatus?: string;
  createdAt?: string | Date;
}

export interface SalesOrderPaymentRef {
  id: string;
  paymentNumber?: string;
  amount: number | string;
  currency?: string | null;
  exchangeRate?: number | string | null;
  appliedAmount?: number | string | null;
  method?: string;
  paymentDate?: string | Date;
  createdAt?: string | Date;
  cancelledAt?: string | Date | null;
  comment?: string | null;
}

export interface SalesOrderAuditLogRef {
  id: string;
  action: string;
  oldValue?: Record<string, unknown> | null;
  newValue?: Record<string, unknown> | null;
  createdAt: string | Date;
  user?: { id: string; firstName: string; lastName: string } | null;
}

export interface SalesOrderStatusHistoryRef {
  id: string;
  fromStatus?: string | null;
  toStatus: string;
  comment?: string | null;
  createdAt: string | Date;
  user?: { id: string; firstName: string; lastName: string } | null;
}

export interface SalesOrderDetail {
  id: string;
  orderNumber: string;
  status: string;
  cancelReason?: string | null;
  paymentStatus?: 'UNPAID' | 'PARTIALLY_PAID' | 'PAID' | 'OVERPAID';
  shippingStatus?: 'NOT_SHIPPED' | 'PARTIALLY_SHIPPED' | 'SHIPPED';
  totalQty?: number;
  totalShippedQty?: number;
  remainingQty?: number;
  remainingAmount?: number;
  debtAmount?: number;
  overpaidAmount?: number;
  paymentPercent?: number;
  isOverdue?: boolean;
  daysOverdue?: number;
  daysUntilDue?: number | null;
  orderDate?: string | Date;
  createdAt: string | Date;
  counterpartyId: string;
  warehouseId?: string | null;
  assignedSellerId?: string | null;
  currency: string;
  exchangeRate?: number | string | null;
  paymentCondition?: 'PREPAID_100' | 'PARTIAL' | 'CREDIT' | null;
  requiredPaymentPercent?: number | string | null;
  deliveryDate?: string | null;
  deliveryAddress?: string | null;
  comment?: string | null;
  subtotalAmount?: number | string;
  discountAmount?: number | string;
  additionalChargeAmount?: number | string | null;
  additionalChargeVatRate?: number | string | null;
  totalAmount: number;
  paidAmount: number;
  counterparty?: { name: string; phone?: string; inn?: string; address?: string } | null;
  counterpartyBalancesByCurrency?: Array<{
    currency: string;
    customerDebt: number;
    supplierDebt: number;
  }>;
  warehouse?: { name: string | Record<string, string>; address?: string } | null;
  assignedSeller?: { firstName: string; lastName: string } | null;
  items?: SalesOrderItemDetail[];
  salesInvoices?: SalesOrderInvoiceRef[];
  payments?: SalesOrderPaymentRef[];
  auditLogs?: SalesOrderAuditLogRef[];
  statusHistory?: SalesOrderStatusHistoryRef[];
}

/** Per product: physical stock, reserved, and free to sell, in one warehouse. */
export interface StockAvailability {
  physical: number;
  reserved: number;
  free: number;
}
