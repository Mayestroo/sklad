import type { Permission } from './permissions.ts';

/**
 * Production document lifecycle on the phone. Mirrors backend
 * production.service.ts: Qoralama (DRAFT / PLANNED) → start → Jarayonda
 * (IN_PROGRESS / READY) → complete → Yakunlangan; cancel from any state but
 * cancelled (a completed one is reversed). The server checks again.
 */
export type ProductionStatus = 'DRAFT' | 'PLANNED' | 'IN_PROGRESS' | 'READY' | 'COMPLETED' | 'CANCELLED';
export type StatusGroup = 'open' | 'running' | 'completed' | 'cancelled';

export const STATUS_GROUPS: Record<StatusGroup, ProductionStatus[]> = {
  open: ['DRAFT', 'PLANNED'],
  running: ['IN_PROGRESS', 'READY'],
  completed: ['COMPLETED'],
  cancelled: ['CANCELLED'],
};

export function statusGroup(status: string): StatusGroup {
  for (const [group, list] of Object.entries(STATUS_GROUPS) as [StatusGroup, ProductionStatus[]][]) {
    if ((list as string[]).includes(status)) return group;
  }
  return 'open';
}

export type ProductionAction = 'start' | 'finish' | 'cancel' | 'delete';

const PERMISSION: Record<ProductionAction, Permission> = {
  start: 'production:edit',
  finish: 'production:complete',
  cancel: 'production:cancel',
  delete: 'production:delete',
};

/** Buttons on the document card, in order, for what the user may do. */
export function productionActions(status: string, can: (p: Permission) => boolean): ProductionAction[] {
  const group = statusGroup(status);
  const actions: ProductionAction[] =
    group === 'open'
      ? ['start', 'cancel', 'delete']
      : group === 'running'
        ? ['finish', 'cancel']
        : group === 'completed'
          ? ['cancel']
          : [];
  return actions.filter((a) => can(PERMISSION[a]));
}

export type FinishProblem = 'badProduced' | 'badActual';

/** Produced quantity and actual consumption must be numbers >= 0 (DTO). */
export function finishProblems(produced: number, actuals: number[]): FinishProblem[] {
  const problems: FinishProblem[] = [];
  if (!(Number.isFinite(produced) && produced >= 0)) problems.push('badProduced');
  if (actuals.some((q) => !(Number.isFinite(q) && q >= 0))) problems.push('badActual');
  return problems;
}
