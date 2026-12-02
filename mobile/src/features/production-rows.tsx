import { statusGroup } from '@/lib/production-math';
import type { useColors } from '@/ui/theme';

export function productionColor(status: string, c: ReturnType<typeof useColors>) {
  const g = statusGroup(status);
  return g === 'completed' ? c.green : g === 'cancelled' ? c.red : g === 'running' ? c.orange : c.gray;
}

/** UZS: production costs are kept in UZS (backend production.service.ts). */
export const PRODUCTION_CURRENCY = 'UZS';
