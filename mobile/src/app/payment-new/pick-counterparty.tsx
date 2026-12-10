import { router, Stack } from 'expo-router';
import { useState } from 'react';
import { useSession } from '@/lib/session';
import { useDebounced } from '@/lib/useDebounced';
import { newCounterpartyHeader } from '@/features/add-new';
import { useCreatedPick } from '@/features/created-pick';
import { useCounterparties } from '@/features/queries';
import { CounterpartyRow } from '@/features/rows';
import { paymentCounterparty, usePaymentCounterparty } from '@/features/payment-draft';
import { EmptyState, ErrorState, Loading } from '@/ui/Bits';
import { GroupedList } from '@/ui/GroupedList';
import { icons } from '@/ui/Icon';
import { Row } from '@/ui/List';
import { radius, useColors } from '@/ui/theme';
import { View } from 'react-native';

const SCOPE = 'payment-new:counterparty';

export default function PickCounterparty() {
  const c = useColors();
  const { t, can } = useSession();
  const selected = usePaymentCounterparty();
  const [search, setSearch] = useState('');
  const q = useDebounced(search.trim());
  const list = useCounterparties(q, 'all');
  useCreatedPick<{ id: string; name: string }>(SCOPE, (cp) => {
    paymentCounterparty.set(cp);
    router.back();
  });

  return (
    <>
      <Stack.Screen
        options={{
          headerSearchBarOptions: {
            placeholder: t('cp.search'),
            onChangeText: (e) => setSearch(e.nativeEvent.text),
            hideWhenScrolling: false,
          },
          ...newCounterpartyHeader(can, t('cpForm.title'), SCOPE, 'CUSTOMER'),
        }}
      />
      <GroupedList
        data={list.data ?? []}
        keyExtractor={(cp) => cp.id}
        header={
          <View style={{ marginHorizontal: 16, marginTop: 8, borderRadius: radius.cell, overflow: 'hidden', backgroundColor: c.cell }}>
          <Row
            title={t('finance.noCounterparty')}
            selected={!selected}
            onPress={() => {
              paymentCounterparty.set(null);
              router.back();
            }}
          />
          </View>
        }
        empty={
          list.isPending ? (
            <Loading />
          ) : list.isError ? (
            <ErrorState error={list.error} onRetry={() => void list.refetch()} />
          ) : (
            <EmptyState icon={icons.people} title={t('common.empty')} />
          )
        }
        renderItem={(cp) => (
          <CounterpartyRow
            cp={cp}
            selected={selected?.id === cp.id}
            onPress={() => {
              paymentCounterparty.set({ id: cp.id, name: cp.name });
              router.back();
            }}
          />
        )}
      />
    </>
  );
}
