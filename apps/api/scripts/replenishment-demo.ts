import {
  assignmentOverviewSchema,
  assignmentSettingsSchema,
  autoAvailabilityResultSchema,
  balanceListSchema,
  commandResponseSchema,
  confirmTaskResultSchema,
  inboundOrderDetailSchema,
  inboundOrderSummarySchema,
  locationSchema,
  meResponseSchema,
  orderSchema,
  planningReportSchema,
  replenishmentOverviewSchema,
  replenishmentPolicySchema,
  replenishmentSettingsSchema,
  skuListSchema,
  skuSchema,
  storageLocationSchema,
  taskSchema,
  zoneSchema,
  type CreateLocationRequest,
} from '@wms/contracts';
import { randomUUID } from 'node:crypto';
import { seedInputFromEnv } from '../src/db/seed-input.js';
import { seedDemoData, seedInputSchema } from '../src/db/seed.js';
import { withDemoDatabases } from './demo-database.js';

/**
 * `pnpm demo:replenishment` — the experimental replenishment fixture (REP-01–REP-05), added NEXT TO
 * the assessment demo of `pnpm demo`, never instead of it. Run it after `pnpm demo` has started.
 *
 * - Adds a second worker to the disposable `*_demo` database only (validated like `pnpm demo`).
 * - Everything else goes through the public API as the seeded manager and workers: its own zone,
 *   locations and SKUs (all prefixed RPL), stock received, inspected and put away by scanning.
 * - The assessment demo's SKUs, stock and orders are not touched. The warehouse switches to
 *   dedicated picking, which only affects SKUs with an enabled policy (the RPL SKUs); every other
 *   SKU keeps direct picking.
 * - Refuses to run twice (the RPL SKUs already exist). Deletes nothing.
 *
 * `pnpm demo:automation` (this script with `--automatic`, INT-01) builds the same zone, stock and
 * pick faces, then turns on automatic assignment (D-048) with both workers available and creates
 * two separate scenarios: a low-stock threshold refill of RPL-RICE planned by the manager, and an
 * RPL-OIL order that waits for a demand-triggered refill. Both refills are assigned automatically.
 * RPL-OIL's policy is demand-only here, so its refill is the demand scenario alone.
 */

const BASE = (process.env.DEMO_URL ?? `http://localhost:${process.env.DEMO_PORT ?? '3200'}`).replace(/\/$/, '');
const SECOND_WORKER = 'worker-2';
const AUTOMATIC = process.argv.includes('--automatic');

interface Parser<T> {
  parse(value: unknown): T;
}

class Actor {
  private constructor(private readonly cookie: string, readonly userId: string, readonly warehouseId: string) {}

  static async signIn(username: string, password: string): Promise<Actor> {
    const response = await fetch(`${BASE}/api/v1/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: new URL(BASE).origin },
      body: JSON.stringify({ username, password }),
    });
    if (!response.ok) throw new Error(`Sign-in of ${username} failed with HTTP ${response.status}.`);
    const cookie = response.headers.getSetCookie().map((value) => value.split(';')[0]).join('; ');
    const me = meResponseSchema.parse(await (await fetch(`${BASE}/api/v1/auth/me`, { headers: { Cookie: cookie } })).json());
    const membership = me.memberships[0];
    if (!membership) throw new Error(`${username} has no warehouse membership.`);
    return new Actor(cookie, me.user.id, membership.warehouseId);
  }

  async get<T>(path: string, schema: Parser<T>): Promise<T> {
    const response = await fetch(`${BASE}/api/v1/warehouses/${this.warehouseId}${path}`, { headers: { Cookie: this.cookie } });
    if (!response.ok) throw new Error(`GET ${path} failed with HTTP ${response.status}: ${await response.text()}`);
    return schema.parse(await response.json());
  }

  /** A command that must be applied or held; returns its outcome and parsed result. */
  async run<T>(path: string, body: unknown, schema: Parser<T>): Promise<{ outcome: string; result: T }> {
    const response = await fetch(`${BASE}/api/v1/warehouses/${this.warehouseId}${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: new URL(BASE).origin, 'Idempotency-Key': randomUUID(), Cookie: this.cookie },
      body: JSON.stringify(body),
    });
    const json: unknown = await response.json();
    if (response.status >= 400) throw new Error(`POST ${path} failed with HTTP ${response.status}: ${JSON.stringify(json)}`);
    const parsed = commandResponseSchema.parse(json);
    return { outcome: parsed.outcome, result: schema.parse(parsed.result) };
  }
}

const ANY: Parser<unknown> = { parse: (value) => value };
const step = (text: string) => console.info(`  ${text}`);
const required = (name: string) => {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`${name} is required.`);
  return value;
};

/** The second worker exists only in the validated disposable demo database. */
async function ensureSecondWorker(): Promise<void> {
  const input = seedInputSchema.parse(seedInputFromEnv(process.env));
  await withDemoDatabases(process.env, (runtime) =>
    seedDemoData(runtime, { warehouse: input.warehouse, users: [{ username: SECOND_WORKER, displayName: 'Second Worker', password: required('SEED_WORKER_PASSWORD'), role: 'WORKER' }] }));
}

const spatial = (x: number, level: string): CreateLocationRequest['spatial'] => ({
  x: String(x), y: '0', z: '6', width: '2', height: '1.5', depth: '1', aisle: 'R', rack: '1', level,
});

async function main(): Promise<void> {
  await ensureSecondWorker();
  const manager = await Actor.signIn(process.env.SEED_MANAGER_USERNAME?.trim() || 'manager', required('SEED_MANAGER_PASSWORD'));
  const worker = await Actor.signIn(process.env.SEED_WORKER_USERNAME?.trim() || 'worker', required('SEED_WORKER_PASSWORD'));
  const secondWorker = await Actor.signIn(SECOND_WORKER, required('SEED_WORKER_PASSWORD')); // the second worker can sign in
  const existing = await manager.get('/skus?limit=200', skuListSchema);
  if (existing.items.some((sku) => sku.code.startsWith('RPL-'))) throw new Error('The replenishment fixture already exists in this warehouse. Run `pnpm demo` again for a fresh one.');

  console.info(AUTOMATIC ? 'Operational automation demo fixture: replenishment with automatic assignment (INT-01)' : 'Replenishment demo fixture (experimental extension)');
  const businessDate = (await manager.get('/planning/report', planningReportSchema)).businessDate;
  const zone = (await manager.run('/zones', { code: 'RPL', name: 'Replenishment demo' }, zoneSchema)).result;
  const location = async (code: string, type: CreateLocationRequest['type'], unitCapacity: number, x: number, level: string) =>
    (await manager.run('/locations', { zoneId: zone.id, code, type, blocked: false, capabilities: [], unitCapacity, maxWeightG: null, spatial: spatial(x, level) }, locationSchema)).result;
  const dock = await location('RPL-RCV', 'RECEIVING', 400, 30, '0');
  const reserveRice = await location('RPL-RES-1', 'STORAGE', 300, 32, '2');
  const reserveOil = await location('RPL-RES-2', 'STORAGE', 300, 34, '2');
  const faceRice = await location('RPL-PF-1', 'STORAGE', 80, 32, '1');
  const faceOil = await location('RPL-PF-2', 'STORAGE', 60, 34, '1');
  await location('RPL-PACK', 'PACKING', 200, 36, '0');
  await location('RPL-STAGE', 'STAGING', 200, 38, '0');
  step('zone RPL: dock RPL-RCV, reserve RPL-RES-1/2, pick faces RPL-PF-1/2, packing RPL-PACK, staging RPL-STAGE');

  const sku = async (code: string, name: string) =>
    (await manager.run('/skus', { code, name, batchTracked: false, expiryTracked: false, requiredCapabilities: [], unitWeightG: 1_000, unitCost: '90', identifiers: [] }, skuSchema)).result;
  const rice = await sku('RPL-RICE', 'Rice 1 kg (replenishment demo)');
  const oil = await sku('RPL-OIL', 'Sunflower oil 1 l (replenishment demo)');

  /** Receive and inspect `quantity`, then put each part away (or leave an open putaway for the worker). */
  async function stock(code: string, skuId: string, skuCode: string, quantity: number, parts: { to: string; toCode: string; quantity: number; leaveOpen?: boolean }[]) {
    const inbound = (await manager.run('/inbound-orders', { code, expectedDate: businessDate, receivingLocationId: dock.id, receiptAssigneeUserId: worker.userId, lines: [{ skuId, expectedQuantity: quantity }] }, inboundOrderSummarySchema)).result;
    const receipt = (await manager.get(`/inbound-orders/${inbound.id}`, inboundOrderDetailSchema)).lines[0]!.receiptTaskId;
    await worker.run(`/tasks/${receipt}/start`, {}, taskSchema);
    const received = (await worker.run(`/tasks/${receipt}/confirm`, { type: 'RECEIPT', quantity, locationScan: dock.code, skuScan: skuCode, batchCode: null, expiryDate: null }, confirmTaskResultSchema)).result;
    const pending = (await manager.get(`/inventory/balances?lotId=${received.lotId}`, balanceListSchema)).items.find((b) => b.condition === 'PENDING_QC')!;
    const qc = (await manager.run('/inbound/qc-tasks', { sourceBalanceId: pending.id, quantity, assigneeUserId: worker.userId }, taskSchema)).result;
    await worker.run(`/tasks/${qc.id}/start`, {}, taskSchema);
    await worker.run(`/tasks/${qc.id}/confirm`, { type: 'QC', accepted: quantity, held: 0, rejected: 0, locationScan: dock.code, skuScan: skuCode, batchScan: null }, ANY);
    for (const part of parts) {
      const accepted = (await manager.get(`/inventory/balances?lotId=${received.lotId}`, balanceListSchema)).items.find((b) => b.condition === 'ACCEPTED' && b.locationId === dock.id)!;
      const put = (await manager.run('/inbound/putaway-tasks', { sourceBalanceId: accepted.id, quantity: part.quantity, destinationLocationId: part.to, assigneeUserId: worker.userId }, taskSchema)).result;
      if (part.leaveOpen) continue;
      await worker.run(`/tasks/${put.id}/start`, {}, taskSchema);
      await worker.run(`/tasks/${put.id}/confirm`, { type: 'PUTAWAY', quantity: part.quantity, sourceLocationScan: dock.code, destinationLocationScan: part.toCode, skuScan: skuCode, batchScan: null }, ANY);
    }
  }
  await stock('RPL-IN-1', rice.id, rice.code, 225, [
    { to: reserveRice.id, toCode: reserveRice.code, quantity: 200 },
    { to: faceRice.id, toCode: faceRice.code, quantity: 15 },
    { to: reserveRice.id, toCode: reserveRice.code, quantity: 10, leaveOpen: true },
  ]);
  await stock('RPL-IN-2', oil.id, oil.code, 120, [{ to: reserveOil.id, toCode: reserveOil.code, quantity: 120 }]);
  step('stock: RPL-RICE 200 in RPL-RES-1 and 15 on pick face RPL-PF-1 (low); RPL-OIL 120 in RPL-RES-2, none on RPL-PF-2');
  step(`workloads: ${process.env.SEED_WORKER_USERNAME?.trim() || 'worker'} has an open putaway of 10 RPL-RICE; ${SECOND_WORKER} has no work`);

  // Dedicated picking for the RPL SKUs: pick faces and policies.
  const settings = await manager.get('/replenishment/settings', replenishmentSettingsSchema);
  if (settings.pickingStrategy !== 'DEDICATED') await manager.run('/replenishment/settings', { pickingStrategy: 'DEDICATED', expectedVersion: settings.version }, replenishmentSettingsSchema);
  for (const face of [faceRice, faceOil]) {
    const current = await manager.get(`/locations/${face.id}`, locationSchema);
    await manager.run(`/replenishment/locations/${face.id}/role`, { forwardPick: true, expectedVersion: current.version }, storageLocationSchema);
  }
  await manager.run('/replenishment/policies', { skuId: rice.id, locationId: faceRice.id, minQuantity: 20, maxQuantity: 60, enabled: true, thresholdEnabled: true, demandEnabled: true }, replenishmentPolicySchema);
  await manager.run('/replenishment/policies', { skuId: oil.id, locationId: faceOil.id, minQuantity: 10, maxQuantity: 40, enabled: true, thresholdEnabled: !AUTOMATIC, demandEnabled: true }, replenishmentPolicySchema);
  step(`dedicated picking: RPL-PF-1 holds RPL-RICE (min 20, max 60), RPL-PF-2 holds RPL-OIL (min 10, max 40${AUTOMATIC ? ', demand only' : ''})`);

  if (AUTOMATIC) {
    await automaticScenarios(manager, [worker, secondWorker], rice.id, oil.id);
    return;
  }

  // A small order fits the pick face; a larger one waits for replenishment, planned at once.
  const order = async (code: string, quantity: number) => {
    const created = (await manager.run('/orders', { code, lines: [{ skuId: rice.id, quantity }] }, orderSchema)).result;
    return manager.run(`/orders/${created.id}/reserve`, { expectedVersion: created.version }, orderSchema);
  };
  const small = await order('RPL-O-1', 10);
  const large = await order('RPL-O-2', 40);
  step(`order RPL-O-1 (10 RPL-RICE): ${small.outcome}, from the pick face`);
  step(`order RPL-O-2 (40 RPL-RICE): ${large.outcome} — ${large.result.holdReason ?? ''}`);

  const overview = await manager.get('/replenishment', replenishmentOverviewSchema);
  for (const task of overview.tasks) step(`replenishment task: ${task.planned} ${task.sku?.code ?? ''} ${task.source?.locationCode ?? ''} → ${task.destination?.locationCode ?? ''}, ${task.replenishment?.trigger ?? ''}, unassigned`);
  for (const policy of overview.plan.policies) step(`live plan ${policy.locationCode}: ${policy.status} — ${policy.explanation}`);
  console.info(`\nOpen ${BASE}/manager/replenishment as the manager. Workers: ${process.env.SEED_WORKER_USERNAME?.trim() || 'worker'} and ${SECOND_WORKER} (password SEED_WORKER_PASSWORD). Walkthrough: docs/REPLENISHMENT_HANDOFF.md §4.`);
}

/**
 * INT-01: automatic assignment with two available workers, then the threshold and the demand
 * scenario. Every step is a public manager command with a reason; nothing is assigned by hand.
 */
async function automaticScenarios(manager: Actor, workers: Actor[], riceId: string, oilId: string): Promise<void> {
  const before = await manager.get('/assignment', assignmentOverviewSchema);
  for (const member of before.members.filter((m) => workers.some((w) => w.userId === m.userId))) {
    await manager.run(`/assignment/members/${member.userId}/availability`, { available: true, expectedVersion: member.version, reason: 'Demo: worker on shift' }, autoAvailabilityResultSchema);
  }
  const { settings } = await manager.get('/assignment', assignmentOverviewSchema);
  await manager.run('/assignment/settings', { mode: 'AUTOMATIC', expectedVersion: settings.version, reason: 'Demo: automatic assignment of executable work' }, assignmentSettingsSchema);
  step(`automatic assignment on; available: ${process.env.SEED_WORKER_USERNAME?.trim() || 'worker'} and ${SECOND_WORKER}`);

  // Threshold: 15 on RPL-PF-1 is below its minimum of 20; the manager plans a refill to 60.
  await manager.run('/replenishment/plan', { skuId: riceId }, ANY);
  // Demand: RPL-OIL has nothing on its pick face, so this order waits for replenishment.
  const created = (await manager.run('/orders', { code: 'RPL-O-3', lines: [{ skuId: oilId, quantity: 25 }] }, orderSchema)).result;
  const waiting = await manager.run(`/orders/${created.id}/reserve`, { expectedVersion: created.version }, orderSchema);
  step(`order RPL-O-3 (25 RPL-OIL): ${waiting.outcome} — ${waiting.result.holdReason ?? ''}`);

  const overview = await manager.get('/replenishment', replenishmentOverviewSchema);
  for (const task of overview.tasks) {
    step(`replenishment task: ${task.planned} ${task.sku?.code ?? ''} ${task.source?.locationCode ?? ''} → ${task.destination?.locationCode ?? ''}, ${task.replenishment?.trigger ?? ''}, assigned to ${task.assignee?.displayName ?? 'nobody'}`);
  }
  console.info(`\nOpen ${BASE}/manager/tasks and ${BASE}/manager/replenishment as the manager. Workers: ${process.env.SEED_WORKER_USERNAME?.trim() || 'worker'} and ${SECOND_WORKER} (password SEED_WORKER_PASSWORD). Walkthrough: docs/OPERATIONAL_AUTOMATION_HANDOFF.md.`);
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
