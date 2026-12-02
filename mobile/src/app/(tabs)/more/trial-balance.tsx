import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { formatYmd } from '@/lib/dates';
import { isReportPeriod, REPORT_PERIODS, reportRange, type ReportPeriod } from '@/lib/report-math';
import { useSession } from '@/lib/session';
import { useTrialBalance } from '@/features/queries';
import { accountName, uzs } from '@/features/report-rows';
import { EmptyState, ErrorState, IosSwitch, Loading } from '@/ui/Bits';
import { icons } from '@/ui/Icon';
import { GroupedScreen, Row, Section } from '@/ui/List';
import { Segmented } from '@/ui/Segmented';
import { useColors } from '@/ui/theme';

/**
 * Trial balance (the web's accountant overview): each account's balance at the
 * start, debit and credit turnover, and balance at the end of the period.
 */
export default function TrialBalance() {
  const params = useLocalSearchParams<{ period?: string }>();
  const c = useColors();
  const { t, locale } = useSession();
  const [period, setPeriod] = useState<ReportPeriod>(isReportPeriod(params.period) ? params.period : 'month');
  const [search, setSearch] = useState('');
  const [showZero, setShowZero] = useState(false);
  const range = reportRange(period);
  const q = useTrialBalance(range.from, range.to);
  const r = q.data;

  const needle = search.trim().toLowerCase();
  const items = (r?.items ?? []).filter((it) => {
    const moved = it.openingBalance !== 0 || it.debitTurnover !== 0 || it.creditTurnover !== 0 || it.closingBalance !== 0;
    if (!moved && !showZero) return false;
    if (!needle) return true;
    return it.accountCode.toLowerCase().includes(needle) || accountName(it, locale).toLowerCase().includes(needle);
  });
  const balanced = r ? Math.abs(r.totalDebitTurnover - r.totalCreditTurnover) < 0.01 : true;

  return (
    <GroupedScreen refreshing={q.isRefetching} onRefresh={() => void q.refetch()}>
      <Stack.Screen
        options={{
          headerSearchBarOptions: {
            placeholder: t('acc.tbSearch'),
            onChangeText: (e) => setSearch(e.nativeEvent.text),
          },
        }}
      />
      <View style={styles.segment}>
        <Segmented
          options={REPORT_PERIODS.map((p) => ({ value: p, label: t(`acc.period.${p}`) }))}
          value={period}
          onChange={setPeriod}
        />
      </View>

      <Section>
        <Row title={t('acc.tbShowZero')} trailing={<IosSwitch value={showZero} onValueChange={setShowZero} />} />
      </Section>

      {q.isPending ? (
        <Loading />
      ) : q.isError || !r ? (
        <ErrorState error={q.error} onRetry={() => void q.refetch()} />
      ) : items.length === 0 ? (
        <EmptyState icon={icons.book} title={t('acc.nothing')} />
      ) : (
        <>
          <Section
            title={t('acc.tbTitle')}
            footer={t('acc.range', { from: formatYmd(r.periodStart), to: formatYmd(r.periodEnd) })}
          >
            {items.map((it) => (
              <Row
                key={it.accountId}
                title={`${it.accountCode} · ${accountName(it, locale)}`}
                subtitle={[
                  t(`acc.type.${it.accountType}`),
                  it.isTechnical ? t('acc.technical') : null,
                  t('acc.tbRow', { opening: uzs(it.openingBalance), debit: uzs(it.debitTurnover), credit: uzs(it.creditTurnover) }),
                ]
                  .filter(Boolean)
                  .join(' · ')}
                value={uzs(it.closingBalance)}
                valueColor={it.closingBalance < 0 ? c.red : c.label}
                onPress={() =>
                  router.push({ pathname: '/more/journal', params: { accountCode: it.accountCode, from: range.from, to: range.to } })
                }
              />
            ))}
          </Section>
          <Section footer={balanced ? t('acc.uzsFooter') : t('acc.tbCheckBad')}>
            <Row
              icon={balanced ? icons.shield : icons.warning}
              iconColor={balanced ? c.green : c.red}
              title={t('acc.tbTotals', { debit: uzs(r.totalDebitTurnover), credit: uzs(r.totalCreditTurnover) })}
            />
          </Section>
        </>
      )}
    </GroupedScreen>
  );
}

const styles = StyleSheet.create({
  segment: { marginHorizontal: 16, marginTop: 8 },
});
