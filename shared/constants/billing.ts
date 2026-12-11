/**
 * Subscription plans: the one list the billing API, the super-admin console
 * and the web app read. Prices are monthly/yearly amounts in PLAN_CURRENCY.
 *
 * No runtime imports (only types), so Node's test runner can load it.
 */
import type { PricingPlan, SubscriptionPlan } from '../types/billing';

export const SUBSCRIPTION_PLANS = ['STARTER', 'PROFESSIONAL', 'ENTERPRISE'] as const satisfies readonly SubscriptionPlan[];

/** Plans are sold in Uzbekistan and billed in soum. */
export const PLAN_CURRENCY = 'UZS' as const;

/** Plan given to a company created from the super-admin console without one. */
export const DEFAULT_TENANT_PLAN: SubscriptionPlan = 'PROFESSIONAL';

/** Length of one paid subscription period, in days. */
export const SUBSCRIPTION_PERIOD_DAYS = 30;

export const PRICING_PLANS: readonly PricingPlan[] = [
  {
    id: 'STARTER',
    name: { uz: "Starter (Boshlang'ich)", ru: 'Starter (Базовый)' },
    priceMonthly: 490000,
    currency: PLAN_CURRENCY,
    priceYearly: 4900000,
    features: [
      {
        uz: 'Ombor va tovarlar hisobi',
        ru: 'Склад и учёт товаров',
      },
      {
        uz: "Hisob-faktura va sotuvlar bo'limi",
        ru: 'Счета-фактуры и продажи',
      },
      { uz: 'Bitta omborxona', ru: 'Один склад' },
      {
        uz: 'Shtrix-kod skaner va PDF eksport',
        ru: 'Сканер штрих-кодов и экспорт PDF',
      },
    ],
  },
  {
    id: 'PROFESSIONAL',
    name: {
      uz: 'Professional (Buxgalteriya)',
      ru: 'Professional (Бухгалтерия)',
    },
    priceMonthly: 990000,
    currency: PLAN_CURRENCY,
    priceYearly: 9900000,
    isPopular: true,
    features: [
      {
        uz: 'Starter tarifi barcha imkoniyatlari',
        ru: 'Все возможности тарифа Starter',
      },
      {
        uz: "BHMS bo'yicha ikki yozuvli buxgalteriya hisobi",
        ru: 'Бухгалтерский учёт по двойной записи (НСБУ)',
      },
      {
        uz: 'Shakl 1 (Balans) va Shakl 2 (P&L) hisobotlar',
        ru: 'Отчёты Форма 1 (Баланс) и Форма 2 (P&L)',
      },
      {
        uz: 'CRM Kanban quvuri va mijozlar tarixi',
        ru: 'CRM Канбан воронка и история клиентов',
      },
    ],
  },
  {
    id: 'ENTERPRISE',
    name: { uz: 'Enterprise (Korporativ)', ru: 'Enterprise (Корпоративный)' },
    priceMonthly: 1990000,
    currency: PLAN_CURRENCY,
    priceYearly: 19900000,
    features: [
      {
        uz: 'Professional tarifi barcha imkoniyatlari',
        ru: 'Все возможности тарифа Professional',
      },
      {
        uz: "Ko'p filialli (Multi-Branch) va Multi-Ombor tizimi",
        ru: 'Многофилиальная и многоскладская система',
      },
      {
        uz: "Yo'ldagi tovarlar (In-Transit 2920) provodkalari",
        ru: 'Проводки товаров в пути (In-Transit 2920)',
      },
      {
        uz: "VIP texnik qo'llab-quvvatlash va REST API",
        ru: 'VIP техподдержка и REST API',
      },
    ],
  },
];

export function findPricingPlan(id: string): PricingPlan | undefined {
  return PRICING_PLANS.find((plan) => plan.id === id);
}
