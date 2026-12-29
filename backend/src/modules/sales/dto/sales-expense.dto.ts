import {
  IsBoolean,
  IsDateString,
  IsIn,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  Min,
} from 'class-validator';
import { Type } from 'class-transformer';

export const SALES_EXPENSE_TYPES = [
  'DELIVERY',
  'LOADING',
  'COMMISSION',
  'MARKETING',
  'PACKAGING',
  'OTHER',
] as const;

export type SalesExpenseTypeValue = (typeof SALES_EXPENSE_TYPES)[number];

export class CreateSalesExpenseDto {
  @IsOptional()
  @IsDateString()
  docDate?: string;

  @IsIn(SALES_EXPENSE_TYPES)
  expenseType: SalesExpenseTypeValue;

  @IsOptional()
  @IsUUID()
  counterpartyId?: string | null;

  @IsOptional()
  @IsUUID()
  invoiceId?: string | null;

  @IsNumber()
  @Min(0.01)
  @Type(() => Number)
  amount: number;

  @IsIn(['UZS', 'USD'])
  currency: 'UZS' | 'USD';

  @IsOptional()
  @IsNumber()
  @Min(0.0001)
  @Type(() => Number)
  exchangeRate?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(100)
  @Type(() => Number)
  vatRate?: number;

  @IsOptional()
  @IsBoolean()
  isPaid?: boolean;

  @IsOptional()
  @IsUUID()
  cashAccountId?: string | null;

  @IsOptional()
  @IsString()
  comment?: string | null;
}

export class UpdateSalesExpenseDto {
  @IsOptional()
  @IsDateString()
  docDate?: string;

  @IsOptional()
  @IsIn(SALES_EXPENSE_TYPES)
  expenseType?: SalesExpenseTypeValue;

  @IsOptional()
  @IsUUID()
  counterpartyId?: string | null;

  @IsOptional()
  @IsUUID()
  invoiceId?: string | null;

  @IsOptional()
  @IsNumber()
  @Min(0.01)
  @Type(() => Number)
  amount?: number;

  @IsOptional()
  @IsIn(['UZS', 'USD'])
  currency?: 'UZS' | 'USD';

  @IsOptional()
  @IsNumber()
  @Min(0.0001)
  @Type(() => Number)
  exchangeRate?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(100)
  @Type(() => Number)
  vatRate?: number;

  @IsOptional()
  @IsBoolean()
  isPaid?: boolean;

  @IsOptional()
  @IsUUID()
  cashAccountId?: string | null;

  @IsOptional()
  @IsString()
  comment?: string | null;
}

export class FilterSalesExpensesDto {
  @IsOptional()
  @IsString()
  search?: string;

  @IsOptional()
  @IsIn(['DRAFT', 'POSTED', 'CANCELLED'])
  status?: 'DRAFT' | 'POSTED' | 'CANCELLED';

  @IsOptional()
  @IsIn(SALES_EXPENSE_TYPES)
  expenseType?: SalesExpenseTypeValue;

  @IsOptional()
  @IsUUID()
  invoiceId?: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Type(() => Number)
  page?: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(100)
  @Type(() => Number)
  limit?: number;
}
