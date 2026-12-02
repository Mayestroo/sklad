import { router, type Href } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import type { AccountingSummary } from '@shared/types/accounting';
import { formatYmd } from '@/lib/dates';
import { issueRoute, REPORT_PERIODS, reportRange, trend, type ReportPeriod } from '@/lib/report-math';
import { useSession } from '@/lib/session';
import { useAccountingSummary } from '@/features/queries';
import { EntryRow, issueText, uzs } from '@/features/report-rows';
import { EmptyState, ErrorState, Loading, Metric } from '@/ui/Bits';
import { icons, type IconName } from '@/ui/Icon';
import { GroupedScreen, Row, Section } from '@/ui/List';
import { Segmented } from '@/ui/Segmented';
import { useColors } from '@/ui/theme';

type CardKey = keyof AccountingSummary['cards'];

/**
 * Accounting in plain words (the web's simple mode): health checks, six cards
 * answering "how much money / who owes whom / did I make a profit", and the
 * latest movements. Everything is UZS — the ledger currency (ADR 0006).
 */
export default function Accounting() {
  const c = useColors();
  const { t, locale } = useSession();
  const [period, setPeriod] = useState<ReportPeriod>('month');
  const range = reportRange(period);
  const q = useAccountingSummary(range.from, range.to);
  const s = q.data;

  const cardIcon: Record<CardKey, { icon: IconName; color: string }> = {
    money: { icon: icons.banknote, color: c.green as string },
    receivables: { icon: icons.arrowDown, color: c.teal as string },
    payables: { icon: icons.arrowUp, color: c.orange as string },
    inventory: { icon: icons.warehouse, color: c.purple as string },
    profit: { icon: icons.chart, color: c.blue as string },
    netWorth: { icon: icons.scale, color: c.indigo as string },
  };

  const caption = (key: CardKey) => {
    const card = s!.cards[key];
    const move = trend(card.value, card.previous);
    const amount = uzs(move.amount);
    if (key === 'profit') {
      if (move.direction === 'flat') return undefined;
      return t(move.direction === 'up' ? 'acc.profitUp' : 'acc.profitDown', { amount });
    }
    if (move.direction === 'flat') return t('acc.changeFlat');
    return t(move.direction === 'up' ? 'acc.changeUp' : 'acc.changeDown', { amount });
  };

  const card = (key: CardKey) => (
    <Metric
      key={key}
      label={key === 'profit' && s!.cards.profit.value < 0 ? t('acc.card.loss') : t(`acc.card.${key}`)}
      icon={cardIcon[key].icon}
      color={cardIcon[key].color}
      values={[uzs(s!.cards[key].value)]}
      caption={caption(key)}
      onPress={() => router.push({ pathname: '/more/accounting-card/[key]', params: { key, period } })}
    />
  );

  return (
    <GroupedScreen refreshing={q.isRefetching} onRefresh={() => void q.refetch()}>
      <View style={styles.segment}>
        <Segmented
          options={REPORT_PERIODS.map((p) => ({ value: p, label: t(`acc.period.${p}`) }))}
          value={period}
          onChange={setPeriod}
        />
      </View>

      {q.isPending ? (
        <Loading />
      ) : q.isError || !s ? (
        <ErrorState error={q.error} onRetry={() => void q.refetch()} />
      ) : (
        <>
          <Section footer={t('acc.range', { from: formatYmd(s.periodStart), to: formatYmd(s.periodEnd) })}>
            {s.health.ok ? (
              <Row icon={icons.shield} iconColor={c.green} title={t('acc.ok')} />
            ) : (
              s.health.issues.map((issue, i) => {
                const text = issueText(issue, t, locale);
                const to = issueRoute(issue.href);
                return (
                  <Row
                    key={`${issue.code}-${i}`}
                    icon={icons.warning}
                    iconColor={issue.severity === 'error' ? c.red : c.orange}
                    title={text.title}
                    subtitle={text.fix}
                    onPress={to ? () => router.push(to as Href) : undefined}
                  />
                );
              })
            )}
          </Section>

          {s.hasData ? (
            <>
              <View style={styles.grid}>
                {card('money')}
                {card('profit')}
              </View>
              <View style={styles.grid}>
                {card('receivables')}
                {card('payables')}
              </View>
              <View style={styles.grid}>
                {card('inventory')}
                {card('netWorth')}
              </View>
            </>
          ) : (
            <EmptyState icon={icons.book} title={t('acc.empty')} message={t('acc.emptyHint')} />
          )}

          <Section footer={t('acc.uzsFooter')}>
            <Row
              icon={icons.list}
              iconColor={c.blue}
              title={t('acc.movements')}
              onPress={() => router.push({ pathname: '/more/journal', params: range })}
            />
            <Row
              icon={icons.pieChart}
              iconColor={c.green}
              title={t('acc.reports')}
              onPress={() => router.push({ pathname: '/more/accounting-reports', params: { period } })}
            />
            <Row
              icon={icons.book}
              iconColor={c.indigo}
              title={t('acc.tb')}
              onPress={() => router.push({ pathname: '/more/trial-balance', params: { period } })}
            />
          </Section>

          {s.recent.length > 0 ? (
            <Section title={t('acc.recent')}>
              {s.recent.map((e) => (
                <EntryRow key={e.id} entry={e} />
              ))}
            </Section>
          ) : null}
        </>
      )}
    </GroupedScreen>
  );
}

const styles = StyleSheet.create({
  segment: { marginHorizontal: 16, marginTop: 8 },
  grid: { flexDirection: 'row', gap: 12, marginHorizontal: 16, marginTop: 12 },
});
