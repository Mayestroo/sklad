import { Type } from 'class-transformer';
import { IsInt, IsOptional, Max, Min } from 'class-validator';

/**
 * Optional paging for list endpoints (`?limit=50&page=2`). Without `limit`
 * the list is returned whole as a plain array, newest first (pickers and
 * older callers). With `limit`, endpoints that use `findListPage` (sales
 * invoices, purchase receipts, stock transfers, inventory documents) answer
 * `{ data, total, page, limit }`; the product list still answers an array.
 */
export class ListPageDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(200)
  limit?: number;
}
