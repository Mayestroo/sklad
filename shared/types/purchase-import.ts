export type ImportFieldKey =
  | 'ignore'
  | 'name'
  | 'color'
  | 'size'
  | 'variant'
  | 'extra1'
  | 'extra2'
  | 'extra3'
  | 'supplierCode'
  | 'barcode'
  | 'quantity'
  | 'unit'
  | 'unitPrice'
  | 'totalPrice'
  | 'currency'
  | 'category';

export type ImportNameTemplatePart =
  | 'name'
  | 'color'
  | 'size'
  | 'variant'
  | 'extra1'
  | 'extra2'
  | 'extra3';

export type ImportMatchStatus =
  | 'MATCHED'
  | 'NEW'
  | 'AMBIGUOUS'
  | 'ERROR';

export type ImportSessionStatus =
  | 'MAPPING'
  | 'PROCESSING'
  | 'READY'
  | 'CONFIRMED'
  | 'CANCELLED'
  | 'FAILED';

export type CanonicalUnitCode =
  | 'piece'
  | 'kg'
  | 'liter'
  | 'meter'
  | 'box'
  | 'pack';

export interface ImportRowMessage {
  code: string;
  field?: string;
  messageUz: string;
  messageRu: string;
}

export interface ImportCandidate {
  id: string;
  name: string;
  sku: string;
  barcode?: string | null;
  unitOfMeasure: string;
  score: number;
}

export interface ImportExtraLabels {
  extra1?: string;
  extra2?: string;
  extra3?: string;
}

export interface ImportSettings {
  currency?: string;
  exchangeRate?: number;
  vatIncluded?: boolean;
  vatRate?: number;
  defaultUnit?: CanonicalUnitCode;
  defaultProductType?: 'PRODUCT' | 'RAW_MATERIAL';
  defaultCategoryId?: string | null;
  priceSource?: 'unitPrice' | 'fromTotal';
  priceVarianceThresholdPercent?: number;
  synonyms?: Record<string, string>;
}

export interface ImportDuplicateWarning {
  receiptId: string;
  docNumber: string;
  docDate: string;
  supplierDocNumber?: string | null;
  reason: 'file_hash' | 'supplier_doc';
}

export interface ImportPreviewRow {
  id: string;
  rowNo: number;
  rawJson: Record<string, string>;
  parsedJson: {
    name?: string;
    color?: string;
    size?: string;
    variant?: string;
    extra1?: string;
    extra2?: string;
    extra3?: string;
    supplierCode?: string;
    barcode?: string;
    quantity?: number | null;
    rawQuantity?: string;
    unit?: CanonicalUnitCode | null;
    rawUnit?: string;
    unitPrice?: number | null;
    rawUnitPrice?: string;
    totalPrice?: number | null;
    rawTotalPrice?: string;
    computedTotal?: number | null;
    currency?: string | null;
    categoryName?: string | null;
    categoryId?: string | null;
    productType?: 'PRODUCT' | 'RAW_MATERIAL';
    forceNew?: boolean;
    lastPurchasePrice?: number | null;
    lastPurchaseCurrency?: string | null;
  };
  displayName: string;
  matchStatus: ImportMatchStatus;
  productId: string | null;
  matchedProduct?: {
    id: string;
    name: { uz?: string; ru?: string } | string;
    sku: string;
    barcode?: string | null;
    unitOfMeasure: string;
    type?: string;
  } | null;
  candidates: ImportCandidate[];
  errors: ImportRowMessage[];
  warnings: ImportRowMessage[];
  excluded: boolean;
}

export interface ImportSessionSummary {
  id: string;
  status: ImportSessionStatus;
  progress: number;
  fileName: string;
  fileHash: string;
  fileSize: number;
  sheets: string[];
  sheetName: string | null;
  headerRow: number;
  headers: string[];
  sampleRows: string[][];
  columnMap: Record<string, ImportFieldKey>;
  nameTemplate: ImportNameTemplatePart[];
  extraLabels: ImportExtraLabels;
  settings: ImportSettings;
  supplierId: string | null;
  warehouseId: string | null;
  templateId: string | null;
  supplierDocNumber: string | null;
  supplierDocDate: string | null;
  fileTotalAmount: number | null;
  detectedCurrencies: string[];
  duplicateWarning: ImportDuplicateWarning | null;
  counts: {
    total: number;
    active: number;
    matched: number;
    new: number;
    ambiguous: number;
    error: number;
    excluded: number;
  };
  totalsByCurrency: Array<{
    currency: string;
    quantity: number;
    amount: number;
  }>;
  receiptId: string | null;
  canCreateProducts: boolean;
}

export interface ImportPreviewResponse {
  session: ImportSessionSummary;
  rows: ImportPreviewRow[];
  total: number;
  page: number;
  pageSize: number;
}

export interface ImportTemplateDto {
  id: string;
  supplierId: string;
  name: string;
  headerRow: number;
  sheetName?: string | null;
  columnMap: Record<string, ImportFieldKey>;
  nameTemplate: ImportNameTemplatePart[];
  extraLabels?: ImportExtraLabels | null;
  currency?: string | null;
  vatIncluded: boolean;
  defaultUnit?: string | null;
  defaultProductType?: string | null;
  categoryId?: string | null;
  synonyms?: Record<string, string> | null;
  createdAt: string;
  updatedAt: string;
}

export interface ImportResultResponse {
  sessionId: string;
  receiptId: string;
  docNumber: string;
  docDate: string;
  currency: string;
  savedRows: number;
  matchedCount: number;
  createdProductsCount: number;
  skippedErrorRows: number;
  totalQuantity: number;
  totalAmount: number;
  templateSaved?: boolean;
  createdProducts: Array<{
    id: string;
    sku: string;
    name: { uz?: string; ru?: string } | string;
    supplierCode?: string | null;
    unitOfMeasure: string;
  }>;
}
