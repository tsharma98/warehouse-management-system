import { z } from 'zod';
import { roleSchema } from './auth.js';
import type { TaskType } from './inventory.js';
import { reasonSchema } from './tasks.js';

/**
 * WF-03 worker qualifications. A null skill or zone list means unrestricted (every profile before
 * WF-03); an empty list means explicitly restricted to none. Equipment authorizations record an
 * externally established qualification; the application does not certify anyone.
 */
export const workerSkillSchema = z.enum(['RECEIVING', 'QUALITY_CONTROL', 'PUTAWAY', 'PICKING', 'PACKING', 'DISPATCH', 'REPLENISHMENT']);
export type WorkerSkill = z.infer<typeof workerSkillSchema>;
export const equipmentSchema = z.enum(['FORKLIFT', 'REACH_TRUCK']);
export type Equipment = z.infer<typeof equipmentSchema>;
/** The operational skill each existing task type requires. Recovery returns goods to stock: putaway. */
export const TASK_SKILL: Readonly<Record<TaskType, WorkerSkill>> = {
  RECEIPT: 'RECEIVING', QC: 'QUALITY_CONTROL', PUTAWAY: 'PUTAWAY', RECOVERY: 'PUTAWAY', PICK: 'PICKING',
  PACK: 'PACKING', STAGE: 'DISPATCH', DISPATCH: 'DISPATCH', REPLENISHMENT: 'REPLENISHMENT',
};
export const SKILL_LABELS: Readonly<Record<WorkerSkill, string>> = {
  RECEIVING: 'Receiving', QUALITY_CONTROL: 'Quality control', PUTAWAY: 'Putaway and returns', PICKING: 'Picking',
  PACKING: 'Packing', DISPATCH: 'Staging and dispatch', REPLENISHMENT: 'Replenishment',
};
export const EQUIPMENT_LABELS: Readonly<Record<Equipment, string>> = { FORKLIFT: 'Forklift', REACH_TRUCK: 'Reach truck' };
const skillList = z.array(workerSkillSchema).max(workerSkillSchema.options.length);
const equipmentList = z.array(equipmentSchema).max(equipmentSchema.options.length);
export const updateQualificationsSchema = z.strictObject({
  skills: skillList.nullable(), zoneIds: z.array(z.uuid()).max(500).nullable(), equipment: equipmentList,
  expectedVersion: z.int().positive(), reason: reasonSchema,
});
export type UpdateQualificationsRequest = z.infer<typeof updateQualificationsSchema>;
export const qualificationsResultSchema = z.object({
  skills: z.array(workerSkillSchema).nullable(), zoneIds: z.array(z.uuid()).nullable(), equipment: z.array(equipmentSchema),
  version: z.int().positive(),
  /** Unstarted tasks still assigned to this member that the member no longer qualifies for. */
  unqualifiedAssignedTaskIds: z.array(z.uuid()),
});
export const updateZoneEquipmentSchema = z.strictObject({ requiredEquipment: equipmentList, expectedVersion: z.int().positive(), reason: reasonSchema });
export const zoneEquipmentResultSchema = z.object({
  zoneId: z.uuid(), requiredEquipment: z.array(equipmentSchema), version: z.int().positive(), unqualifiedAssignedTaskIds: z.array(z.uuid()),
});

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
  members: z.array(z.object({
    userId: z.uuid(), displayName: z.string(), role: roleSchema, available: z.boolean(), version: z.int().positive(), workload: z.int().nonnegative(),
    skills: z.array(workerSkillSchema).nullable(), zoneIds: z.array(z.uuid()).nullable(), equipment: z.array(equipmentSchema),
  })),
  zones: z.array(z.object({ id: z.uuid(), code: z.string(), name: z.string(), requiredEquipment: z.array(equipmentSchema), version: z.int().positive() })),
  queue: z.array(z.object({
    taskId: z.uuid(), type: z.string(), createdAt: z.iso.datetime(), executable: z.boolean(), reason: z.string(),
    /** Active members who may not take this task, with every unmet requirement. */
    ineligible: z.array(z.object({ userId: z.uuid(), reasons: z.array(z.string()) })),
  })),
  recent: z.array(z.object({ taskId: z.uuid(), at: z.iso.datetime(), reason: z.string(), assigneeUserId: z.uuid().nullable(), trigger: z.string() })),
});
export type AssignmentDecision = z.infer<typeof assignmentDecisionSchema>;
export type AssignmentOverview = z.infer<typeof assignmentOverviewSchema>;
