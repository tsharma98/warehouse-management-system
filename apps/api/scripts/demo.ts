import {
  assigneeListSchema,
  balanceListSchema,
  commandResponseSchema,
  confirmTaskResultSchema,
  inboundOrderDetailSchema,
  inboundOrderListSchema,
  inboundOrderSummarySchema,
  inventorySummarySchema,
  locationListSchema,
  locationSchema,
  meResponseSchema,
  orderListSchema,
  orderSchema,
  outboundDetailSchema,
  planningReportSchema,
  skuListSchema,
  skuSchema,
  taskSchema,
  zoneSchema,
  type CreateLocationRequest,
  type CreateSkuRequest,
  type Order,
  type Task,
} from '@wms/contracts';
import { randomUUID } from 'node:crypto';
import { addDays } from '../src/time.js';

/**
 * Synthetic demo driven only through the public API, as the seeded manager and worker:
 *
 *   setup        fills an EMPTY warehouse (no SKUs) with configuration, stock and open work
 *   walkthrough  runs the approved demonstration scenario (REQUIREMENTS §5) and checks every figure
 *
 * Nothing is deleted or written directly to the database, so both are safe against any
 * environment: `setup` refuses a warehouse that already has SKUs and `walkthrough` refuses one
 * whose demo delivery has already been received.
 */

const BASE = (process.env.DEMO_URL ?? `http://localhost:${process.env.DEMO_PORT ?? '3200'}`).replace(/\/$/, '');

interface Parser<T> {
  parse(value: unknown): T;
}
interface Reply {
  status: number;
  body: unknown;
}

function env(name: string, fallback?: string): string {
  const value = process.env[name]?.trim() || fallback;
  if (!value) throw new Error(`${name} is required.`);
  return value;
}

class Actor {
  private constructor(
    private readonly cookie: string,
    readonly userId: string,
    readonly warehouseId: string,
  ) {}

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

  async send(path: string, body: unknown, key: string = randomUUID()): Promise<Reply> {
    const response = await fetch(`${BASE}/api/v1/warehouses/${this.warehouseId}${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: new URL(BASE).origin, 'Idempotency-Key': key, Cookie: this.cookie },
      body: JSON.stringify(body),
    });
    return { status: response.status, body: await response.json() };
  }

  /** A command that must be applied. */
  async run<T>(path: string, body: unknown, schema: Parser<T>): Promise<T> {
    const reply = await this.send(path, body);
    if (reply.status >= 400) throw new Error(`POST ${path} failed with HTTP ${reply.status}: ${JSON.stringify(reply.body)}`);
    return schema.parse(commandResponseSchema.parse(reply.body).result);
  }
}

const ANY: Parser<unknown> = { parse: (value) => value };
const step = (text: string) => console.info(`  ${text}`);

function check(label: string, actual: unknown, expected: unknown): void {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(`${label}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
  }
  console.info(`  ok  ${label}: ${JSON.stringify(actual)}`);
}

async function signIn(): Promise<{ manager: Actor; worker: Actor }> {
  const manager = await Actor.signIn(env('SEED_MANAGER_USERNAME', 'manager'), env('SEED_MANAGER_PASSWORD'));
  const worker = await Actor.signIn(env('SEED_WORKER_USERNAME', 'worker'), env('SEED_WORKER_PASSWORD'));
  if (manager.warehouseId !== worker.warehouseId) throw new Error('The seeded users belong to different warehouses.');
  return { manager, worker };
}

const businessDate = async (manager: Actor) => (await manager.get('/planning/report', planningReportSchema)).businessDate;

// ---------------------------------------------------------------- setup

const ZONES = [
  ['IN', 'Receiving'],
  ['COLD', 'Chilled storage'],
  ['DRY', 'Ambient storage'],
  ['CHEM', 'Chemical storage'],
  ['OUT', 'Packing and dispatch'],
] as const;

const place = (aisle: string, rack: string, level: string, x: number, y: number, z: number): CreateLocationRequest['spatial'] => ({
  x: String(x), y: String(y), z: String(z), width: '2', height: '1.5', depth: '1', aisle, rack, level,
});

const LOCATIONS: (Omit<CreateLocationRequest, 'zoneId' | 'blocked'> & { zone: string })[] = [
  { zone: 'IN', code: 'RCV-01', type: 'RECEIVING', capabilities: ['CHILLED', 'CHEMICAL'], unitCapacity: 300, maxWeightG: null, spatial: place('IN', '1', '0', 0, 0, 0) },
  { zone: 'COLD', code: 'COLD-A1', type: 'STORAGE', capabilities: ['CHILLED'], unitCapacity: 60, maxWeightG: 100_000, spatial: place('A', '1', '1', 10, 0, 0) },
  { zone: 'COLD', code: 'COLD-A2', type: 'STORAGE', capabilities: ['CHILLED'], unitCapacity: 60, maxWeightG: 100_000, spatial: place('A', '1', '2', 10, 0, 2) },
  { zone: 'DRY', code: 'DRY-B1', type: 'STORAGE', capabilities: [], unitCapacity: 50, maxWeightG: null, spatial: place('B', '1', '1', 14, 0, 0) },
  { zone: 'DRY', code: 'DRY-B2', type: 'STORAGE', capabilities: [], unitCapacity: 100, maxWeightG: 100_000, spatial: place('B', '1', '2', 14, 0, 2) },
  { zone: 'CHEM', code: 'CHEM-C1', type: 'STORAGE', capabilities: ['CHEMICAL'], unitCapacity: 80, maxWeightG: null, spatial: place('C', '1', '1', 18, 0, 0) },
  { zone: 'OUT', code: 'PACK-01', type: 'PACKING', capabilities: ['CHILLED', 'CHEMICAL'], unitCapacity: 100, maxWeightG: null, spatial: place('OUT', '1', '0', 24, 0, 0) },
  { zone: 'OUT', code: 'STAGE-01', type: 'STAGING', capabilities: ['CHILLED', 'CHEMICAL'], unitCapacity: 100, maxWeightG: null, spatial: place('OUT', '2', '0', 28, 0, 0) },
  { zone: 'IN', code: 'QUAR-01', type: 'QUARANTINE', capabilities: ['CHILLED', 'CHEMICAL'], unitCapacity: 100, maxWeightG: null, spatial: place('IN', '2', '0', 4, 0, 0) },
];

const SKUS: CreateSkuRequest[] = [
  { code: 'MILK-1L', name: 'Milk 1 litre', batchTracked: true, expiryTracked: true, requiredCapabilities: ['CHILLED'], unitWeightG: 1_000, unitCost: '52.50', identifiers: ['8900000000011'] },
  { code: 'RICE-5KG', name: 'Rice 5 kg bag', batchTracked: true, expiryTracked: true, requiredCapabilities: [], unitWeightG: 5_000, unitCost: '310', identifiers: ['8900000000028'] },
  { code: 'DETERGENT', name: 'Detergent 1 kg', batchTracked: false, expiryTracked: false, requiredCapabilities: ['CHEMICAL'], unitWeightG: 1_000, unitCost: '145.75', identifiers: ['8900000000035'] },
];

interface Ids {
  sku: Record<string, string>;
  location: Record<string, string>;
}

async function loadIds(manager: Actor): Promise<Ids> {
  const skus = await manager.get('/skus?limit=200', skuListSchema);
  const locations = await manager.get('/locations?limit=200', locationListSchema);
  return {
    sku: Object.fromEntries(skus.items.map((item) => [item.code, item.id])),
    location: Object.fromEntries(locations.items.map((item) => [item.code, item.id])),
  };
}

interface Layer {
  quantity: number;
  batch: string | null;
  expiry: string | null;
  to: string;
}

async function startTask(actor: Actor, id: string): Promise<void> {
  await actor.run(`/tasks/${id}/start`, {}, taskSchema);
}

/** Receives, inspects and stores layers of one SKU with the worker's own scans. */
async function stock(manager: Actor, worker: Actor, ids: Ids, code: string, sku: string, date: string, layers: Layer[]): Promise<void> {
  const expectedQuantity = layers.reduce((sum, layer) => sum + layer.quantity, 0);
  const order = await manager.run('/inbound-orders', { code, expectedDate: date, receivingLocationId: ids.location['RCV-01'], receiptAssigneeUserId: worker.userId, lines: [{ skuId: ids.sku[sku], expectedQuantity }] }, inboundOrderSummarySchema);
  const receipt = (await manager.get(`/inbound-orders/${order.id}`, inboundOrderDetailSchema)).lines[0]!.receiptTaskId;
  await startTask(worker, receipt);
  for (const layer of layers) {
    const received = await worker.run(`/tasks/${receipt}/confirm`, { type: 'RECEIPT', quantity: layer.quantity, locationScan: 'RCV-01', skuScan: sku, batchCode: layer.batch, expiryDate: layer.expiry }, confirmTaskResultSchema);
    const accepted = await inspect(manager, worker, received.lotId!, sku, layer.batch, layer.quantity, 0, 0);
    await putAway(manager, worker, ids, accepted, sku, layer.batch, layer.quantity, layer.to);
  }
}

const balancesOf = (manager: Actor, lotId: string) => manager.get(`/inventory/balances?lotId=${lotId}&limit=200`, balanceListSchema);

/** QC of everything received in a lot; returns the accepted balance at receiving. */
async function inspect(manager: Actor, worker: Actor, lotId: string, sku: string, batch: string | null, accepted: number, held: number, rejected: number): Promise<string> {
  const pending = (await balancesOf(manager, lotId)).items.find((balance) => balance.condition === 'PENDING_QC')!;
  const qc = await manager.run('/inbound/qc-tasks', { sourceBalanceId: pending.id, quantity: pending.quantity, assigneeUserId: worker.userId }, taskSchema);
  await startTask(worker, qc.id);
  await worker.run(`/tasks/${qc.id}/confirm`, { type: 'QC', accepted, held, rejected, locationScan: 'RCV-01', skuScan: sku, batchScan: batch }, ANY);
  return (await balancesOf(manager, lotId)).items.find((balance) => balance.condition === 'ACCEPTED')!.id;
}

async function putAway(manager: Actor, worker: Actor, ids: Ids, balanceId: string, sku: string, batch: string | null, quantity: number, to: string): Promise<void> {
  const task = await manager.run('/inbound/putaway-tasks', { sourceBalanceId: balanceId, quantity, destinationLocationId: ids.location[to], assigneeUserId: worker.userId }, taskSchema);
  await startTask(worker, task.id);
  await worker.run(`/tasks/${task.id}/confirm`, { type: 'PUTAWAY', quantity, sourceLocationScan: 'RCV-01', destinationLocationScan: to, skuScan: sku, batchScan: batch }, ANY);
}

async function createOrder(manager: Actor, ids: Ids, code: string, sku: string, quantity: number): Promise<Order> {
  const order = await manager.run('/orders', { code, lines: [{ skuId: ids.sku[sku], quantity }] }, orderSchema);
  return manager.run(`/orders/${order.id}/reserve`, { expectedVersion: order.version }, orderSchema);
}

async function setup(): Promise<void> {
  const { manager, worker } = await signIn();
  const existing = await manager.get('/skus?limit=1', skuListSchema);
  if (existing.page.total > 0) {
    throw new Error('This warehouse already has SKUs. Demo setup only fills an empty warehouse and never changes existing data.');
  }
  const today = await businessDate(manager);
  console.info(`Setting up the synthetic demo at ${BASE} (business date ${today})`);

  step('zones, locations, storage rules and SKUs');
  const zones = new Map<string, string>();
  for (const [code, name] of ZONES) zones.set(code, (await manager.run('/zones', { code, name }, zoneSchema)).id);
  for (const { zone, ...location } of LOCATIONS) await manager.run('/locations', { ...location, zoneId: zones.get(zone), blocked: false }, locationSchema);
  for (const sku of SKUS) await manager.run('/skus', sku, skuSchema);
  const ids = await loadIds(manager);

  step('opening stock through receipt, inspection and putaway');
  await stock(manager, worker, ids, 'PO-RICE-01', 'RICE-5KG', today, [
    { quantity: 12, batch: 'R-OLD', expiry: addDays(today, 5), to: 'DRY-B1' },
    { quantity: 32, batch: 'R-NEW', expiry: addDays(today, 180), to: 'DRY-B1' },
  ]);
  await stock(manager, worker, ids, 'PO-DET-01', 'DETERGENT', today, [{ quantity: 30, batch: null, expiry: null, to: 'CHEM-C1' }]);

  step('a verified loss, a reserved order, an order held for shortage and an unidentified carton');
  const detergent = (await manager.get(`/inventory/balances?skuId=${ids.sku.DETERGENT}`, balanceListSchema)).items.find((balance) => balance.locationCode === 'CHEM-C1')!;
  await manager.run('/inventory/adjustments/loss', { balanceId: detergent.id, expectedVersion: detergent.version, quantity: 2, reason: 'Two cartons leaked and were discarded' }, ANY);
  await createOrder(manager, ids, 'SO-RICE-01', 'RICE-5KG', 10);
  await createOrder(manager, ids, 'SO-DET-01', 'DETERGENT', 50);

  const milk = await manager.run('/inbound-orders', { code: 'PO-MILK-01', expectedDate: today, receivingLocationId: ids.location['RCV-01'], receiptAssigneeUserId: worker.userId, lines: [{ skuId: ids.sku['MILK-1L'], expectedQuantity: 100 }] }, inboundOrderSummarySchema);
  await manager.run(`/inbound-orders/${milk.id}/unexpected-goods`, { disposition: 'UNIDENTIFIED', quantity: 3, identifiers: ['4006381333931'], description: 'Carton without a matching product' }, ANY);

  step('seven days of SYNTHETIC demand history and planning assumptions');
  const rows = Array.from({ length: 7 }, (_, index) => addDays(today, index - 7)).flatMap((date, day) => [
    { date, skuId: ids.sku['MILK-1L'], orderKey: `D${day}-A`, units: 10 },
    { date, skuId: ids.sku['RICE-5KG'], orderKey: `D${day}-A`, units: 4 },
    { date, skuId: ids.sku.DETERGENT, orderKey: `D${day}-B`, units: 3 },
  ]);
  await manager.run('/planning/synthetic-history', { coverageStart: addDays(today, -7), coverageEnd: addDays(today, -1), rows }, ANY);
  const { version, ...settings } = (await manager.get('/planning/report', planningReportSchema)).settings;
  await manager.run('/planning/settings', { ...settings, expectedVersion: version, lookbackDays: 7, horizonDays: 7, upliftPct: '20', nearExpiryDays: 7, productiveHoursPerDay: '6', availableWorkers: 0, receivingRate: '60', putawayRate: '40', pickingRate: '30', packingRate: '6', hourlyLabourCost: '220' }, ANY);
  console.info('Demo ready: PO-MILK-01 waits for the worker.');
}

// ---------------------------------------------------------------- walkthrough

const activeTask = (tasks: { id: string; type: string; status: string }[], type: string) =>
  tasks.find((task) => task.type === type && ['OPEN', 'IN_PROGRESS', 'EXCEPTION'].includes(task.status));

async function walkthrough(): Promise<void> {
  const { manager, worker } = await signIn();
  const assignees = await manager.get('/tasks/assignees', assigneeListSchema);
  check('worker can be assigned work', assignees.items.some((person) => person.userId === worker.userId), true);
  const ids = await loadIds(manager);
  const today = await businessDate(manager);
  const inbound = (await manager.get('/inbound-orders?limit=200', inboundOrderListSchema)).items.find((order) => order.code === 'PO-MILK-01');
  if (!inbound) throw new Error('PO-MILK-01 not found: run the demo setup first.');
  const detail = () => manager.get(`/inbound-orders/${inbound.id}`, inboundOrderDetailSchema);
  if ((await detail()).lines[0]!.received > 0) throw new Error('The demo delivery has already been received: reset the demo database first.');

  const milk = async () => {
    const summary = (await manager.get(`/inventory/summary?skuId=${ids.sku['MILK-1L']}`, inventorySummarySchema)).skus[0]!;
    return { physical: summary.physical, available: summary.available, reserved: summary.reserved, custody: summary.fulfilmentCustody, held: summary.byCondition.QC_HOLD };
  };
  const errorCode = (reply: Reply) => [reply.status, (reply.body as { error?: { code?: string } }).error?.code];

  console.info('1. Receive 90 of 100 in two expiry batches');
  const receipt = (await detail()).lines[0]!.receiptTaskId;
  await startTask(worker, receipt);
  const wrong = await worker.send(`/tasks/${receipt}/confirm`, { type: 'RECEIPT', quantity: 5, locationScan: 'RCV-01', skuScan: 'RICE-5KG', batchCode: 'M1', expiryDate: addDays(today, 10) });
  check('wrong product scan is refused', wrong.status >= 400, true);
  const receiptBody = (batchCode: string, expiry: number) => ({ type: 'RECEIPT', quantity: 45, locationScan: 'RCV-01', skuScan: '8900000000011', batchCode, expiryDate: addDays(today, expiry) });
  const key = randomUUID();
  const first = await worker.send(`/tasks/${receipt}/confirm`, receiptBody('M1', 10), key);
  const retry = await worker.send(`/tasks/${receipt}/confirm`, receiptBody('M1', 10), key);
  check('a repeated receipt request is replayed, not added', commandResponseSchema.parse(retry.body).replayed, true);
  const lot1 = confirmTaskResultSchema.parse(commandResponseSchema.parse(first.body).result).lotId!;
  const lot2 = (await worker.run(`/tasks/${receipt}/confirm`, receiptBody('M2', 20), confirmTaskResultSchema)).lotId!;
  const line = (await detail()).lines[0]!;
  check('expected / received', [line.expected, line.received], [100, 90]);

  console.info('2. Inspect: accept 80, hold 10; store by rule');
  const accepted1 = await inspect(manager, worker, lot1, 'MILK-1L', 'M1', 40, 5, 0);
  const accepted2 = await inspect(manager, worker, lot2, 'MILK-1L', 'M2', 40, 5, 0);
  check('ambient putaway of chilled milk', errorCode(await manager.send('/inbound/putaway-tasks', { sourceBalanceId: accepted1, quantity: 40, destinationLocationId: ids.location['DRY-B2'], assigneeUserId: worker.userId })), [409, 'INCOMPATIBLE_LOCATION']);
  await putAway(manager, worker, ids, accepted1, 'MILK-1L', 'M1', 40, 'COLD-A1');
  await putAway(manager, worker, ids, accepted2, 'MILK-1L', 'M2', 40, 'COLD-A2');
  check('milk after putaway', await milk(), { physical: 90, available: 80, reserved: 0, custody: 0, held: 10 });

  console.info('3. Weight limit: 21 bags of 5 kg into a 100 kg location');
  const rice = await manager.run('/inbound-orders', { code: 'PO-RICE-02', expectedDate: today, receivingLocationId: ids.location['RCV-01'], receiptAssigneeUserId: worker.userId, lines: [{ skuId: ids.sku['RICE-5KG'], expectedQuantity: 21 }] }, inboundOrderSummarySchema);
  const riceReceipt = (await manager.get(`/inbound-orders/${rice.id}`, inboundOrderDetailSchema)).lines[0]!.receiptTaskId;
  await startTask(worker, riceReceipt);
  const riceLot = (await worker.run(`/tasks/${riceReceipt}/confirm`, { type: 'RECEIPT', quantity: 21, locationScan: 'RCV-01', skuScan: 'RICE-5KG', batchCode: 'R-2', expiryDate: addDays(today, 200) }, confirmTaskResultSchema)).lotId!;
  const riceAccepted = await inspect(manager, worker, riceLot, 'RICE-5KG', 'R-2', 21, 0, 0);
  const heavy = await manager.send('/inbound/putaway-tasks', { sourceBalanceId: riceAccepted, quantity: 21, destinationLocationId: ids.location['DRY-B2'], assigneeUserId: worker.userId });
  check('overweight putaway is refused', heavy.status, 409);
  await putAway(manager, worker, ids, riceAccepted, 'RICE-5KG', 'R-2', 20, 'DRY-B2');

  console.info('4. Reserve 30 by earliest expiry, then pick, pack, stage and dispatch');
  const order = await createOrder(manager, ids, 'SO-MILK-01', 'MILK-1L', 30);
  const backing = (await manager.get(`/inventory/balances?skuId=${ids.sku['MILK-1L']}`, balanceListSchema)).items.filter((balance) => balance.reserved > 0);
  check('reserved batches', backing.map((balance) => [balance.batchCode, balance.reserved]), [['M1', 30]]);
  await release(manager, worker, ids, order);
  await pickAll(manager, worker, order.id, 'MILK-1L');
  check('milk after picking', await milk(), { physical: 90, available: 50, reserved: 0, custody: 30, held: 10 });
  await packageTask(manager, worker, ids, order.id, 'PACK');
  await stage(manager, worker, ids, order.id);
  const dispatched = await packageTask(manager, worker, ids, order.id, 'DISPATCH');
  check('milk after dispatch', await milk(), { physical: 60, available: 50, reserved: 0, custody: 0, held: 10 });
  const replay = await worker.send(dispatched.path, dispatched.body, dispatched.key);
  check('a repeated dispatch is replayed', commandResponseSchema.parse(replay.body).replayed, true);
  check('milk after the repeated dispatch', (await milk()).physical, 60);

  console.info('5. Exception and recovery: a short pick, then cancellation with a verified return');
  const second = await createOrder(manager, ids, 'SO-MILK-02', 'MILK-1L', 8);
  await release(manager, worker, ids, second);
  const outbound = () => manager.get(`/orders/${second.id}/outbound`, outboundDetailSchema);
  const pick = await manager.get(`/tasks/${activeTask((await outbound()).tasks, 'PICK')!.id}`, taskSchema);
  await startTask(worker, pick.id);
  await confirmMove(worker, pick, 5);
  await worker.run(`/tasks/${pick.id}/report-exception`, { note: 'Shelf label damaged; stopped after five', observedQuantity: null }, taskSchema);
  const current = () => manager.get(`/orders/${second.id}`, orderSchema);
  await manager.run(`/orders/${second.id}/cancel`, { expectedVersion: (await current()).version, reason: 'Customer cancelled' }, orderSchema);
  check('picked goods block the cancellation', (await current()).lifecycle, 'CANCELLING');
  await worker.run(`/tasks/${pick.id}/acknowledge-stop`, { noMovement: true, note: 'Nothing else was moved' }, ANY);
  const source = (await manager.get(`/inventory/balances?skuId=${ids.sku['MILK-1L']}`, balanceListSchema)).items.find((balance) => balance.id === pick.source!.balanceId)!;
  await manager.run(`/orders/${second.id}/reconcile-task`, { taskId: pick.id, noMovement: true, sourceLocationScan: source.locationCode, skuScan: 'MILK-1L', batchScan: source.batchCode, observedQuantity: source.quantity, packageScan: null, reason: 'Counted the shelf' }, ANY);
  const custody = (await outbound()).custody[0]!;
  const created = (await manager.run(`/orders/${second.id}/recovery-tasks`, { balanceId: custody.balanceId, quantity: 5, destinationLocationId: pick.source!.locationId, purpose: 'CANCEL', condition: 'ACCEPTED', assigneeUserId: worker.userId, reason: 'Return to its shelf' }, ANY)) as { taskId: string };
  await startTask(worker, created.taskId);
  await worker.run(`/tasks/${created.taskId}/confirm`, { type: 'RECOVERY', quantity: 5, sourceLocationScan: 'PACK-01', destinationLocationScan: pick.source!.locationCode, skuScan: 'MILK-1L', batchScan: custody.batchCode, condition: 'ACCEPTED', expiryDate: custody.expiryDate }, ANY);
  check('cancelled after the verified return', (await current()).lifecycle, 'CANCELLED');
  check('milk is whole again', await milk(), { physical: 60, available: 50, reserved: 0, custody: 0, held: 10 });

  console.info('6. Forecast, workforce, money and advice (synthetic history, 20% promotional uplift)');
  const before = JSON.stringify((await manager.get('/inventory/summary', inventorySummarySchema)).skus);
  const report = await manager.get('/planning/report?historySource=SYNTHETIC', planningReportSchema);
  const forecast = report.forecast.find((row) => row.skuCode === 'MILK-1L')!;
  check('milk: history, forecast, available, shortage', [forecast.historicalUnits, forecast.forecastUnits, forecast.available, forecast.shortage], ['70', '84', '50', '34']);
  check('labour gap with no configured workers', Number(report.workforce.gap) > 0, true);
  check('recorded loss: 2 × 145.75', report.financials.loss.display, '291.50');
  const rules = new Set(report.recommendations.map((item) => item.rule));
  check('advice covers shortage, expiry, labour, capacity and exceptions', ['SHORTAGE', 'NEAR_EXPIRY', 'LABOUR_GAP', 'CAPACITY_UNIT', 'DISCREPANCY'].every((rule) => rules.has(rule)), true);
  check('reading advice changes no stock', JSON.stringify((await manager.get('/inventory/summary', inventorySummarySchema)).skus) === before, true);
  check('a worker cannot read planning', (await fetchStatus(worker, '/planning/report')), 403);
  const held = (await manager.get('/orders', orderListSchema)).items.find((item) => item.code === 'SO-DET-01')!;
  check('an order that cannot be fully backed stays open and unreserved', [held.lifecycle, held.lines[0]!.storage], ['OPEN', 0]);
  console.info('Walkthrough passed.');
}

async function fetchStatus(actor: Actor, path: string): Promise<number> {
  try {
    await actor.get(path, ANY);
    return 200;
  } catch (error) {
    return Number(/HTTP (\d+)/.exec(String(error))?.[1]);
  }
}

async function release(manager: Actor, worker: Actor, ids: Ids, order: Order): Promise<void> {
  await manager.run(`/orders/${order.id}/release`, { expectedVersion: order.version, packingLocationId: ids.location['PACK-01'], assigneeUserId: worker.userId }, orderSchema);
}

async function confirmMove(worker: Actor, task: Task, quantity: number, extra: object = {}): Promise<void> {
  await worker.run(`/tasks/${task.id}/confirm`, { type: task.type, quantity, sourceLocationScan: task.source!.locationCode, destinationLocationScan: task.destination!.locationCode, skuScan: task.sku!.code, batchScan: task.lot!.batchCode, ...extra }, ANY);
}

async function pickAll(manager: Actor, worker: Actor, orderId: string, sku: string): Promise<void> {
  for (const summary of (await manager.get(`/orders/${orderId}/outbound`, outboundDetailSchema)).tasks.filter((task) => task.type === 'PICK')) {
    const task = await manager.get(`/tasks/${summary.id}`, taskSchema);
    check('pick task product', task.sku!.code, sku);
    await startTask(worker, task.id);
    await confirmMove(worker, task, task.remaining);
  }
}

async function packageTask(manager: Actor, worker: Actor, ids: Ids, orderId: string, type: 'PACK' | 'DISPATCH') {
  await manager.run(`/orders/${orderId}/outbound-tasks`, { type, destinationLocationId: null, assigneeUserId: worker.userId }, ANY);
  const detail = await manager.get(`/orders/${orderId}/outbound`, outboundDetailSchema);
  const id = activeTask(detail.tasks, type)!.id;
  await startTask(worker, id);
  const path = `/tasks/${id}/confirm`;
  const body = { type, packageScan: detail.package!.code, locationScan: detail.custody[0]!.locationCode, destinationLocationScan: null, contents: detail.custody.map((row) => ({ balanceId: row.balanceId, quantity: row.quantity, skuScan: row.skuCode, batchScan: row.batchCode })) };
  const key = randomUUID();
  const reply = await worker.send(path, body, key);
  if (reply.status >= 400) throw new Error(`${type} failed: ${JSON.stringify(reply.body)}`);
  return { path, body, key };
}

async function stage(manager: Actor, worker: Actor, ids: Ids, orderId: string): Promise<void> {
  await manager.run(`/orders/${orderId}/outbound-tasks`, { type: 'STAGE', destinationLocationId: ids.location['STAGE-01'], assigneeUserId: worker.userId }, ANY);
  const detail = await manager.get(`/orders/${orderId}/outbound`, outboundDetailSchema);
  for (const summary of detail.tasks.filter((task) => task.type === 'STAGE' && task.status === 'OPEN')) {
    const task = await manager.get(`/tasks/${summary.id}`, taskSchema);
    await startTask(worker, task.id);
    await confirmMove(worker, task, task.remaining, { packageScan: detail.package!.code });
  }
}

const command = process.argv[2];
const run = command === 'setup' ? setup : command === 'walkthrough' ? walkthrough : null;
if (!run) {
  console.error('Usage: demo.ts setup | walkthrough');
  process.exitCode = 2;
} else {
  run().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  });
}
