import type { AssignmentDecision, AssignmentOverview } from '@wms/contracts';
import { AppError } from '../../plugins/errors.js';
import type { CommandContext, CommandDefinition } from '../operations/run-command.js';
import { assignTaskCommand } from '../tasks/task.commands.js';
import { requireTask } from '../tasks/task.repository.js';
import { replenishmentExecutionReason } from '../replenishment/replenishment.execution.js';
import { executionReason, executableProviders, type EligibilityContext, type ExecutableProviders, type WorkerEligibility } from './eligibility.js';
import { selectWorker } from './policy.js';
import { PROFILE_COLUMNS, qualificationGaps, taskRequirement, toProfile } from './qualifications.js';

type Settings = AssignmentOverview['settings'];
type Member = AssignmentOverview['members'][number];
const MANAGER = ['MANAGER'] as const;

export async function assignmentSettings(ctx: EligibilityContext): Promise<Settings> {
  const [row] = await ctx.manager.query<{ assignment_mode: Settings['mode']; assignment_version: number }[]>(
    'SELECT assignment_mode,assignment_version FROM wms.warehouses WHERE id=$1', [ctx.warehouse.id]);
  if (!row) throw new AppError(404, 'NOT_FOUND', 'Warehouse not found.');
  return { mode: row.assignment_mode, version: row.assignment_version };
}
async function members(ctx: EligibilityContext, lock = false): Promise<Member[]> {
  const rows = await ctx.manager.query<({ user_id: string; display_name: string; role: Member['role']; available: boolean; version: number; workload: number } & Parameters<typeof toProfile>[0])[]>(`
    SELECT u.id AS user_id,u.display_name,m.role,m.auto_assignment_available AS available,m.auto_assignment_version AS version,${PROFILE_COLUMNS},
      (SELECT count(*)::int FROM wms.tasks t WHERE t.warehouse_id=m.warehouse_id AND t.assignee_user_id=u.id
        AND t.status IN ('OPEN','IN_PROGRESS','EXCEPTION')) AS workload
    FROM wms.warehouse_memberships m JOIN wms.users u ON u.id=m.user_id
    WHERE m.warehouse_id=$1 AND m.active AND u.active ORDER BY u.id ${lock ? 'FOR SHARE OF u,m' : ''}`, [ctx.warehouse.id]);
  return rows.map(r => ({ userId: r.user_id, displayName: r.display_name, role: r.role, available: r.available, version: r.version, workload: r.workload, ...toProfile(r) }));
}
async function queued(ctx: EligibilityContext) {
  const rows = await ctx.manager.query<{ id: string; created_at: Date }[]>(
    "SELECT id,created_at FROM wms.tasks WHERE warehouse_id=$1 AND status='OPEN' AND assignee_user_id IS NULL ORDER BY created_at,id", [ctx.warehouse.id]);
  // PostgreSQL retains microseconds; re-sorting converted Dates would lose queue precision.
  const ordered = rows.map(r => ({ id: r.id, createdAt: r.created_at }));
  const tasks = [];
  // A transaction owns one pg connection; keep its reads sequential.
  for (const row of ordered) tasks.push({ ...row, task: await requireTask(ctx, row.id) });
  return tasks;
}

export function createAssignmentEngine(options: { providers?: ExecutableProviders; workerEligibility?: WorkerEligibility } = {}) {
  const providers = options.providers ?? executableProviders;
  const workerEligibility = options.workerEligibility ?? (() => Promise.resolve(true));
  /** Mandatory qualifications (WF-03) filter every member before availability and workload ranking. */
  async function eligible(ctx: EligibilityContext, task: Awaited<ReturnType<typeof requireTask>>, people: Member[]) {
    const requirement = await taskRequirement(ctx, task.id);
    const candidates: Member[] = [];
    const ineligible: { userId: string; reasons: string[] }[] = [];
    for (const member of people) {
      const reasons = qualificationGaps(member, requirement);
      if (reasons.length > 0) ineligible.push({ userId: member.userId, reasons });
      else if (member.available && await workerEligibility(ctx, task, member.userId)) candidates.push(member);
    }
    return { candidates, ineligible };
  }
  const noCandidate = (people: unknown[], ineligible: unknown[]) => people.length > 0 && ineligible.length === people.length
    ? 'No member meets the skill, zone and equipment requirements of this task.'
    : 'No active warehouse member is available and eligible for automatic assignment.';
  async function allocate(ctx: CommandContext, trigger: string): Promise<{ decisions: AssignmentDecision[] }> {
    // All assignment paths run in the same warehouse-locked transaction. User share locks also
    // protect eligibility against concurrent deactivation outside the warehouse command path.
    const people = await members(ctx, true);
    const decisions: AssignmentDecision[] = [];
    for (const { task } of await queued(ctx)) {
      const blocked = await executionReason(ctx, task, providers);
      const { candidates, ineligible } = blocked ? { candidates: [], ineligible: [] } : await eligible(ctx, task, people);
      const rankedEvidence = candidates.map(p => ({ userId: p.userId, workload: p.workload }));
      const chosen = selectWorker(candidates);
      const reason = blocked ?? (chosen
        ? `Fewest active tasks (${chosen.workload}) among qualified available members; ties use ascending user ID. Queue order: creation time, task ID.`
        : noCandidate(people, ineligible));
      const decision: AssignmentDecision = { taskId: task.id, assigneeUserId: chosen?.userId ?? null, reason, workloadBefore: chosen?.workload ?? null };
      if (chosen) {
        await assignTaskCommand.execute({ ...ctx, target: task.id }, { assigneeUserId: chosen.userId });
        chosen.workload++;
      }
      await ctx.audit({ entityType: 'task', entityId: task.id, action: chosen ? 'task.auto-assign' : 'task.auto-unassigned',
        before: { assigneeUserId: null }, after: { ...decision, trigger, policy: 'oldest-least-tasks-v1', candidates: rankedEvidence,
          ineligible: ineligible.filter(i => people.some(p => p.userId === i.userId && p.available)) } });
      decisions.push(decision);
    }
    return { decisions };
  }
  async function afterExecute(ctx: CommandContext, commandName: string): Promise<void> {
    if (commandName === 'task.assign' || commandName === 'assignment.allocate') return;
    if ((await assignmentSettings(ctx)).mode === 'AUTOMATIC') await allocate(ctx, commandName);
  }
  async function overview(ctx: EligibilityContext): Promise<AssignmentOverview> {
    const settings = await assignmentSettings(ctx);
    const people = await members(ctx);
    const queue: AssignmentOverview['queue'] = [];
    for (const { task, createdAt } of await queued(ctx)) {
      const blocked = await executionReason(ctx, task, providers);
      // Qualification reasons are shown for blocked tasks too, to guide a manual assignment.
      const { candidates, ineligible } = await eligible(ctx, task, people);
      queue.push({ taskId: task.id, type: task.type, createdAt: createdAt.toISOString(), executable: blocked === null, ineligible,
        reason: blocked ?? (candidates.length === 0 ? noCandidate(people, ineligible)
          : settings.mode === 'MANUAL' ? 'Manual mode: assign a person or request allocation.' : 'Ready for the next automatic allocation pass.') });
    }
    const recent = await ctx.manager.query<{ entity_id: string; created_at: Date; after: AssignmentDecision & { trigger: string } }[]>(`
      SELECT a.entity_id,a.created_at,a.after FROM wms.audit_events a JOIN wms.operations o ON o.id=a.operation_id
      WHERE o.warehouse_id=$1 AND a.action IN ('task.auto-assign','task.auto-unassigned')
      ORDER BY a.created_at DESC,a.id DESC LIMIT 20`, [ctx.warehouse.id]);
    const zones = await ctx.manager.query<{ id: string; code: string; name: string; required_equipment: AssignmentOverview['zones'][number]['requiredEquipment']; version: number }[]>(
      'SELECT id,code,name,required_equipment,version FROM wms.zones WHERE warehouse_id=$1 ORDER BY code', [ctx.warehouse.id]);
    return { settings, members: people, zones: zones.map(z => ({ id: z.id, code: z.code, name: z.name, requiredEquipment: z.required_equipment, version: z.version })), queue, recent: recent.map(r => ({ taskId: r.entity_id, at: r.created_at.toISOString(), reason: r.after.reason, assigneeUserId: r.after.assigneeUserId, trigger: r.after.trigger })) };
  }
  return { allocate, afterExecute, overview };
}
/**
 * The engine shared by the read model, the explicit command and the lifecycle callback.
 * REPLENISHMENT (INT-01) uses the replenishment module's own read-only executability check
 * (source usable and covering its claims, pick face active and unblocked); no worker predicate,
 * because no qualification data exists.
 */
export const assignmentEngine = createAssignmentEngine({ providers: { ...executableProviders, REPLENISHMENT: replenishmentExecutionReason } });

export const configureAssignmentCommand: CommandDefinition<{ mode: Settings['mode']; expectedVersion: number; reason: string }, Settings> = {
  name: 'assignment.configure', roles: MANAGER, reason: p => p.reason,
  async execute(ctx, p) {
    const before = await assignmentSettings(ctx);
    if (p.expectedVersion !== before.version) throw new AppError(409, 'STALE_VERSION', 'Assignment configuration changed. Reload before saving.');
    await ctx.manager.query('UPDATE wms.warehouses SET assignment_mode=$2,assignment_version=assignment_version+1,updated_at=$3 WHERE id=$1', [ctx.warehouse.id, p.mode, ctx.now]);
    const after = await assignmentSettings(ctx);
    await ctx.audit({ entityType: 'warehouse', entityId: ctx.warehouse.id, action: 'assignment.configure', before, after: { ...after, reason: p.reason } });
    return { outcome: 'APPLIED', result: after };
  },
};
export const setAutoAvailabilityCommand: CommandDefinition<{ available: boolean; expectedVersion: number; reason: string }, { available: boolean; version: number }> = {
  name: 'assignment.availability', roles: MANAGER, reason: p => p.reason,
  async execute(ctx, p) {
    const before = (await members(ctx, true)).find(m => m.userId === ctx.target);
    if (!before) throw new AppError(404, 'NOT_FOUND', 'Active warehouse member not found.');
    if (before.version !== p.expectedVersion) throw new AppError(409, 'STALE_VERSION', 'Availability changed. Reload before saving.');
    await ctx.manager.query('UPDATE wms.warehouse_memberships SET auto_assignment_available=$3,auto_assignment_version=auto_assignment_version+1 WHERE warehouse_id=$1 AND user_id=$2', [ctx.warehouse.id, ctx.target, p.available]);
    const after = { available: p.available, version: before.version + 1 };
    await ctx.audit({ entityType: 'warehouse_membership', entityId: ctx.target, action: 'assignment.availability', before: { available: before.available, version: before.version }, after: { ...after, reason: p.reason } });
    return { outcome: 'APPLIED', result: after };
  },
};
export const allocateTasksCommand: CommandDefinition<{ reason: string }, { decisions: AssignmentDecision[] }> = {
  name: 'assignment.allocate', roles: MANAGER, reason: p => p.reason,
  async execute(ctx, p) {
    const result = await assignmentEngine.allocate(ctx, 'manager-request');
    await ctx.audit({ entityType: 'warehouse', entityId: ctx.warehouse.id, action: 'assignment.allocate', after: { reason: p.reason, evaluated: result.decisions.length } });
    return { outcome: 'APPLIED', result };
  },
};
