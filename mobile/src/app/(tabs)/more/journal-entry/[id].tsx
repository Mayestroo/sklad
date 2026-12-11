import { router, Stack, useLocalSearchParams, type Href } from 'expo-router';
import { StyleSheet, View } from 'react-native';
import { journalSourceGroup } from '@shared/types/accounting';
import { formatDate } from '@/lib/dates';
import { entryTotal, sourceDocRoute } from '@/lib/report-math';
import { useSession } from '@/lib/session';
import { useJournalEntry } from '@/features/queries';
import { accountName, uzs } from '@/features/report-rows';
import { ErrorState, Loading, money, StatusPill } from '@/ui/Bits';
import { icons } from '@/ui/Icon';
import { GroupedScreen, Row, Section } from '@/ui/List';
import { Text } from '@/ui/Text';
import { type, useColors } from '@/ui/theme';
import { LEDGER_CURRENCY } from '@shared/constants/currency';

/**
 * One movement: which accounts it debited and credited and by how much, the
 * document it came from, and its storno link if it was cancelled.
 */
export default function JournalEntryCard() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const c = useColors();
  const { t, locale } = useSession();
  const q = useJournalEntry(id);
  const e = q.data;

  if (q.isPending) return <Loading />;
  if (q.isError || !e) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;

  const reversed = e.status === 'REVERSED';
  const docRoute = sourceDocRoute(e.sourceDocType, e.sourceDocId);
  const group = journalSourceGroup(e.sourceDocType);
  const open = (entryId: string) => router.push(`/more/journal-entry/${entryId}`);

  return (
    <GroupedScreen refreshing={q.isRefetching} onRefresh={() => void q.refetch()}>
      <Stack.Screen options={{ title: e.entryNumber }} />
      <View style={styles.hero}>
        <Text style={[type.subhead, { color: c.secondaryLabel, textAlign: 'center' }]}>{e.description}</Text>
        <Text style={[type.largeTitle, { color: c.label, fontVariant: ['tabular-nums'] }]} adjustsFontSizeToFit numberOfLines={1}>
          {uzs(entryTotal(e.lines))}
        </Text>
        {reversed ? <StatusPill label={t('acc.cancelled')} color={c.red} /> : null}
      </View>

      <Section>
        <Row title={t('sales.date')} value={formatDate(e.entryDate)} />
        <Row title={t('acc.entryNumber')} value={e.entryNumber} />
        <Row
          title={t('acc.source')}
          value={e.sourceDocType ? t(`acc.group.${group}`) : t('acc.noDocument')}
          onPress={docRoute ? () => router.push(docRoute as Href) : undefined}
        />
        {e.reversedOf ? (
          <Row
            icon={icons.xCircle}
            iconColor={c.gray}
            title={t('acc.stornoOf', { number: e.reversedOf.entryNumber })}
            onPress={() => open(e.reversedOf!.id)}
          />
        ) : null}
        {e.reversal ? (
          <Row
            icon={icons.xCircle}
            iconColor={c.red}
            title={t('acc.reversedBy', { number: e.reversal.entryNumber })}
            onPress={() => open(e.reversal!.id)}
          />
        ) : null}
      </Section>

      <Section title={t('acc.lines')} footer={t('acc.linesFooter')}>
        {(e.lines ?? []).map((line) => {
          const dt = line.debitAccount;
          const kt = line.creditAccount;
          const orig = line.currency && line.currency !== LEDGER_CURRENCY ? ` (${money(line.amountOrig, line.currency)})` : '';
          return (
            <Row
              key={line.id}
              title={`Dt ${dt?.code ?? '—'} ${dt ? accountName(dt, locale) : ''}`}
              subtitle={[`Kt ${kt?.code ?? '—'} ${kt ? accountName(kt, locale) : ''}`, line.description].filter(Boolean).join('\n')}
              value={`${uzs(line.amount)}${orig}`}
              valueColor={c.label}
            />
          );
        })}
      </Section>

      {docRoute ? (
        <Section>
          <Row icon={icons.doc} iconColor={c.tint} title={t('acc.openDoc')} tint onPress={() => router.push(docRoute as Href)} />
        </Section>
      ) : null}
    </GroupedScreen>
  );
}

const styles = StyleSheet.create({
  hero: { alignItems: 'center', gap: 6, paddingHorizontal: 24, paddingTop: 8 },
});
