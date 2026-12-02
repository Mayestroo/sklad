import {
  IsEmail,
  IsIn,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
  MinLength,
} from 'class-validator';

export class LoginDto {
  @IsEmail()
  email: string;

  @IsString()
  @IsNotEmpty()
  @MinLength(6)
  password: string;

  /** Which app signs in; shown in the list of signed-in devices. */
  @IsOptional()
  @IsIn(['web', 'ios', 'android'])
  platform?: 'web' | 'ios' | 'android';

  /** Device label, e.g. "iPhone 16 Pro". */
  @IsOptional()
  @IsString()
  @MaxLength(80)
  deviceName?: string;
}
