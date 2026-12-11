import { router, Stack, useLocalSearchParams } from 'expo-router';
import { Linking, Pressable, StyleSheet, View } from 'react-native';
import { Text } from '@/ui/Text';
import { useSession } from '@/lib/session';
import { useCounterparty, useInvoices } from '@/features/queries';
import { InvoiceRow } from '@/features/rows';
import { ErrorState, Loading, money, PillButton } from '@/ui/Bits';
import { icons } from '@/ui/Icon';
import { GroupedScreen, IconTile, Row, Section } from '@/ui/List';
import { type, useColors } from '@/ui/theme';

export default function CounterpartyDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const c = useColors();
  const { t, can } = useSession();
  const q = useCounterparty(id);
  const cp = q.data;
  const invoices = useInvoices('', 'ALL', id);
  const recent = (invoices.data ?? []).slice(0, 5);

  if (q.isPending) return <Loading />;
  if (q.isError || !cp) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;

  const balances = (cp.balancesByCurrency ?? []).filter((b) => Math.abs(b.netBalance) >= 0.005);
  const owesUsCurrency = balances.find((b) => b.netBalance > 0)?.currency;

  return (
    <GroupedScreen refreshing={q.isRefetching} onRefresh={() => void q.refetch()}>
      <Stack.Screen
        options={{
          title: cp.name,
          headerRight: can('sales:edit')
            ? () => (
                <Pressable
                  onPress={() => router.push({ pathname: '/counterparty-form', params: { id: cp.id } })}
                  hitSlop={10}
                  accessibilityRole="button"
                  accessibilityLabel={t('common.edit')}
                >
                  <Text style={[type.body, { color: c.tint }]}>{t('common.edit')}</Text>
                </Pressable>
              )
            : undefined,
        }}
      />
      <View style={styles.hero}>
        <IconTile name={icons.person} color={c.indigo} size={64} />
        <Text style={[type.title2, { color: c.label, textAlign: 'center' }]}>{cp.name}</Text>
        <Text style={[type.subhead, { color: c.secondaryLabel }]}>{t(`cp.type.${cp.type}` as const)}</Text>
      </View>

      <Section title={t('cp.balances')}>
        {balances.length === 0 ? <Row icon={icons.checkCircle} iconColor={c.green} title={t('cp.settled')} /> : null}
        {balances.map((b) => (
          <Row
            key={b.currency}
            icon={b.netBalance > 0 ? icons.arrowDown : icons.arrowUp}
            iconColor={b.netBalance > 0 ? c.teal : c.orange}
            title={b.netBalance > 0 ? t('cp.owesUs') : t('cp.weOwe')}
            value={money(Math.abs(b.netBalance), b.currency)}
            valueColor={b.netBalance > 0 ? c.green : c.red}
          />
        ))}
      </Section>

      <Section>
        {cp.phone ? (
          <Row
            icon={icons.phone}
            iconColor={c.green}
            title={cp.phone}
            subtitle={t('cp.call')}
            onPress={() => void Linking.openURL(`tel:${cp.phone!.replace(/[^\d+]/g, '')}`)}
          />
        ) : null}
        {cp.inn ? <Row title={t('cp.inn')} value={cp.inn} /> : null}
        {cp.address ? <Row title={t('cp.address')} subtitle={cp.address} /> : null}
      </Section>

      {recent.length > 0 ? (
        <Section title={t('cp.recentSales')}>
          {recent.map((inv) => (
            <InvoiceRow key={inv.id} inv={inv} onPress={() => router.push(`/sales/invoice/${inv.id}`)} />
          ))}
        </Section>
      ) : null}

      {can('finance:create') ? (
        <View style={styles.actions}>
          <PillButton
            large
            prominent
            icon={icons.banknote}
            label={t('cp.receivePayment')}
            onPress={() =>
              router.push({
                pathname: '/payment-new',
                params: { counterpartyId: cp.id, direction: 'INCOME', ...(owesUsCurrency ? { currency: owesUsCurrency } : {}) },
              })
            }
          />
        </View>
      ) : null}
    </GroupedScreen>
  );
}

const styles = StyleSheet.create({
  hero: { alignItems: 'center', gap: 6, paddingHorizontal: 24, paddingTop: 12 },
  actions: { marginHorizontal: 16, marginTop: 28 },
});
