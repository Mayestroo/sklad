import { useSession } from '@/lib/session';
import type { Deal, DealStage } from './queries';
import { money } from '@/ui/Bits';
import { icons } from '@/ui/Icon';
import { Row } from '@/ui/List';
import { useColors } from '@/ui/theme';

export function useStageColor() {
  const c = useColors();
  return (stage: DealStage) =>
    stage === 'WON' ? c.green : stage === 'LOST' ? c.red : stage === 'NEGOTIATION' ? c.orange : c.indigo;
}

export function DealRow({ deal, onPress }: { deal: Deal; onPress: () => void }) {
  const c = useColors();
  const { t } = useSession();
  const color = useStageColor();
  return (
    <Row
      icon={icons.chart}
      iconColor={color(deal.stage)}
      title={deal.title}
      subtitle={[deal.counterparty?.name, t(`crm.stage.${deal.stage}` as const)].filter(Boolean).join(' · ')}
      value={Number(deal.amount) > 0 ? (deal.currency ? money(deal.amount, deal.currency) : t('crm.noCurrency')) : null}
      valueColor={c.label}
      onPress={onPress}
    />
  );
}
