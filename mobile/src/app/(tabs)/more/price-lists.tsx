import { router } from 'expo-router';
import { localized } from '@/lib/api-url';
import { useSession } from '@/lib/session';
import { usePriceLists } from '@/features/queries';
import { EmptyState, ErrorState, Loading } from '@/ui/Bits';
import { icons } from '@/ui/Icon';
import { GroupedScreen, Row, Section } from '@/ui/List';
import { useColors } from '@/ui/theme';

/** Price lists (retail, wholesale, dealer): the price resolver puts their prices into sales. */
export default function PriceLists() {
  const c = useColors();
  const { t, locale, can } = useSession();
  const q = usePriceLists();
  const lists = q.data ?? [];
  const canCreate = can('sales:create');
  const create = () => router.push('/price-list-form');

  if (q.isPending) return <Loading />;
  if (q.isError) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;

  if (lists.length === 0) {
    return (
      <GroupedScreen refreshing={q.isRefetching} onRefresh={() => void q.refetch()}>
        <EmptyState
          icon={icons.tag}
          title={t('prices.empty')}
          message={t('prices.emptyHint')}
          action={canCreate ? { label: t('prices.new'), onPress: create } : undefined}
        />
      </GroupedScreen>
    );
  }

  return (
    <GroupedScreen refreshing={q.isRefetching} onRefresh={() => void q.refetch()}>
      <Section footer={t('prices.hint')}>
        {lists.map((pl) => (
          <Row
            key={pl.id}
            icon={icons.tag}
            iconColor={pl.isDefault ? c.orange : c.teal}
            title={localized(pl.name, locale)}
            subtitle={[pl.currency, pl.isDefault ? t('prices.default') : null].filter(Boolean).join(' · ')}
            value={t('prices.count', { n: pl.prices?.length ?? 0 })}
            onPress={() => router.push(`/more/price-list/${pl.id}`)}
          />
        ))}
      </Section>
      {canCreate ? (
        <Section>
          <Row icon={icons.plus} iconColor={c.tint} tint title={t('prices.new')} onPress={create} />
        </Section>
      ) : null}
    </GroupedScreen>
  );
}
