import { Injectable } from '@nestjs/common';
import type { DashboardSummaryResponse } from '../../../../shared/types/dashboard';

/**
 * In-memory cache for dashboard summaries (TZ 3.6 & 9).
 * Event producers can call `invalidate(tenantId)` whenever a document changes;
 * entries also expire automatically after the 60-second fallback TTL.
 */
@Injectable()
export class DashboardCacheService {
  static readonly TTL_MS = 60_000;

  private readonly entries = new Map<
    string,
    { expiresAt: number; tenantId: string; value: DashboardSummaryResponse }
  >();

  get(key: string): DashboardSummaryResponse | null {
    const entry = this.entries.get(key);
    if (!entry) return null;
    if (Date.now() > entry.expiresAt) {
      this.entries.delete(key);
      return null;
    }
    return entry.value;
  }

  set(
    key: string,
    tenantId: string,
    value: DashboardSummaryResponse,
    ttlMs = DashboardCacheService.TTL_MS,
  ): void {
    this.entries.set(key, {
      expiresAt: Date.now() + ttlMs,
      tenantId,
      value,
    });
  }

  invalidate(tenantId: string): void {
    for (const [key, entry] of this.entries) {
      if (entry.tenantId === tenantId) {
        this.entries.delete(key);
      }
    }
  }

  invalidateAll(): void {
    this.entries.clear();
  }
}
