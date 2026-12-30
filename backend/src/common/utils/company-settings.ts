import type { Prisma } from '@prisma/client';
import type { ReportsSettings } from '../../../../shared/types/reports';

/** The parts of `Company.settings` (JSON) the backend reads. */
export interface CompanySettings {
  sales?: {
    enableMultiTierPriceLists?: boolean;
    allowSellerPriceOverride?: boolean;
    defaultCurrency?: string;
    /** TZ §4.1 & §18: optional "Yetkazilgan" (DELIVERED) step between SHIPPED and COMPLETED. */
    enableDeliveredStep?: boolean;
    /** TZ §4.2: automatically close (COMPLETED) when order is DELIVERED and fully PAID. */
    autoCloseOnDeliveredAndPaid?: boolean;
    /** TZ §13: whether a sales manager/seller may approve (confirm) orders directly. */
    allowSellerApproveOrder?: boolean;
    /** TZ §4.2: allow skipping picking steps (APPROVED -> READY_TO_SHIP / SHIPPED directly). */
    allowSkipPickingSteps?: boolean;
  };
  production?: {
    /** TZ 8.3: catalog cost from the last receipt (default) or the average. */
    estimatedCostMethod?: 'LAST' | 'AVERAGE';
  };
  purchases?: {
    /** TZ §14: whether warehouse managers may create new products on Excel import. */
    allowWarehouseCreateProductsOnImport?: boolean;
  };
  dashboard?: {
    /** Days before unpaid customer invoice is flagged as overdue (TZ 5). */
    overdueCustomerDays?: number;
    /** Days before unpaid supplier receipt is flagged as due soon (TZ 5). */
    upcomingSupplierDays?: number;
    /** Optional tooltip "Taxminan X UZS (kurs: sana)" (TZ 3.4). */
    showUzsEquivalentTooltip?: boolean;
  };
  reports?: ReportsSettings;
}

/** Reads `Company.settings`; a missing or null value reads as no settings. */
export function readCompanySettings(
  settings: Prisma.JsonValue | null | undefined,
): CompanySettings {
  return (settings as CompanySettings | null) || {};
}
