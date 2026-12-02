import { formatDate } from '@/lib/dates';
import { useSession } from '@/lib/session';
import type { ServiceAct } from './queries';
import { money } from '@/ui/Bits';
import { icons } from '@/ui/Icon';
import { Row } from '@/ui/List';
import { useColors } from '@/ui/theme';

export function actStatusColor(act: Pick<ServiceAct, 'status' | 'paymentStatus'>, c: ReturnType<typeof useColors>) {
  if (act.status === 'DRAFT') return c.gray;
  if (act.status === 'CANCELLED') return c.red;
  if (act.paymentStatus === 'PAID') return c.green;
  if (act.paymentStatus === 'PARTIALLY_PAID') return c.orange;
  return c.blue;
}

export function useActStatusLabel() {
  const { t } = useSession();
  return (act: Pick<ServiceAct, 'status' | 'paymentStatus'>) =>
    act.status === 'POSTED' ? t(`sales.pay.${act.paymentStatus}` as const) : t(`sales.status.${act.status}` as const);
}

export function ServiceActRow({ act, onPress }: { act: ServiceAct; onPress: () => void }) {
  const c = useColors();
  const label = useActStatusLabel();
  return (
    <Row
      icon={icons.doc}
      iconColor={actStatusColor(act, c)}
      title={act.counterparty?.name ?? act.actNumber}
      subtitle={`${act.actNumber} · ${formatDate(act.actDate)}`}
      value={money(act.totalAmount, act.currency)}
      valueColor={c.label}
      detail={label(act)}
      onPress={onPress}
    />
  );
}
