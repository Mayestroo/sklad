import { IsOptional, IsString } from 'class-validator';

/**
 * Non-financial header metadata that may be corrected on a posted purchase
 * receipt without unposting it or altering stock, batches, settlements or GL.
 */
export class UpdatePurchaseReceiptMetadataDto {
  @IsOptional()
  @IsString()
  contractNumber?: string | null;

  @IsOptional()
  @IsString()
  contractDate?: string | null;

  @IsOptional()
  @IsString()
  comment?: string | null;

  @IsOptional()
  @IsString()
  gtdNumber?: string | null;

  @IsOptional()
  @IsString()
  gtdDate?: string | null;

  @IsOptional()
  @IsString()
  customsPost?: string | null;
}
