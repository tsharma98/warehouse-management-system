import { randomUUID } from 'node:crypto';
import {
  commandResponseSchema,
  confirmTaskResultSchema,
  exceptionListSchema,
  exceptionSchema,
  inboundOrderDetailSchema,
  inboundOrderListSchema,
  inboundOrderSummarySchema,
  locationSchema,
  putawayDestinationListSchema,
  taskListSchema,
  taskSchema,
  type ConfirmTaskRequest,
  type CreateInboundOrderRequest,
  type ReportUnexpectedGoodsRequest,
} from '@wms/contracts';
import type { Express } from 'express';
import request, { type Response } from 'supertest';
import type { DataSource } from 'typeorm';
import { seedDemoData } from '../../src/db/seed.js';
import { CLAIMING_STATUSES_SQL, REMAINING_SQL } from '../../src/modules/inventory/stock-state.js';
import { createCommandRunner, type CommandRunner } from '../../src/modules/operations/run-command.js';
import { buildApp, cookieHeader, ORIGIN } from './app.js';
import { truncateAll } from './database.js';
import { PASSWORDS, seedFixtures, type Fixtures } from './fixtures.js';
import { catalogApi, FixedClock, signInActor, type Actor, type CatalogApi } from './inventory.js';
import type { InvariantCheck } from './inventory-oracle.js';

/**
 * INBOUND test helpers: the inbound and task HTTP API as one signed-in user, and the inbound
 * invariant checks appended to the INV-CORE oracle (`expectInventoryInvariants(db, INBOUND_INVARIANTS)`).
 * Inbound scenarios create all stock through the workflow (no `placeStock`), so the checks can
 * require every receipt to come from an expectation line or an unexpected-goods report.
 */
export function inboundApi(app: Express, warehouseId: string, token: string) {
  const base = `/api/v1/warehouses/${warehouseId}`;
  const post = (path: string, body: unknown, key: string = randomUUID()): request.Test =>
    request(app).post(`${base}${path}`).set('Origin', ORIGIN).set('Cookie', cookieHeader(token)).set('Idempotency-Key', key).send(body as object);
  const get = (path: string): request.Test => request(app).get(`${base}${path}`).set('Cookie', cookieHeader(token));
  /** The command result of a successful response, parsed with `schema`; throws with the error body otherwise. */
  const result = <T>(res: Response, schema: { parse(value: unknown): T }): T => {
    if (res.status >= 300) throw new Error(`${res.status} ${JSON.stringify(res.body)}`);
    return schema.parse(commandResponseSchema.parse(res.body).result);
  };
  const read = <T>(res: Response, schema: { parse(value: unknown): T }): T => {
    if (res.status !== 200) throw new Error(`${res.status} ${JSON.stringify(res.body)}`);
    return schema.parse(res.body);
  };

  return {
    post,
    get,
    result,

    // ---- raw command calls (assert status and error codes in the test)
    createOrder: (body: CreateInboundOrderRequest, key?: string) => post('/inbound-orders', body, key),
    closeOrder: (orderId: string, reason: string | null, key?: string) => post(`/inbound-orders/${orderId}/close`, { reason }, key),
    reportUnexpected: (orderId: string, body: ReportUnexpectedGoodsRequest, key?: string) =>
      post(`/inbound-orders/${orderId}/unexpected-goods`, body, key),
    createQcTask: (body: { sourceBalanceId: string; quantity: number; assigneeUserId: string | null }, key?: string) =>
      post('/inbound/qc-tasks', body, key),
    createPutawayTask: (
      body: { sourceBalanceId: string; quantity: number; destinationLocationId: string; assigneeUserId: string | null },
      key?: string,
    ) => post('/inbound/putaway-tasks', body, key),
    removeStock: (balanceId: string, quantity: number, reason: string, key?: string) =>
      post(`/inbound/balances/${balanceId}/remove`, { quantity, reason }, key),
    identify: (exceptionId: string, body: { skuId: string; batchCode: string | null; expiryDate: string | null; quantity: number }, key?: string) =>
      post(`/exceptions/${exceptionId}/identify`, body, key),
    removeUnidentified: (exceptionId: string, quantity: number, reason: string, key?: string) =>
      post(`/exceptions/${exceptionId}/remove-unidentified`, { quantity, reason }, key),
    resolve: (exceptionId: string, outcome: 'RESUME' | 'ACKNOWLEDGED', reason: string, key?: string) =>
      post(`/exceptions/${exceptionId}/resolve`, { outcome, reason }, key),
    assign: (taskId: string, assigneeUserId: string | null, key?: string) => post(`/tasks/${taskId}/assign`, { assigneeUserId }, key),
    start: (taskId: string, key?: string) => post(`/tasks/${taskId}/start`, {}, key),
    confirm: (taskId: string, body: ConfirmTaskRequest, key?: string) => post(`/tasks/${taskId}/confirm`, body, key),
    reportException: (taskId: string, note: string, observedQuantity: number | null = null, key?: string) =>
      post(`/tasks/${taskId}/report-exception`, { note, observedQuantity }, key),
    closeShort: (taskId: string, reason: string, key?: string) => post(`/tasks/${taskId}/close-short`, { reason }, key),
    cancel: (taskId: string, reason: string, key?: string) => post(`/tasks/${taskId}/cancel`, { reason }, key),

    // ---- parsed shortcuts for setup steps that must succeed
    async order(body: CreateInboundOrderRequest) {
      return result(await post('/inbound-orders', body), inboundOrderSummarySchema);
    },
    async startTask(taskId: string) {
      return result(await post(`/tasks/${taskId}/start`, {}), taskSchema);
    },
    async confirmTask(taskId: string, body: ConfirmTaskRequest) {
      return result(await post(`/tasks/${taskId}/confirm`, body), confirmTaskResultSchema);
    },
    async qcTask(sourceBalanceId: string, quantity: number, assigneeUserId: string | null) {
      return result(await post('/inbound/qc-tasks', { sourceBalanceId, quantity, assigneeUserId }), taskSchema);
    },
    async putawayTask(sourceBalanceId: string, quantity: number, destinationLocationId: string, assigneeUserId: string | null) {
      return result(await post('/inbound/putaway-tasks', { sourceBalanceId, quantity, destinationLocationId, assigneeUserId }), taskSchema);
    },
    async unexpected(orderId: string, body: ReportUnexpectedGoodsRequest) {
      return result(await post(`/inbound-orders/${orderId}/unexpected-goods`, body), exceptionSchema);
    },

    // ---- reads
    async detail(orderId: string) {
      return read(await get(`/inbound-orders/${orderId}`), inboundOrderDetailSchema);
    },
    async orders(query = '') {
      return read(await get(`/inbound-orders${query}`), inboundOrderListSchema);
    },
    async tasks(query = '') {
      return read(await get(`/tasks${query}`), taskListSchema);
    },
    async task(taskId: string) {
      return read(await get(`/tasks/${taskId}`), taskSchema);
    },
    async exceptions(query = '') {
      return read(await get(`/exceptions${query}`), exceptionListSchema);
    },
    async destinations(balanceId: string, quantity: number) {
      return read(await get(`/inbound/putaway-destinations?balanceId=${balanceId}&quantity=${quantity}`), putawayDestinationListSchema);
    },
  };
}
export type InboundApi = ReturnType<typeof inboundApi>;

const INBOUND_TASK_TYPES = `('RECEIPT', 'QC', 'PUTAWAY')`;

export const INBOUND_INVARIANTS: InvariantCheck[] = [
  {
    name: 'INB line received equals the RECEIPT movements into its layers',
    sql: `SELECT il.id, il.received, coalesce(r.n, 0) AS moved
            FROM wms.inbound_lines il
            LEFT JOIN (SELECT lt.inbound_line_id AS id, sum(m.quantity) AS n
                         FROM wms.inventory_movements m JOIN wms.lots lt ON lt.id = m.lot_id
                        WHERE m.type = 'RECEIPT' AND lt.inbound_line_id IS NOT NULL GROUP BY 1) r ON r.id = il.id
           WHERE il.received <> coalesce(r.n, 0)`,
  },
  {
    name: 'INB each line has one receipt task that mirrors it (planned, confirmed, closed short, SKU, dock)',
    sql: `SELECT il.id, t.id AS task_id, t.status
            FROM wms.inbound_lines il
            JOIN wms.inbound_orders io ON io.id = il.inbound_order_id
            LEFT JOIN wms.tasks t ON t.inbound_line_id = il.id AND t.type = 'RECEIPT'
           WHERE t.id IS NULL OR t.planned <> il.expected OR t.confirmed <> il.received OR t.sku_id <> il.sku_id
              OR t.destination_location_id <> io.receiving_location_id
              OR (t.status <> 'CANCELLED' AND t.closed_short <> il.closed_short)
              OR (t.status IN ('COMPLETED', 'CANCELLED') AND il.received + il.closed_short <> il.expected)
              OR (t.status NOT IN ('COMPLETED', 'CANCELLED') AND il.received + il.closed_short = il.expected)`,
  },
  {
    name: 'INB a closed expectation has nothing outstanding and no claiming receipt task',
    sql: `SELECT io.id, il.id AS line_id FROM wms.inbound_orders io
            JOIN wms.inbound_lines il ON il.inbound_order_id = io.id
            JOIN wms.tasks t ON t.inbound_line_id = il.id AND t.type = 'RECEIPT'
           WHERE io.closed_at IS NOT NULL AND (il.received + il.closed_short <> il.expected OR t.status IN ${CLAIMING_STATUSES_SQL})`,
  },
  {
    name: 'INB receipts: line layers carry the line SKU and enter PENDING_QC at the dock by their receipt task; other receipts are restricted unexpected goods',
    sql: `SELECT m.id FROM wms.inventory_movements m
            JOIN wms.lots lt ON lt.id = m.lot_id
            JOIN wms.inventory_balances d ON d.id = m.destination_balance_id
            LEFT JOIN wms.inbound_lines il ON il.id = lt.inbound_line_id
            LEFT JOIN wms.tasks t ON t.id = m.task_id
           WHERE m.type = 'RECEIPT' AND (
                   (il.id IS NOT NULL AND (lt.sku_id <> il.sku_id OR d.condition <> 'PENDING_QC'
                                           OR t.inbound_line_id IS DISTINCT FROM il.id OR d.location_id <> t.destination_location_id))
                OR (il.id IS NULL AND (d.condition <> 'RESTRICTED' OR m.task_id IS NOT NULL
                                       OR NOT EXISTS (SELECT FROM wms.exceptions e
                                                       WHERE e.balance_id = d.id AND e.type = 'UNEXPECTED_GOODS'))))`,
  },
  {
    name: 'INB QC and PUTAWAY movements follow their task (source, destination, conditions)',
    sql: `SELECT m.id, m.type FROM wms.inventory_movements m
            JOIN wms.inventory_balances s ON s.id = m.source_balance_id
            JOIN wms.inventory_balances d ON d.id = m.destination_balance_id
            LEFT JOIN wms.tasks t ON t.id = m.task_id
           WHERE (m.type = 'QC' AND (t.type IS DISTINCT FROM 'QC' OR m.source_balance_id <> t.source_balance_id
                                     OR d.location_id <> s.location_id OR s.condition NOT IN ('PENDING_QC', 'QC_HOLD')
                                     OR d.condition NOT IN ('ACCEPTED', 'QC_HOLD', 'REJECTED') OR d.condition = s.condition))
              OR (m.type = 'PUTAWAY' AND (t.type IS DISTINCT FROM 'PUTAWAY' OR m.source_balance_id <> t.source_balance_id
                                          OR d.location_id <> t.destination_location_id
                                          OR s.condition <> 'ACCEPTED' OR d.condition <> 'ACCEPTED'))`,
  },
  {
    name: 'INB task progress equals its movements (QC: at least, held units of a hold do not move)',
    sql: `SELECT t.id, t.type, t.confirmed, coalesce(m.n, 0) AS moved FROM wms.tasks t
            LEFT JOIN (SELECT task_id, sum(quantity) AS n FROM wms.inventory_movements WHERE task_id IS NOT NULL GROUP BY 1) m
                   ON m.task_id = t.id
           WHERE t.type IN ${INBOUND_TASK_TYPES}
             AND ((t.type IN ('RECEIPT', 'PUTAWAY') AND t.confirmed <> coalesce(m.n, 0))
                  OR (t.type = 'QC' AND t.confirmed < coalesce(m.n, 0)))`,
  },
  {
    name: 'INB QC and PUTAWAY tasks have a source, PUTAWAY a STORAGE destination',
    sql: `SELECT t.id FROM wms.tasks t LEFT JOIN wms.locations l ON l.id = t.destination_location_id
           WHERE (t.type = 'QC' AND t.source_balance_id IS NULL)
              OR (t.type = 'PUTAWAY' AND (t.source_balance_id IS NULL OR l.type IS DISTINCT FROM 'STORAGE'))`,
  },
  {
    name: 'INB a task is in EXCEPTION exactly while it has an open discrepancy',
    sql: `SELECT t.id, t.status FROM wms.tasks t
           WHERE t.type IN ${INBOUND_TASK_TYPES}
             AND (t.status = 'EXCEPTION') <> EXISTS (SELECT FROM wms.exceptions e
                                                    WHERE e.task_id = t.id AND e.type = 'TASK_DISCREPANCY' AND e.status = 'OPEN')`,
  },
  {
    name: 'INB unidentified removals equal their audited quantities',
    sql: `SELECT e.id, e.unidentified_removed, coalesce(a.n, 0) AS audited FROM wms.exceptions e
            LEFT JOIN (SELECT entity_id, sum((after ->> 'quantity')::int) AS n FROM wms.audit_events
                        WHERE action = 'exception.remove-unidentified' GROUP BY 1) a ON a.entity_id = e.id
           WHERE e.unidentified_removed <> coalesce(a.n, 0)`,
  },
  {
    // The core oracle exempts any location with an open exception; inbound refuses unidentified
    // intake beyond the unit limit, so the unit limit holds there too.
    name: 'INB unit capacity holds including unidentified custody and pending receipts',
    sql: `SELECT l.id, l.code, l.unit_capacity,
                 coalesce(b.n, 0) + coalesce(q.n, 0) + coalesce(u.n, 0) AS effective_units
            FROM wms.locations l
            LEFT JOIN (SELECT location_id, sum(quantity) AS n FROM wms.inventory_balances GROUP BY 1) b ON b.location_id = l.id
            LEFT JOIN (SELECT t.destination_location_id, sum(${REMAINING_SQL}) AS n FROM wms.tasks t
                        WHERE t.status IN ${CLAIMING_STATUSES_SQL} GROUP BY 1) q ON q.destination_location_id = l.id
            LEFT JOIN (SELECT location_id, sum(unidentified_remaining) AS n FROM wms.exceptions
                        WHERE unidentified_remaining > 0 GROUP BY 1) u ON u.location_id = l.id
           WHERE l.unit_capacity IS NOT NULL AND coalesce(b.n, 0) + coalesce(q.n, 0) + coalesce(u.n, 0) > l.unit_capacity`,
  },
];

// ---------------------------------------------------------------- shared world

/** 06:00 UTC = 11:30 in Asia/Kolkata: business date 2026-12-15 in DEMO. */
export const INBOUND_NOW = '2026-12-15T06:00:00.000Z';
const WORKER2_PASSWORD = 'worker-two-test-password';

/**
 * DEMO with a manager, two workers and master data for the inbound scenarios:
 * MILK (batch + expiry, CHILLED, 1 kg, barcode 8901234567890) and RICE (untracked, 1 kg);
 * RCV-1 (CHILLED dock), C-1/C-2 (CHILLED storage, 100 units), A-1 (ambient storage).
 */
export async function setupInboundWorld(runtime: DataSource, owner: DataSource) {
  await truncateAll(owner);
  const fixtures: Fixtures = await seedFixtures(runtime);
  const seeded = await seedDemoData(runtime, {
    warehouse: { code: 'DEMO', name: 'Demo Warehouse', timezone: 'Asia/Kolkata', currency: 'INR' },
    users: [{ username: 'worker2', displayName: 'Second Worker', password: WORKER2_PASSWORD, role: 'WORKER' }],
  });
  const worker2Id = seeded.users[0]!.userId;
  const clock = new FixedClock(new Date(INBOUND_NOW));
  const app = buildApp(runtime, {}, clock);
  const runner: CommandRunner = createCommandRunner({ dataSource: runtime, clock });
  const manager: Actor = await signInActor(app, runtime, 'manager', PASSWORDS.manager);
  const worker: Actor = await signInActor(app, runtime, 'worker', PASSWORDS.worker);
  const worker2: Actor = await signInActor(app, runtime, 'worker2', WORKER2_PASSWORD);
  const otherManager: Actor = await signInActor(app, runtime, 'other-manager', PASSWORDS.otherManager);
  const catalog: CatalogApi = catalogApi(app, fixtures.warehouseId, manager.token);
  const zone = await catalog.zone('Z');
  const milk = await catalog.sku('MILK', {
    batchTracked: true,
    expiryTracked: true,
    requiredCapabilities: ['CHILLED'],
    unitWeightG: 1_000,
    identifiers: ['8901234567890'],
  });
  const rice = await catalog.sku('RICE', { unitWeightG: 1_000 });
  const rcv = await catalog.location(zone.id, 'RCV-1', { type: 'RECEIVING', capabilities: ['CHILLED'] });
  const cold1 = await catalog.location(zone.id, 'C-1', { capabilities: ['CHILLED'], unitCapacity: 100 });
  const cold2 = await catalog.location(zone.id, 'C-2', { capabilities: ['CHILLED'], unitCapacity: 100 });
  const ambient = await catalog.location(zone.id, 'A-1');
  return {
    fixtures,
    worker2Id,
    clock,
    app,
    runner,
    manager,
    worker,
    worker2,
    otherManager,
    catalog,
    mgr: inboundApi(app, fixtures.warehouseId, manager.token),
    wrk: inboundApi(app, fixtures.warehouseId, worker.token),
    wrk2: inboundApi(app, fixtures.warehouseId, worker2.token),
    zone,
    milk,
    rice,
    rcv,
    cold1,
    cold2,
    ambient,
  };
}
export type InboundWorld = Awaited<ReturnType<typeof setupInboundWorld>>;

let orderSeq = 0;

export interface ReceivedStock {
  orderId: string;
  taskId: string;
  lotId: string;
  balanceId: string;
}

/** An expectation of one line assigned to the worker, started and received in full (one layer, PENDING_QC). */
export async function receiveInFull(
  world: InboundWorld,
  owner: DataSource,
  input: { skuId: string; skuScan: string; quantity: number; batchCode?: string | null; expiryDate?: string | null },
): Promise<ReceivedStock> {
  const order = await world.mgr.order({
    code: `IN-${String(++orderSeq).padStart(4, '0')}`,
    expectedDate: '2026-12-15',
    receivingLocationId: world.rcv.id,
    lines: [{ skuId: input.skuId, expectedQuantity: input.quantity }],
    receiptAssigneeUserId: world.fixtures.workerId,
  });
  const detail = await world.mgr.detail(order.id);
  const taskId = detail.lines[0]!.receiptTaskId;
  await world.wrk.startTask(taskId);
  const confirmed = await world.wrk.confirmTask(taskId, {
    type: 'RECEIPT',
    quantity: input.quantity,
    locationScan: world.rcv.code,
    skuScan: input.skuScan,
    batchCode: input.batchCode ?? null,
    expiryDate: input.expiryDate ?? null,
  });
  return { orderId: order.id, taskId, lotId: confirmed.lotId!, balanceId: await destinationOf(owner, confirmed.movementIds[0]!) };
}

/** QC of `quantity` units of a PENDING_QC balance, all accepted; resolves to the ACCEPTED balance. */
export async function acceptAll(world: InboundWorld, owner: DataSource, balanceId: string, quantity: number, skuScan: string, batchScan: string | null) {
  const task = await world.mgr.qcTask(balanceId, quantity, world.fixtures.workerId);
  await world.wrk.startTask(task.id);
  const confirmed = await world.wrk.confirmTask(task.id, {
    type: 'QC',
    locationScan: world.rcv.code,
    skuScan,
    batchScan,
    accepted: quantity,
    held: 0,
    rejected: 0,
  });
  return destinationOf(owner, confirmed.movementIds[0]!);
}

export async function destinationOf(db: DataSource, movementId: string): Promise<string> {
  const [row] = await db.query<{ id: string }[]>(`SELECT destination_balance_id AS id FROM wms.inventory_movements WHERE id = $1`, [movementId]);
  if (!row) throw new Error(`movement ${movementId} not found`);
  return row.id;
}

/** The current load (physical, pending incoming, unidentified, weight) of a location. */
export async function loadOf(world: InboundWorld, locationId: string) {
  return locationSchema.parse((await world.catalog.get(`/locations/${locationId}`)).body).load;
}

/** The parsed command result of a response (throws with the body when it is an error). */
export function resultOf<T>(res: Response, schema: { parse(value: unknown): T }): T {
  if (res.status >= 300) throw new Error(`${res.status} ${JSON.stringify(res.body)}`);
  return schema.parse(commandResponseSchema.parse(res.body).result);
}
