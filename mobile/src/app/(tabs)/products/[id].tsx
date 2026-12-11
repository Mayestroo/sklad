import { router, Stack, useLocalSearchParams } from 'expo-router';
import { Pressable, StyleSheet, View } from 'react-native';
import { Text } from '@/ui/Text';
import { formatQuantity } from '@shared/format/money';
import { localized } from '@/lib/api-url';
import { isEditableOnPhone } from '@/lib/product-draft-math';
import { useSession } from '@/lib/session';
import { unitLabel } from '@/i18n/units';
import { useProduct } from '@/features/queries';
import { ErrorState, Loading, money, StatusPill } from '@/ui/Bits';
import { icons } from '@/ui/Icon';
import { GroupedScreen, IconTile, Row, Section } from '@/ui/List';
import { type, useColors } from '@/ui/theme';

export default function ProductDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const c = useColors();
  const { t, locale, can } = useSession();
  const q = useProduct(id);
  const p = q.data;

  if (q.isPending) return <Loading />;
  if (q.isError || !p) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;

  const name = localized(p.name, locale);
  const levels = p.stockLevels ?? [];
  const total = p.totalStock ?? levels.reduce((s, l) => s + Number(l.quantity), 0);
  const unit = unitLabel(p.unitOfMeasure, t);

  return (
    <GroupedScreen refreshing={q.isRefetching} onRefresh={() => void q.refetch()}>
      <Stack.Screen
        options={{
          title: name,
          // Finished products and bundles carry a recipe or components: edited on the web.
          headerRight:
            can('inventory:edit') && isEditableOnPhone(p.type)
              ? () => (
                  <Pressable
                    onPress={() => router.push({ pathname: '/product-new', params: { id: p.id } })}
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
        <IconTile name={icons.box} color={p.isLowStock ? c.orange : c.blue} size={64} />
        <Text style={[type.title2, { color: c.label, textAlign: 'center' }]}>{name}</Text>
        <Text style={[type.subhead, { color: c.secondaryLabel }]}>{p.sku}</Text>
        {p.type !== 'SERVICE' ? (
          <View style={styles.stockLine}>
            <Text style={[type.largeTitle, { color: p.isLowStock ? c.orange : c.label, fontVariant: ['tabular-nums'] }]}>
              {formatQuantity(total)}
            </Text>
            <Text style={[type.title3, { color: c.secondaryLabel }]}>{unit}</Text>
          </View>
        ) : null}
        {p.isLowStock ? <StatusPill label={t('products.lowStock')} color={c.orange} /> : null}
      </View>

      {levels.length > 0 ? (
        <Section title={t('products.byWarehouse')}>
          {levels.map((l) => (
            <Row
              key={l.id}
              icon={icons.warehouse}
              iconColor={c.teal}
              title={localized(l.warehouse?.name, locale) || '—'}
              subtitle={Number(l.reservedQuantity) > 0 ? t('products.reserved', { qty: formatQuantity(l.reservedQuantity) }) : null}
              value={`${formatQuantity(l.quantity)} ${unit}`}
              valueColor={Number(l.quantity) <= 0 ? c.red : c.label}
            />
          ))}
        </Section>
      ) : null}

      <Section title={t('products.details')}>
        {p.salePrice && p.salePriceCurrency ? (
          <Row title={t('products.salePrice')} value={money(p.salePrice, p.salePriceCurrency)} valueColor={c.label} />
        ) : null}
        <Row title={t('products.costPrice')} value={money(p.costPrice, p.costPriceCurrency)} />
        <Row title={t('products.sku')} value={p.sku} />
        {p.barcode ? <Row title={t('products.barcode')} value={p.barcode} /> : null}
        <Row title={t('products.unit')} value={unit} />
        {p.category ? <Row title={t('products.category')} value={localized(p.category.name, locale)} /> : null}
        {p.minStockAlert ? <Row title={t('products.minStock')} value={formatQuantity(p.minStockAlert)} /> : null}
      </Section>
    </GroupedScreen>
  );
}

const styles = StyleSheet.create({
  hero: { alignItems: 'center', gap: 6, paddingHorizontal: 24, paddingTop: 12 },
  stockLine: { flexDirection: 'row', alignItems: 'baseline', gap: 6, marginTop: 8 },
});
