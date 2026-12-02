import { IsEnum, IsOptional, IsString, MaxLength } from 'class-validator';
import { ListPageDto } from '../../../common/http/list-page.dto';

/** GET /api/inventory/transfers query. */
export class FilterStockTransfersDto extends ListPageDto {
  @IsOptional()
  @IsEnum(['DRAFT', 'IN_TRANSIT', 'RECEIVED'])
  status?: 'DRAFT' | 'IN_TRANSIT' | 'RECEIVED';

  /** Matches the transfer number or the comment, case-insensitively. */
  @IsOptional()
  @IsString()
  @MaxLength(100)
  search?: string;
}

/** GET /api/inventory/documents query. */
export class FilterInventoryDocsDto extends ListPageDto {
  @IsOptional()
  @IsEnum(['INBOUND', 'OUTBOUND', 'STOCKTAKING'])
  type?: 'INBOUND' | 'OUTBOUND' | 'STOCKTAKING';

  @IsOptional()
  @IsString()
  warehouseId?: string;
}

/** GET /api/inventory/products query. */
export class FilterProductsDto extends ListPageDto {
  @IsOptional()
  @IsString()
  category?: string;

  /** Name (uz/ru), SKU or barcode, case-insensitive. */
  @IsOptional()
  @IsString()
  @MaxLength(100)
  search?: string;

  /** One type or a comma-separated list (PRODUCT,RAW_MATERIAL), or ALL. */
  @IsOptional()
  @IsString()
  type?: string;
}
