import {
  IsArray,
  IsBoolean,
  IsEmail,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

export class RunReportDto {
  @IsOptional()
  @Matches(ISO_DATE, { message: 'from must be YYYY-MM-DD' })
  from?: string;

  @IsOptional()
  @Matches(ISO_DATE, { message: 'to must be YYYY-MM-DD' })
  to?: string;

  @IsOptional()
  @IsIn(['ALL_SEPARATED', 'UZS', 'USD'])
  currencyMode?: 'ALL_SEPARATED' | 'UZS' | 'USD';

  @IsOptional()
  @IsString()
  @MaxLength(100)
  warehouseId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  counterpartyId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  managerId?: string;

  @IsOptional()
  @IsIn(['uz', 'ru'])
  locale?: 'uz' | 'ru';

  @IsOptional()
  @IsString()
  @MaxLength(200)
  search?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100000)
  limit?: number;
}

export class ExportReportDto extends RunReportDto {
  @IsIn(['XLSX', 'CSV', 'PDF'])
  format!: 'XLSX' | 'CSV' | 'PDF';

  @IsOptional()
  @IsString()
  @MaxLength(4000)
  summaryTextOverride?: string;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  preparerNote?: string;
}

export class SubmitReportDto extends RunReportDto {
  @IsOptional()
  @IsString()
  @MaxLength(4000)
  summaryTextOverride?: string;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  preparerNote?: string;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  submittedTo?: string;
}

export class CreateShareLinkDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(90)
  expiresInDays?: number;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  password?: string;
}

export class VerifyShareLinkPasswordDto {
  @IsString()
  @MaxLength(100)
  password!: string;
}

export class ToggleFavoriteDto {
  @IsBoolean()
  isFavorite!: boolean;
}

export class ExecutiveContactDto {
  @IsString()
  @MaxLength(120)
  name!: string;

  @IsOptional()
  @IsEmail()
  @MaxLength(180)
  email?: string;

  @IsOptional()
  @IsString()
  @MaxLength(64)
  telegramChatId?: string;
}

export class UpdateReportsSettingsDto {
  @IsOptional()
  @IsBoolean()
  showPoweredByFooter?: boolean;

  @IsOptional()
  @IsBoolean()
  confidentialWatermark?: boolean;

  @IsOptional()
  @IsIn(['uz', 'ru'])
  defaultLocale?: 'uz' | 'ru';

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => ExecutiveContactDto)
  executiveContacts?: ExecutiveContactDto[];
}
