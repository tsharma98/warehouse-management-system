import { randomUUID } from 'node:crypto';
import {
  commandResponseSchema,
  orderSchema,
  replenishmentOverviewSchema,
  replenishmentPlanSchema,
  replenishmentPolicySchema,
  replenishmentSettingsSchema,
  storageLocationSchema,
  type CreateReplenishmentPolicy,
  type Location,
} from '@wms/contracts';
import type { Response } from 'supertest';
import type { DataSource } from 'typeorm';
import { z } from 'zod';
import { setupInboundWorld, type InboundWorld } from './inbound.js';
import { placeStock, type PlacedStock } from './inventory.js';
import type { InvariantCheck } from './inventory-oracle.js';

/**
 * Replenishment test world (experimental, D-050–D-054), on top of the inbound world:
 * RICE (ambient, 1 kg) and MILK (CHILLED, batch + expiry) from the inbound world, plus
 * R-1 and R-2 (ambient reserve storage, 500 units), P-1 (ambient pick face candidate, 60 units),
 * PC-1 (chilled pick face candidate, 60 units), and PACK (packing, 500 units).
 * Reserve and pick-face stock is placed with the TEST-ONLY `placeStock` fixture, so scenarios run
 * the core and order invariants plus REPLENISHMENT_INVARIANTS, not the inbound receipt checks.
 */
export async function setupReplenishmentWorld(runtime: DataSource, owner: DataSource) {
  const world = await setupInboundWorld(runtime, owner);
  const { catalog, zone } = world;
  const reserve1 = await catalog.location(zone.id, 'R-1', { unitCapacity: 500 });
  const reserve2 = await catalog.location(zone.id, 'R-2', { unitCapacity: 500 });
  const pick = await catalog.location(zone.id, 'P-1', { unitCapacity: 60 });
  const coldPick = await catalog.location(zone.id, 'PC-1', { capabilities: ['CHILLED'], unitCapacity: 60 });
  const packing = await catalog.location(zone.id, 'PACK', { type: 'PACKING', capabilities: ['CHILLED'], unitCapacity: 500 });
  const place = (location: Location, skuId: string, quantity: number, extra: { batchCode?: string; expiryDate?: string; receivedAt?: Date; condition?: 'ACCEPTED' | 'QC_HOLD' | 'DAMAGED' } = {}): Promise<PlacedStock> =>
    placeStock(world.runner, world.fixtures.warehouseId, world.manager, { skuId, locationId: location.id, quantity, ...extra });
  return { ...world, reserve1, reserve2, pick, coldPick, packing, place, rep: replenishmentApi(world.mgr), wrep: replenishmentApi(world.wrk) };
}
export type ReplenishmentWorld = Awaited<ReturnType<typeof setupReplenishmentWorld>>;

type Api = InboundWorld['mgr'];

export function replenishmentApi(api: Api) {
  const command = (res: Response) => commandResponseSchema.parse(res.body);
  return {
    settings: async () => replenishmentSettingsSchema.parse((await api.get('/replenishment/settings')).body),
    locations: async () => z.object({ items: z.array(storageLocationSchema) }).parse((await api.get('/replenishment/locations')).body).items,
    policies: async () => z.object({ items: z.array(replenishmentPolicySchema) }).parse((await api.get('/replenishment/policies')).body).items,
    configure: (pickingStrategy: 'DIRECT' | 'DEDICATED', expectedVersion: number, key?: string) =>
      api.post('/replenishment/settings', { pickingStrategy, expectedVersion }, key),
    setRole: (locationId: string, forwardPick: boolean, expectedVersion: number, key?: string) =>
      api.post(`/replenishment/locations/${locationId}/role`, { forwardPick, expectedVersion }, key),
    createPolicy: (body: CreateReplenishmentPolicy, key?: string) => api.post('/replenishment/policies', body, key),
    updatePolicy: (policyId: string, body: Record<string, unknown>, key?: string) => api.post(`/replenishment/policies/${policyId}`, body, key),
    command,
    plan: (skuId: string | null = null, key?: string) => api.post('/replenishment/plan', { skuId }, key),
    async planned(skuId: string | null = null) {
      return replenishmentPlanSchema.parse(commandResponseSchema.parse(expect200(await api.post('/replenishment/plan', { skuId })).body).result);
    },
    preview: async () => replenishmentPlanSchema.parse(expect200(await api.get('/replenishment/plan')).body),
    overview: async () => replenishmentOverviewSchema.parse(expect200(await api.get('/replenishment')).body),
    async order(lines: { skuId: string; quantity: number }[], code = `O-${randomUUID().slice(0, 8)}`) {
      return orderSchema.parse(commandResponseSchema.parse(expect200(await api.post('/orders', { code, lines })).body).result);
    },
  };
}

/** Enables dedicated picking, marks `location` as a pick face and creates an enabled policy for `skuId`. */
export async function dedicate(world: ReplenishmentWorld, location: Location, skuId: string, limits: { min: number; max: number }, switches: { thresholdEnabled?: boolean; demandEnabled?: boolean } = {}) {
  const settings = await world.rep.settings();
  if (settings.pickingStrategy !== 'DEDICATED') expect200(await world.rep.configure('DEDICATED', settings.version));
  const role = (await world.rep.locations()).find((l) => l.id === location.id)!;
  if (!role.forwardPick) expect200(await world.rep.setRole(location.id, true, role.version));
  const created = await world.rep.createPolicy({
    skuId,
    locationId: location.id,
    minQuantity: limits.min,
    maxQuantity: limits.max,
    enabled: true,
    thresholdEnabled: switches.thresholdEnabled ?? true,
    demandEnabled: switches.demandEnabled ?? true,
  });
  if (created.status !== 201) throw new Error(`${created.status} ${JSON.stringify(created.body)}`);
  return replenishmentPolicySchema.parse(commandResponseSchema.parse(created.body).result);
}

export function expect200(res: Response): Response {
  if (res.status >= 300) throw new Error(`${res.status} ${JSON.stringify(res.body)}`);
  return res;
}

export const newKey = () => randomUUID();

/** Physical units of the warehouse (all balances). Internal moves never change it (INV-02, INV-09). */
export async function totalPhysical(owner: DataSource): Promise<number> {
  const [row] = await owner.query<{ n: number }[]>(`SELECT coalesce(sum(quantity), 0)::int AS n FROM wms.inventory_balances`);
  return row?.n ?? 0;
}

export const REPLENISHMENT_INVARIANTS: InvariantCheck[] = [
  {
    name: 'REP replenishment movements follow their task: same source and lot, destination at the task destination, ACCEPTED and uncommitted on both ends',
    sql: `SELECT m.id FROM wms.inventory_movements m
            JOIN wms.inventory_balances s ON s.id = m.source_balance_id
            JOIN wms.inventory_balances d ON d.id = m.destination_balance_id
            LEFT JOIN wms.tasks t ON t.id = m.task_id
           WHERE m.type = 'REPLENISHMENT' AND (t.type IS DISTINCT FROM 'REPLENISHMENT' OR m.source_balance_id <> t.source_balance_id
                 OR m.lot_id <> t.lot_id OR d.location_id <> t.destination_location_id
                 OR s.condition <> 'ACCEPTED' OR d.condition <> 'ACCEPTED' OR s.commitment_id IS NOT NULL OR d.commitment_id IS NOT NULL)`,
  },
  {
    name: 'REP replenishment task progress equals its movements; only REPLENISHMENT movements carry a replenishment task',
    sql: `SELECT t.id FROM wms.tasks t
            LEFT JOIN (SELECT task_id, sum(quantity) AS n, bool_and(type = 'REPLENISHMENT') AS typed FROM wms.inventory_movements
                        WHERE task_id IS NOT NULL GROUP BY 1) m ON m.task_id = t.id
           WHERE t.type = 'REPLENISHMENT' AND (t.confirmed <> coalesce(m.n, 0) OR m.typed IS FALSE)`,
  },
  {
    name: 'REP active replenishment work targets a STORAGE pick face from a different reserve STORAGE location',
    sql: `SELECT t.id FROM wms.tasks t
            JOIN wms.locations d ON d.id = t.destination_location_id
            JOIN wms.inventory_balances b ON b.id = t.source_balance_id
            JOIN wms.locations s ON s.id = b.location_id
           WHERE t.type = 'REPLENISHMENT' AND t.status IN ('OPEN', 'IN_PROGRESS', 'EXCEPTION')
             AND (d.type <> 'STORAGE' OR NOT d.forward_pick OR s.type <> 'STORAGE' OR s.forward_pick OR s.id = d.id)`,
  },
  {
    // A later capacity edit may lower the capacity below a policy maximum; planning then bounds
    // every need by the capacity as well, so the maximum is not part of this invariant.
    name: 'REP an enabled policy is one SKU on one forward-pick STORAGE location, 0 <= min < max',
    sql: `SELECT p.id FROM wms.replenishment_policies p JOIN wms.locations l ON l.id = p.location_id
           WHERE p.enabled AND (l.type <> 'STORAGE' OR NOT l.forward_pick OR p.min_quantity < 0 OR p.min_quantity >= p.max_quantity)`,
  },
];

/** REPLENISHMENT tasks of the warehouse, oldest first. */
export async function replenishmentTasks(owner: DataSource) {
  return owner.query<{ id: string; status: string; planned: number; confirmed: number; closed_short: number; source_balance_id: string; destination_location_id: string; replenishment_trigger: string; replenishment_basis: Record<string, unknown>; assignee_user_id: string | null }[]>(
    `SELECT id, status, planned, confirmed, closed_short, source_balance_id, destination_location_id, replenishment_trigger, replenishment_basis, assignee_user_id
       FROM wms.tasks WHERE type = 'REPLENISHMENT' ORDER BY created_at, id`);
}
