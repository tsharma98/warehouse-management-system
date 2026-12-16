import {
  balanceListSchema,
  confirmTaskResultSchema,
  inboundOrderDetailSchema,
  inboundOrderListSchema,
  inboundOrderSummarySchema,
  locationListSchema,
  locationSchema,
  orderListSchema,
  orderSchema,
  outboundDetailSchema,
  planningReportSchema,
  skuListSchema,
  skuSchema,
  taskSchema,
  zoneListSchema,
  zoneSchema,
  type Balance,
  type InboundOrderSummary,
  type Location,
  type Order,
  type Sku,
  type Task,
} from '@wms/contracts';
import type { z } from 'zod';
import { addDays } from '../../src/time.js';
import { seedDemoData } from '../../src/db/seed.js';
import { populationTarget, withPopulationDatabase } from './target.js';
import { FIXTURE, LOCATIONS, PEOPLE, SKUS, ZONES, skuByCode, splitAcrossHomes, w, type LocationDef } from './catalog.js';
import { ANY, Actor, ApiError, tally } from './client.js';
import { applyWorkforce } from './workforce.js';
import {
  BLOCKED, GAINS, INBOUND, LOSS, PROMOTIONS, demandHistory, outboundPlan, plannedStorageLoad, storageCapacity,
  type InboundPlan, type OutboundPlan,
} from './plan.js';

/**
 * `pnpm demo:populate` (DATA-01): adds the synthetic multi-category fulfilment centre FC01 to a
 * running LOCAL demo application, through the public API, as its own managers and workers.
 *
 * Non-destructive and repeatable:
 * - It never deletes, truncates or resets anything, and never touches another warehouse: FC01 has
 *   its own users, master data, stock, orders and synthetic history.
 * - Existing users keep their passwords (only missing ones are created); master data is matched by
 *   code and a conflicting definition stops the run.
 * - Every command has a deterministic Idempotency-Key, so a second run replays stored results
 *   instead of applying anything twice; finished deliveries and orders are skipped outright.
 * Default mode accepts only loopback and local *_demo targets. Explicit --existing-database mode
 * uses POPULATE_* target confirmation and the runtime role, without resetting or migrating.
 */

const env = process.env;
const NS = FIXTURE.version;
const existingDatabase = process.argv.includes('--existing-database');
const say = (text: string) => console.info(text);

// ------------------------------------------------------------------ report

type Outcome = 'created' | 'skipped' | 'failed';
const results: { section: string; item: string; outcome: Outcome; detail?: string }[] = [];

async function step(section: string, item: string, work: () => Promise<void | 'skip'>): Promise<void> {
  const before = tally.applied;
  try {
    const result = await work();
    results.push({ section, item, outcome: result !== 'skip' && tally.applied > before ? 'created' : 'skipped' });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    results.push({ section, item, outcome: 'failed', detail: message });
    console.error(`  FAILED ${section} ${item}: ${message}`);
  }
}

// ------------------------------------------------------------------ users (existing provisioning)

function password(role: 'MANAGER' | 'WORKER'): string {
  const name = role === 'MANAGER' ? 'POPULATE_MANAGER_PASSWORD' : 'POPULATE_WORKER_PASSWORD';
  const value = env[name]?.trim() || env[role === 'MANAGER' ? 'SEED_MANAGER_PASSWORD' : 'SEED_WORKER_PASSWORD']?.trim();
  if (!value || value.length < 12) throw new Error(`${name} (or the matching SEED_* password) of at least 12 characters is required.`);
  return value;
}

/** Creates only the missing FC01 users with the existing seed routine; existing users are verified, never changed. */
async function provisionUsers(): Promise<{ warehouseId: string | null; created: string[] }> {
  return withPopulationDatabase(env, existingDatabase, async (runtime) => {
    const usernames = PEOPLE.map((person) => person.username);
    const rows = await runtime.query<{ username: string; code: string | null; role: string | null }[]>(
      `SELECT u.username, w.code, m.role FROM wms.users u
         LEFT JOIN wms.warehouse_memberships m ON m.user_id = u.id AND m.active
         LEFT JOIN wms.warehouses w ON w.id = m.warehouse_id
        WHERE u.username = ANY($1)`,
      [usernames],
    );
    for (const person of PEOPLE) {
      const memberships = rows.filter((row) => row.username === person.username);
      if (memberships.length === 0) continue;
      const ok = memberships.length === 1 && memberships[0]!.code === FIXTURE.warehouse.code && memberships[0]!.role === person.role;
      if (!ok) throw new Error(`User ${person.username} already exists with a different warehouse membership or role. Nothing was changed.`);
    }
    const missing = PEOPLE.filter((person) => !rows.some((row) => row.username === person.username));
    const [existing] = await runtime.query<{ id: string; code: string; name: string; timezone: string; currency: string }[]>(
      'SELECT id, code, name, timezone, currency FROM wms.warehouses WHERE code = $1',
      [FIXTURE.warehouse.code],
    );
    if (missing.length === 0) return { warehouseId: existing?.id ?? null, created: [] };
    const warehouse = existing ? { code: existing.code, name: existing.name, timezone: existing.timezone, currency: existing.currency } : FIXTURE.warehouse;
    const seeded = await seedDemoData(runtime, {
      warehouse,
      users: missing.map((person) => ({ username: person.username, displayName: person.displayName, role: person.role, password: password(person.role) })),
    });
    return { warehouseId: seeded.warehouseId, created: missing.map((person) => person.username) };
  });
}

// ------------------------------------------------------------------ helpers

interface Ctx {
  manager: Actor;
  people: Map<string, Actor>;
  anchor: string;
  zone: Map<string, string>;
  location: Map<string, Location>;
  sku: Map<string, Sku>;
}

const actor = (ctx: Ctx, username: string): Actor => {
  const found = ctx.people.get(username);
  if (!found) throw new Error(`Actor ${username} is not signed in.`);
  return found;
};
const locId = (ctx: Ctx, code: string) => ctx.location.get(code)?.id ?? fail(`Location ${code} is missing.`);
const skuId = (ctx: Ctx, code: string) => ctx.sku.get(code)?.id ?? fail(`SKU ${code} is missing.`);
function fail(message: string): never {
  throw new Error(message);
}

async function listAll<T>(manager: Actor, path: string, schema: z.ZodType<{ items: T[]; page: { total: number } }>): Promise<T[]> {
  const items: T[] = [];
  for (let offset = 0; ; offset += 200) {
    const page = await manager.get(`${path}${path.includes('?') ? '&' : '?'}limit=200&offset=${offset}`, schema);
    items.push(...page.items);
    if (items.length >= page.page.total || page.items.length === 0) return items;
  }
}

const taskOf = (ctx: Ctx, id: string) => ctx.manager.get(`/tasks/${id}`, taskSchema);
const balancesOfLot = (ctx: Ctx, lotId: string) => ctx.manager.get(`/inventory/balances?lotId=${lotId}&includeEmpty=true&limit=200`, balanceListSchema);

async function start(who: Actor, step: string, taskId: string): Promise<void> {
  await who.run(step, `/tasks/${taskId}/start`, {}, taskSchema);
}

// ------------------------------------------------------------------ master data

function spatial(location: LocationDef) {
  return {
    x: String(location.x), y: String(location.y), z: String(location.z),
    width: '2', height: location.level === '0' ? '1' : '1.6', depth: '1.2',
    aisle: location.aisle, rack: location.rack, level: location.level,
  };
}

async function masterData(ctx: Ctx): Promise<void> {
  const zones = (await ctx.manager.get('/zones', zoneListSchema)).items;
  for (const zone of ZONES) {
    await step('zones', zone.code, async (): Promise<'skip' | void> => {
      const found = zones.find((candidate) => candidate.code === zone.code);
      if (found) {
        ctx.zone.set(zone.code, found.id);
        return 'skip';
      }
      ctx.zone.set(zone.code, (await ctx.manager.run(`zone:${zone.code}`, '/zones', zone, zoneSchema)).id);
    });
  }

  const load = plannedStorageLoad();
  const locations = await listAll(ctx.manager, '/locations', locationListSchema);
  for (const location of LOCATIONS) {
    await step('locations', location.code, async (): Promise<'skip' | void> => {
      const found = locations.find((candidate) => candidate.code === location.code);
      const capacity = location.type === 'STORAGE' ? storageCapacity(location.code, load) : { unitCapacity: location.unitCapacity, maxWeightG: location.maxWeightG };
      if (found) {
        const same = found.zoneCode === location.zone && found.type === location.type &&
          JSON.stringify([...found.capabilities].sort()) === JSON.stringify([...location.capabilities].sort());
        if (!same) throw new Error(`Location ${location.code} exists with a different zone, type or capabilities; it was left unchanged.`);
        ctx.location.set(location.code, found);
        return 'skip';
      }
      const zoneId = ctx.zone.get(location.zone) ?? fail(`Zone ${location.zone} is missing.`);
      const body = { zoneId, code: location.code, type: location.type, blocked: false, capabilities: location.capabilities, ...capacity, spatial: spatial(location) };
      ctx.location.set(location.code, await ctx.manager.run(`location:${location.code}`, '/locations', body, locationSchema));
    });
  }

  const skus = await listAll(ctx.manager, '/skus', skuListSchema);
  for (const sku of SKUS) {
    await step('skus', sku.code, async (): Promise<'skip' | void> => {
      const found = skus.find((candidate) => candidate.code === sku.code);
      if (found) {
        const same = found.batchTracked === sku.tracked && JSON.stringify(found.requiredCapabilities) === JSON.stringify(sku.requiredCapabilities);
        if (!same) throw new Error(`SKU ${sku.code} exists with different tracking or storage requirements; it was left unchanged.`);
        ctx.sku.set(sku.code, found);
        return 'skip';
      }
      const body = {
        code: sku.code, name: sku.name, batchTracked: sku.tracked, expiryTracked: sku.tracked, requiredCapabilities: sku.requiredCapabilities,
        unitWeightG: sku.unitWeightG, unitCost: sku.unitCost, identifiers: [sku.barcode],
      };
      ctx.sku.set(sku.code, await ctx.manager.run(`sku:${sku.code}`, '/skus', body, skuSchema));
    });
  }
}

// ------------------------------------------------------------------ inbound

const PUTAWAY_WORKERS = [w(8), w(9), w(10)];

async function inbound(ctx: Ctx, plan: InboundPlan, existing: InboundOrderSummary | undefined, index: number): Promise<void | 'skip'> {
  if (existing?.status === 'CLOSED') return 'skip';
  const k = `inbound:${plan.code}`;
  const { manager } = ctx;
  const receiver = plan.receiver ? actor(ctx, plan.receiver) : null;
  const order = await manager.run(`${k}:create`, '/inbound-orders', {
    code: plan.code, expectedDate: addDays(ctx.anchor, plan.expectedIn), receivingLocationId: locId(ctx, plan.dock),
    receiptAssigneeUserId: receiver?.userId ?? null,
    lines: plan.lines.map((line) => ({ skuId: skuId(ctx, line.sku), expectedQuantity: line.expected })),
  }, inboundOrderSummarySchema);
  const detail = await manager.get(`/inbound-orders/${order.id}`, inboundOrderDetailSchema);

  for (const [lineIndex, line] of plan.lines.entries()) {
    const sku = skuByCode(line.sku);
    const receiptTaskId = detail.lines.find((candidate) => candidate.sku.code === line.sku)?.receiptTaskId ?? fail(`No receipt task for ${line.sku}.`);
    const lk = `${k}:${line.sku}`;
    if (line.receiptStage === 'STARTED' || line.receive.length > 0) {
      if (!receiver) throw new Error(`${plan.code} needs a receiver.`);
      await start(receiver, `${lk}:receipt:start`, receiptTaskId);
    }
    for (const [layerIndex, layer] of line.receive.entries()) {
      const received = await receiver!.run(`${lk}:receive:${layerIndex}`, `/tasks/${receiptTaskId}/confirm`, {
        type: 'RECEIPT', quantity: layer.quantity, locationScan: plan.dock, skuScan: (layerIndex + lineIndex) % 2 === 0 ? sku.barcode : sku.code,
        batchCode: layer.batch, expiryDate: layer.expiresIn === null ? null : addDays(ctx.anchor, layer.expiresIn),
      }, confirmTaskResultSchema);
      const lotId = received.lotId ?? fail(`Receipt of ${line.sku} returned no lot.`);
      const qc = line.qc?.[layerIndex];
      if (!qc) continue;
      const atDock = (await balancesOfLot(ctx, lotId)).items.filter((balance) => balance.locationCode === plan.dock);
      const pending = atDock.find((balance) => balance.condition === 'PENDING_QC') ?? fail(`No PENDING_QC stock of ${line.sku} at ${plan.dock}.`);
      const inspector = actor(ctx, qc.by);
      const qcTask = await manager.run(`${lk}:qc:${layerIndex}:create`, '/inbound/qc-tasks', { sourceBalanceId: pending.id, quantity: layer.quantity, assigneeUserId: inspector.userId }, taskSchema);
      if (qc.stage === 'OPEN') continue;
      await start(inspector, `${lk}:qc:${layerIndex}:start`, qcTask.id);
      if (qc.stage === 'STARTED') continue;
      await inspector.run(`${lk}:qc:${layerIndex}:confirm`, `/tasks/${qcTask.id}/confirm`, {
        type: 'QC', accepted: qc.accepted, held: qc.held, rejected: qc.rejected, locationScan: plan.dock, skuScan: sku.code, batchScan: layer.batch,
      }, ANY);
      if (!line.putaway || qc.accepted === 0) continue;
      const accepted = (await balancesOfLot(ctx, lotId)).items.find((balance) => balance.locationCode === plan.dock && balance.condition === 'ACCEPTED')
        ?? fail(`No ACCEPTED stock of ${line.sku} at ${plan.dock}.`);
      const moves = line.putaway === 'HOME'
        ? splitAcrossHomes(sku, qc.accepted).map((part) => ({ ...part, stage: 'DONE' as const, by: PUTAWAY_WORKERS[(index + lineIndex) % 3]! }))
        : line.putaway.map((item) => ({ location: sku.homes.at(-1)!, quantity: qc.accepted, stage: item.stage, by: item.by }));
      for (const [moveIndex, move] of moves.entries()) {
        const mk = `${lk}:putaway:${layerIndex}:${moveIndex}`;
        const mover = move.by ? actor(ctx, move.by) : null;
        const task = await manager.run(`${mk}:create`, '/inbound/putaway-tasks', {
          sourceBalanceId: accepted.id, quantity: move.quantity, destinationLocationId: locId(ctx, move.location), assigneeUserId: mover?.userId ?? null,
        }, taskSchema);
        if (!mover || move.stage === 'OPEN' || move.stage === 'UNASSIGNED') continue;
        await start(mover, `${mk}:start`, task.id);
        if (move.stage === 'STARTED') continue;
        if (move.stage === 'EXCEPTION') {
          await mover.run(`${mk}:exception`, `/tasks/${task.id}/report-exception`, { note: `Shelf label at ${move.location} is unreadable; waiting for a replacement label`, observedQuantity: null }, ANY);
          continue;
        }
        await mover.run(`${mk}:confirm`, `/tasks/${task.id}/confirm`, {
          type: 'PUTAWAY', quantity: move.quantity, sourceLocationScan: plan.dock, destinationLocationScan: move.location, skuScan: sku.code, batchScan: layer.batch,
        }, ANY);
      }
    }
    if (line.short) {
      await receiver!.run(`${lk}:short:report`, `/tasks/${receiptTaskId}/report-exception`, { note: line.short, observedQuantity: null }, ANY);
      await manager.run(`${lk}:short:close`, `/tasks/${receiptTaskId}/close-short`, { reason: line.short }, ANY);
    }
  }

  for (const [unexpectedIndex, item] of (plan.unexpected ?? []).entries()) {
    const body = item.disposition === 'UNIDENTIFIED'
      ? item
      : item.disposition === 'ACCEPTED'
        ? { disposition: 'ACCEPTED', quantity: item.quantity, skuScan: item.sku, batchCode: null, expiryDate: null, note: item.note }
        : { disposition: 'NOT_ACCEPTED', quantity: item.quantity, skuScan: item.sku, description: item.description };
    await manager.run(`${k}:unexpected:${unexpectedIndex}`, `/inbound-orders/${order.id}/unexpected-goods`, body, ANY);
  }
  if (plan.close !== undefined) await manager.run(`${k}:close`, `/inbound-orders/${order.id}/close`, { reason: plan.close }, ANY);
}

// ------------------------------------------------------------------ outbound

async function completeMove(who: Actor, step: string, task: Task, quantity: number, extra: object = {}): Promise<void> {
  await start(who, `${step}:start`, task.id);
  await who.run(`${step}:confirm`, `/tasks/${task.id}/confirm`, {
    type: task.type, quantity, sourceLocationScan: task.source!.locationCode, destinationLocationScan: task.destination!.locationCode,
    skuScan: task.sku!.code, batchScan: task.lot!.batchCode, ...extra,
  }, ANY);
}

/** PACK or DISPATCH of the order's whole custody; skipped when already confirmed (custody has moved on). */
async function packageStep(ctx: Ctx, order: Order, k: string, type: 'PACK' | 'DISPATCH', who: Actor, confirm: boolean): Promise<void> {
  const created = (await ctx.manager.run(`${k}:${type}:create`, `/orders/${order.id}/outbound-tasks`, { type, destinationLocationId: null, assigneeUserId: who.userId }, ANY)) as { taskIds: string[] };
  const taskId = created.taskIds[0] ?? fail(`No ${type} task was created for ${order.code}.`);
  // An unconfirmed DISPATCH stays OPEN (immediately executable); an unconfirmed PACK is shown in progress.
  if (!confirm && type === 'DISPATCH') return;
  await start(who, `${k}:${type}:start`, taskId);
  if (!confirm || (await taskOf(ctx, taskId)).status === 'COMPLETED') return;
  const detail = await ctx.manager.get(`/orders/${order.id}/outbound`, outboundDetailSchema);
  await who.run(`${k}:${type}:confirm`, `/tasks/${taskId}/confirm`, {
    type, packageScan: detail.package!.code, locationScan: detail.custody[0]!.locationCode, destinationLocationScan: null,
    contents: detail.custody.map((row) => ({ balanceId: row.balanceId, quantity: row.quantity, skuScan: row.skuCode, batchScan: row.batchCode })),
  }, ANY);
}

async function outbound(ctx: Ctx, plan: OutboundPlan, existing: Order | undefined): Promise<void | 'skip'> {
  const { manager } = ctx;
  if (existing?.lifecycle === 'DISPATCHED' || existing?.lifecycle === 'CANCELLED') return 'skip';
  const k = `order:${plan.code}`;
  const created = await manager.run(`${k}:create`, '/orders', { code: plan.code, lines: plan.lines.map((line) => ({ skuId: skuId(ctx, line.sku), quantity: line.quantity })) }, orderSchema);
  if (plan.target === 'OPEN') return;
  const reserved = await manager.run(`${k}:reserve`, `/orders/${created.id}/reserve`, { expectedVersion: created.version }, orderSchema);
  if (plan.target === 'HELD') {
    if (reserved.lifecycle !== 'OPEN') throw new Error(`${plan.code} was expected to be held for shortage but is ${reserved.lifecycle}.`);
    return;
  }
  if (reserved.lifecycle !== 'RESERVED') throw new Error(`${plan.code} could not be reserved (${reserved.holdReason ?? reserved.lifecycle}).`);
  if (plan.target === 'RESERVED') return;
  if (plan.target === 'CANCELLED') {
    await manager.run(`${k}:cancel`, `/orders/${created.id}/cancel`, { expectedVersion: reserved.version, reason: 'SYNTHETIC DEMO: customer cancelled before picking' }, ANY);
    return;
  }
  const picker = plan.picker ? actor(ctx, plan.picker) : null;
  await manager.run(`${k}:release`, `/orders/${created.id}/release`, { expectedVersion: reserved.version, packingLocationId: locId(ctx, plan.packing), assigneeUserId: picker?.userId ?? null }, orderSchema);
  if (!picker) return;
  const picks = (await manager.get(`/orders/${created.id}/outbound`, outboundDetailSchema)).tasks.filter((task) => task.type === 'PICK');
  for (const [index, summary] of picks.entries()) {
    const task = await taskOf(ctx, summary.id);
    const pk = `${k}:pick:${index}`;
    const last = index === picks.length - 1;
    if (plan.target === 'PICKING' && last) {
      if (picks.length === 1) await start(picker, `${pk}:start`, task.id);
      continue;
    }
    // Reporting a pick exception holds the order's other picks, so the short pick is the last one.
    if (plan.target === 'SHORT_PICK' && last) {
      if (task.status !== 'OPEN' && task.status !== 'IN_PROGRESS') continue;
      await start(picker, `${pk}:start`, task.id);
      if (task.planned > 1) await picker.run(`${pk}:confirm`, `/tasks/${task.id}/confirm`, {
        type: 'PICK', quantity: task.planned - 1, sourceLocationScan: task.source!.locationCode, destinationLocationScan: task.destination!.locationCode, skuScan: task.sku!.code, batchScan: task.lot!.batchCode,
      }, ANY);
      await picker.run(`${pk}:exception`, `/tasks/${task.id}/report-exception`, { note: 'SYNTHETIC DEMO: shelf had one unit fewer than expected', observedQuantity: null }, ANY);
      continue;
    }
    if (task.status === 'COMPLETED') continue;
    await completeMove(picker, pk, task, task.planned);
  }
  if (['PICKING', 'SHORT_PICK'].includes(plan.target)) return;

  if (['CANCELLED_RETURNED', 'CANCELLED_DAMAGED', 'CANCELLING'].includes(plan.target)) {
    const current = await manager.get(`/orders/${created.id}`, orderSchema);
    if (current.lifecycle !== 'CANCELLING') {
      await manager.run(`${k}:cancel`, `/orders/${created.id}/cancel`, { expectedVersion: current.version, reason: 'SYNTHETIC DEMO: customer cancelled after picking' }, ANY);
    }
    const detail = await manager.get(`/orders/${created.id}/outbound`, outboundDetailSchema);
    const custody = detail.custody[0] ?? fail(`${plan.code} has no picked custody to recover.`);
    const pick = await taskOf(ctx, picks[0]!.id);
    const damaged = plan.target === 'CANCELLED_DAMAGED';
    const destination = damaged ? 'QRN-01' : pick.source!.locationCode;
    const recovery = (await manager.run(`${k}:recovery:create`, `/orders/${created.id}/recovery-tasks`, {
      balanceId: custody.balanceId, quantity: custody.quantity, destinationLocationId: locId(ctx, destination), condition: damaged ? 'DAMAGED' : 'ACCEPTED',
      purpose: 'CANCEL', assigneeUserId: picker.userId, reason: damaged ? 'SYNTHETIC DEMO: package crushed; goods to quarantine' : 'SYNTHETIC DEMO: return the goods to their shelf',
    }, ANY)) as { taskId: string };
    if (plan.target === 'CANCELLING') return;
    await start(picker, `${k}:recovery:start`, recovery.taskId);
    await picker.run(`${k}:recovery:confirm`, `/tasks/${recovery.taskId}/confirm`, {
      type: 'RECOVERY', quantity: custody.quantity, sourceLocationScan: custody.locationCode, destinationLocationScan: destination,
      skuScan: custody.skuCode, batchScan: custody.batchCode, condition: damaged ? 'DAMAGED' : 'ACCEPTED', expiryDate: custody.expiryDate,
    }, ANY);
    return;
  }

  const packer = actor(ctx, plan.packer);
  await packageStep(ctx, created, k, 'PACK', packer, plan.target !== 'PACKING');
  if (['PACKING', 'PACKED'].includes(plan.target)) return;

  const dispatcher = actor(ctx, plan.dispatcher);
  const stage = (await manager.run(`${k}:STAGE:create`, `/orders/${created.id}/outbound-tasks`, { type: 'STAGE', destinationLocationId: locId(ctx, plan.staging), assigneeUserId: dispatcher.userId }, ANY)) as { taskIds: string[] };
  const packageCode = (await manager.get(`/orders/${created.id}/outbound`, outboundDetailSchema)).package!.code;
  for (const [index, id] of stage.taskIds.entries()) {
    const task = await taskOf(ctx, id);
    if (task.status === 'COMPLETED') continue;
    await completeMove(dispatcher, `${k}:stage:${index}`, task, task.planned, { packageScan: packageCode });
  }
  if (plan.target === 'STAGED') return;
  await packageStep(ctx, created, k, 'DISPATCH', dispatcher, plan.target === 'DISPATCHED');
}

// ------------------------------------------------------------------ exceptions, configuration, planning

async function adjustments(ctx: Ctx): Promise<void> {
  const history = (await ctx.manager.get('/inventory/adjustments', ANY)) as { items: { reason: string | null }[] };
  const done = new Set(history.items.map((item) => item.reason));
  await step('exceptions', 'loss: leaking bleach', async (): Promise<'skip' | void> => {
    if (done.has(LOSS.reason)) return 'skip';
    const balances = (await ctx.manager.get(`/inventory/balances?skuId=${skuId(ctx, LOSS.sku)}&locationId=${locId(ctx, LOSS.location)}&limit=200`, balanceListSchema)).items;
    const balance: Balance = balances.find((item) => item.condition === 'ACCEPTED' && item.available >= LOSS.quantity) ?? fail('No bleach balance can absorb the loss.');
    await ctx.manager.run(`loss:${balance.id}:v${balance.version}`, '/inventory/adjustments/loss', { balanceId: balance.id, expectedVersion: balance.version, quantity: LOSS.quantity, reason: LOSS.reason }, ANY);
  });
  for (const gain of GAINS) {
    await step('exceptions', `gain: ${gain.sku}`, async (): Promise<'skip' | void> => {
      if (done.has(gain.reason)) return 'skip';
      await ctx.manager.run(`gain:${gain.sku}`, '/inventory/adjustments/gain', {
        skuId: skuId(ctx, gain.sku), locationId: locId(ctx, gain.location), quantity: gain.quantity, batchCode: gain.batch,
        expiryDate: gain.expiresIn === null ? null : addDays(ctx.anchor, gain.expiresIn), receivedAt: null, discoveredAt: `${addDays(ctx.anchor, -1)}T10:00:00.000Z`, reason: gain.reason,
      }, ANY);
    });
  }
  for (const code of BLOCKED) {
    await step('blocks', code, async (): Promise<'skip' | void> => {
      const location = await ctx.manager.get(`/locations/${locId(ctx, code)}`, locationSchema);
      if (location.blocked) return 'skip';
      if (location.load.effectiveUnits > 0) throw new Error(`${code} is not empty; it was not blocked.`);
      const { type, capabilities, unitCapacity, maxWeightG, spatial: place, active, version } = location;
      await ctx.manager.run(`block:${code}:v${version}`, `/locations/${location.id}`, { type, blocked: true, capabilities, unitCapacity, maxWeightG, spatial: place, active, expectedVersion: version }, ANY, 'PUT');
    });
  }
}

async function planning(ctx: Ctx): Promise<void> {
  const report = await ctx.manager.get('/planning/report?historySource=SYNTHETIC', planningReportSchema);
  await step('planning', 'settings', async (): Promise<'skip' | void> => {
    const { version, ...current } = report.settings;
    if (version !== 1) return 'skip'; // already configured (by a previous run or a person): never overwritten
    await ctx.manager.run(`settings:v${version}`, '/planning/settings', {
      ...current, expectedVersion: version, lookbackDays: 28, horizonDays: 14, upliftPct: '0', nearExpiryDays: 14, productiveHoursPerDay: '7.5',
      availableWorkers: 20, receivingRate: '120', putawayRate: '60', pickingRate: '45', packingRate: '18', hourlyLabourCost: '260',
    }, ANY);
  });
  await step('planning', '90-day synthetic demand history', async (): Promise<'skip' | void> => {
    if (report.history.coverageEndDate !== null) return 'skip'; // an active synthetic dataset is never replaced
    const history = demandHistory(ctx.anchor);
    await ctx.manager.run(`history:${ctx.anchor}`, '/planning/synthetic-history', {
      coverageStart: history.coverageStart, coverageEnd: history.coverageEnd,
      rows: history.rows.map((row) => ({ date: row.date, skuId: skuId(ctx, row.sku), orderKey: row.orderKey, units: row.units })),
    }, ANY);
  });
}

async function promotions(ctx: Ctx): Promise<void> {
  say('\nPromotional forecast examples (read-only report runs on the SYNTHETIC history):');
  for (const promo of PROMOTIONS) {
    const report = await ctx.manager.get(`/planning/report?historySource=SYNTHETIC&${promo.query}`, planningReportSchema);
    const rows = report.forecast.filter((row) => row.skuCode.startsWith(`${promo.focus}-`));
    const history = rows.reduce((sum, row) => sum + Number(row.historicalUnits), 0);
    const forecast = rows.reduce((sum, row) => sum + Number(row.forecastUnits ?? 0), 0);
    const short = rows.filter((row) => Number(row.shortage ?? 0) > 0).length;
    say(`  ${promo.name} [${promo.query}]: ${promo.focus} history ${history} units -> forecast ${forecast} units over ${report.settings.horizonDays} days; ${short} SKUs short. ${promo.note}`);
  }
}

// ------------------------------------------------------------------ main

async function main(): Promise<void> {
  const db = populationTarget(env, existingDatabase);
  const base = db.base;
  say('Rich demo population (DATA-01): SYNTHETIC multi-category fulfilment centre');
  say(`  application  ${base}`);
  say(`  database     ${db.host}:${db.port}/${db.database} (${existingDatabase ? 'explicit existing-database mode; no reset' : 'local *_demo only'})`);
  say(`  warehouse    ${FIXTURE.warehouse.code} "${FIXTURE.warehouse.name}"; other warehouses are not touched`);

  const provisioned = await provisionUsers();
  say(`  users        ${provisioned.created.length} created, ${PEOPLE.length - provisioned.created.length} already present (passwords unchanged)`);

  const people = new Map<string, Actor>();
  for (const person of PEOPLE) people.set(person.username, await Actor.signIn(base, person.username, password(person.role), NS));
  const manager = people.get(PEOPLE[0]!.username)!;
  if ([...people.values()].some((item) => item.warehouseId !== manager.warehouseId)) throw new Error('The populate users belong to different warehouses.');
  if (provisioned.warehouseId && provisioned.warehouseId !== manager.warehouseId) {
    throw new Error('The application at DEMO_URL does not use the demo database that was checked. Nothing else was changed.');
  }

  const businessDate = (await manager.get('/planning/report', planningReportSchema)).businessDate;
  const inboundOrders = await listAll(manager, '/inbound-orders', inboundOrderListSchema);
  const first = inboundOrders.find((order) => order.code === INBOUND[0]!.code);
  const anchor = first ? addDays(first.expectedDate, -INBOUND[0]!.expectedIn) : env.DEMO_POPULATE_DATE?.trim() || businessDate;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(anchor) || anchor > businessDate) throw new Error(`The fixture date ${anchor} must be a date no later than the business date ${businessDate}.`);
  say(`  dates        fixture anchor ${anchor}${first ? ' (recovered from the first run)' : ''}, business date ${businessDate}\n`);

  const ctx: Ctx = { manager, people, anchor, zone: new Map(), location: new Map(), sku: new Map() };
  say('Master data: zones, locations and SKUs');
  await masterData(ctx);
  if (results.some((result) => result.outcome === 'failed')) throw new Error('Master data conflicts: stopping before any stock is moved.');

  say('Inbound deliveries');
  for (const [index, plan] of INBOUND.entries()) {
    await step('inbound', plan.code, () => inbound(ctx, plan, inboundOrders.find((order) => order.code === plan.code), index));
  }

  say('Outbound orders');
  const orders = await listAll(manager, '/orders?q=SO-', orderListSchema);
  for (const plan of outboundPlan()) {
    await step('outbound', plan.code, () => outbound(ctx, plan, orders.find((order) => order.code === plan.code)));
    if (Number(plan.code.slice(3)) % 40 === 0) say(`  ... ${plan.code}`);
  }

  say('Exceptions and configuration');
  await adjustments(ctx);
  say('Planning');
  await planning(ctx);
  await promotions(ctx);
  say('Workforce profiles (WF-03)');
  await step('workforce', 'profiles', async () => {
    const report = await applyWorkforce(manager, say);
    if (report.unqualifiedAssignedTaskIds.length) throw new Error('Assigned tasks would lose a qualified assignee.');
  });

  say('\nSummary (created / skipped / failed):');
  const sections = [...new Set(results.map((result) => result.section))];
  for (const section of sections) {
    const of = (outcome: Outcome) => results.filter((result) => result.section === section && result.outcome === outcome).length;
    say(`  ${section.padEnd(12)} ${of('created')} / ${of('skipped')} / ${of('failed')}`);
  }
  say(`  commands     ${tally.applied} applied, ${tally.replayed} replayed (not applied again), ${tally.reads} reads`);
  say(`  held         ${tally.held.length} commands answered HELD (expected only for the shortage orders): ${tally.held.join(', ')}`);
  const failed = results.filter((result) => result.outcome === 'failed');
  if (failed.length > 0) {
    for (const item of failed) console.error(`  failed: ${item.section} ${item.item}: ${item.detail}`);
    process.exitCode = 1;
  } else {
    say(`\nOpen ${base} and sign in as fc.manager1 (or any fc.workerNN) with the POPULATE_* / SEED_* passwords from .env.`);
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof ApiError || error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
