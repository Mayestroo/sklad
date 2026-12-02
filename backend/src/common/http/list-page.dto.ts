import { Type } from 'class-transformer';
import { IsInt, IsOptional, Max, Min } from 'class-validator';

/**
 * Optional paging for list endpoints (`?limit=50&page=2`). Without `limit`
 * the list is returned whole, as before, so existing callers (the web app)
 * are unaffected. The response stays a plain array, newest first.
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
