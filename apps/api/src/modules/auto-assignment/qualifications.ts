import {
  EQUIPMENT_LABELS, SKILL_LABELS, TASK_SKILL, equipmentSchema, workerSkillSchema,
  type Equipment, type TaskType, type UpdateQualificationsRequest, type WorkerSkill,
} from '@wms/contracts';
import { AppError } from '../../plugins/errors.js';
import type { CommandContext, CommandDefinition } from '../operations/run-command.js';

/**
 * WF-03 mandatory qualifications (D-059). One check serves automatic ranking, manual assignment,
 * assignment at task creation and the start of execution:
 * - skill: the task type's mapped skill must be in the member's skills (null = unrestricted);
 * - zones: every zone the task works in must be permitted (null = all zones, [] = none);
 * - equipment: every equipment authorization a task zone requires must be recorded on the member.
 * A task works in the zones of its source and destination locations; a PACK works at its order's
 * packing location and a DISPATCH at its package's staging location.
 */
type Db = Pick<CommandContext, 'manager' | 'warehouse'>;

export interface Profile { skills: WorkerSkill[] | null; zoneIds: string[] | null; equipment: Equipment[] }
export interface TaskZone { id: string; code: string; requiredEquipment: Equipment[] }
export interface Requirement { type: TaskType; skill: WorkerSkill; zones: TaskZone[] }

export function qualificationGaps(profile: Profile, req: Requirement): string[] {
  const gaps: string[] = [];
  if (profile.skills !== null && !profile.skills.includes(req.skill)) {
    gaps.push(profile.skills.length === 0 ? 'No permitted skills.' : `Lacks the ${SKILL_LABELS[req.skill]} skill required for ${req.type} tasks.`);
  }
  if (profile.zoneIds !== null) {
    if (profile.zoneIds.length === 0) gaps.push('No permitted zones.');
    else for (const zone of req.zones) if (!profile.zoneIds.includes(zone.id)) gaps.push(`Not permitted in zone ${zone.code}.`);
  }
  for (const zone of req.zones) {
    for (const item of zone.requiredEquipment) {
      if (!profile.equipment.includes(item)) gaps.push(`Zone ${zone.code} requires ${EQUIPMENT_LABELS[item].toLowerCase()} authorization.`);
    }
  }
  return gaps;
}

const SKILL_ORDER = workerSkillSchema.options;
const EQUIPMENT_ORDER = equipmentSchema.options;
const sortBy = <T extends string>(order: readonly T[]) => (values: readonly T[]) => [...new Set(values)].sort((a, b) => order.indexOf(a) - order.indexOf(b));
export const normalizeSkills = sortBy(SKILL_ORDER);
export const normalizeEquipment = sortBy(EQUIPMENT_ORDER);

export async function taskRequirement(db: Db, taskId: string): Promise<Requirement> {
  const [task] = await db.manager.query<{ type: TaskType }[]>('SELECT type FROM wms.tasks WHERE warehouse_id=$1 AND id=$2', [db.warehouse.id, taskId]);
  if (!task) throw new AppError(404, 'NOT_FOUND', 'Task not found.');
  const zones = await db.manager.query<{ id: string; code: string; required_equipment: Equipment[] }[]>(`
    SELECT DISTINCT z.id, z.code, z.required_equipment
      FROM wms.tasks t
      LEFT JOIN wms.inventory_balances b ON b.warehouse_id=t.warehouse_id AND b.id=t.source_balance_id
      LEFT JOIN wms.orders o ON t.type='PACK' AND o.warehouse_id=t.warehouse_id AND o.id=t.order_id
      LEFT JOIN wms.packages p ON t.type='DISPATCH' AND p.warehouse_id=t.warehouse_id AND p.order_id=t.order_id
      JOIN wms.locations l ON l.warehouse_id=t.warehouse_id
        AND l.id IN (b.location_id, t.destination_location_id, o.packing_location_id, p.staging_location_id)
      JOIN wms.zones z ON z.warehouse_id=l.warehouse_id AND z.id=l.zone_id
     WHERE t.warehouse_id=$1 AND t.id=$2 ORDER BY z.code`, [db.warehouse.id, taskId]);
  return { type: task.type, skill: TASK_SKILL[task.type], zones: zones.map(z => ({ id: z.id, code: z.code, requiredEquipment: z.required_equipment })) };
}

interface ProfileRow { skills: WorkerSkill[] | null; zone_ids: string[] | null; equipment: Equipment[] }
export const PROFILE_COLUMNS = 'm.skills, m.zone_ids::text[] AS zone_ids, m.equipment';
export const toProfile = (row: ProfileRow): Profile => ({ skills: row.skills, zoneIds: row.zone_ids, equipment: row.equipment });

async function memberProfile(db: Db, userId: string): Promise<(Profile & { displayName: string }) | undefined> {
  const [row] = await db.manager.query<(ProfileRow & { display_name: string })[]>(
    `SELECT ${PROFILE_COLUMNS}, u.display_name FROM wms.warehouse_memberships m JOIN wms.users u ON u.id=m.user_id
      WHERE m.warehouse_id=$1 AND m.user_id=$2`, [db.warehouse.id, userId]);
  return row ? { ...toProfile(row), displayName: row.display_name } : undefined;
}

/** Refuses (409 NOT_QUALIFIED, every unmet requirement listed) a member who may not do the task. */
export async function assertQualified(db: Db, taskId: string, userId: string, who: 'assignee' | 'self' = 'assignee'): Promise<void> {
  const profile = await memberProfile(db, userId);
  if (!profile) return; // Membership itself is checked by the existing assignee/actor rules.
  const reasons = qualificationGaps(profile, await taskRequirement(db, taskId));
  if (reasons.length === 0) return;
  const subject = who === 'self' ? 'You are' : `${profile.displayName} is`;
  throw new AppError(409, 'NOT_QUALIFIED', `${subject} not qualified for this task: ${reasons.join(' ')}`, { userId, reasons });
}

/** Unstarted tasks whose current assignee no longer meets their requirements (reported, never changed). */
async function unqualifiedAssigned(db: Db, userId?: string): Promise<string[]> {
  const rows = await db.manager.query<{ id: string; assignee_user_id: string }[]>(
    `SELECT id, assignee_user_id FROM wms.tasks WHERE warehouse_id=$1 AND status='OPEN' AND assignee_user_id IS NOT NULL
       AND ($2::uuid IS NULL OR assignee_user_id=$2) ORDER BY created_at, id`, [db.warehouse.id, userId ?? null]);
  const profiles = new Map<string, Profile | undefined>();
  const out: string[] = [];
  for (const row of rows) {
    if (!profiles.has(row.assignee_user_id)) profiles.set(row.assignee_user_id, await memberProfile(db, row.assignee_user_id));
    const profile = profiles.get(row.assignee_user_id);
    if (profile && qualificationGaps(profile, await taskRequirement(db, row.id)).length > 0) out.push(row.id);
  }
  return out;
}

const MANAGER = ['MANAGER'] as const;
type QualificationsResult = Omit<UpdateQualificationsRequest, 'expectedVersion' | 'reason'> & { version: number; unqualifiedAssignedTaskIds: string[] };

export const setQualificationsCommand: CommandDefinition<UpdateQualificationsRequest, QualificationsResult> = {
  name: 'assignment.qualifications', roles: MANAGER, reason: p => p.reason,
  async execute(ctx, p) {
    const [row] = await ctx.manager.query<(ProfileRow & { version: number })[]>(
      `SELECT ${PROFILE_COLUMNS}, m.auto_assignment_version AS version FROM wms.warehouse_memberships m JOIN wms.users u ON u.id=m.user_id
        WHERE m.warehouse_id=$1 AND m.user_id=$2 AND m.active AND u.active FOR UPDATE OF m`, [ctx.warehouse.id, ctx.target]);
    if (!row) throw new AppError(404, 'NOT_FOUND', 'Active warehouse member not found.');
    if (row.version !== p.expectedVersion) throw new AppError(409, 'STALE_VERSION', 'Worker profile changed. Reload before saving.');
    const zoneIds = p.zoneIds === null ? null : [...new Set(p.zoneIds)].sort();
    if (zoneIds && zoneIds.length > 0) {
      const [found] = await ctx.manager.query<{ n: number }[]>('SELECT count(*)::int AS n FROM wms.zones WHERE warehouse_id=$1 AND id=ANY($2::uuid[])', [ctx.warehouse.id, zoneIds]);
      if (found?.n !== zoneIds.length) {
        throw new AppError(400, 'VALIDATION_FAILED', 'Every permitted zone must belong to this warehouse.', [{ path: 'zoneIds', message: 'Choose zones of this warehouse.' }]);
      }
    }
    const after = { skills: p.skills === null ? null : normalizeSkills(p.skills), zoneIds, equipment: normalizeEquipment(p.equipment) };
    await ctx.manager.query(
      `UPDATE wms.warehouse_memberships SET skills=$3, zone_ids=$4::uuid[], equipment=$5, auto_assignment_version=auto_assignment_version+1, updated_at=$6
        WHERE warehouse_id=$1 AND user_id=$2`, [ctx.warehouse.id, ctx.target, after.skills, after.zoneIds, after.equipment, ctx.now]);
    const unqualifiedAssignedTaskIds = await unqualifiedAssigned(ctx, ctx.target);
    await ctx.audit({ entityType: 'warehouse_membership', entityId: ctx.target, action: 'assignment.qualifications',
      before: { ...toProfile(row), version: row.version }, after: { ...after, version: row.version + 1, reason: p.reason, unqualifiedAssignedTaskIds } });
    return { outcome: 'APPLIED', result: { ...after, version: row.version + 1, unqualifiedAssignedTaskIds } };
  },
};

export const setZoneEquipmentCommand: CommandDefinition<{ requiredEquipment: Equipment[]; expectedVersion: number; reason: string },
  { zoneId: string; requiredEquipment: Equipment[]; version: number; unqualifiedAssignedTaskIds: string[] }> = {
  name: 'assignment.zone-equipment', roles: MANAGER, reason: p => p.reason,
  async execute(ctx, p) {
    const [zone] = await ctx.manager.query<{ required_equipment: Equipment[]; version: number }[]>(
      'SELECT required_equipment, version FROM wms.zones WHERE warehouse_id=$1 AND id=$2 FOR UPDATE', [ctx.warehouse.id, ctx.target]);
    if (!zone) throw new AppError(404, 'NOT_FOUND', 'Zone not found.');
    if (zone.version !== p.expectedVersion) throw new AppError(409, 'STALE_VERSION', 'Zone changed. Reload before saving.');
    const requiredEquipment = normalizeEquipment(p.requiredEquipment);
    await ctx.manager.query('UPDATE wms.zones SET required_equipment=$3, version=version+1, updated_at=$4 WHERE warehouse_id=$1 AND id=$2',
      [ctx.warehouse.id, ctx.target, requiredEquipment, ctx.now]);
    const unqualifiedAssignedTaskIds = await unqualifiedAssigned(ctx);
    await ctx.audit({ entityType: 'zone', entityId: ctx.target, action: 'assignment.zone-equipment',
      before: { requiredEquipment: zone.required_equipment, version: zone.version },
      after: { requiredEquipment, version: zone.version + 1, reason: p.reason, unqualifiedAssignedTaskIds } });
    return { outcome: 'APPLIED', result: { zoneId: ctx.target, requiredEquipment, version: zone.version + 1, unqualifiedAssignedTaskIds } };
  },
};
