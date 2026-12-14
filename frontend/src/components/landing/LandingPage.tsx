'use client';

import { useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import {
  ArrowRight,
  BarChart3,
  Boxes,
  Calculator,
  Check,
  ChevronDown,
  ClipboardList,
  Factory,
  FileSpreadsheet,
  Languages,
  Layers,
  PackageSearch,
  Receipt,
  ShoppingBag,
  ShoppingCart,
  Store,
  Truck,
  Wallet,
  Warehouse,
  Wrench,
  HandCoins,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { Link } from '@/i18n/navigation';
import { LanguageSwitcher } from '@/components/ui/LanguageSwitcher';
import { formatCurrency } from '@/lib/utils';
import { PRICING_PLANS } from '@shared/constants/billing';
import './landing.css';

type Item = { key: string; icon: LucideIcon };

const SEGMENTS: Item[] = [
  { key: 'retail', icon: Store },
  { key: 'wholesale', icon: Truck },
  { key: 'production', icon: Factory },
  { key: 'services', icon: Wrench },
];

const PAINS: Item[] = [
  { key: 'excel', icon: FileSpreadsheet },
  { key: 'stock', icon: PackageSearch },
  { key: 'cost', icon: Calculator },
  { key: 'debts', icon: HandCoins },
];

const MODULES: Item[] = [
  { key: 'inventory', icon: Warehouse },
  { key: 'sales', icon: ShoppingCart },
  { key: 'purchases', icon: ShoppingBag },
  { key: 'finance', icon: Wallet },
  { key: 'accounting', icon: BarChart3 },
  { key: 'production', icon: Layers },
];

const STEPS = ['register', 'setup', 'documents', 'reports'] as const;
const FACTS = ['trial', 'languages', 'currencies', 'standards'] as const;
const FAQ = ['who', 'trial', 'migrate', 'currency', 'accounting', 'security'] as const;
const NAV = [
  { href: '#segments', key: 'segments' },
  { href: '#modules', key: 'modules' },
  { href: '#pricing', key: 'pricing' },
  { href: '#faq', key: 'faq' },
] as const;

type Billing = 'monthly' | 'yearly';

export function LandingPage() {
  const t = useTranslations('landing');
  const locale = useLocale() as 'uz' | 'ru';
  const [billing, setBilling] = useState<Billing>('monthly');

  return (
    <div className="lp">
      <a href="#lp-main" className="app-skip-link">
        {t('skip')}
      </a>

      {/* ─── Header ─── */}
      <header className="lp-header">
        <div className="lp-container lp-header-row">
          <a href="#top" className="lp-logo" aria-label={t('brand')}>
            <span className="lp-logo-mark" aria-hidden>
              <Boxes size={18} />
            </span>
            {t('brand')}
          </a>
          <nav className="lp-nav" aria-label={t('navLabel')}>
            {NAV.map((n) => (
              <a key={n.key} href={n.href}>
                {t(`nav.${n.key}`)}
              </a>
            ))}
          </nav>
          <div className="lp-header-actions">
            <LanguageSwitcher />
            <Link href="/login" className="lp-btn lp-btn-ghost">
              {t('cta.login')}
            </Link>
            <Link href="/register" className="lp-btn lp-btn-primary lp-hide-sm">
              {t('cta.tryFree')}
            </Link>
          </div>
        </div>
      </header>

      <main id="lp-main" tabIndex={-1}>
        {/* ─── Hero ─── */}
        <section id="top" className="lp-hero">
          <div className="lp-container lp-hero-grid">
            <div>
              <p className="lp-eyebrow">{t('hero.eyebrow')}</p>
              <h1 className="lp-hero-title">{t('hero.title')}</h1>
              <p className="lp-hero-sub">{t('hero.subtitle')}</p>
              <div className="lp-cta-row">
                <Link href="/register" className="lp-btn lp-btn-primary lp-btn-lg">
                  {t('cta.start')}
                  <ArrowRight size={18} aria-hidden />
                </Link>
                <a href="#modules" className="lp-btn lp-btn-outline lp-btn-lg">
                  {t('cta.explore')}
                </a>
              </div>
              <p className="lp-hero-note">{t('hero.note')}</p>
            </div>
            <HeroPreview />
          </div>
        </section>

        {/* ─── Facts strip ─── */}
        <section className="lp-facts" aria-label={t('facts.label')}>
          <div className="lp-container lp-facts-grid">
            {FACTS.map((f) => (
              <div key={f} className="lp-fact">
                <span className="lp-fact-value">{t(`facts.${f}.value`)}</span>
                <span className="lp-fact-label">{t(`facts.${f}.label`)}</span>
              </div>
            ))}
          </div>
        </section>

        {/* ─── Who it is for ─── */}
        <section id="segments" className="lp-section">
          <div className="lp-container">
            <SectionHead title={t('segments.title')} subtitle={t('segments.subtitle')} />
            <div className="lp-grid lp-grid-4">
              {SEGMENTS.map(({ key, icon: Icon }) => (
                <article key={key} className="lp-card">
                  <span className="lp-icon" aria-hidden>
                    <Icon size={22} />
                  </span>
                  <h3>{t(`segments.${key}.title`)}</h3>
                  <p>{t(`segments.${key}.text`)}</p>
                </article>
              ))}
            </div>
          </div>
        </section>

        {/* ─── Pain points ─── */}
        <section className="lp-section lp-section-alt">
          <div className="lp-container">
            <SectionHead title={t('pains.title')} subtitle={t('pains.subtitle')} />
            <div className="lp-grid lp-grid-2">
              {PAINS.map(({ key, icon: Icon }) => (
                <article key={key} className="lp-pain">
                  <span className="lp-icon lp-icon-warn" aria-hidden>
                    <Icon size={20} />
                  </span>
                  <div>
                    <h3>{t(`pains.${key}.title`)}</h3>
                    <p>{t(`pains.${key}.text`)}</p>
                    <p className="lp-pain-fix">
                      <Check size={16} aria-hidden />
                      {t(`pains.${key}.fix`)}
                    </p>
                  </div>
                </article>
              ))}
            </div>
          </div>
        </section>

        {/* ─── Modules ─── */}
        <section id="modules" className="lp-section">
          <div className="lp-container">
            <SectionHead title={t('modules.title')} subtitle={t('modules.subtitle')} />
            <div className="lp-grid lp-grid-3">
              {MODULES.map(({ key, icon: Icon }) => (
                <article key={key} className="lp-card lp-module">
                  <span className="lp-icon" aria-hidden>
                    <Icon size={22} />
                  </span>
                  <h3>{t(`modules.${key}.title`)}</h3>
                  <p>{t(`modules.${key}.text`)}</p>
                  <ul>
                    {(['p1', 'p2', 'p3'] as const).map((p) => (
                      <li key={p}>
                        <Check size={15} aria-hidden />
                        {t(`modules.${key}.${p}`)}
                      </li>
                    ))}
                  </ul>
                </article>
              ))}
            </div>
          </div>
        </section>

        {/* ─── How to start ─── */}
        <section className="lp-section lp-section-alt">
          <div className="lp-container">
            <SectionHead title={t('steps.title')} subtitle={t('steps.subtitle')} />
            <ol className="lp-steps">
              {STEPS.map((s, i) => (
                <li key={s} className="lp-step">
                  <span className="lp-step-num" aria-hidden>
                    {String(i + 1).padStart(2, '0')}
                  </span>
                  <h3>{t(`steps.${s}.title`)}</h3>
                  <p>{t(`steps.${s}.text`)}</p>
                </li>
              ))}
            </ol>
            <CtaBanner title={t('ctaMid.title')} text={t('ctaMid.text')} />
          </div>
        </section>

        {/* ─── Pricing ─── */}
        <section id="pricing" className="lp-section">
          <div className="lp-container">
            <SectionHead title={t('pricing.title')} subtitle={t('pricing.subtitle')} />
            <div className="lp-billing" role="group" aria-label={t('pricing.periodLabel')}>
              {(['monthly', 'yearly'] as const).map((b) => (
                <button
                  key={b}
                  type="button"
                  aria-pressed={billing === b}
                  className={billing === b ? 'is-active' : undefined}
                  onClick={() => setBilling(b)}
                >
                  {t(`pricing.${b}`)}
                  {b === 'yearly' && <span className="lp-billing-badge">{t('pricing.yearlyBadge')}</span>}
                </button>
              ))}
            </div>
            <div className="lp-grid lp-grid-3 lp-plans">
              {PRICING_PLANS.map((plan) => {
                const price = billing === 'monthly' ? plan.priceMonthly : plan.priceYearly;
                const saving = plan.priceMonthly * 12 - plan.priceYearly;
                return (
                  <article key={plan.id} className={`lp-plan${plan.isPopular ? ' is-popular' : ''}`}>
                    {plan.isPopular && <span className="lp-plan-badge">{t('pricing.popular')}</span>}
                    <h3>{plan.name[locale]}</h3>
                    <p className="lp-plan-price">
                      <span>{formatCurrency(price, locale, plan.currency)}</span>
                      <small>{t(billing === 'monthly' ? 'pricing.perMonth' : 'pricing.perYear')}</small>
                    </p>
                    <p className="lp-plan-saving">
                      {billing === 'yearly' && saving > 0
                        ? t('pricing.saving', { amount: formatCurrency(saving, locale, plan.currency) })
                        : t('pricing.trial')}
                    </p>
                    <ul>
                      {plan.features.map((f) => (
                        <li key={f.uz}>
                          <Check size={16} aria-hidden />
                          {f[locale]}
                        </li>
                      ))}
                    </ul>
                    <Link
                      href="/register"
                      className={`lp-btn lp-btn-block ${plan.isPopular ? 'lp-btn-primary' : 'lp-btn-outline'}`}
                    >
                      {t('pricing.choose')}
                    </Link>
                  </article>
                );
              })}
            </div>
          </div>
        </section>

        {/* ─── FAQ ─── */}
        <section id="faq" className="lp-section lp-section-alt">
          <div className="lp-container lp-faq-wrap">
            <SectionHead title={t('faq.title')} subtitle={t('faq.subtitle')} />
            <div className="lp-faq">
              {FAQ.map((q) => (
                <details key={q}>
                  <summary>
                    {t(`faq.${q}.q`)}
                    <ChevronDown size={18} aria-hidden />
                  </summary>
                  <p>{t(`faq.${q}.a`)}</p>
                </details>
              ))}
            </div>
          </div>
        </section>

        {/* ─── Final CTA ─── */}
        <section className="lp-section">
          <div className="lp-container">
            <CtaBanner title={t('ctaFinal.title')} text={t('ctaFinal.text')} large />
          </div>
        </section>
      </main>

      {/* ─── Footer ─── */}
      <footer className="lp-footer">
        <div className="lp-container lp-footer-grid">
          <div>
            <span className="lp-logo">
              <span className="lp-logo-mark" aria-hidden>
                <Boxes size={18} />
              </span>
              {t('brand')}
            </span>
            <p className="lp-footer-about">{t('footer.about')}</p>
          </div>
          <nav aria-label={t('footer.product')}>
            <h4>{t('footer.product')}</h4>
            {NAV.map((n) => (
              <a key={n.key} href={n.href}>
                {t(`nav.${n.key}`)}
              </a>
            ))}
          </nav>
          <nav aria-label={t('footer.account')}>
            <h4>{t('footer.account')}</h4>
            <Link href="/login">{t('cta.login')}</Link>
            <Link href="/register">{t('cta.register')}</Link>
          </nav>
          <div>
            <h4>{t('footer.language')}</h4>
            <p className="lp-footer-lang">
              <Languages size={16} aria-hidden />
              {t('footer.languageText')}
            </p>
          </div>
        </div>
        <div className="lp-container lp-footer-bottom">
          <span>{t('footer.copyright', { year: new Date().getFullYear() })}</span>
          <span>{t('footer.country')}</span>
        </div>
      </footer>
    </div>
  );
}

function SectionHead({ title, subtitle }: { title: string; subtitle: string }) {
  return (
    <div className="lp-section-head">
      <h2>{title}</h2>
      <p>{subtitle}</p>
    </div>
  );
}

function CtaBanner({ title, text, large }: { title: string; text: string; large?: boolean }) {
  const t = useTranslations('landing');
  return (
    <div className={`lp-cta${large ? ' lp-cta-lg' : ''}`}>
      <div>
        <h2>{title}</h2>
        <p>{text}</p>
      </div>
      <div className="lp-cta-row">
        <Link href="/register" className="lp-btn lp-btn-primary lp-btn-lg">
          {t('cta.start')}
          <ArrowRight size={18} aria-hidden />
        </Link>
        <Link href="/login" className="lp-btn lp-btn-outline lp-btn-lg">
          {t('cta.login')}
        </Link>
      </div>
    </div>
  );
}

/** A drawn, data-free sketch of the dashboard: illustrative, not real figures. */
function HeroPreview() {
  const t = useTranslations('landing.preview');
  const bars = [42, 58, 36, 70, 52, 84, 64];
  return (
    <div className="lp-preview" aria-hidden>
      <div className="lp-preview-bar">
        <span />
        <span />
        <span />
      </div>
      <div className="lp-preview-body">
        <div className="lp-preview-stats">
          {([
            ['sales', ShoppingCart],
            ['stock', Boxes],
            ['cash', Wallet],
          ] as const).map(([k, Icon]) => (
            <div key={k} className="lp-preview-stat">
              <Icon size={16} />
              <span>{t(k)}</span>
              <i />
            </div>
          ))}
        </div>
        <div className="lp-preview-chart">
          {bars.map((h, i) => (
            <span key={i} style={{ height: `${h}%` }} />
          ))}
        </div>
        <div className="lp-preview-list">
          {([
            ['receipt', Receipt],
            ['invoice', ClipboardList],
            ['payment', Wallet],
          ] as const).map(([k, Icon]) => (
            <div key={k} className="lp-preview-row">
              <Icon size={15} />
              <span>{t(k)}</span>
              <em>{t('posted')}</em>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
