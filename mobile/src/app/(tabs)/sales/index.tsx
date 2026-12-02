import { router, Stack } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { formatDate } from '@/lib/dates';
import { useSession } from '@/lib/session';
import { useDebounced } from '@/lib/useDebounced';
import { useInvoices, useOrders, type SalesOrder } from '@/features/queries';
import { InvoiceRow } from '@/features/rows';
import { orderStatusLabel } from '@/i18n/order-status';
import { EmptyState, ErrorState, Loading, money } from '@/ui/Bits';
import { GroupedList } from '@/ui/GroupedList';
import { Icon, icons } from '@/ui/Icon';
import { Row } from '@/ui/List';
import { Segmented } from '@/ui/Segmented';
import { useColors } from '@/ui/theme';

type Tab = 'invoices' | 'orders';
type Status = 'ALL' | 'DRAFT' | 'POSTED';

export default function Sales() {
  const c = useColors();
  const { t, can } = useSession();
  const [tab, setTab] = useState<Tab>('invoices');
  const [status, setStatus] = useState<Status>('ALL');
  const [search, setSearch] = useState('');
  const q = useDebounced(search.trim());

  const invoices = useInvoices(q, status);
  const orders = useOrders(q, tab === 'orders');
  const active = tab === 'invoices' ? invoices : orders;

  const header = (
    <View style={styles.header}>
      <Segmented
        options={[
          { value: 'invoices', label: t('sales.invoices') },
          { value: 'orders', label: t('sales.orders') },
        ]}
        value={tab}
        onChange={setTab}
      />
      {tab === 'invoices' ? (
        <Segmented
          options={[
            { value: 'ALL', label: t('common.all') },
            { value: 'DRAFT', label: t('sales.status.DRAFT') },
            { value: 'POSTED', label: t('sales.status.POSTED') },
          ]}
          value={status}
          onChange={setStatus}
        />
      ) : null}
    </View>
  );

  const empty = active.isPending ? (
    <Loading />
  ) : active.isError ? (
    <ErrorState error={active.error} onRetry={() => void active.refetch()} />
  ) : (
    <EmptyState
      icon={icons.tray}
      title={t('common.empty')}
      action={can('sales:create') && tab === 'invoices' ? { label: t('sales.new'), onPress: () => router.push('/sale-new') } : undefined}
    />
  );

  return (
    <>
      <Stack.Screen
        options={{
          headerSearchBarOptions: {
            placeholder: t('sales.search'),
            onChangeText: (e) => setSearch(e.nativeEvent.text),
          },
          headerRight: can('sales:create')
            ? () => (
                <Pressable
                  onPress={() => router.push('/sale-new')}
                  accessibilityRole="button"
                  accessibilityLabel={t('sales.new')}
                  hitSlop={10}
                  style={{ paddingHorizontal: 6 }}
                >
                  <Icon name={icons.plus} size={22} color={c.tint} weight="semibold" />
                </Pressable>
              )
            : undefined,
        }}
      />
      {tab === 'invoices' ? (
        <GroupedList
          data={invoices.data ?? []}
          keyExtractor={(i) => i.id}
          header={header}
          empty={empty}
          refreshing={invoices.isRefetching}
          onRefresh={() => void invoices.refetch()}
          renderItem={(inv) => <InvoiceRow inv={inv} onPress={() => router.push(`/sales/invoice/${inv.id}`)} />}
        />
      ) : (
        <GroupedList
          data={orders.data ?? []}
          keyExtractor={(o) => o.id}
          header={header}
          empty={empty}
          refreshing={orders.isRefetching}
          onRefresh={() => void orders.refetch()}
          renderItem={(o) => <OrderRow o={o} />}
        />
      )}
    </>
  );
}

function OrderRow({ o }: { o: SalesOrder }) {
  const c = useColors();
  const { locale } = useSession();
  return (
    <Row
      icon={icons.clock}
      iconColor={o.status === 'COMPLETED' ? c.green : o.status === 'CANCELLED' ? c.red : c.purple}
      title={o.counterparty?.name ?? o.orderNumber}
      subtitle={`${o.orderNumber} · ${formatDate(o.orderDate)}`}
      value={money(o.totalAmount, o.currency)}
      valueColor={c.label}
      detail={orderStatusLabel(o.status, locale)}
      onPress={() => router.push(`/sales/order/${o.id}`)}
    />
  );
}

const styles = StyleSheet.create({
  header: { marginHorizontal: 16, marginTop: 8, gap: 10 },
});
