import { describe, expect, it } from 'vitest';
import { assignmentSettingsSchema, updateAssignmentSettingsSchema, updateAutoAvailabilitySchema } from '@wms/contracts';
import { compareQueue, selectWorker } from '../../src/modules/auto-assignment/policy.js';

describe('automatic assignment policy', () => {
  it('ranks lower active-task workload before user identity', () => {
    expect(selectWorker([{ userId: 'a', workload: 3 }, { userId: 'z', workload: 1 }])?.userId).toBe('z');
  });
  it('breaks ties by stable ID, independent of enumeration order or display names', () => {
    for (const items of [[{ userId: 'b', workload: 1 }, { userId: 'a', workload: 1 }], [{ userId: 'a', workload: 1 }, { userId: 'b', workload: 1 }]]) expect(selectWorker(items)?.userId).toBe('a');
  });
  it('keeps an empty candidate set unassigned', () => { expect(selectWorker([])).toBeUndefined(); });
  it('processes existing queue age before stable task ID', () => {
    const items = [{ id: 'z', createdAt: new Date(0) }, { id: 'b', createdAt: new Date(1) }, { id: 'a', createdAt: new Date(1) }];
    expect(items.reverse().sort(compareQueue).map(t => t.id)).toEqual(['z', 'a', 'b']);
  });
  it('rejects unknown modes, stale-version formats and missing reasons at the boundary', () => {
    expect(assignmentSettingsSchema.safeParse({ mode: 'SMART', version: 1 }).success).toBe(false);
    expect(updateAssignmentSettingsSchema.safeParse({ mode: 'AUTOMATIC', expectedVersion: 0, reason: 'Enable' }).success).toBe(false);
    expect(updateAutoAvailabilitySchema.safeParse({ available: true, expectedVersion: 1, reason: ' ' }).success).toBe(false);
  });
});
