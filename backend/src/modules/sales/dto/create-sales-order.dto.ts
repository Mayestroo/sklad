import {
  IsArray,
  IsDateString,
  IsEnum,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  Max,
  Min,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';
import { IsValidCurrency } from '../../../common/validators/currency.validator';

export class SalesOrderItemDto {
  @IsString()
  @IsNotEmpty()
  productId: string;

  @IsNumber()
  @Min(0.001)
  quantity: number;

  @IsNumber()
  @Min(0)
  unitPrice: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(100)
  discount?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(100)
  @Type(() => Number)
  vatRate?: number;
}

export class CreateSalesOrderDto {
  @IsString()
  @IsNotEmpty()
  counterpartyId: string;

  @IsNotEmpty()
  @IsString()
  warehouseId: string;

  @IsValidCurrency()
  currency: string;

  @IsOptional()
  @IsNumber()
  @Min(0.0001)
  exchangeRate?: number;

  @IsEnum(['PREPAID_100', 'PARTIAL', 'CREDIT'])
  paymentCondition: 'PREPAID_100' | 'PARTIAL' | 'CREDIT';

  @ValidateIf((o: CreateSalesOrderDto) => o.paymentCondition === 'PARTIAL')
  @IsNumber()
  @Min(1)
  @Max(100)
  requiredPaymentPercent?: number;

  /** On update, null clears the date (IsOptional skips validation for null). */
  @IsOptional()
  @IsDateString()
  deliveryDate?: string | null;

  @IsOptional()
  @IsString()
  deliveryAddress?: string;

  @IsOptional()
  @IsString()
  comment?: string;

  @IsOptional()
  @IsNumber()
  @Min(0)
  @Type(() => Number)
  additionalChargeAmount?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(100)
  @Type(() => Number)
  additionalChargeVatRate?: number;

  @IsOptional()
  @IsString()
  priceListId?: string;

  @IsOptional()
  @IsString()
  assignedSellerId?: string;

  @IsOptional()
  @IsEnum(['DRAFT', 'NEW'])
  status?: 'DRAFT' | 'NEW';

  /** Mandatory reason when modifying quantity/price on an already-approved order (TZ §4.2). */
  @IsOptional()
  @IsString()
  editReason?: string;

  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => SalesOrderItemDto)
  items: SalesOrderItemDto[];
}
