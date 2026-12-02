import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import type { AccountingReportType, BalanceReport, CashFlowReport, ProfitLossReport } from '@shared/types/accounting';
import { formatYmd } from '@/lib/dates';
import { isReportPeriod, REPORT_PERIODS, reportRange, type ReportPeriod } from '@/lib/report-math';
import { useSession } from '@/lib/session';
import { useAccountingReport } from '@/features/queries';
import { reportLineRows, uzs } from '@/features/report-rows';
import { ErrorState, Loading } from '@/ui/Bits';
import { icons } from '@/ui/Icon';
import { GroupedScreen, Row, Section } from '@/ui/List';
import { Segmented } from '@/ui/Segmented';
import { Text } from '@/ui/Text';
import { type, useColors } from '@/ui/theme';

const TYPES: AccountingReportType[] = ['profit-loss', 'balance', 'cash-flow'];

/** Profit and loss, balance sheet and cash flow in plain words, all UZS (ADR 0006). */
export default function AccountingReports() {
  const params = useLocalSearchParams<{ period?: string }>();
  const { t } = useSession();
  const [kind, setKind] = useState<AccountingReportType>('profit-loss');
  const [period, setPeriod] = useState<ReportPeriod>(isReportPeriod(params.period) ? params.period : 'month');
  const range = reportRange(period);
  const q = useAccountingReport(kind, range.from, range.to);
  // A kept previous answer may be of the other type while the new one loads.
  const r = q.data?.type === kind ? q.data : undefined;

  return (
    <GroupedScreen refreshing={q.isRefetching} onRefresh={() => void q.refetch()}>
      <View style={styles.segment}>
        <Segmented
          options={TYPES.map((k) => ({ value: k, label: t(`acc.reportShort.${k}`) }))}
          value={kind}
          onChange={setKind}
        />
        <Segmented
          options={REPORT_PERIODS.map((p) => ({ value: p, label: t(`acc.period.${p}`) }))}
          value={period}
          onChange={setPeriod}
        />
      </View>

      {q.isError ? (
        <ErrorState error={q.error} onRetry={() => void q.refetch()} />
      ) : !r ? (
        <Loading />
      ) : r.type === 'profit-loss' ? (
        <ProfitLoss r={r} from={range.from} to={range.to} />
      ) : r.type === 'balance' ? (
        <Balance r={r} to={range.to} />
      ) : (
        <CashFlow r={r} from={range.from} to={range.to} />
      )}
    </GroupedScreen>
  );
}

function Headline({ title, text }: { title: string; text: string }) {
  const c = useColors();
  return (
    <View style={styles.hero}>
      <Text style={[type.subhead, { color: c.secondaryLabel }]}>{title}</Text>
      <Text style={[type.largeTitle, { color: c.label, fontVariant: ['tabular-nums'] }]} adjustsFontSizeToFit numberOfLines={1}>
        {text}
      </Text>
    </View>
  );
}

function ProfitLoss({ r, from, to }: { r: ProfitLossReport; from: string; to: string }) {
  const c = useColors();
  const { t, locale } = useSession();
  return (
    <>
      <Headline
        title={`${t('acc.report.profit-loss')} · ${formatYmd(from)} — ${formatYmd(to)}`}
        text={t(r.netProfit < 0 ? 'acc.pnlLoss' : 'acc.pnlProfit', { profit: uzs(Math.abs(r.netProfit)) })}
      />
      <Section title={t('acc.revenue')}>
        {r.revenue.length ? reportLineRows(r.revenue, { locale, color: c.label, from, to }) : <Row title={t('acc.nothing')} />}
        <Row title={t('acc.total')} value={uzs(r.totalRevenue)} valueColor={c.green} />
      </Section>
      <Section title={t('acc.expenses')}>
        {r.expenses.length ? reportLineRows(r.expenses, { locale, color: c.label, from, to }) : <Row title={t('acc.nothing')} />}
        <Row title={t('acc.total')} value={uzs(r.totalExpenses)} valueColor={c.red} />
      </Section>
      <Section footer={t('acc.uzsFooter')}>
        <Row title={t('acc.netProfit')} value={uzs(r.netProfit)} valueColor={r.netProfit < 0 ? c.red : c.green} />
      </Section>
    </>
  );
}

function Balance({ r, to }: { r: BalanceReport; to: string }) {
  const c = useColors();
  const { t, locale } = useSession();
  return (
    <>
      <Headline title={`${t('acc.report.balance')} · ${t('acc.asOf', { date: formatYmd(to) })}`} text={uzs(r.totalAssets)} />
      <Section>
        <Row
          icon={r.isBalanced ? icons.shield : icons.warning}
          iconColor={r.isBalanced ? c.green : c.red}
          title={r.isBalanced ? t('acc.balanced') : t('acc.notBalanced')}
        />
      </Section>
      <Section title={t('acc.assets')}>
        {reportLineRows(r.assets, { locale, color: c.label, to })}
        <Row title={t('acc.total')} value={uzs(r.totalAssets)} valueColor={c.label} />
      </Section>
      <Section title={t('acc.liabilities')}>
        {reportLineRows(r.liabilities, { locale, color: c.label, to })}
        <Row title={t('acc.total')} value={uzs(r.totalLiabilities)} valueColor={c.label} />
      </Section>
      <Section title={t('acc.equity')} footer={t('acc.uzsFooter')}>
        {reportLineRows(r.equity, { locale, color: c.label, to })}
        <Row title={t('acc.total')} value={uzs(r.totalEquity)} valueColor={c.label} />
      </Section>
    </>
  );
}

function CashFlow({ r, from, to }: { r: CashFlowReport; from: string; to: string }) {
  const c = useColors();
  const { t, locale } = useSession();
  return (
    <>
      <Headline title={`${t('acc.report.cash-flow')} · ${formatYmd(from)} — ${formatYmd(to)}`} text={uzs(r.closing)} />
      <Section>
        <Row title={t('acc.opening')} value={uzs(r.opening)} valueColor={c.label} />
        <Row title={t('acc.inflow')} value={uzs(r.inflow)} valueColor={c.green} />
        <Row title={t('acc.outflow')} value={uzs(r.outflow)} valueColor={c.red} />
        <Row title={t('acc.closing')} value={uzs(r.closing)} valueColor={c.label} />
      </Section>
      <Section title={t('acc.inflowBy')}>
        {r.inflowBy.length ? reportLineRows(r.inflowBy, { locale, color: c.label, from, to }) : <Row title={t('acc.nothing')} />}
      </Section>
      <Section title={t('acc.outflowBy')} footer={t('acc.uzsFooter')}>
        {r.outflowBy.length ? reportLineRows(r.outflowBy, { locale, color: c.label, from, to }) : <Row title={t('acc.nothing')} />}
      </Section>
    </>
  );
}

const styles = StyleSheet.create({
  segment: { marginHorizontal: 16, marginTop: 8, gap: 10 },
  hero: { alignItems: 'center', gap: 6, paddingHorizontal: 24, paddingTop: 16 },
});
