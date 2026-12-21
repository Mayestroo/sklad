import {
  IsDateString,
  IsEnum,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Min,
} from 'class-validator';
import { Type } from 'class-transformer';
import { ExchangeRateSource } from '@prisma/client';

export class CreateCurrencyExchangeDto {
  @IsOptional()
  @IsDateString()
  date?: string;

  @IsUUID()
  fromAccountId: string;

  @Type(() => Number)
  @IsNumber()
  @Min(0.01)
  fromAmount: number;

  @IsUUID()
  toAccountId: string;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0.01)
  toAmount?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0.0001)
  rate?: number;

  @IsOptional()
  @IsEnum(ExchangeRateSource)
  rateSource?: ExchangeRateSource;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  feeAmount?: number;

  @IsOptional()
  @IsString()
  feeCurrency?: string;

  @IsOptional()
  @IsString()
  comment?: string;

  @IsOptional()
  @IsUUID()
  responsibleUserId?: string;
}

export class UpsertExchangeRateDto {
  @IsString()
  currency: string;

  @IsDateString()
  date: string;

  @Type(() => Number)
  @IsNumber()
  @Min(0.0001)
  rate: number;

  @IsOptional()
  @IsEnum(ExchangeRateSource)
  source?: ExchangeRateSource;
}
