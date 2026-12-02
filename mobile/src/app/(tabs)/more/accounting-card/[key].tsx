import { router, Stack, useLocalSearchParams } from 'expo-router';
import { StyleSheet, View } from 'react-native';
import { ACCOUNTING_CARD_KEYS, type AccountingCardKey, type AccountingSummary } from '@shared/types/accounting';
import { isReportPeriod, reportRange } from '@/lib/report-math';
import { useSession } from '@/lib/session';
import { useAccountingSummary } from '@/features/queries';
import { accountName, uzs } from '@/features/report-rows';
import { ErrorState, Loading } from '@/ui/Bits';
import { icons } from '@/ui/Icon';
import { GroupedScreen, Row, Section } from '@/ui/List';
import { Text } from '@/ui/Text';
import { type, useColors } from '@/ui/theme';

type CardKey = keyof AccountingSummary['cards'];
const isBalanceCard = (key: string): key is AccountingCardKey => (ACCOUNTING_CARD_KEYS as string[]).includes(key);

/**
 * What a card is made of: the accounts behind it with their balances. Each
 * account opens its movements; balance cards also open all of theirs at once.
 */
export default function AccountingCard() {
  const params = useLocalSearchParams<{ key: string; period?: string }>();
  const c = useColors();
  const { t, locale } = useSession();
  const range = reportRange(isReportPeriod(params.period) ? params.period : 'month');
  const q = useAccountingSummary(range.from, range.to);
  const s = q.data;

  if (q.isPending) return <Loading />;
  if (q.isError || !s) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  if (!(params.key in s.cards)) return <ErrorState error={null} onRetry={() => router.back()} />;

  const key = params.key as CardKey;
  const card = s.cards[key];
  const profit = key === 'profit' ? s.cards.profit : null;
  const title = profit && profit.value < 0 ? t('acc.card.loss') : t(`acc.card.${key}`);
  const codes = isBalanceCard(key) ? s.cardAccounts[key] : [];
  const movements = (accountCode: string) =>
    router.push({ pathname: '/more/journal', params: { accountCode, from: range.from, to: range.to } });

  return (
    <GroupedScreen refreshing={q.isRefetching} onRefresh={() => void q.refetch()}>
      <Stack.Screen options={{ title }} />
      <View style={styles.hero}>
        <Text style={[type.largeTitle, { color: c.label, fontVariant: ['tabular-nums'] }]} adjustsFontSizeToFit numberOfLines={1}>
          {uzs(card.value)}
        </Text>
        <Text style={[type.subhead, { color: c.secondaryLabel, textAlign: 'center' }]}>{t(`acc.help.${key}`)}</Text>
        {profit ? (
          <Text style={[type.subhead, { color: c.secondaryLabel }]}>
            {t('acc.profitSub', { revenue: uzs(profit.revenue), expenses: uzs(profit.expenses) })}
          </Text>
        ) : null}
      </View>

      <Section title={t('acc.composition')} footer={t('acc.uzsFooter')}>
        {card.parts.length ? (
          card.parts.map((p) => (
            <Row
              key={p.accountId}
              title={accountName(p, locale)}
              subtitle={p.code}
              value={uzs(p.balance)}
              valueColor={p.balance < 0 ? c.red : c.label}
              onPress={() => movements(p.code)}
            />
          ))
        ) : (
          <Row title={t('acc.compositionEmpty')} />
        )}
      </Section>

      {codes.length ? (
        <Section>
          <Row icon={icons.list} iconColor={c.blue} title={t('acc.openMovements')} onPress={() => movements(codes.join(','))} />
        </Section>
      ) : null}
    </GroupedScreen>
  );
}

const styles = StyleSheet.create({
  hero: { alignItems: 'center', gap: 6, paddingHorizontal: 24, paddingTop: 8 },
});
