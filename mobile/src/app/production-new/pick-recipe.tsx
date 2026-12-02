import { router } from 'expo-router';
import { formatQuantity } from '@shared/format/money';
import { localized } from '@/lib/api-url';
import { useSession } from '@/lib/session';
import { unitLabel } from '@/i18n/units';
import { useActiveRecipes } from '@/features/queries';
import { productionDraft, useProductionDraft } from '@/features/production-draft';
import { EmptyState, ErrorState, Loading } from '@/ui/Bits';
import { GroupedList } from '@/ui/GroupedList';
import { icons } from '@/ui/Icon';
import { Row } from '@/ui/List';
import { useColors } from '@/ui/theme';

/** Active recipes (one per finished product); recipes are written on the web. */
export default function PickRecipe() {
  const c = useColors();
  const { t, locale } = useSession();
  const d = useProductionDraft();
  const list = useActiveRecipes();

  return (
    <GroupedList
      data={list.data ?? []}
      keyExtractor={(r) => r.id}
      empty={
        list.isPending ? (
          <Loading />
        ) : list.isError ? (
          <ErrorState error={list.error} onRetry={() => void list.refetch()} />
        ) : (
          <EmptyState icon={icons.factory} title={t('production.noRecipes')} message={t('production.noRecipesHint')} />
        )
      }
      renderItem={(r) => {
        const unit = r.product.unitOfMeasure ?? 'piece';
        return (
          <Row
            icon={icons.factory}
            iconColor={c.orange}
            title={localized(r.product.name, locale)}
            subtitle={t('production.recipeOutput', {
              qty: `${formatQuantity(r.outputQuantity)} ${unitLabel(unit, t)}`,
              n: r.items.length,
            })}
            selected={d.recipe?.id === r.id}
            onPress={() => {
              productionDraft.set({ recipe: { id: r.id, name: localized(r.product.name, locale), unit } });
              router.back();
            }}
          />
        );
      }}
    />
  );
}
