import { IsEnum, IsOptional, IsString, MaxLength } from 'class-validator';
import { ListPageDto } from '../../../common/http/list-page.dto';

/** GET /api/sales/returns query. */
export class FilterSalesReturnsDto extends ListPageDto {
  @IsOptional()
  @IsEnum(['DRAFT', 'POSTED', 'CANCELLED'])
  status?: 'DRAFT' | 'POSTED' | 'CANCELLED';

  @IsOptional()
  @IsString()
  counterpartyId?: string;

  /** Matches the return number, the customer name or the invoice number, case-insensitively. */
  @IsOptional()
  @IsString()
  @MaxLength(100)
  search?: string;
}
