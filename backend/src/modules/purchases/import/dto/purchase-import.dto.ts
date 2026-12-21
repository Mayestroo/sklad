import {
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsNumber,
  IsObject,
  IsOptional,
  IsString,
  Max,
  Min,
} from 'class-validator';
import { Type } from 'class-transformer';
import { IsValidCurrency } from '../../../../common/validators/currency.validator';

export class UpdateImportMappingDto {
  @IsOptional()
  @IsString()
  supplierId?: string | null;

  @IsOptional()
  @IsString()
  templateId?: string | null;

  @IsOptional()
  @IsString()
  sheetName?: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(100)
  headerRow?: number;

  @IsOptional()
  @IsObject()
  columnMap?: Record<string, string>;

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  nameTemplate?: string[];

  @IsOptional()
  @IsObject()
  extraLabels?: Record<string, string>;

  @IsOptional()
  @IsObject()
  settings?: Record<string, unknown>;
}

export class UpdateImportRowDto {
  @IsOptional()
  @IsString()
  displayName?: string;

  @IsOptional()
  @IsString()
  name?: string;

  @IsOptional()
  @IsString()
  color?: string;

  @IsOptional()
  @IsString()
  size?: string;

  @IsOptional()
  @IsString()
  variant?: string;

  @IsOptional()
  @IsString()
  supplierCode?: string;

  @IsOptional()
  @IsString()
  barcode?: string;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  quantity?: number | null;

  @IsOptional()
  @IsString()
  unit?: string;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  unitPrice?: number | null;

  @IsOptional()
  @IsString()
  currency?: string;

  @IsOptional()
  @IsString()
  categoryId?: string | null;

  @IsOptional()
  @IsIn(['PRODUCT', 'RAW_MATERIAL'])
  productType?: 'PRODUCT' | 'RAW_MATERIAL';

  @IsOptional()
  @IsString()
  selectedProductId?: string | null;

  @IsOptional()
  @IsBoolean()
  forceNew?: boolean;

  @IsOptional()
  @IsBoolean()
  excluded?: boolean;
}

export class BulkUpdateImportRowsDto {
  @IsArray()
  @IsInt({ each: true })
  rowNos: number[];

  @IsOptional()
  @IsString()
  categoryId?: string | null;

  @IsOptional()
  @IsString()
  unit?: string;

  @IsOptional()
  @IsIn(['PRODUCT', 'RAW_MATERIAL'])
  productType?: 'PRODUCT' | 'RAW_MATERIAL';

  @IsOptional()
  @IsBoolean()
  excluded?: boolean;

  @IsOptional()
  @IsBoolean()
  mergeDuplicates?: boolean;
}

export class ConfirmImportDto {
  @IsString()
  supplierId: string;

  @IsString()
  warehouseId: string;

  @IsOptional()
  @IsString()
  docDate?: string;

  @IsOptional()
  @IsString()
  supplierDocNumber?: string;

  @IsOptional()
  @IsString()
  supplierDocDate?: string;

  @IsValidCurrency()
  currency: string;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0.0001)
  exchangeRate?: number;

  @IsOptional()
  @IsBoolean()
  vatIncluded?: boolean;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  @Max(100)
  vatRate?: number;

  @IsOptional()
  @IsIn(['UNPAID', 'PARTIALLY_PAID', 'PAID'])
  paymentStatus?: 'UNPAID' | 'PARTIALLY_PAID' | 'PAID';

  @IsOptional()
  @IsString()
  paymentDueDate?: string;

  @IsOptional()
  @IsString()
  comment?: string;

  @IsOptional()
  @IsBoolean()
  skipErrors?: boolean;

  @IsOptional()
  @IsBoolean()
  allowDuplicate?: boolean;

  @IsOptional()
  @IsBoolean()
  saveTemplate?: boolean;

  @IsOptional()
  @IsString()
  templateName?: string;
}

export class SaveImportTemplateDto {
  @IsString()
  supplierId: string;

  @IsString()
  name: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  headerRow?: number;

  @IsOptional()
  @IsString()
  sheetName?: string | null;

  @IsObject()
  columnMap: Record<string, string>;

  @IsArray()
  @IsString({ each: true })
  nameTemplate: string[];

  @IsOptional()
  @IsObject()
  extraLabels?: Record<string, string>;

  @IsOptional()
  @IsString()
  currency?: string | null;

  @IsOptional()
  @IsBoolean()
  vatIncluded?: boolean;

  @IsOptional()
  @IsString()
  defaultUnit?: string | null;

  @IsOptional()
  @IsIn(['PRODUCT', 'RAW_MATERIAL'])
  defaultProductType?: 'PRODUCT' | 'RAW_MATERIAL' | null;

  @IsOptional()
  @IsString()
  categoryId?: string | null;

  @IsOptional()
  @IsObject()
  synonyms?: Record<string, string>;
}

export class UpdateImportTemplateDto {
  @IsOptional()
  @IsString()
  name?: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  headerRow?: number;

  @IsOptional()
  @IsString()
  sheetName?: string | null;

  @IsOptional()
  @IsObject()
  columnMap?: Record<string, string>;

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  nameTemplate?: string[];

  @IsOptional()
  @IsObject()
  extraLabels?: Record<string, string>;

  @IsOptional()
  @IsString()
  currency?: string | null;

  @IsOptional()
  @IsBoolean()
  vatIncluded?: boolean;

  @IsOptional()
  @IsString()
  defaultUnit?: string | null;

  @IsOptional()
  @IsIn(['PRODUCT', 'RAW_MATERIAL'])
  defaultProductType?: 'PRODUCT' | 'RAW_MATERIAL' | null;

  @IsOptional()
  @IsString()
  categoryId?: string | null;

  @IsOptional()
  @IsObject()
  synonyms?: Record<string, string>;
}

export class UploadPurchaseImportDto {
  @IsOptional()
  @IsString()
  supplierId?: string;

  @IsOptional()
  @IsString()
  warehouseId?: string;
}
