import { IsIn } from 'class-validator';
import { SUBSCRIPTION_PLANS } from '../../../../../shared/constants/billing';
import type { SubscriptionPlan } from '../../../../../shared/types/billing';

export class CreateCheckoutDto {
  @IsIn(SUBSCRIPTION_PLANS)
  planId: SubscriptionPlan;

  @IsIn(['CLICK', 'PAYME', 'BANK_TRANSFER'])
  method: 'CLICK' | 'PAYME' | 'BANK_TRANSFER';
}
