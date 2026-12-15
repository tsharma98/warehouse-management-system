import { configuredFaceMaximum } from './replenishment.capacity.js';
import type { PlannedMove, PolicyPlan, PolicyPlanStatus, ReplenishmentPlan, ReplenishmentTrigger, SkuDemand } from '@wms/contracts';
import type { EntityManager } from 'typeorm';
import { toSafeInteger } from '../../db/numbers.js';
import { AppError } from '../../plugins/errors.js';
import { isCompatible } from '../catalog/catalog.repository.js';
import { assertBackingWithinStock, assertSourceClaimable } from '../inventory/claims.js';
import { assertPlacement } from '../inventory/placement.js';
import { balanceStateSql, CLAIMING_STATUSES_SQL, eligibleStock, locationLoad, REMAINING_SQL, type BalanceState } from '../inventory/stock-state.js';
import type { CommandContext } from '../operations/run-command.js';
import { pickingStrategy } from './replenishment.repository.js';

/**
 * Deterministic replenishment planning (REP-02, D-052). One evaluation serves both a read-only
 * preview and task creation, so what a manager previews is exactly what a run would plan.
 *
 * Per SKU (code order), then per enabled policy on a forward-pick location (location code order):
 * - level = available at the pick face (eligible − reserved − claimed) + incoming (remaining of
 *   active tasks bringing the SKU there). MIN_MAX triggers when level < min and asks for max − level.
 * - SKU shortfall = max(0, unbacked demand − pick-face available − pick-face incoming), where
 *   unbacked demand = requested units of OPEN orders + deficits (D) of RESERVED/RELEASED orders.
 *   Reserved stock is already excluded from availability, so commitments are never counted twice.
 *   DEMAND triggers when the shortfall is positive and asks for the remaining shortfall.
 * - Both triggers on one policy produce ONE need, the larger of the two (never two tasks).
 * - The need is bounded by room: max − effective units (physical + unidentified + every pending
 *   incoming claim), the unit capacity and the weight limit. Stock still awaiting picks occupies
 *   the face, so a full face waits for a later cycle instead of being overfilled.
 * - Sources: eligible, uncommitted, unclaimed reserve balances (not forward-pick) of the SKU in
 *   FEFO/FIFO order (the allocation order, BP-05/BP-06). Held, damaged, expired, frozen, blocked
 *   and inactive stock is ineligible. Each source balance yields one single-line task; a missing
 *   quantity is reported as a shortage, never as impossible work.
 * Planning only creates claims (source claim, pending incoming); nothing physical moves.
 */
type Queryable = Pick<EntityManager, 'query'>;

export interface PlanEnv {
  db: Queryable;
  warehouseId: string;
  businessDate: string;
  now: Date;
}

export type PlanCause = 'MANAGER' | 'ORDER_HELD' | 'ORDER_RESERVED' | 'PICK_CONFIRMED' | 'REPLENISHMENT_CONFIRMED';

export interface TaskDraft {
  policyId: string;
  skuId: string;
  locationId: string;
  source: BalanceState;
  quantity: number;
  trigger: ReplenishmentTrigger;
  basis: Record<string, unknown>;
}

/** Creates one task for a draft and returns its id; throws an AppError (before any write) to refuse it. */
export type CreateTask = (draft: TaskDraft) => Promise<string>;

interface PolicyRow {
  id: string;
  sku_id: string;
  sku_code: string;
  required_capabilities: string[];
  unit_weight_g: number | null;
  location_id: string;
  location_code: string;
  forward_pick: boolean;
  active: boolean;
  blocked: boolean;
  capabilities: string[];
  unit_capacity: number | null;
  max_weight_g: string | null;
  min_quantity: number;
  max_quantity: number;
  enabled: boolean;
  threshold_enabled: boolean;
  demand_enabled: boolean;
}

const n = (value: string | number | null | undefined): number => (value === null || value === undefined ? 0 : toSafeInteger(value));
const clamp = (value: number) => Math.max(0, value);

async function skuNumbers(env: PlanEnv, skuId: string) {
  const { db, warehouseId, businessDate } = env;
  // Whole-order reservation needs each order's aggregate per SKU, so the largest "line" is per order.
  const [demand] = await db.query<{ units: string | null; largest: string | null }[]>(
    `SELECT sum(units)::text AS units, max(units)::text AS largest FROM (
        SELECT ol.order_id, sum(ol.requested) AS units
          FROM wms.order_lines ol JOIN wms.orders o ON o.id = ol.order_id
         WHERE o.warehouse_id = $1 AND o.lifecycle = 'OPEN' AND ol.active AND ol.sku_id = $2
         GROUP BY ol.order_id
        UNION ALL
        SELECT ol.order_id, sum(c.d) AS units
          FROM wms.commitments c JOIN wms.order_lines ol ON ol.id = c.order_line_id JOIN wms.orders o ON o.id = ol.order_id
         WHERE o.warehouse_id = $1 AND o.lifecycle IN ('RESERVED', 'RELEASED') AND ol.sku_id = $2 AND c.d > 0
         GROUP BY ol.order_id) d`,
    [warehouseId, skuId],
  );
  const [stock] = await db.query<{ pick_available: string; reserve_available: string }[]>(
    `SELECT coalesce(sum(CASE WHEN l.forward_pick THEN greatest(0, bs.quantity - bs.reserved - bs.claimed) END), 0)::text AS pick_available,
            coalesce(sum(CASE WHEN NOT l.forward_pick THEN greatest(0, bs.quantity - bs.reserved - bs.claimed) END), 0)::text AS reserve_available
       FROM (${balanceStateSql('$3')}) bs JOIN wms.locations l ON l.id = bs.location_id
      WHERE bs.warehouse_id = $1 AND bs.sku_id = $2 AND cardinality(bs.ineligible_reasons) = 0`,
    [warehouseId, skuId, businessDate],
  );
  const [incoming] = await db.query<{ units: string }[]>(
    `SELECT coalesce(sum(${REMAINING_SQL}), 0)::text AS units
       FROM wms.tasks t JOIN wms.locations l ON l.id = t.destination_location_id
      WHERE t.warehouse_id = $1 AND t.sku_id = $2 AND l.forward_pick AND t.status IN ${CLAIMING_STATUSES_SQL}`,
    [warehouseId, skuId],
  );
  return {
    demand: n(demand?.units),
    largest: n(demand?.largest),
    pickAvailable: n(stock?.pick_available),
    reserveAvailable: n(stock?.reserve_available),
    incoming: n(incoming?.units),
  };
}

async function faceNumbers(env: PlanEnv, policy: PolicyRow) {
  const { db, warehouseId, businessDate } = env;
  const [stock] = await db.query<{ eligible: string; available: string }[]>(
    `SELECT coalesce(sum(bs.quantity), 0)::text AS eligible,
            coalesce(sum(greatest(0, bs.quantity - bs.reserved - bs.claimed)), 0)::text AS available
       FROM (${balanceStateSql('$4')}) bs
      WHERE bs.warehouse_id = $1 AND bs.location_id = $2 AND bs.sku_id = $3 AND cardinality(bs.ineligible_reasons) = 0`,
    [warehouseId, policy.location_id, policy.sku_id, businessDate],
  );
  const [incoming] = await db.query<{ units: string }[]>(
    `SELECT coalesce(sum(${REMAINING_SQL}), 0)::text AS units FROM wms.tasks t
      WHERE t.warehouse_id = $1 AND t.destination_location_id = $2 AND t.sku_id = $3 AND t.status IN ${CLAIMING_STATUSES_SQL}`,
    [warehouseId, policy.location_id, policy.sku_id],
  );
  const load = await locationLoad(db, warehouseId, policy.location_id);
  return { eligible: n(stock?.eligible), available: n(stock?.available), incoming: n(incoming?.units), load };
}

/** Units the face can still take, or why it cannot take any now. */
function roomOf(policy: PolicyRow, load: Awaited<ReturnType<typeof faceNumbers>>['load']): { room: number; blocked: string | null } {
  if (!policy.active || policy.blocked) return { room: 0, blocked: `${policy.location_code} is ${policy.active ? 'blocked' : 'inactive'}.` };
  if (!isCompatible(policy.capabilities, policy.required_capabilities)) {
    return { room: 0, blocked: `${policy.location_code} no longer supports ${policy.sku_code}.` };
  }
  const others = [...load.skuIds].filter((id) => id !== policy.sku_id);
  if (others.length > 0 || load.unidentifiedUnits > 0n) {
    return { room: 0, blocked: `${policy.location_code} holds or expects another SKU or unidentified goods.` };
  }
  const effective = Number(load.effectiveUnits);
  let room = configuredFaceMaximum(policy) - effective;
  if (policy.unit_capacity !== null) room = Math.min(room, policy.unit_capacity - effective);
  if (policy.max_weight_g !== null) {
    if (policy.unit_weight_g === null || load.effectiveGrams === null) {
      return { room: 0, blocked: `${policy.location_code} has a weight limit and a relevant unit weight is unknown.` };
    }
    if (policy.unit_weight_g > 0) {
      const spare = BigInt(policy.max_weight_g) - load.effectiveGrams;
      room = Math.min(room, spare <= 0n ? 0 : Number(spare / BigInt(policy.unit_weight_g)));
    }
  }
  return { room: clamp(room), blocked: null };
}

function triggerOf(threshold: boolean, demand: boolean): ReplenishmentTrigger | null {
  if (threshold && demand) return 'MIN_MAX_AND_DEMAND';
  if (threshold) return 'MIN_MAX';
  if (demand) return 'DEMAND';
  return null;
}

/**
 * Evaluates every enabled policy in scope. Without `create` it is a read-only preview (safe in a
 * READ ONLY snapshot); with `create` it is called once per planned move, in the command's
 * transaction, and the evaluation continues with the stock it has already claimed.
 */
export async function evaluatePlan(env: PlanEnv, scope: { skuIds: string[] | null }, create?: CreateTask): Promise<ReplenishmentPlan> {
  const strategy = await pickingStrategy(env.db, env.warehouseId);
  const policies = await env.db.query<PolicyRow[]>(
    `SELECT p.id, p.sku_id, s.code AS sku_code, s.required_capabilities, s.unit_weight_g, p.location_id, l.code AS location_code,
            l.forward_pick, l.active, l.blocked, l.capabilities, l.unit_capacity, l.max_weight_g::text,
            p.min_quantity, p.max_quantity, p.enabled, p.threshold_enabled, p.demand_enabled
       FROM wms.replenishment_policies p
       JOIN wms.skus s ON s.id = p.sku_id
       JOIN wms.locations l ON l.id = p.location_id
      WHERE p.warehouse_id = $1 AND ($2::uuid[] IS NULL OR p.sku_id = ANY($2::uuid[]))
      ORDER BY s.code, l.code, p.id`,
    [env.warehouseId, scope.skuIds],
  );
  const plans: PolicyPlan[] = [];
  const skus: SkuDemand[] = [];
  const createdTaskIds: string[] = [];
  const bySku = new Map<string, PolicyRow[]>();
  let forward: Set<string> | null = null;
  for (const policy of policies) bySku.set(policy.sku_id, [...(bySku.get(policy.sku_id) ?? []), policy]);

  for (const [skuId, skuPolicies] of bySku) {
    const active = skuPolicies.filter((p) => p.enabled && p.forward_pick && strategy === 'DEDICATED');
    const numbers = await skuNumbers(env, skuId);
    const shortfall = clamp(numbers.demand - numbers.pickAvailable - numbers.incoming);
    const pickFaceMaximum = active.reduce((sum, p) => sum + configuredFaceMaximum(p), 0);
    skus.push({
      skuId,
      skuCode: skuPolicies[0]!.sku_code,
      unbackedDemandUnits: numbers.demand,
      pickFaceAvailableUnits: numbers.pickAvailable,
      pickFaceIncomingUnits: numbers.incoming,
      shortfallUnits: shortfall,
      reserveAvailableUnits: numbers.reserveAvailable,
      largestLineUnits: numbers.largest,
      pickFaceMaximumUnits: pickFaceMaximum,
      exceedsPickFaceCapacity: active.length > 0 && numbers.largest > pickFaceMaximum,
    });

    // Reserve sources in allocation order, shared by the SKU's pick faces within this evaluation.
    let sources: BalanceState[] | null = null;
    const used = new Map<string, number>();
    let remainingShortfall = shortfall;

    for (const policy of skuPolicies) {
      const face = await faceNumbers(env, policy);
      const level = face.available + face.incoming;
      const base: Omit<PolicyPlan, 'thresholdTriggered' | 'demandTriggered' | 'trigger' | 'neededUnits' | 'plannedUnits' | 'shortageUnits' | 'moves' | 'status' | 'explanation' | 'roomUnits' | 'demandUnits'> = {
        policyId: policy.id,
        skuId,
        skuCode: policy.sku_code,
        locationId: policy.location_id,
        locationCode: policy.location_code,
        minQuantity: policy.min_quantity,
        maxQuantity: policy.max_quantity,
        thresholdEnabled: policy.threshold_enabled,
        demandEnabled: policy.demand_enabled,
        physicalUnits: Number(face.load.physicalUnits),
        eligibleUnits: face.eligible,
        availableUnits: face.available,
        incomingUnits: face.incoming,
        projectedUnits: level,
      };
      const idle = (status: PolicyPlanStatus, explanation: string, roomUnits = 0): PolicyPlan => ({
        ...base, roomUnits, demandUnits: 0, thresholdTriggered: false, demandTriggered: false, trigger: null,
        neededUnits: 0, plannedUnits: 0, shortageUnits: 0, moves: [], status, explanation,
      });
      if (strategy !== 'DEDICATED') { plans.push(idle('INACTIVE', 'The warehouse uses direct picking; policies take effect with dedicated picking.')); continue; }
      if (!policy.enabled) { plans.push(idle('INACTIVE', 'The policy is disabled.')); continue; }
      if (!policy.forward_pick) { plans.push(idle('INACTIVE', `${policy.location_code} is not a forward-pick location.`)); continue; }

      const thresholdTriggered = policy.threshold_enabled && level < policy.min_quantity;
      const demandTriggered = policy.demand_enabled && remainingShortfall > 0;
      const thresholdNeed = thresholdTriggered ? policy.max_quantity - level : 0;
      const demandNeed = demandTriggered ? remainingShortfall : 0;
      const needed = clamp(Math.max(thresholdNeed, demandNeed));
      const trigger = triggerOf(thresholdTriggered, demandTriggered);
      const parts: string[] = [];
      if (thresholdTriggered) {
        parts.push(`Projected ${level} (available ${face.available} + incoming ${face.incoming}) is below the minimum ${policy.min_quantity}: refill toward the maximum ${policy.max_quantity}.`);
      }
      if (demandTriggered) {
        parts.push(`Open demand of ${numbers.demand} exceeds pick-face availability ${numbers.pickAvailable} + incoming ${numbers.incoming}: ${remainingShortfall} more needed.`);
      }
      if (thresholdTriggered && demandTriggered) parts.push('Both triggers apply; one need covers both, so no duplicate work is planned.');
      const { room, blocked } = roomOf(policy, face.load);
      const plan: PolicyPlan = {
        ...base,
        roomUnits: room,
        demandUnits: demandNeed,
        thresholdTriggered,
        demandTriggered,
        trigger,
        neededUnits: needed,
        plannedUnits: 0,
        shortageUnits: 0,
        moves: [],
        status: 'NOT_NEEDED',
        explanation: '',
      };
      if (needed === 0) {
        plan.explanation = `Projected ${level} is not below the minimum ${policy.min_quantity}` +
          (policy.demand_enabled ? ' and pick faces cover the open demand.' : '.');
        plans.push(plan);
        continue;
      }
      if (blocked) {
        plans.push({ ...plan, status: 'BLOCKED', explanation: `${parts.join(' ')} ${blocked}` });
        continue;
      }
      if (room === 0) {
        plans.push({ ...plan, status: 'NO_ROOM', explanation: `${parts.join(' ')} The pick face has no room now (maximum ${policy.max_quantity}, occupied or incoming ${Number(face.load.effectiveUnits)}); a later cycle plans once picks free space.` });
        continue;
      }
      const target = Math.min(needed, room);
      if (target < needed) parts.push(`Bounded by room for ${room} more units; the rest waits for a later cycle.`);

      forward ??= await forwardPickIds(env);
      const reserve = forward;
      sources ??= (await eligibleStock(env.db, env.warehouseId, skuId, env.businessDate)).filter((b) => !reserve.has(b.locationId));
      let remaining = target;
      for (const source of sources) {
        if (remaining === 0) break;
        const free = source.available - (used.get(source.id) ?? 0);
        const quantity = Math.min(remaining, free);
        if (quantity <= 0) continue;
        const move: PlannedMove = {
          sourceBalanceId: source.id,
          sourceLocationCode: source.locationCode,
          lotId: source.lotId,
          batchCode: source.batchCode,
          expiryDate: source.expiryDate,
          quantity,
          taskId: null,
        };
        if (create) {
          try {
            move.taskId = await create({
              policyId: policy.id,
              skuId,
              locationId: policy.location_id,
              source,
              quantity,
              trigger: trigger!,
              basis: {
                evaluatedAt: env.now.toISOString(),
                trigger,
                minQuantity: policy.min_quantity,
                maxQuantity: policy.max_quantity,
                availableUnits: face.available,
                incomingUnits: face.incoming,
                projectedUnits: level,
                demandUnits: demandNeed,
                openDemandUnits: numbers.demand,
                roomUnits: room,
                neededUnits: needed,
                explanation: parts.join(' '),
              },
            });
          } catch (error) {
            if (!(error instanceof AppError)) throw error;
            plan.status = 'BLOCKED';
            parts.push(`Refused: ${error.message}`);
            break;
          }
          createdTaskIds.push(move.taskId);
        }
        used.set(source.id, (used.get(source.id) ?? 0) + quantity);
        plan.moves.push(move);
        plan.plannedUnits += quantity;
        remaining -= quantity;
      }
      remainingShortfall = clamp(remainingShortfall - plan.plannedUnits);
      plan.shortageUnits = target - plan.plannedUnits;
      if (plan.status !== 'BLOCKED') {
        plan.status = plan.plannedUnits === 0 ? 'SHORTAGE' : plan.shortageUnits > 0 ? 'PARTIAL' : 'PLANNED';
      }
      if (plan.shortageUnits > 0 && plan.status !== 'BLOCKED') {
        parts.push(`Eligible reserve stock covers ${plan.plannedUnits} of ${target}: ${plan.shortageUnits} short. No work is created for the missing units.`);
      }
      plan.explanation = parts.join(' ');
      plans.push(plan);
    }
  }
  return { pickingStrategy: strategy, evaluatedAt: env.now.toISOString(), applied: create !== undefined, policies: plans, skus, createdTaskIds };
}

async function forwardPickIds(env: PlanEnv): Promise<Set<string>> {
  const rows = await env.db.query<{ id: string }[]>(`SELECT id FROM wms.locations WHERE warehouse_id = $1 AND forward_pick`, [env.warehouseId]);
  return new Set(rows.map((row) => row.id));
}

/**
 * Applies a plan inside a command: each move becomes an OPEN, unassigned REPLENISHMENT task with an
 * independent source claim (checked by `assertSourceClaimable`) and a destination claim (checked by
 * `assertPlacement` NEW_CLAIM). Both checks run before the insert, so a refusal leaves no write.
 */
export async function applyPlan(ctx: CommandContext, scope: { skuIds: string[] | null }, cause: PlanCause): Promise<ReplenishmentPlan> {
  return evaluatePlan(
    { db: ctx.manager, warehouseId: ctx.warehouse.id, businessDate: ctx.businessDate, now: ctx.now },
    scope,
    async (draft) => {
      await assertSourceClaimable(ctx, { balanceId: draft.source.id, quantity: draft.quantity });
      await assertPlacement(ctx, { locationId: draft.locationId, skuId: draft.skuId, quantity: draft.quantity, mode: 'NEW_CLAIM' });
      const basis = { ...draft.basis, cause, automatic: cause !== 'MANAGER' };
      const [row] = await ctx.manager.query<{ id: string }[]>(
        `INSERT INTO wms.tasks (warehouse_id, type, status, sku_id, lot_id, source_balance_id, destination_location_id, planned,
                                replenishment_policy_id, replenishment_trigger, replenishment_basis, created_at, updated_at)
         VALUES ($1, 'REPLENISHMENT', 'OPEN', $2, $3, $4, $5, $6, $7, $8, $9::jsonb, $10, $10) RETURNING id`,
        [ctx.warehouse.id, draft.skuId, draft.source.lotId, draft.source.id, draft.locationId, draft.quantity, draft.policyId,
          draft.trigger, JSON.stringify(basis), ctx.now],
      );
      if (!row) throw new Error('Replenishment task insert returned no row.');
      await assertBackingWithinStock(ctx, draft.source.id);
      await ctx.audit({
        entityType: 'task',
        entityId: row.id,
        action: 'task.create',
        after: {
          type: 'REPLENISHMENT',
          trigger: draft.trigger,
          cause,
          automatic: cause !== 'MANAGER',
          policyId: draft.policyId,
          sourceBalanceId: draft.source.id,
          destinationLocationId: draft.locationId,
          quantity: draft.quantity,
          basis,
        },
      });
      return row.id;
    },
  );
}

/** A compact record of a plan for the audit trail (no repeated evidence). */
export function planAuditSummary(plan: ReplenishmentPlan) {
  return {
    pickingStrategy: plan.pickingStrategy,
    createdTaskIds: plan.createdTaskIds,
    policies: plan.policies.map((p) => ({
      policyId: p.policyId,
      sku: p.skuCode,
      location: p.locationCode,
      status: p.status,
      trigger: p.trigger,
      neededUnits: p.neededUnits,
      plannedUnits: p.plannedUnits,
      shortageUnits: p.shortageUnits,
    })),
    skus: plan.skus.filter((s) => s.shortfallUnits > 0 || s.exceedsPickFaceCapacity),
  };
}

/**
 * Event-triggered planning inside another command (an allocation held for pick-face stock, a pick
 * that lowered a pick face, a replenishment that arrived). Only in DEDICATED warehouses and only
 * for SKUs with an enabled policy; records one `replenishment.plan` audit event when it created
 * work or found a shortage, under the triggering operation and actor, marked automatic.
 */
export async function autoPlan(ctx: CommandContext, skuIds: string[], cause: PlanCause): Promise<ReplenishmentPlan | null> {
  if (skuIds.length === 0 || (await pickingStrategy(ctx.manager, ctx.warehouse.id)) !== 'DEDICATED') return null;
  const plan = await applyPlan(ctx, { skuIds: [...new Set(skuIds)].sort() }, cause);
  const noteworthy = plan.createdTaskIds.length > 0 || plan.policies.some((p) => p.shortageUnits > 0);
  if (noteworthy) {
    await ctx.audit({ entityType: 'warehouse', entityId: ctx.warehouse.id, action: 'replenishment.plan', after: { cause, automatic: true, ...planAuditSummary(plan) } });
  }
  return plan;
}
