import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Pressable } from 'react-native';
import { localized } from '@/lib/api-url';
import { useSession } from '@/lib/session';
import { useCashAccounts, useTransactions } from '@/features/queries';
import { TransactionRow } from '@/features/rows';
import { EmptyState, ErrorState, Loading, money } from '@/ui/Bits';
import { Icon, icons } from '@/ui/Icon';
import { GroupedScreen, Row, Section } from '@/ui/List';
import { useColors } from '@/ui/theme';

export default function Finance() {
  const c = useColors();
  const { t, locale, can } = useSession();
  const params = useLocalSearchParams<{ accountId?: string }>();
  const [accountId, setAccountId] = useState(params.accountId ?? '');
  // Follow a new account passed from another tab (adjust state during render).
  const [seenParam, setSeenParam] = useState(params.accountId);
  if (params.accountId !== seenParam) {
    setSeenParam(params.accountId);
    if (params.accountId) setAccountId(params.accountId);
  }

  const accounts = useCashAccounts();
  const txs = useTransactions(accountId);
  const refresh = () => {
    void accounts.refetch();
    void txs.refetch();
  };

  const selected = accounts.data?.find((a) => a.id === accountId);

  return (
    <GroupedScreen refreshing={accounts.isRefetching || txs.isRefetching} onRefresh={refresh}>
      <Stack.Screen
        options={{
          headerRight: can('finance:create')
            ? () => (
                <Pressable
                  onPress={() => router.push({ pathname: '/payment-new', params: accountId ? { accountId } : {} })}
                  accessibilityRole="button"
                  accessibilityLabel={t('finance.newPayment')}
                  hitSlop={10}
                  style={{ paddingHorizontal: 6 }}
                >
                  <Icon name={icons.plus} size={22} color={c.tint} weight="semibold" />
                </Pressable>
              )
            : undefined,
        }}
      />

      {accounts.isPending ? (
        <Loading />
      ) : accounts.isError ? (
        <ErrorState error={accounts.error} onRetry={refresh} />
      ) : (
        <Section title={t('finance.accounts')}>
          <Row
            icon={icons.wallet}
            iconColor={c.gray}
            title={t('common.all')}
            selected={!accountId}
            onPress={() => setAccountId('')}
          />
          {(accounts.data ?? []).map((a) => (
            <Row
              key={a.id}
              icon={a.accountType === 'BANK' ? icons.building : icons.banknote}
              iconColor={a.accountType === 'BANK' ? c.indigo : c.green}
              title={localized(a.name, locale)}
              value={money(a.balance, a.currency)}
              valueColor={c.label}
              selected={a.id === accountId}
              onPress={() => setAccountId(a.id === accountId ? '' : a.id)}
            />
          ))}
        </Section>
      )}

      <Section title={selected ? `${t('finance.transactions')} · ${localized(selected.name, locale)}` : t('finance.transactions')}>
        {txs.isPending ? null : (txs.data ?? []).map((tx) => <TransactionRow key={tx.id} tx={tx} />)}
      </Section>
      {txs.isPending ? <Loading /> : null}
      {txs.isError ? <ErrorState error={txs.error} onRetry={() => void txs.refetch()} /> : null}
      {txs.isSuccess && txs.data.length === 0 ? <EmptyState icon={icons.tray} title={t('common.empty')} /> : null}

      <Section title={t('finance.debts')}>
        <Row
          icon={icons.arrowDown}
          iconColor={c.teal}
          title={t('cp.owesUs')}
          onPress={() => router.push({ pathname: '/more/counterparties', params: { filter: 'receivables' } })}
        />
        <Row
          icon={icons.arrowUp}
          iconColor={c.orange}
          title={t('cp.weOwe')}
          onPress={() => router.push({ pathname: '/more/counterparties', params: { filter: 'payables' } })}
        />
      </Section>
    </GroupedScreen>
  );
}
