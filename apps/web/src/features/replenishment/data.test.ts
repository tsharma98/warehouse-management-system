import type { ReplenishmentOverview, ReplenishmentPlan, Task } from '@wms/contracts';
import { describe, expect, it } from 'vitest';
import { freePickFaces, replenishmentFeedback, replenishmentSummary } from './data';

const location = (id: string, forwardPick: boolean, active = true) => ({
  id, code: id, zoneCode: 'Z', forwardPick, active, blocked: false, unitCapacity: 60, maxWeightG: null, capabilities: [], skuCodes: [], physicalUnits: 0, version: 1,
});
const policyPlan = (plannedUnits: number, shortageUnits: number) => ({ plannedUnits, shortageUnits }) as ReplenishmentOverview['plan']['policies'][number];
const task = (status: Task['status'], assigned: boolean) => ({ status, assignee: assigned ? { userId: 'u', displayName: 'W' } : null }) as Task;

const overview = {
  settings: { pickingStrategy: 'DEDICATED', version: 2 },
  locations: [location('P-1', true), location('P-2', true), location('P-3', true, false), location('R-1', false)],
  policies: [
    { id: 'a', enabled: true, location: { id: 'P-1', code: 'P-1', forwardPick: true } },
    { id: 'b', enabled: false, location: { id: 'P-2', code: 'P-2', forwardPick: true } },
  ],
  plan: { pickingStrategy: 'DEDICATED', evaluatedAt: '2026-12-15T06:00:00.000Z', applied: false, policies: [policyPlan(40, 0), policyPlan(10, 5), policyPlan(0, 0)], skus: [], createdTaskIds: [] },
  tasks: [task('OPEN', false), task('OPEN', true), task('IN_PROGRESS', true), task('EXCEPTION', true), task('COMPLETED', true), task('CANCELLED', false)],
  waitingOrders: [{ id: 'o', code: 'O-1', holdReason: 'Waiting for replenishment', version: 3, lines: [] }],
} as unknown as ReplenishmentOverview;

describe('replenishment summary', () => {
  it('counts only what the overview reports', () => {
    expect(replenishmentSummary(overview)).toEqual({
      pickFaces: 3,
      enabledPolicies: 1,
      unitsToPlan: 50,
      facesToPlan: 2,
      shortages: 1,
      shortageUnits: 5,
      waitingOrders: 1,
      activeTasks: 4,
      unassignedTasks: 1,
    });
  });

  it('offers only active pick faces without a policy for a new policy', () => {
    expect(freePickFaces(overview).map((face) => face.code)).toEqual([]);
    const more = { ...overview, locations: [...overview.locations, location('P-4', true)] };
    expect(freePickFaces(more).map((face) => face.code)).toEqual(['P-4']);
  });
});

describe('replenishment command feedback', () => {
  const plan = (status: ReplenishmentPlan['policies'][number]['status'], needed: number, planned: number, shortage: number, created: string[] = []): ReplenishmentPlan =>
    ({ policies: [{ status, neededUnits: needed, plannedUnits: planned, shortageUnits: shortage }], createdTaskIds: created }) as ReplenishmentPlan;
  it('reports zero-task shortages and blocked/capacity needs without claiming coverage', () => {
    for (const value of [plan('SHORTAGE', 20, 0, 20), plan('BLOCKED', 20, 0, 0), plan('NO_ROOM', 20, 0, 0)]) {
      expect(replenishmentFeedback(value)).toMatchObject({ tone: 'warn' });
      expect(replenishmentFeedback(value).message).toContain('1 pick face still needs attention');
      expect(replenishmentFeedback(value).message).not.toContain('covered');
    }
  });
  it('keeps unfulfilled capacity visible even when some tasks were created', () => {
    const value = replenishmentFeedback(plan('PLANNED', 50, 30, 0, ['one']));
    expect(value.tone).toBe('warn'); expect(value.message).toContain('1 replenishment task created.');
    expect(value.message).toContain('still needs attention');
  });
  it('does not guess assignment state or coverage for created and idle results', () => {
    expect(replenishmentFeedback(plan('PLANNED', 20, 20, 0, ['one']))).toEqual({ tone: 'good', message: '1 replenishment task created.' });
    expect(replenishmentFeedback(plan('NOT_NEEDED', 0, 0, 0))).toEqual({ tone: 'neutral', message: 'No replenishment tasks were created.' });
  });
});
