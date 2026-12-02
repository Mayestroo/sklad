import type { PurchaseReceipt } from '@shared/types/purchases';
import { formatDate } from '@/lib/dates';
import { useSession } from '@/lib/session';
import { money } from '@/ui/Bits';
import { icons } from '@/ui/Icon';
import { Row } from '@/ui/List';
import { useColors } from '@/ui/theme';

export function purchaseStatusColor(r: Pick<PurchaseReceipt, 'status' | 'paymentStatus'>, c: ReturnType<typeof useColors>) {
  if (r.status === 'DRAFT') return c.gray;
  if (r.status === 'CANCELLED') return c.red;
  if (r.paymentStatus === 'PAID') return c.green;
  if (r.paymentStatus === 'PARTIALLY_PAID') return c.orange;
  return c.blue;
}

export function usePurchaseStatusLabel() {
  const { t } = useSession();
  return (r: Pick<PurchaseReceipt, 'status' | 'paymentStatus'>) =>
    r.status === 'POSTED' ? t(`sales.pay.${r.paymentStatus}` as const) : t(`sales.status.${r.status}` as const);
}

export function PurchaseRow({ r, onPress }: { r: PurchaseReceipt; onPress: () => void }) {
  const c = useColors();
  const label = usePurchaseStatusLabel();
  return (
    <Row
      icon={icons.truck}
      iconColor={purchaseStatusColor(r, c)}
      title={r.counterparty?.name ?? r.docNumber}
      subtitle={`${r.docNumber} · ${formatDate(r.docDate)}`}
      value={money(r.totalAmount, r.currency)}
      valueColor={c.label}
      detail={label(r)}
      onPress={onPress}
    />
  );
}
