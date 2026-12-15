import { z } from 'zod';
import { roleSchema } from './auth.js';
import { reasonSchema } from './tasks.js';

export const assignmentModeSchema = z.enum(['MANUAL', 'AUTOMATIC']);
export const assignmentSettingsSchema = z.object({ mode: assignmentModeSchema, version: z.int().positive() });
export const updateAssignmentSettingsSchema = z.strictObject({ mode: assignmentModeSchema, expectedVersion: z.int().positive(), reason: reasonSchema });
export const updateAutoAvailabilitySchema = z.strictObject({ available: z.boolean(), expectedVersion: z.int().positive(), reason: reasonSchema });
export const autoAvailabilityResultSchema = z.object({ available: z.boolean(), version: z.int().positive() });
export const allocateTasksSchema = z.strictObject({ reason: reasonSchema });
export const assignmentDecisionSchema = z.object({ taskId: z.uuid(), assigneeUserId: z.uuid().nullable(), reason: z.string(), workloadBefore: z.int().nonnegative().nullable() });
export const allocationResultSchema = z.object({ decisions: z.array(assignmentDecisionSchema) });
export const assignmentOverviewSchema = z.object({
  settings: assignmentSettingsSchema,
  members: z.array(z.object({ userId: z.uuid(), displayName: z.string(), role: roleSchema, available: z.boolean(), version: z.int().positive(), workload: z.int().nonnegative() })),
  queue: z.array(z.object({ taskId: z.uuid(), type: z.string(), createdAt: z.iso.datetime(), executable: z.boolean(), reason: z.string() })),
  recent: z.array(z.object({ taskId: z.uuid(), at: z.iso.datetime(), reason: z.string(), assigneeUserId: z.uuid().nullable(), trigger: z.string() })),
});
export type AssignmentDecision = z.infer<typeof assignmentDecisionSchema>;
export type AssignmentOverview = z.infer<typeof assignmentOverviewSchema>;
