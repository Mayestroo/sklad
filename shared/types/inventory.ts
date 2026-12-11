import { TranslatableField } from './i18n';
import type { Warehouse } from './tenant';

export type ProductType = 'PRODUCT' | 'RAW_MATERIAL' | 'FINISHED_PRODUCT' | 'SERVICE' | 'BUNDLE';
/** Where the card cost comes from (TZ "Ishlab chiqarish" 3.4). */
export type ProductCostSource = 'MANUAL' | 'PURCHASE' | 'RECIPE_ESTIMATE' | 'PRODUCTION_ACTUAL';
export type UnitOfMeasure = 'piece' | 'kg' | 'liter' | 'meter' | 'box' | 'pack';
export type InventoryDocType = 'INBOUND' | 'OUTBOUND' | 'STOCKTAKING' | 'TRANSFER';
export type InventoryDocStatus = 'DRAFT' | 'POSTED' | 'CANCELLED' | 'IN_TRANSIT' | 'RECEIVED';

export interface Category {
  id: string;
  tenantId: string;
  parentId: string | null;
  name: TranslatableField;
  createdAt: string;
  updatedAt: string;
}

export interface Product {
  id: string;
  tenantId: string;
  categoryId: string | null;
  type: ProductType;
  name: TranslatableField;
  description: TranslatableField | null;
  sku: string;
  barcode: string | null;
  unitOfMeasure: UnitOfMeasure;
  costPrice: number;
  costPriceCurrency: 'USD' | 'UZS';
  costPriceExchangeRate: number;
  salePrice: number;
  salePriceCurrency: 'USD' | 'UZS' | null;
  vatRate: number;
  minStockAlert: number;
  isActive: boolean;
  /** FINISHED_PRODUCT used as a material by other recipes. */
  isSemiFinished?: boolean;
  costSource?: ProductCostSource;
  /** Extra units: 1 `name` = `factor` base units. */
  units?: { id?: string; name: string; factor: number | string }[];
  createdAt: string;
  updatedAt: string;
  category?: Category;
  totalStock?: number;
  isLowStock?: boolean;
  productPrices?: { id: string; priceListId: string; price: number; updatedAt?: string }[];
}

export interface StockLevel {
  id: string;
  tenantId: string;
  warehouseId: string;
  productId: string;
  quantity: number;
  reservedQuantity: number;
  product?: Product;
}

export interface InventoryDocumentItem {
  id: string;
  documentId: string;
  productId: string;
  quantity: number;
  unitPrice: number;
  totalPrice: number;
  product?: Product;
}

export interface InventoryDocument {
  id: string;
  tenantId: string;
  warehouseId: string;
  docNumber: string;
  docType: InventoryDocType;
  docStatus: InventoryDocStatus;
  docDate: string;
  comment: string | null;
  totalAmount: number;
  createdById: string | null;
  items?: InventoryDocumentItem[];
  // Joined for lists and print views
  warehouse?: { id: string; name: TranslatableField } | null;
  createdBy?: { id: string; firstName: string; lastName: string } | null;
}

export interface StockTransferItem {
  id: string;
  transferId: string;
  productId: string;
  quantity: number;
  product?: Product;
}

export interface StockTransfer {
  id: string;
  tenantId: string;
  sourceWarehouseId: string;
  targetWarehouseId: string;
  transferNumber: string;
  status: InventoryDocStatus;
  transferDate: string;
  shippedAt?: string | null;
  receivedAt?: string | null;
  comment: string | null;
  sourceWarehouse?: Pick<Warehouse, 'id' | 'name'>;
  targetWarehouse?: Pick<Warehouse, 'id' | 'name'>;
  items?: StockTransferItem[];
}
