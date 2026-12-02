import { router } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { formatQuantity } from '@shared/format/money';
import { localized } from '@/lib/api-url';
import { ANALYTICS_RANGES, barShares, monthOf, type AnalyticsRange } from '@/lib/report-math';
import { useSession } from '@/lib/session';
import { useAnalytics } from '@/features/queries';
import { BarRow, uzs } from '@/features/report-rows';
import { EmptyState, ErrorState, Loading, Metric, money } from '@/ui/Bits';
import { icons } from '@/ui/Icon';
import { GroupedScreen, Row, Section } from '@/ui/List';
import { Segmented } from '@/ui/Segmented';
import { useColors } from '@/ui/theme';

/**
 * Sales analytics of posted documents: KPIs, monthly trend, best products,
 * clients and categories. Revenue and debts stay per currency (ADR 0023);
 * the rankings are in UZS at each document's own rate, as the API returns them.
 */
export default function Analytics() {
  const c = useColors();
  const { t, locale, can } = useSession();
  const [range, setRange] = useState<AnalyticsRange>('month');
  const a = useAnalytics(range);
  const all = [a.kpi, a.trend, a.products, a.clients, a.categories, a.ratios];
  const refresh = () => all.forEach((q) => void q.refetch());

  const kpi = a.kpi.data;
  const trend = a.trend.data ?? [];
  const trendShares = barShares(trend.flatMap((p) => [p.revenue, p.profit]));
  const products = a.products.data ?? [];
  const productShares = barShares(products.map((p) => p.totalRevenue));
  const clients = a.clients.data ?? [];
  const clientShares = barShares(clients.map((x) => x.totalSpent));
  const categories = a.categories.data ?? [];
  const ratios = a.ratios.data;
  const days = (n: number | null | undefined) => (n === null || n === undefined ? '—' : t('an.days', { count: n }));

  return (
    <GroupedScreen refreshing={all.some((q) => q.isRefetching)} onRefresh={refresh}>
      <View style={styles.segment}>
        <Segmented
          options={ANALYTICS_RANGES.map((r) => ({ value: r, label: t(`an.range.${r}`) }))}
          value={range}
          onChange={setRange}
        />
      </View>

      {a.kpi.isPending ? (
        <Loading />
      ) : a.kpi.isError ? (
        <ErrorState error={a.kpi.error} onRetry={refresh} />
      ) : kpi ? (
        <>
          <View style={styles.grid}>
            <Metric
              label={t('an.revenue')}
              icon={icons.chart}
              color={c.blue}
              values={kpi.totalRevenueByCurrency.map((r) => money(r.amount, r.currency))}
            />
            <Metric
              label={t('an.grossProfit')}
              icon={icons.banknote}
              color={c.green}
              values={[uzs(kpi.grossProfit)]}
              caption={t('an.margin', { value: kpi.netProfitMargin })}
            />
          </View>
          <View style={styles.grid}>
            <Metric
              label={t('an.receivable')}
              icon={icons.arrowDown}
              color={c.teal}
              values={kpi.receivablesByCurrency.map((r) => money(r.amount, r.currency))}
              onPress={can('sales:view') ? () => router.push({ pathname: '/more/counterparties', params: { filter: 'receivables' } }) : undefined}
            />
            <Metric
              label={t('an.payable')}
              icon={icons.arrowUp}
              color={c.orange}
              values={kpi.payablesByCurrency.map((r) => money(r.amount, r.currency))}
              onPress={can('sales:view') ? () => router.push({ pathname: '/more/counterparties', params: { filter: 'payables' } }) : undefined}
            />
          </View>
          <View style={styles.grid}>
            <Metric
              label={t('an.inventory')}
              icon={icons.warehouse}
              color={c.purple}
              values={[money(kpi.inventoryValuation, kpi.inventoryCurrency)]}
              caption={t('an.inventoryCaption')}
            />
          </View>
        </>
      ) : null}

      {trend.length > 0 ? (
        <Section title={t('an.trend')} footer={t('an.trendFooter')}>
          {trend.map((p, i) => {
            const m = monthOf(p.period);
            return (
              <BarRow
                key={p.period}
                label={m ? `${String(m.month + 1).padStart(2, '0')}.${m.year}` : p.period}
                value={uzs(p.revenue)}
                caption={`${t('acc.card.profit')}: ${uzs(p.profit)}`}
                bars={[
                  { share: trendShares[i * 2], color: c.blue },
                  { share: trendShares[i * 2 + 1], color: p.profit < 0 ? c.red : c.green },
                ]}
              />
            );
          })}
        </Section>
      ) : null}

      {products.length > 0 ? (
        <Section title={t('an.topProducts')} footer={t('an.uzsNote')}>
          {products.map((p, i) => (
            <BarRow
              key={p.productId}
              label={localized(p.productName, locale) || p.sku}
              value={uzs(p.totalRevenue)}
              caption={`${p.sku} · ${formatQuantity(p.totalQuantity)} ${p.unitOfMeasure}`}
              bars={[{ share: productShares[i], color: c.blue }]}
              onPress={can('inventory:view') ? () => router.push(`/products/${p.productId}`) : undefined}
            />
          ))}
        </Section>
      ) : null}

      {clients.length > 0 ? (
        <Section title={t('an.topClients')} footer={t('an.uzsNote')}>
          {clients.map((x, i) => (
            <BarRow
              key={x.counterpartyId}
              label={x.name}
              value={uzs(x.totalSpent)}
              caption={t('an.invoices', { count: x.invoiceCount })}
              bars={[{ share: clientShares[i], color: c.indigo }]}
              onPress={can('sales:view') ? () => router.push(`/more/counterparty/${x.counterpartyId}`) : undefined}
            />
          ))}
        </Section>
      ) : null}

      {categories.length > 0 ? (
        <Section title={t('an.categories')} footer={t('an.uzsNote')}>
          {categories.map((x) => (
            <BarRow
              key={x.categoryId}
              label={localized(x.categoryName, locale)}
              value={`${x.percentage}%`}
              caption={uzs(x.revenue)}
              bars={[{ share: x.percentage / 100, color: c.teal }]}
            />
          ))}
        </Section>
      ) : null}

      {kpi && !a.trend.isPending && trend.length === 0 ? <EmptyState icon={icons.chart} title={t('an.nothing')} /> : null}

      {ratios ? (
        <Section title={t('an.ratios')} footer={t('an.ratiosFooter')}>
          <Row title={t('an.workingCapital')} value={ratios.workingCapital === null ? '—' : uzs(ratios.workingCapital)} valueColor={c.label} />
          <Row title={t('an.inventoryDays')} value={days(ratios.inventoryTurnoverDays)} valueColor={c.label} />
          <Row title={t('an.arDays')} value={days(ratios.arCollectionDays)} valueColor={c.label} />
        </Section>
      ) : null}
    </GroupedScreen>
  );
}

const styles = StyleSheet.create({
  segment: { marginHorizontal: 16, marginTop: 8 },
  grid: { flexDirection: 'row', gap: 12, marginHorizontal: 16, marginTop: 12 },
});
