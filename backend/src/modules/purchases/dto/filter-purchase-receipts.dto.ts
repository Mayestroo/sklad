import { IsEnum, IsOptional, IsString, IsNumber } from 'class-validator';
import { PurchasePaymentStatus } from '@prisma/client';
import { Type } from 'class-transformer';
import { ListPageDto } from '../../../common/http/list-page.dto';

export class FilterPurchaseReceiptsDto extends ListPageDto {
  @IsOptional()
  @IsString()
  search?: string;

  @IsOptional()
  @IsString()
  counterpartyId?: string;

  @IsOptional()
  @IsString()
  warehouseId?: string;

  @IsOptional()
  @IsString()
  status?: string;

  /** The web list's payment filter; without it the query was silently dropped. */
  @IsOptional()
  @IsEnum(PurchasePaymentStatus)
  paymentStatus?: PurchasePaymentStatus;

  @IsOptional()
  @IsString()
  currency?: string;

  @IsOptional()
  @IsString()
  dateFrom?: string;

  @IsOptional()
  @IsString()
  dateTo?: string;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  minAmount?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  maxAmount?: number;
}
