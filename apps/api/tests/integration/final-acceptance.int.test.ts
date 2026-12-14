import { randomUUID } from 'node:crypto';
import { auditListSchema, commandResponseSchema, orderSchema, outboundDetailSchema, type ConfirmTaskRequest, type Order } from '@wms/contracts';
import type { DataSource } from 'typeorm';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { errorOf } from '../helpers/app.js';
import { createTestDataSource } from '../helpers/database.js';
import { acceptAll, INBOUND_INVARIANTS, receiveInFull, setupInboundWorld, type InboundWorld } from '../helpers/inbound.js';
import { expectInventoryInvariants } from '../helpers/inventory-oracle.js';
import { ORDER_INVARIANTS } from '../helpers/orders-oracle.js';
import { OUTBOUND_INVARIANTS } from '../helpers/outbound-oracle.js';

/** Regressions for docs/reviews/FINAL_ACCEPTANCE_REVIEW_CLAUDE.md (FA-01, FA-04, FA-05, FA-08). */
describe('final acceptance regressions', () => {
  let db: DataSource;
  let owner: DataSource;
  let w: InboundWorld;
  let packing: { id: string; code: string };
  let quarantine: { id: string; code: string };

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
    quarantine = await w.catalog.location(w.zone.id, 'QUAR', { type: 'QUARANTINE' });
  });
  afterEach(() => expectInventoryInvariants(owner, [...INBOUND_INVARIANTS, ...ORDER_INVARIANTS, ...OUTBOUND_INVARIANTS]));

  const current = async (id: string) => orderSchema.parse((await w.mgr.get(`/orders/${id}`)).body);
  const detail = async (id: string) => outboundDetailSchema.parse((await w.mgr.get(`/orders/${id}/outbound`)).body);
  const pick = (quantity: number): ConfirmTaskRequest => ({ type: 'PICK', quantity, sourceLocationScan: 'A-1', destinationLocationScan: 'PACK', skuScan: 'RICE', batchScan: null });
  const recover = (quantity: number): ConfirmTaskRequest => ({ type: 'RECOVERY', quantity, sourceLocationScan: 'PACK', destinationLocationScan: 'A-1', skuScan: 'RICE', batchScan: null, condition: 'ACCEPTED', expiryDate: null });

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

  it('FA-01: writing off all remaining custody completes a cancellation', async () => {
    const order = await cancelled();
    await writeOff((await detail(order.id)).custody[0]!.balanceId, 8);
    const after = await current(order.id);
    expect(after).toMatchObject({ lifecycle: 'CANCELLED', holdReason: null });
    expect(after.commitments[0]).toMatchObject({ s: 0, f: 0, d: 0, h: 0, r: 8 });
    expect((await detail(order.id)).package!.status).toBe('VOID');
  });

  it('FA-01: a partial loss keeps the order cancelling until the rest is recovered, in either order', async () => {
    const first = await cancelled();
    const balance = (await detail(first.id)).custody[0]!.balanceId;
    await writeOff(balance, 3);
    expect((await current(first.id)).lifecycle).toBe('CANCELLING');
    const task = await recoveryTask(first.id, recoveryBody(balance, 4, w.ambient.id));
    await w.wrk.startTask(task);
    await w.wrk.confirmTask(task, recover(4));
    expect((await current(first.id)).lifecycle).toBe('CANCELLING');
    await writeOff(balance, 1);
    expect((await current(first.id)).lifecycle).toBe('CANCELLED');
  });

  it('FA-01: an unresolved departure stays blocked after the custody is written off (D-036)', async () => {
    const order = await cancelled();
    const before = await detail(order.id);
    const balanceId = before.custody[0]!.balanceId;
    const departure = await w.mgr.post(`/orders/${order.id}/actual-departure`, {
      complete: false, packageScan: before.package!.code, locationScan: 'PACK', reason: 'Some goods left',
      contents: [{ balanceId, quantity: 3, skuScan: 'RICE', batchScan: null }],
    });
    expect(commandResponseSchema.parse(departure.body).outcome).toBe('HELD');
    await writeOff(balanceId, 8);
    const after = await current(order.id);
    expect(after.lifecycle).toBe('CANCELLING');
    expect(after.commitments[0]).toMatchObject({ d: 8, r: 0 });
    expect((await detail(order.id)).exceptions.map((e) => e.type)).toContain('ACTUAL_DEPARTURE_UNRESOLVED');
  });

  it('FA-01: started recovery still needs a verified stop before a full loss completes the cancellation', async () => {
    const order = await cancelled();
    const balanceId = (await detail(order.id)).custody[0]!.balanceId;
    const task = await recoveryTask(order.id, recoveryBody(balanceId, 8, w.ambient.id));
    await w.wrk.startTask(task);
    await writeOff(balanceId, 8);
    expect((await current(order.id)).lifecycle).toBe('CANCELLING');
    await w.wrk.reportException(task, 'Nothing is there', 0);
    const ack = await w.wrk.post(`/tasks/${task}/acknowledge-stop`, { noMovement: true, note: 'No movement' });
    expect(ack.status, ack.text).toBe(200);
    const reconciled = await w.mgr.post(`/orders/${order.id}/reconcile-task`, { taskId: task, noMovement: true, sourceLocationScan: 'PACK', skuScan: 'RICE', batchScan: null, observedQuantity: 0, packageScan: null, reason: 'Counted zero' });
    expect(reconciled.status, reconciled.text).toBe(200);
    expect((await current(order.id)).lifecycle).toBe('CANCELLED');
  });

  it('FA-04: a misdirected unstarted recovery can be withdrawn and replaced, by a manager only', async () => {
    const order = await cancelled();
    const balanceId = (await detail(order.id)).custody[0]!.balanceId;
    const wrong = await recoveryTask(order.id, recoveryBody(balanceId, 8, quarantine.id, 'RESTRICTED'));
    expect((await w.wrk.cancel(wrong, 'Not mine to cancel')).status).toBe(403);
    expect((await w.mgr.cancel(wrong, 'Wrong destination')).status).toBe(200);
    const right = await recoveryTask(order.id, recoveryBody(balanceId, 8, w.ambient.id));
    await w.wrk.startTask(right);
    expect(errorOf(await w.mgr.cancel(right, 'Too late')).code).toBe('INVALID_TRANSITION');
    await w.wrk.confirmTask(right, recover(8));
    expect((await current(order.id)).lifecycle).toBe('CANCELLED');
  });

  it('FA-04: an unstarted pack task can be withdrawn and recreated; a pick cannot', async () => {
    const order = await picked();
    const create = () => w.mgr.post(`/orders/${order.id}/outbound-tasks`, { type: 'PACK', destinationLocationId: null, assigneeUserId: w.fixtures.workerId });
    const [pack] = (commandResponseSchema.parse((await create()).body).result as { taskIds: string[] }).taskIds;
    expect((await create()).status).toBe(409);
    expect((await w.mgr.cancel(pack!, 'Wrong worker')).status).toBe(200);
    expect((await create()).status).toBe(201);

    let other = w.mgr.result(await w.mgr.post('/orders', { code: 'O-PICK', lines: [{ skuId: w.rice.id, quantity: 2 }] }), orderSchema);
    other = w.mgr.result(await w.mgr.post(`/orders/${other.id}/reserve`, { expectedVersion: other.version }), orderSchema);
    await w.mgr.post(`/orders/${other.id}/release`, { expectedVersion: other.version, packingLocationId: packing.id, assigneeUserId: null });
    const openPick = (await detail(other.id)).tasks.find((t) => t.type === 'PICK')!;
    expect((await w.mgr.cancel(openPick.id, 'No')).status).toBe(409);
  });

  it('FA-08: revalidation keeps showing a hold while an order exception is open', async () => {
    const order = await picked();
    const response = await w.mgr.post(`/orders/${order.id}/outbound-tasks`, { type: 'PACK', destinationLocationId: null, assigneeUserId: w.fixtures.workerId });
    const [task] = (commandResponseSchema.parse(response.body).result as { taskIds: string[] }).taskIds;
    await w.wrk.startTask(task!);
    await w.wrk.reportException(task!, 'Carton damaged');
    const revalidated = await w.mgr.post(`/orders/${order.id}/revalidate`, { expectedVersion: (await current(order.id)).version });
    expect(commandResponseSchema.parse(revalidated.body).outcome).toBe('HELD');
    expect((await current(order.id)).holdReason).toBe('An open exception requires verified resolution.');
  });

  it('FA-05: managers read their own warehouse audit trail; workers and other warehouses cannot', async () => {
    const order = await cancelled();
    const list = auditListSchema.parse((await w.mgr.get(`/audit?entityType=order&entityId=${order.id}&limit=200`)).body);
    expect(list.items.map((e) => e.action)).toEqual(expect.arrayContaining(['order.create', 'order.reserve', 'order.release', 'order.cancel-request']));
    expect(list.items.find((e) => e.action === 'order.cancel-request')).toMatchObject({ command: 'order.cancel', reason: 'Customer cancelled', outcome: 'APPLIED', actor: { userId: w.fixtures.managerId } });
    const paged = auditListSchema.parse((await w.mgr.get('/audit?limit=2&offset=1')).body);
    expect(paged.items).toHaveLength(2);
    expect(paged.page.total).toBeGreaterThan(list.page.total);
    expect((await w.wrk.get('/audit')).status).toBe(403);

    const [elsewhere] = await owner.query<{ id: string }[]>(
      `INSERT INTO wms.warehouses (code, name, timezone, currency) VALUES ('ELSE', 'Elsewhere', 'Asia/Kolkata', 'INR') RETURNING id`,
    );
    const [operation] = await owner.query<{ id: string }[]>(
      `INSERT INTO wms.operations (warehouse_id, actor_user_id, idempotency_key, command, target, request_hash, http_status, outcome, result)
       SELECT $1, actor_user_id, gen_random_uuid(), command, target, request_hash, http_status, outcome, result FROM wms.operations LIMIT 1 RETURNING id`,
      [elsewhere!.id],
    );
    await owner.query(`INSERT INTO wms.audit_events (operation_id, entity_type, entity_id, action) VALUES ($1, 'order', $2, 'foreign.event')`, [operation!.id, order.id]);
    const scoped = auditListSchema.parse((await w.mgr.get(`/audit?entityId=${order.id}&limit=200`)).body);
    expect(scoped.items.some((e) => e.action === 'foreign.event')).toBe(false);
  });
});
