import { Stack, useLocalSearchParams } from 'expo-router';
import { StyleSheet, View } from 'react-native';
import { Text } from '@/ui/Text';
import { formatQuantity } from '@shared/format/money';
import { localized } from '@/lib/api-url';
import { formatDate } from '@/lib/dates';
import { useSession } from '@/lib/session';
import { unitLabel } from '@/i18n/units';
import { useInventoryDoc } from '@/features/queries';
import { docColor, INVENTORY_COST_CURRENCY } from '@/features/stock-rows';
import { ErrorState, Loading, money, StatusPill } from '@/ui/Bits';
import { GroupedScreen, Row, Section } from '@/ui/List';
import { type, useColors } from '@/ui/theme';

/** Posted inventory document (read only: it moved stock and FIFO layers when it was created). */
export default function InventoryDocDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const c = useColors();
  const { t, locale } = useSession();
  const q = useInventoryDoc(id);
  const doc = q.data;

  if (q.isPending) return <Loading />;
  if (q.isError || !doc) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;

  const kind = doc.docType === 'INBOUND' || doc.docType === 'OUTBOUND' || doc.docType === 'STOCKTAKING' ? doc.docType : null;
  const author = [doc.createdBy?.firstName, doc.createdBy?.lastName].filter(Boolean).join(' ');

  return (
    <GroupedScreen refreshing={q.isRefetching} onRefresh={() => void q.refetch()}>
      <Stack.Screen options={{ title: doc.docNumber }} />
      <View style={styles.hero}>
        <Text style={[type.subhead, { color: c.secondaryLabel }]}>{kind ? t(`stock.kind.${kind}` as const) : doc.docType}</Text>
        <Text style={[type.largeTitle, { color: c.label, fontVariant: ['tabular-nums'] }]} adjustsFontSizeToFit numberOfLines={1}>
          {money(doc.totalAmount, INVENTORY_COST_CURRENCY)}
        </Text>
        <StatusPill label={t('sales.status.POSTED')} color={docColor(doc.docType, c)} />
      </View>

      <Section>
        <Row title={t('sales.date')} value={formatDate(doc.docDate)} />
        <Row title={t('sales.warehouse')} value={localized(doc.warehouse?.name, locale) || '—'} />
        {author ? <Row title={t('stock.author')} value={author} /> : null}
      </Section>

      <Section title={t('sales.items')} footer={kind === 'STOCKTAKING' ? t('stock.countedFooter') : undefined}>
        {(doc.items ?? []).map((it) => (
          <Row
            key={it.id}
            title={localized(it.product?.name, locale) || '—'}
            subtitle={`${formatQuantity(it.quantity)} ${unitLabel(it.product?.unitOfMeasure, t)} × ${money(it.unitPrice, INVENTORY_COST_CURRENCY)}`}
            value={money(it.totalPrice, INVENTORY_COST_CURRENCY)}
            valueColor={c.label}
          />
        ))}
      </Section>

      {doc.comment ? (
        <Section title={t('common.comment')}>
          <Row title={doc.comment} />
        </Section>
      ) : null}
    </GroupedScreen>
  );
}

const styles = StyleSheet.create({
  hero: { alignItems: 'center', gap: 6, paddingHorizontal: 24, paddingTop: 8 },
});
