import { router, Stack } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { formatDate } from '@/lib/dates';
import { useSession } from '@/lib/session';
import { useDebounced } from '@/lib/useDebounced';
import { useInvoices, useOrders, useSalesReturns, type SalesOrder } from '@/features/queries';
import { InvoiceRow, ReturnRow } from '@/features/rows';
import { orderStatusLabel } from '@/i18n/order-status';
import { EmptyState, ErrorState, Loading, money } from '@/ui/Bits';
import { GroupedList } from '@/ui/GroupedList';
import { Icon, icons } from '@/ui/Icon';
import { Row } from '@/ui/List';
import { Segmented } from '@/ui/Segmented';
import { useColors } from '@/ui/theme';

type Tab = 'invoices' | 'orders' | 'returns';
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
  const returns = useSalesReturns(tab === 'returns');
  const active = tab === 'invoices' ? invoices : tab === 'orders' ? orders : returns;
  // The returns endpoint has no filters: search and status apply here.
  const needle = q.toLowerCase();
  const returnList = (returns.data ?? []).filter(
    (r) =>
      (status === 'ALL' || r.status === status) &&
      (!needle ||
        r.returnNumber.toLowerCase().includes(needle) ||
        (r.counterparty?.name ?? '').toLowerCase().includes(needle) ||
        (r.invoice?.invoiceNumber ?? '').toLowerCase().includes(needle)),
  );

  const header = (
    <View style={styles.header}>
      <Segmented
        options={[
          { value: 'invoices', label: t('sales.invoices') },
          { value: 'orders', label: t('sales.orders') },
          { value: 'returns', label: t('returns.title') },
        ]}
        value={tab}
        onChange={setTab}
      />
      {tab !== 'orders' ? (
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

  // The + button creates what the segment lists; returns start from a posted invoice.
  const create =
    tab === 'invoices'
      ? { label: t('sales.new'), onPress: () => router.push('/sale-new') }
      : tab === 'orders'
        ? { label: t('orders.new'), onPress: () => router.push({ pathname: '/sale-new', params: { kind: 'order' } }) }
        : undefined;

  const empty = active.isPending ? (
    <Loading />
  ) : active.isError ? (
    <ErrorState error={active.error} onRetry={() => void active.refetch()} />
  ) : (
    <EmptyState
      icon={icons.tray}
      title={t('common.empty')}
      action={can('sales:create') ? create : undefined}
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
          headerRight: can('sales:create') && create
            ? () => (
                <Pressable
                  onPress={create.onPress}
                  accessibilityRole="button"
                  accessibilityLabel={create.label}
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
      ) : tab === 'returns' ? (
        <GroupedList
          data={returnList}
          keyExtractor={(r) => r.id}
          header={header}
          empty={empty}
          refreshing={returns.isRefetching}
          onRefresh={() => void returns.refetch()}
          renderItem={(r) => <ReturnRow r={r} onPress={() => router.push(`/sales/return/${r.id}`)} />}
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
