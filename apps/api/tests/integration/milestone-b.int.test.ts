import { randomUUID } from 'node:crypto';
import { commandResponseSchema, orderSchema, type ConfirmTaskRequest, type Order } from '@wms/contracts';
import type { DataSource } from 'typeorm';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { errorOf } from '../helpers/app.js';
import { holdLock, lockWaiters, release, track } from '../helpers/locks.js';
import { createTestDataSource } from '../helpers/database.js';
import { acceptAll, destinationOf, INBOUND_INVARIANTS, loadOf, receiveInFull, setupInboundWorld, type InboundWorld } from '../helpers/inbound.js';
import { expectInventoryInvariants } from '../helpers/inventory-oracle.js';
import { ORDER_INVARIANTS } from '../helpers/orders-oracle.js';

// Every business transition uses the application's real HTTP command handlers. SQL only
// observes state; stock, tasks, exceptions and orders are never manufactured by fixtures.
describe('Milestone B combined inbound and reserve-adjust', () => {
  let db: DataSource, owner: DataSource, w: InboundWorld;
  beforeAll(async () => {
    db = createTestDataSource('runtime'); owner = createTestDataSource('migrator');
    await Promise.all([db.initialize(), owner.initialize()]);
  });
  afterAll(async () => { await Promise.all([db.destroy(), owner.destroy()]); });
  beforeEach(async () => { w = await setupInboundWorld(db, owner); });
  const invariants = () => expectInventoryInvariants(owner, [...INBOUND_INVARIANTS, ...ORDER_INVARIANTS]);
  afterEach(invariants);
  async function balance(id: string) {
    const [b] = await owner.query<{ quantity: number; version: number }[]>('SELECT quantity,version FROM wms.inventory_balances WHERE id=$1', [id]);
    return b!;
  }
  async function loss(id: string, quantity: number) {
    const payload = { balanceId: id, expectedVersion: (await balance(id)).version, quantity, reason: 'Verified physical loss' };
    const key = randomUUID();
    const response = await w.mgr.post('/inventory/adjustments/loss', payload, key);
    expect(response.status, response.text).toBe(200);
    const replay = await w.mgr.post('/inventory/adjustments/loss', payload, key);
    expect(commandResponseSchema.parse(replay.body).replayed).toBe(true);
    await invariants();
    return commandResponseSchema.parse(response.body).result as { frozen: boolean };
  }
  async function order(quantity: number) {
    return w.mgr.result(await w.mgr.post('/orders', { code: `O-${randomUUID().slice(0, 8)}`, lines: [{ skuId: w.rice.id, quantity }] }), orderSchema);
  }
  async function reserve(o: Order) {
    return w.mgr.result(await w.mgr.post(`/orders/${o.id}/reserve`, { expectedVersion: o.version }), orderSchema);
  }
  async function sourceTask(type: 'QC' | 'PUTAWAY') {
    const receipt = await receiveInFull(w, owner, { skuId: w.rice.id, skuScan: 'RICE', quantity: 10 });
    const balanceId = type === 'QC' ? receipt.balanceId : await acceptAll(w, owner, receipt.balanceId, 10, 'RICE', null);
    const task = type === 'QC' ? await w.mgr.qcTask(balanceId, 10, w.fixtures.workerId)
      : await w.mgr.putawayTask(balanceId, 10, w.ambient.id, w.fixtures.workerId);
    const confirmation: ConfirmTaskRequest = type === 'QC'
      ? { type, locationScan: 'RCV-1', skuScan: 'RICE', batchScan: null, accepted: 1, held: 0, rejected: 0 }
      : { type, sourceLocationScan: 'RCV-1', destinationLocationScan: 'A-1', skuScan: 'RICE', batchScan: null, quantity: 1 };
    await invariants();
    return { balanceId, task, confirmation };
  }
  async function adjustmentException(balanceId: string) {
    const [e] = await owner.query<{ id: string; status: string }[]>("SELECT id,status FROM wms.exceptions WHERE balance_id=$1 AND type='ADJUSTMENT_RECONCILIATION'", [balanceId]);
    return e!;
  }
  async function reconcile(balanceId: string, exceptionId: string, observedQuantity = 6) {
    return w.mgr.post('/inventory/adjustments/reconcile', { balanceId, exceptionId, expectedVersion: (await balance(balanceId)).version, observedQuantity, reason: 'Verified count and no unrecorded movement' });
  }

  it('receives, inspects and puts away real stock before allocation; loss preserves physical and order demand', async () => {
    const receipt = await receiveInFull(w, owner, { skuId: w.rice.id, skuScan: 'RICE', quantity: 10 });
    const o = await order(8);
    expect((await reserve(o)).lifecycle).toBe('OPEN'); // receiving stock is not allocatable
    const accepted = await acceptAll(w, owner, receipt.balanceId, 10, 'RICE', null);
    await invariants();
    const task = await w.mgr.putawayTask(accepted, 10, w.ambient.id, w.fixtures.workerId);
    await w.wrk.startTask(task.id);
    const put = await w.wrk.confirmTask(task.id, { type: 'PUTAWAY', quantity: 10, sourceLocationScan: 'RCV-1', destinationLocationScan: 'A-1', skuScan: 'RICE', batchScan: null });
    const stored = await destinationOf(owner, put.movementIds[0]!);
    const current = orderSchema.parse((await w.mgr.get(`/orders/${o.id}`)).body);
    const allocated = await reserve(current);
    expect(allocated.lifecycle).toBe('RESERVED');
    expect(allocated.commitments).toMatchObject([{ sourceBalanceId: stored, lotId: receipt.lotId, s: 8 }]);
    await invariants();
    await loss(stored, 3);
    const adjusted = orderSchema.parse((await w.mgr.get(`/orders/${o.id}`)).body);
    expect(adjusted.lines[0]).toMatchObject({ quantity: 8, storage: 7, deficit: 1 });
    expect((await balance(stored)).quantity).toBe(7);
    expect(await owner.query("SELECT type,sum(quantity)::int AS quantity FROM wms.inventory_movements GROUP BY type ORDER BY type")).toEqual([
      { type: 'ADJUSTMENT_LOSS', quantity: 3 }, { type: 'PUTAWAY', quantity: 10 }, { type: 'QC', quantity: 10 }, { type: 'RECEIPT', quantity: 10 },
    ]);
  });

  it.each(['QC', 'PUTAWAY'] as const)('adjustment cancels unsupported unstarted %s work and releases claims', async type => {
    const { balanceId, task } = await sourceTask(type);
    expect((await loss(balanceId, 4)).frozen).toBe(false);
    expect(await w.mgr.task(task.id)).toMatchObject({ status: 'CANCELLED', confirmed: 0 });
    expect((await w.wrk.start(task.id)).status).toBe(409);
    expect((await balance(balanceId)).quantity).toBe(6);
    if (type === 'PUTAWAY') expect((await loadOf(w, w.ambient.id)).pendingIncomingUnits).toBe(0);
    expect(await owner.query("SELECT action FROM wms.audit_events WHERE entity_id=$1 AND action='adjustment.invalidate'", [task.id])).toHaveLength(1);
  });

  it.each(['QC', 'PUTAWAY'] as const)('started %s freezes, rejects confirmation, then verified close-short permits adjustment reconciliation', async type => {
    const { balanceId, task, confirmation } = await sourceTask(type);
    await w.wrk.startTask(task.id);
    expect((await loss(balanceId, 4)).frozen).toBe(true);
    const e = await adjustmentException(balanceId);
    expect(e.status).toBe('OPEN');
    const before = await owner.query<{ id: string }[]>('SELECT id FROM wms.operations ORDER BY id');
    // Even one unit fits recorded stock, but the entire source is frozen.
    const refused = await w.wrk.confirm(task.id, confirmation);
    expect(refused.status).toBe(409);
    expect(errorOf(refused).code).toBe('INVALID_TRANSITION');
    expect(await owner.query('SELECT id FROM wms.operations ORDER BY id')).toEqual(before);
    expect(await w.mgr.task(task.id)).toMatchObject({ status: 'IN_PROGRESS', remaining: 10, confirmed: 0 });
    expect((await reconcile(balanceId, e.id)).status).toBe(409);
    expect((await w.wrk.post('/inventory/adjustments/reconcile', { balanceId, exceptionId: e.id, expectedVersion: (await balance(balanceId)).version, observedQuantity: 6, reason: 'Worker forbidden' })).status).toBe(403);
    expect((await w.wrk.reportException(task.id, 'Verified no movement occurred; six units remain at source', 6)).status).toBe(200);
    await invariants();
    expect((await w.mgr.closeShort(task.id, 'Verified no movement; replace work after reconciliation')).status).toBe(200);
    expect((await adjustmentException(balanceId)).status).toBe('OPEN');
    expect(await w.mgr.task(task.id)).toMatchObject({ status: 'COMPLETED', closedShort: 10, confirmed: 0, remaining: 0 });
    if (type === 'PUTAWAY') expect((await loadOf(w, w.ambient.id)).pendingIncomingUnits).toBe(0);
    await invariants();
    expect((await reconcile(balanceId, e.id, 5)).status).toBe(409);
    expect((await reconcile(balanceId, e.id)).status).toBe(200);
    expect((await adjustmentException(balanceId)).status).toBe('RESOLVED');
    const replacement = type === 'QC' ? await w.mgr.qcTask(balanceId, 6, w.fixtures.workerId)
      : await w.mgr.putawayTask(balanceId, 6, w.ambient.id, w.fixtures.workerId);
    await w.wrk.startTask(replacement.id);
    await w.wrk.confirmTask(replacement.id, confirmation.type === 'QC' ? { ...confirmation, accepted: 6 }
      : { ...confirmation, quantity: 6 });
    expect((await balance(balanceId)).quantity).toBe(0);
  });

  it.each(['loss-first', 'confirm-first'] as const)('serializes adjustment and started confirmation: %s', async ordering => {
    const { balanceId, task, confirmation } = await sourceTask('PUTAWAY');
    await w.wrk.startTask(task.id);
    const lossPayload = { balanceId, expectedVersion: (await balance(balanceId)).version, quantity: 4, reason: 'Verified physical loss during work' };
    const barrier = await holdLock(owner, 'SELECT id FROM wms.warehouses WHERE id=$1 FOR UPDATE', [w.fixtures.warehouseId]);
    const adjust = () => w.mgr.post('/inventory/adjustments/loss', lossPayload);
    const confirm = () => w.wrk.confirm(task.id, confirmation);
    try {
      const first = track(ordering === 'loss-first' ? adjust() : confirm());
      await lockWaiters(db, 1, [first]);
      const second = track(ordering === 'loss-first' ? confirm() : adjust());
      await lockWaiters(db, 2, [first, second]);
      await release(barrier, 'commit');
      const [a, b] = await Promise.all([first.promise, second.promise]);
      expect(a.status, a.text).toBe(200);
      expect(b.status, b.text).toBe(409);
      if (ordering === 'loss-first') {
        expect(errorOf(b).code).toBe('INVALID_TRANSITION');
        expect((await balance(balanceId)).quantity).toBe(6);
        expect((await w.mgr.task(task.id)).confirmed).toBe(0);
      } else {
        expect(errorOf(b).code).toBe('STALE_VERSION');
        expect((await balance(balanceId)).quantity).toBe(9);
        expect((await w.mgr.task(task.id)).confirmed).toBe(1);
      }
    } finally { await release(barrier, 'rollback'); }
  });

});
