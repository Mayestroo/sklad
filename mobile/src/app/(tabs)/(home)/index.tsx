import { router } from 'expo-router';
import { useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { periodRange, type Period } from '@/lib/dates';
import { localized } from '@/lib/api-url';
import { useSession } from '@/lib/session';
import { useCashAccounts, useDashboard, useLowStock } from '@/features/queries';
import { TransactionRow } from '@/features/rows';
import { BarRow, uzs } from '@/features/report-rows';
import { barShares } from '@/lib/report-math';
import { EmptyState, ErrorState, Loading, Metric, money, PillButton } from '@/ui/Bits';
import { icons } from '@/ui/Icon';
import { GroupedScreen, Row, Section } from '@/ui/List';
import { Segmented } from '@/ui/Segmented';
import { useColors } from '@/ui/theme';
import { formatQuantity } from '@shared/format/money';
import { LEDGER_CURRENCY } from '@shared/constants/currency';

const PERIODS: Period[] = ['today', 'week', 'month'];

export default function Home() {
  const c = useColors();
  const { t, locale, can } = useSession();
  const [period, setPeriod] = useState<Period>('month');
  const range = periodRange(period);
  const analytics = can('analytics:view');

  const dash = useDashboard(range.from, range.to, analytics);
  const low = useLowStock(can('inventory:view'));
  // Without analytics the cash balances still come from finance (if allowed).
  const accounts = useCashAccounts(!analytics && can('finance:view'));

  const refreshing = dash.isRefetching || low.isRefetching;
  const refresh = () => {
    void dash.refetch();
    void low.refetch();
    void accounts.refetch();
  };

  const d = dash.data;
  const cashAccounts = d?.finance.accounts ?? accounts.data ?? [];
  const receivable = d?.debts.receivable.byCurrency ?? [];
  const payable = d?.debts.payable.byCurrency ?? [];
  // Best sellers of the period, in UZS at each invoice's own rate (ADR 0023).
  const topProducts = d?.topProducts ?? [];
  const topShares = barShares(topProducts.map((p) => p.totalRevenue));

  return (
    <GroupedScreen refreshing={refreshing} onRefresh={refresh}>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.quick}
      >
        {can('sales:create') ? (
          <PillButton prominent icon={icons.plus} label={t('home.newSale')} onPress={() => router.push('/sale-new')} />
        ) : null}
        {can('inventory:create') ? (
          <PillButton icon={icons.truck} label={t('home.newPurchase')} onPress={() => router.push('/purchase-new')} />
        ) : null}
        {can('finance:create') ? (
          <PillButton icon={icons.banknote} label={t('home.newPayment')} onPress={() => router.push('/payment-new')} />
        ) : null}
        {can('sales:create') ? (
          <PillButton icon={icons.person} label={t('cpForm.newCustomer')} onPress={() => router.push({ pathname: '/counterparty-form', params: { type: 'CUSTOMER' } })} />
        ) : null}
        {can('inventory:create') ? (
          <PillButton icon={icons.box} label={t('productNew.title')} onPress={() => router.push('/product-new')} />
        ) : null}
        {can('inventory:view') ? (
          <PillButton icon={icons.scan} label={t('home.scan')} onPress={() => router.push('/scan')} />
        ) : null}
      </ScrollView>

      {analytics ? (
        <>
          <View style={styles.segment}>
            <Segmented
              options={PERIODS.map((p) => ({ value: p, label: t(`home.period.${p}` as const) }))}
              value={period}
              onChange={setPeriod}
            />
          </View>

          {dash.isPending ? (
            <Loading />
          ) : dash.isError ? (
            <ErrorState error={dash.error} onRetry={refresh} />
          ) : d ? (
            <>
              <View style={styles.grid}>
                <Metric
                  label={t('home.sales')}
                  icon={icons.chart}
                  color={c.blue}
                  values={d.sales.byCurrency.map((s) => money(s.amount, s.currency))}
                  caption={t('home.invoices', { count: d.sales.invoiceCount })}
                  onPress={can('sales:view') ? () => router.navigate('/sales') : undefined}
                />
                <Metric
                  label={t('home.grossProfit')}
                  icon={icons.banknote}
                  color={c.green}
                  values={[money(d.finance.profit.grossProfit, LEDGER_CURRENCY)]}
                />
              </View>
              <View style={styles.grid}>
                <Metric
                  label={t('home.receivable')}
                  icon={icons.arrowDown}
                  color={c.teal}
                  values={receivable.map((r) => money(r.amount, r.currency))}
                  caption={`${d.debts.receivable.count}`}
                  onPress={() => router.push({ pathname: '/more/counterparties', params: { filter: 'receivables' } })}
                />
                <Metric
                  label={t('home.payable')}
                  icon={icons.arrowUp}
                  color={c.orange}
                  values={payable.map((r) => money(r.amount, r.currency))}
                  caption={`${d.debts.payable.count}`}
                  onPress={() => router.push({ pathname: '/more/counterparties', params: { filter: 'payables' } })}
                />
              </View>
            </>
          ) : null}
        </>
      ) : null}

      {cashAccounts.length > 0 ? (
        <Section title={t('home.cash')}>
          {cashAccounts.map((a) => (
            <Row
              key={a.id}
              icon={a.accountType === 'BANK' ? icons.building : icons.banknote}
              iconColor={a.accountType === 'BANK' ? c.indigo : c.green}
              title={localized(a.name, locale)}
              value={money(a.balance, a.currency)}
              valueColor={c.label}
              onPress={can('finance:view') ? () => router.navigate({ pathname: '/finance', params: { accountId: a.id } }) : undefined}
            />
          ))}
        </Section>
      ) : null}

      {topProducts.length > 0 ? (
        <Section title={t('an.topProducts')} footer={t('an.uzsNote')}>
          {topProducts.map((p, i) => (
            <BarRow
              key={p.productId}
              label={localized(p.productName, locale) || p.sku}
              value={uzs(p.totalRevenue)}
              caption={`${p.sku} · ${formatQuantity(p.totalQuantity)} ${p.unitOfMeasure}`}
              bars={[{ share: topShares[i], color: c.blue }]}
              onPress={can('inventory:view') ? () => router.push(`/products/${p.productId}`) : undefined}
            />
          ))}
        </Section>
      ) : null}

      {(low.data?.length ?? 0) > 0 ? (
        <Section title={t('products.onlyLow')}>
          {low.data!.slice(0, 5).map((p) => (
            <Row
              key={p.id}
              icon={icons.warning}
              iconColor={c.orange}
              title={localized(p.name, locale)}
              subtitle={p.sku}
              value={formatQuantity(p.totalStock ?? 0)}
              valueColor={c.orange}
              onPress={() => router.push(`/products/${p.id}`)}
            />
          ))}
        </Section>
      ) : null}

      {d && d.debts.receivable.topDebtors.length > 0 ? (
        <Section title={t('home.topDebtors')}>
          {d.debts.receivable.topDebtors.slice(0, 5).map((r) => (
            <Row
              key={`${r.id}-${r.currency}`}
              icon={icons.person}
              iconColor={c.indigo}
              title={r.name}
              value={money(r.amount, r.currency)}
              valueColor={c.green}
              onPress={() => router.push(`/more/counterparty/${r.id}`)}
            />
          ))}
        </Section>
      ) : null}

      {d && d.recentTransactions.length > 0 ? (
        <Section title={t('home.recent')}>
          {d.recentTransactions.slice(0, 6).map((tx) => (
            <TransactionRow key={tx.id} tx={tx} />
          ))}
        </Section>
      ) : null}

      {!analytics && cashAccounts.length === 0 && !low.data?.length ? (
        <EmptyState icon={icons.chart} title={t('home.noAnalytics')} />
      ) : null}
    </GroupedScreen>
  );
}

const styles = StyleSheet.create({
  quick: { paddingHorizontal: 16, gap: 8, paddingTop: 4 },
  segment: { marginHorizontal: 16, marginTop: 20 },
  grid: { flexDirection: 'row', gap: 12, marginHorizontal: 16, marginTop: 12 },
});
