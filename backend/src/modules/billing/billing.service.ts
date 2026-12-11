import {
  Injectable,
  BadRequestException,
  NotFoundException,
} from '@nestjs/common';
import { nextDocumentNumber } from '../../common/sequences/document-sequence';
import { PrismaService } from '../../common/prisma';
import type { PricingPlan, SubscriptionPlan } from '../../../../shared/types';
import {
  PRICING_PLANS,
  SUBSCRIPTION_PERIOD_DAYS,
  findPricingPlan,
} from '../../../../shared/constants/billing';

@Injectable()
export class BillingService {
  constructor(private readonly prisma: PrismaService) {}

  getPlans(): readonly PricingPlan[] {
    return PRICING_PLANS;
  }

  async getSubscriptionStatus(tenantId: string) {
    const company = await this.prisma.company.findUnique({
      where: { id: tenantId },
    });

    if (!company) {
      throw new NotFoundException('Company not found');
    }

    const currentSub = await this.prisma.subscription.findFirst({
      where: { tenantId },
      orderBy: { createdAt: 'desc' },
    });

    const now = new Date();
    let daysRemaining = 0;

    if (currentSub) {
      daysRemaining = Math.max(
        0,
        Math.ceil(
          (new Date(currentSub.endDate).getTime() - now.getTime()) /
            (1000 * 60 * 60 * 24),
        ),
      );
    } else if (company.trialEndsAt) {
      daysRemaining = Math.max(
        0,
        Math.ceil(
          (new Date(company.trialEndsAt).getTime() - now.getTime()) /
            (1000 * 60 * 60 * 24),
        ),
      );
    }

    return {
      companyName: company.name,
      status: currentSub ? currentSub.status : company.status,
      plan: currentSub ? currentSub.plan : 'STARTER',
      trialEndsAt: company.trialEndsAt,
      nextBillingAt: currentSub
        ? currentSub.nextBillingAt
        : company.trialEndsAt,
      daysRemaining,
    };
  }

  async createCheckout(
    tenantId: string,
    planId: SubscriptionPlan,
    method: 'CLICK' | 'PAYME' | 'BANK_TRANSFER',
  ) {
    const selectedPlan = findPricingPlan(planId);
    if (!selectedPlan) {
      throw new BadRequestException('Invalid subscription plan');
    }

    const provider = providerConfig(method);

    const paymentNumber = await nextDocumentNumber(
      this.prisma,
      tenantId,
      'SUBSCRIPTION_PAYMENT',
    );
    const amount = selectedPlan.priceMonthly;

    // Create Subscription record
    const startDate = new Date();
    const endDate = new Date();
    endDate.setDate(endDate.getDate() + SUBSCRIPTION_PERIOD_DAYS);

    const sub = await this.prisma.subscription.create({
      data: {
        tenantId,
        plan: planId,
        status: 'TRIAL',
        amount,
        currency: selectedPlan.currency,
        startDate,
        endDate,
        nextBillingAt: endDate,
      },
    });

    const payment = await this.prisma.subscriptionPayment.create({
      data: {
        tenantId,
        subscriptionId: sub.id,
        paymentNumber,
        method,
        amount,
        status: 'DRAFT',
      },
    });

    // Generate Click / Payme checkout payload
    let checkoutUrl = '';
    if (method === 'CLICK') {
      checkoutUrl = `https://my.click.uz/services/pay?service_id=${provider.CLICK_SERVICE_ID}&merchant_id=${provider.CLICK_MERCHANT_ID}&amount=${amount}&transaction_param=${payment.id}`;
    } else if (method === 'PAYME') {
      const base64Data = Buffer.from(
        `m=${provider.PAYME_MERCHANT_ID};ac.payment_id=${payment.id};a=${amount * 100}`,
      ).toString('base64');
      checkoutUrl = `https://checkout.paycom.uz/${base64Data}`;
    } else {
      checkoutUrl = `/accounting/reports`;
    }

    return {
      paymentNumber,
      amount,
      method,
      checkoutUrl,
      paymentId: payment.id,
    };
  }

  async getPaymentHistory(tenantId: string) {
    return this.prisma.subscriptionPayment.findMany({
      where: { tenantId },
      orderBy: { createdAt: 'desc' },
    });
  }
}

const PROVIDER_ENV = {
  CLICK: ['CLICK_MERCHANT_ID', 'CLICK_SERVICE_ID'],
  PAYME: ['PAYME_MERCHANT_ID'],
  BANK_TRANSFER: [],
} as const;

/** The provider's merchant ids; a checkout for an unconfigured provider is refused. */
function providerConfig(
  method: keyof typeof PROVIDER_ENV,
): Record<string, string> {
  const out: Record<string, string> = {};
  const missing: string[] = [];
  for (const key of PROVIDER_ENV[method]) {
    const value = process.env[key]?.trim();
    if (value) out[key] = value;
    else missing.push(key);
  }
  if (missing.length > 0) {
    throw new BadRequestException(
      `${method} payments are not configured on this server (${missing.join(', ')})`,
    );
  }
  return out;
}
