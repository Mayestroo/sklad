import { IsIn, IsNotEmpty } from 'class-validator';
import { applyDecorators } from '@nestjs/common';

import {
  SUPPORTED_CURRENCIES,
  isSupportedCurrency,
  type SupportedCurrency,
} from '../../../../shared/constants/currency';

/** Single source: shared/constants/currency (also used by the web and mobile apps). */
export { SUPPORTED_CURRENCIES, isSupportedCurrency, type SupportedCurrency };

/**
 * Validates that a currency field is present and belongs to the
 * set of supported currencies.  Apply this to any DTO field that
 * carries a transaction currency (purchase receipts, sales invoices,
 * sales orders, service acts, returns, additional expenses, payments).
 *
 * @example
 *   @IsValidCurrency()
 *   currency: string;
 */
export function IsValidCurrency() {
  return applyDecorators(
    IsNotEmpty({ message: 'currency is required' }),
    IsIn(SUPPORTED_CURRENCIES, {
      message: `currency must be one of: ${SUPPORTED_CURRENCIES.join(', ')}`,
    }),
  );
}
