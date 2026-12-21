import {
  IsArray,
  IsBoolean,
  IsIn,
  IsOptional,
  IsString,
  MaxLength,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';

export class ScheduleRecipientDto {
  @IsString()
  @MaxLength(120)
  name!: string;

  @IsIn(['TELEGRAM', 'EMAIL'])
  channel!: 'TELEGRAM' | 'EMAIL';

  @IsString()
  @MaxLength(180)
  address!: string;
}

export class CreateScheduleDto {
  @IsString()
  @MaxLength(80)
  reportCode!: string;

  @IsIn(['DAILY_08', 'WEEKLY_MON_08', 'MONTHLY_1_08'])
  cronRule!: 'DAILY_08' | 'WEEKLY_MON_08' | 'MONTHLY_1_08';

  @IsIn(['PREV_DAY', 'PREV_WEEK', 'PREV_MONTH'])
  periodRule!: 'PREV_DAY' | 'PREV_WEEK' | 'PREV_MONTH';

  @IsIn(['PDF', 'XLSX'])
  format!: 'PDF' | 'XLSX';

  @IsIn(['uz', 'ru'])
  locale!: 'uz' | 'ru';

  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => ScheduleRecipientDto)
  recipients!: ScheduleRecipientDto[];
}

export class UpdateScheduleDto {
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  @IsOptional()
  @IsIn(['DAILY_08', 'WEEKLY_MON_08', 'MONTHLY_1_08'])
  cronRule?: 'DAILY_08' | 'WEEKLY_MON_08' | 'MONTHLY_1_08';

  @IsOptional()
  @IsIn(['PREV_DAY', 'PREV_WEEK', 'PREV_MONTH'])
  periodRule?: 'PREV_DAY' | 'PREV_WEEK' | 'PREV_MONTH';

  @IsOptional()
  @IsIn(['PDF', 'XLSX'])
  format?: 'PDF' | 'XLSX';

  @IsOptional()
  @IsIn(['uz', 'ru'])
  locale?: 'uz' | 'ru';

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => ScheduleRecipientDto)
  recipients?: ScheduleRecipientDto[];
}
