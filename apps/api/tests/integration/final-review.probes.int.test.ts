import { randomUUID } from 'node:crypto';
import { commandResponseSchema, orderListSchema, orderSchema, outboundDetailSchema, type ConfirmTaskRequest, type Order } from '@wms/contracts';
import type { DataSource } from 'typeorm';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { holdLock, lockWaiters, release, track } from '../helpers/locks.js';
import { errorOf } from '../helpers/app.js';
import { createTestDataSource } from '../helpers/database.js';
import { acceptAll, INBOUND_INVARIANTS, receiveInFull, setupInboundWorld, type InboundWorld } from '../helpers/inbound.js';
import { expectInventoryInvariants } from '../helpers/inventory-oracle.js';
import { ORDER_INVARIANTS } from '../helpers/orders-oracle.js';
import { OUTBOUND_INVARIANTS } from '../helpers/outbound-oracle.js';

/** Independent review-only probes for candidate 45daa6e. No production changes. */
describe('independent final review probes', () => {
  let db: DataSource;
  let owner: DataSource;
  let w: InboundWorld;
  let packing: { id: string; code: string };


  beforeAll(async () => {
    db = createTestDataSource('runtime');
    owner = createTestDataSource('migrator');
    await Promise.all([db.initialize(), owner.initialize()]);
  });
  afterAll(async () => {
    await Promise.all([db.destroy(), owner.destroy()]);
  });
  beforeEach(async () => {
    w = await setupInboundWorld(db, owner);
    packing = await w.catalog.location(w.zone.id, 'PACK', { type: 'PACKING', unitCapacity: 100 });

  });
  afterEach(() => expectInventoryInvariants(owner, [...INBOUND_INVARIANTS, ...ORDER_INVARIANTS, ...OUTBOUND_INVARIANTS]));

  const current = async (id: string) => orderSchema.parse((await w.mgr.get(`/orders/${id}`)).body);
  const detail = async (id: string) => outboundDetailSchema.parse((await w.mgr.get(`/orders/${id}/outbound`)).body);
  const pick = (quantity: number): ConfirmTaskRequest => ({ type: 'PICK', quantity, sourceLocationScan: 'A-1', destinationLocationScan: 'PACK', skuScan: 'RICE', batchScan: null });


  /** Ten units stored, eight reserved, released and picked into packing. */
  async function picked(): Promise<Order> {
    const received = await receiveInFull(w, owner, { skuId: w.rice.id, skuScan: 'RICE', quantity: 10 });
    const accepted = await acceptAll(w, owner, received.balanceId, 10, 'RICE', null);
    const putaway = await w.mgr.putawayTask(accepted, 10, w.ambient.id, w.fixtures.workerId);
    await w.wrk.startTask(putaway.id);
    await w.wrk.confirmTask(putaway.id, { type: 'PUTAWAY', quantity: 10, sourceLocationScan: 'RCV-1', destinationLocationScan: 'A-1', skuScan: 'RICE', batchScan: null });
    let order = w.mgr.result(await w.mgr.post('/orders', { code: `O-${randomUUID().slice(0, 8)}`, lines: [{ skuId: w.rice.id, quantity: 8 }] }), orderSchema);
    order = w.mgr.result(await w.mgr.post(`/orders/${order.id}/reserve`, { expectedVersion: order.version }), orderSchema);
    order = w.mgr.result(await w.mgr.post(`/orders/${order.id}/release`, { expectedVersion: order.version, packingLocationId: packing.id, assigneeUserId: w.fixtures.workerId }), orderSchema);
    const task = (await detail(order.id)).tasks.find((t) => t.type === 'PICK')!;
    await w.wrk.startTask(task.id);
    await w.wrk.confirmTask(task.id, pick(8));
    return current(order.id);
  }
  async function cancelled(): Promise<Order> {
    const order = await picked();
    return w.mgr.result(await w.mgr.post(`/orders/${order.id}/cancel`, { expectedVersion: order.version, reason: 'Customer cancelled' }), orderSchema);
  }
  async function writeOff(balanceId: string, quantity: number) {
    const [row] = await owner.query<{ version: number }[]>('SELECT version FROM wms.inventory_balances WHERE id = $1', [balanceId]);
    const response = await w.mgr.post('/inventory/adjustments/loss', { balanceId, expectedVersion: row!.version, quantity, reason: 'Verified loss' });
    expect(response.status, response.text).toBe(200);
  }
  const recoveryBody = (balanceId: string, quantity: number, destinationLocationId: string, condition = 'ACCEPTED') => ({
    balanceId, quantity, destinationLocationId, purpose: 'CANCEL', condition, assigneeUserId: w.fixtures.workerId, reason: 'Verified return',
  });
  async function recoveryTask(orderId: string, body: object): Promise<string> {
    const response = await w.mgr.post(`/orders/${orderId}/recovery-tasks`, body);
    expect(response.status, response.text).toBe(201);
    return (commandResponseSchema.parse(response.body).result as { taskId: string }).taskId;
  }


  async function lossBody(balanceId: string, quantity: number) {
    const [row] = await owner.query<{ version: number }[]>('SELECT version FROM wms.inventory_balances WHERE id=$1', [balanceId]);
    return { balanceId, expectedVersion: row!.version, quantity, reason: 'Independent verified loss' };
  }
  async function makeTask(orderId: string, type: 'PACK' | 'STAGE' | 'DISPATCH', destinationLocationId: string | null = null) {
    const response = await w.mgr.post(`/orders/${orderId}/outbound-tasks`, { type, destinationLocationId, assigneeUserId: w.fixtures.workerId });
    expect(response.status, response.text).toBe(201);
    return (commandResponseSchema.parse(response.body).result as { taskIds: string[] }).taskIds[0]!;
  }
  async function pack(orderId: string) {
    const task = await makeTask(orderId, 'PACK');
    await w.wrk.startTask(task);
    const d = await detail(orderId);
    await w.wrk.confirmTask(task, { type: 'PACK', destinationLocationScan: null, packageScan: d.package!.code, locationScan: 'PACK', contents: d.custody.map(b => ({ balanceId: b.balanceId, quantity: b.quantity, skuScan: 'RICE', batchScan: null })) });
  }

  it('R01: finalizing loss replay creates one loss and one cancellation; conflicting key and worker are refused', async () => {
    const o = await cancelled();
    const b = (await detail(o.id)).custody[0]!;
    const body = await lossBody(b.balanceId, 8), key = randomUUID();
    expect((await w.wrk.post('/inventory/adjustments/loss', body)).status).toBe(403);
    const first = commandResponseSchema.parse((await w.mgr.post('/inventory/adjustments/loss', body, key)).body);
    const replay = commandResponseSchema.parse((await w.mgr.post('/inventory/adjustments/loss', body, key)).body);
    expect(replay).toMatchObject({ operationId: first.operationId, replayed: true, outcome: 'APPLIED' });
    expect(errorOf(await w.mgr.post('/inventory/adjustments/loss', { ...body, quantity: 1 }, key)).code).toBe('IDEMPOTENCY_CONFLICT');
    expect(await owner.query("SELECT id FROM wms.inventory_movements WHERE type='ADJUSTMENT_LOSS'")).toHaveLength(1);
    expect(await owner.query("SELECT id FROM wms.audit_events WHERE action='order.cancelled'")).toHaveLength(1);
    expect((await current(o.id)).commitments[0]).toMatchObject({ q: 8, s: 0, f: 0, d: 0, h: 0, r: 8 });
  });

  it('R02: downstream finalization failure rolls back loss, buckets, lifecycle, audit and operation; exact retry applies', async () => {
    const o = await cancelled(), b = (await detail(o.id)).custody[0]!;
    const body = await lossBody(b.balanceId, 8), key = randomUUID();
    const before = await current(o.id);
    const audits = await owner.query<{ id: string }[]>('SELECT id FROM wms.audit_events ORDER BY id');
    await owner.query('REVOKE UPDATE ON wms.packages FROM wms_runtime');
    try {
      expect((await w.mgr.post('/inventory/adjustments/loss', body, key)).status).toBe(500);
    } finally {
      await owner.query('GRANT UPDATE ON wms.packages TO wms_runtime');
    }
    expect(await current(o.id)).toEqual(before);
    expect((await detail(o.id)).custody[0]!.quantity).toBe(8);
    expect(await owner.query('SELECT id FROM wms.audit_events ORDER BY id')).toEqual(audits);
    expect(await owner.query('SELECT id FROM wms.operations WHERE idempotency_key=$1', [key])).toHaveLength(0);
    expect(await owner.query("SELECT id FROM wms.inventory_movements WHERE type='ADJUSTMENT_LOSS'")).toHaveLength(0);
    expect((await w.mgr.post('/inventory/adjustments/loss', body, key)).status).toBe(200);
    expect((await current(o.id)).lifecycle).toBe('CANCELLED');
  });

  it('R03: recovery before the last write-off conserves physical stock and completes cancellation', async () => {
    const o = await cancelled(), b = (await detail(o.id)).custody[0]!;
    const task = await recoveryTask(o.id, recoveryBody(b.balanceId, 5, w.ambient.id));
    await w.wrk.startTask(task);
    await w.wrk.confirmTask(task, { type: 'RECOVERY', quantity: 5, sourceLocationScan: 'PACK', destinationLocationScan: 'A-1', skuScan: 'RICE', batchScan: null, condition: 'ACCEPTED', expiryDate: null });
    await writeOff(b.balanceId, 3);
    expect((await current(o.id)).lifecycle).toBe('CANCELLED');
    const [total] = await owner.query<{ n: string }[]>('SELECT sum(quantity)::text AS n FROM wms.inventory_balances');
    expect(total!.n).toBe('7');
  });

  it('R04: a partially written-off order keeps its remaining custody; loss cancels unsupported OPEN recovery claims', async () => {
    const o = await cancelled(), b = (await detail(o.id)).custody[0]!;
    const task = await recoveryTask(o.id, recoveryBody(b.balanceId, 8, w.ambient.id));
    await writeOff(b.balanceId, 3);
    expect((await w.mgr.task(task)).status).toBe('CANCELLED');
    expect((await current(o.id)).lifecycle).toBe('CANCELLING');
    expect((await detail(o.id)).custody[0]!.quantity).toBe(5);
    await writeOff(b.balanceId, 5);
    expect((await current(o.id)).lifecycle).toBe('CANCELLED');
  });

  it('R05: two concurrent finalizing losses with the same expected version apply once', async () => {
    const o = await cancelled(), b = (await detail(o.id)).custody[0]!;
    const body = await lossBody(b.balanceId, 8);
    const barrier = await holdLock(owner, 'SELECT id FROM wms.warehouses WHERE id=$1 FOR UPDATE', [w.fixtures.warehouseId]);
    try {
      const a = track(w.mgr.post('/inventory/adjustments/loss', body));
      await lockWaiters(db, 1, [a]);
      const second = track(w.mgr.post('/inventory/adjustments/loss', body));
      await lockWaiters(db, 2, [a, second]);
      await release(barrier, 'commit');
      const results = await Promise.all([a.promise, second.promise]);
      expect(results.map(r => r.status)).toEqual([200, 409]);
      expect(errorOf(results[1]).code).toBe('STALE_VERSION');
      expect((await current(o.id)).lifecycle).toBe('CANCELLED');
      expect(await owner.query("SELECT id FROM wms.inventory_movements WHERE type='ADJUSTMENT_LOSS'")).toHaveLength(1);
    } finally { await release(barrier, 'rollback'); }
  });

  it('R06: D-036 blocks recovery, generic resolution and complete departure even after write-off', async () => {
    const o = await cancelled(), d = await detail(o.id), b = d.custody[0]!;
    const body = { complete: false, packageScan: d.package!.code, locationScan: 'PACK', reason: 'Incomplete actual departure', contents: [{ balanceId: b.balanceId, quantity: 3, skuScan: 'RICE', batchScan: null }] };
    const response = commandResponseSchema.parse((await w.mgr.post(`/orders/${o.id}/actual-departure`, body)).body);
    const exceptionId = (response.result as { exceptionId: string }).exceptionId;
    expect((await w.mgr.resolve(exceptionId, 'ACKNOWLEDGED', 'Attempt bypass')).status).toBe(409);
    expect((await w.mgr.post(`/orders/${o.id}/recovery-tasks`, recoveryBody(b.balanceId, 8, w.ambient.id))).status).toBe(409);
    await writeOff(b.balanceId, 8);
    expect((await w.mgr.post(`/orders/${o.id}/actual-departure`, { ...body, complete: true })).status).toBe(409);
    expect((await current(o.id)).lifecycle).toBe('CANCELLING');
    expect((await current(o.id)).commitments[0]).toMatchObject({ d: 8, r: 0 });
  });

  it('R07: cancelling STAGE frees unit/weight claims and permits a replacement without changing package or custody', async () => {
    const o = await picked();
    await pack(o.id);
    const dest = await w.catalog.location(w.zone.id, 'STAGE', { type: 'STAGING', unitCapacity: 8, maxWeightG: 8000 });
    const task = await makeTask(o.id, 'STAGE', dest.id);
    const before = await detail(o.id);
    const key = randomUUID();
    expect((await w.mgr.cancel(task, 'Wrong direction', key)).status).toBe(200);
    expect(commandResponseSchema.parse((await w.mgr.cancel(task, 'Wrong direction', key)).body).replayed).toBe(true);
    const after = await detail(o.id);
    expect(after.package).toEqual(before.package);
    expect(after.custody).toEqual(before.custody);
    const replacement = await makeTask(o.id, 'STAGE', dest.id);
    await w.wrk.startTask(replacement);
    await w.wrk.confirmTask(replacement, { type: 'STAGE', quantity: 8, sourceLocationScan: 'PACK', destinationLocationScan: 'STAGE', skuScan: 'RICE', batchScan: null, packageScan: after.package!.code });
    expect((await detail(o.id)).package!.status).toBe('STAGED');
  });

  it('R08: withdrawing DISPATCH keeps the package staged and a replacement dispatch deducts once', async () => {
    const o = await picked();
    await pack(o.id);
    const dest = await w.catalog.location(w.zone.id, 'STAGE', { type: 'STAGING' });
    const stage = await makeTask(o.id, 'STAGE', dest.id);
    await w.wrk.startTask(stage);
    let d = await detail(o.id);
    await w.wrk.confirmTask(stage, { type: 'STAGE', quantity: 8, sourceLocationScan: 'PACK', destinationLocationScan: 'STAGE', skuScan: 'RICE', batchScan: null, packageScan: d.package!.code });
    const task = await makeTask(o.id, 'DISPATCH');
    expect((await w.mgr.cancel(task, 'Wrong assignee')).status).toBe(200);
    d = await detail(o.id);
    expect(d.package!.status).toBe('STAGED');
    const replacement = await makeTask(o.id, 'DISPATCH');
    await w.wrk.startTask(replacement);
    await w.wrk.confirmTask(replacement, { type: 'DISPATCH', destinationLocationScan: null, packageScan: d.package!.code, locationScan: 'STAGE', contents: d.custody.map(b => ({ balanceId: b.balanceId, quantity: b.quantity, skuScan: 'RICE', batchScan: null })) });
    expect((await current(o.id)).lifecycle).toBe('DISPATCHED');
    expect(await owner.query("SELECT id FROM wms.inventory_movements WHERE type='DISPATCH'")).toHaveLength(1);
  });

  it.each(['cancel-first', 'start-first'] as const)('R09: task cancellation and start serialize: %s', async ordering => {
    const o = await picked(), task = await makeTask(o.id, 'PACK');
    const barrier = await holdLock(owner, 'SELECT id FROM wms.warehouses WHERE id=$1 FOR UPDATE', [w.fixtures.warehouseId]);
    try {
      const cancel = () => w.mgr.cancel(task, 'Withdraw unstarted work');
      const start = () => w.wrk.start(task);
      const a = track(ordering === 'cancel-first' ? cancel() : start());
      await lockWaiters(db, 1, [a]);
      const b = track(ordering === 'cancel-first' ? start() : cancel());
      await lockWaiters(db, 2, [a, b]);
      await release(barrier, 'commit');
      const results = await Promise.all([a.promise, b.promise]);
      expect(results.map(r => r.status)).toEqual([200, 409]);
      expect((await w.mgr.task(task)).status).toBe(ordering === 'cancel-first' ? 'CANCELLED' : 'IN_PROGRESS');
    } finally { await release(barrier, 'rollback'); }
  });

  it('R10: held revalidation replay preserves outcome and does not repeat audit; other workers cannot revalidate', async () => {
    const o = await picked(), task = await makeTask(o.id, 'PACK');
    await w.wrk.startTask(task);
    await w.wrk.reportException(task, 'Packaging problem');
    const body = { expectedVersion: (await current(o.id)).version }, key = randomUUID();
    expect((await w.wrk.post(`/orders/${o.id}/revalidate`, body)).status).toBe(403);
    const first = commandResponseSchema.parse((await w.mgr.post(`/orders/${o.id}/revalidate`, body, key)).body);
    const replay = commandResponseSchema.parse((await w.mgr.post(`/orders/${o.id}/revalidate`, body, key)).body);
    expect(first.outcome).toBe('HELD');
    expect(replay).toMatchObject({ replayed: true, operationId: first.operationId, outcome: 'HELD', result: first.result });
    expect(await owner.query("SELECT id FROM wms.audit_events WHERE action='order.revalidate'")).toHaveLength(1);
    expect((await current(o.id)).holdReason).toBeTruthy();
  });
  it('R11 evidence: order list ignores pagination and hides older orders beyond 200 (pre-existing Codex code)', async () => {
    await owner.query(`INSERT INTO wms.orders(warehouse_id,code,demand_date,created_at,updated_at)
      SELECT $1, 'REVIEW-' || n::text, '2026-12-15'::date,now(),now() FROM generate_series(1,205) n`, [w.fixtures.warehouseId]);
    await owner.query(`INSERT INTO wms.order_lines(warehouse_id,order_id,sku_id,requested,position,created_at)
      SELECT warehouse_id,id,$1,1,0,now() FROM wms.orders`, [w.rice.id]);
    const response = await w.mgr.get('/orders?limit=1&offset=200');
    expect(response.status).toBe(200);
    const list = orderListSchema.parse(response.body);
    expect(list.items).toHaveLength(200);
    expect(await owner.query('SELECT id FROM wms.orders')).toHaveLength(205);
    const body: unknown = response.body;
    expect(body).not.toHaveProperty('page');
  });

});
