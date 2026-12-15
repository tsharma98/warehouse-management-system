import { replenishmentOverviewSchema, type ReplenishmentPlan, type PolicyPlanStatus, type ReplenishmentOverview, type ReplenishmentTrigger } from '@wms/contracts';
import { useQuery } from '@tanstack/react-query';
import type { Tone } from '@/components/tone';
import { apiRequest } from '@/lib/api';
import { warehouseKey, warehousePath } from '../setup/data';

/** Experimental replenishment (D-050–D-054): the manager's one read model of it. */
export function useReplenishment(warehouseId: string) {
  return useQuery({
    queryKey: [...warehouseKey(warehouseId), 'replenishment'],
    queryFn: () => apiRequest(`${warehousePath(warehouseId)}/replenishment`, { schema: replenishmentOverviewSchema }),
  });
}

/** What a policy's line in the live plan means (the plan is a preview until work is created). */
export const PLAN_STATUS: Record<PolicyPlanStatus, { label: string; tone: Tone }> = {
  NOT_NEEDED: { label: 'Covered', tone: 'good' },
  PLANNED: { label: 'Work to create', tone: 'info' },
  PARTIAL: { label: 'Partly covered', tone: 'warn' },
  SHORTAGE: { label: 'Reserve shortage', tone: 'bad' },
  NO_ROOM: { label: 'No room', tone: 'warn' },
  BLOCKED: { label: 'Blocked', tone: 'bad' },
  INACTIVE: { label: 'Inactive', tone: 'neutral' },
};

export const TRIGGER_LABELS: Record<ReplenishmentTrigger, string> = {
  MIN_MAX: 'Below minimum',
  DEMAND: 'Order demand',
  MIN_MAX_AND_DEMAND: 'Below minimum and order demand',
};

const ACTIVE = new Set(['OPEN', 'IN_PROGRESS', 'EXCEPTION']);

/** Headline counts, all taken from the overview as returned (nothing estimated). */
export function replenishmentSummary(data: ReplenishmentOverview) {
  const active = data.tasks.filter((task) => ACTIVE.has(task.status));
  return {
    pickFaces: data.locations.filter((location) => location.forwardPick).length,
    enabledPolicies: data.policies.filter((policy) => policy.enabled).length,
    unitsToPlan: data.plan.policies.reduce((sum, policy) => sum + policy.plannedUnits, 0),
    facesToPlan: data.plan.policies.filter((policy) => policy.plannedUnits > 0).length,
    shortages: data.plan.policies.filter((policy) => policy.shortageUnits > 0).length,
    shortageUnits: data.plan.policies.reduce((sum, policy) => sum + policy.shortageUnits, 0),
    waitingOrders: data.waitingOrders.length,
    activeTasks: active.length,
    unassignedTasks: active.filter((task) => task.status === 'OPEN' && !task.assignee).length,
  };
}

/** Pick faces that can take a new policy: forward-pick STORAGE without one. */
export function freePickFaces(data: ReplenishmentOverview) {
  const taken = new Set(data.policies.map((policy) => policy.location.id));
  return data.locations.filter((location) => location.forwardPick && location.active && !taken.has(location.id));
}

/** Command feedback describes remaining needs independently of how many tasks were created. */
export function replenishmentFeedback(plan: ReplenishmentPlan): { tone: Tone; message: string } {
  const created = plan.createdTaskIds.length;
  const unresolved = plan.policies.filter(p => p.status !== 'INACTIVE' &&
    (p.shortageUnits > 0 || p.status === 'BLOCKED' || p.status === 'NO_ROOM' || p.plannedUnits < p.neededUnits)).length;
  const message = created ? `${created} replenishment task${created === 1 ? '' : 's'} created.` : 'No replenishment tasks were created.';
  return unresolved
    ? { tone: 'warn', message: `${message} ${unresolved} pick face${unresolved === 1 ? ' still needs' : 's still need'} attention. Review the live plan for reserve shortages, blocked work or capacity limits.` }
    : { tone: created ? 'good' : 'neutral', message };
}
