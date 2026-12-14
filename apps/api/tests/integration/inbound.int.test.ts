import { assigneeListSchema, balanceListSchema, exceptionSchema, inboundOrderSummarySchema, inventorySummarySchema, taskSchema } from '@wms/contracts';
import type { DataSource } from 'typeorm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createDataSource } from '../../src/db/data-source.js';
import { errorOf } from '../helpers/app.js';
import { createTestDataSource, isolatedTestUrl } from '../helpers/database.js';
import {
  acceptAll,
  destinationOf,
  INBOUND_INVARIANTS,
  loadOf,
  receiveInFull,
  resultOf,
  setupInboundWorld,
  type InboundWorld,
} from '../helpers/inbound.js';
import { expectInventoryInvariants } from '../helpers/inventory-oracle.js';

/**
 * INBOUND workflow against real PostgreSQL through the HTTP API (FR-002–FR-004, BP-11–BP-15,
 * D-034/D-035): expectations, scanner-style receipt, QC, directed putaway, partial and short
 * receipts, unexpected and unidentified goods, removal and the read models. The inventory oracle
 * with the inbound checks runs after every scenario.
 */
describe('inbound workflow', () => {
  let runtime: DataSource;
  let owner: DataSource;
  let w: InboundWorld;

  beforeAll(async () => {
    runtime = createDataSource({ url: isolatedTestUrl('TEST_DATABASE_URL'), ssl: false, poolMax: 10 }, 'wms-test-inbound');
    owner = createTestDataSource('migrator');
    await Promise.all([runtime.initialize(), owner.initialize()]);
  });
  afterAll(async () => {
    await Promise.all([runtime.destroy(), owner.destroy()]);
  });
  beforeEach(async () => {
    w = await setupInboundWorld(runtime, owner);
  });

  const count = async (table: string) => (await owner.query<{ n: number }[]>(`SELECT count(*)::int AS n FROM wms.${table}`))[0]!.n;
  const lineOf = async (lineId: string) =>
    (await owner.query<{ received: number; closed_short: number }[]>(`SELECT received, closed_short FROM wms.inbound_lines WHERE id = $1`, [lineId]))[0];
  const balanceOf = async (balanceId: string) =>
    (
      await owner.query<{ quantity: number; condition: string; location_id: string; lot_id: string }[]>(
        `SELECT quantity, condition, location_id, lot_id FROM wms.inventory_balances WHERE id = $1`,
        [balanceId],
      )
    )[0];
  const expectInvariants = () => expectInventoryInvariants(owner, INBOUND_INVARIANTS);
  const milkOrder = (code: string, expected = 100, assignee: string | null = null) =>
    w.mgr.order({
      code,
      expectedDate: '2026-12-15',
      receivingLocationId: w.rcv.id,
      lines: [{ skuId: w.milk.id, expectedQuantity: expected }],
      receiptAssigneeUserId: assignee ?? w.fixtures.workerId,
    });

  it('AT-01 inbound demo: expect 100, receive 90 in two batches (10 outstanding), QC 80 accepted / 10 held, ambient refused, 80 stored chilled', async () => {
    const order = await milkOrder('IN-MILK-1');
    expect(order).toMatchObject({ code: 'IN-MILK-1', status: 'EXPECTED', expected: 100, received: 0, closedShort: 0 });
    // The pending receipt is a claim on the dock (BP-01).
    expect(await loadOf(w, w.rcv.id)).toMatchObject({ pendingIncomingUnits: 100, physicalUnits: 0 });

    // Worker sees the receipt task in their queue, starts it and receives by scanning.
    const queue = await w.wrk.tasks('?status=ACTIVE');
    expect(queue.items).toHaveLength(1);
    const receipt = queue.items[0]!;
    expect(receipt).toMatchObject({ type: 'RECEIPT', status: 'OPEN', remaining: 100, inbound: { orderCode: 'IN-MILK-1', expected: 100 } });
    await w.wrk.startTask(receipt.id);
    const first = await w.wrk.confirmTask(receipt.id, {
      type: 'RECEIPT',
      quantity: 50,
      locationScan: ' rcv-1 ',
      skuScan: '8901234567890',
      batchCode: 'b1',
      expiryDate: '2026-12-30',
    });
    w.clock.set('2026-12-15T06:30:00.000Z');
    const second = await w.wrk.confirmTask(receipt.id, {
      type: 'RECEIPT',
      quantity: 40,
      locationScan: 'RCV-1',
      skuScan: 'MILK',
      batchCode: 'B2',
      expiryDate: '2027-01-05',
    });
    expect(first.task).toMatchObject({ status: 'IN_PROGRESS', confirmed: 50, remaining: 50 });
    expect(second.task).toMatchObject({ status: 'IN_PROGRESS', confirmed: 90, remaining: 10 });
    // One immutable receipt layer per receipt event, with the line, batch, expiry and receipt time.
    const lots = await owner.query<{ id: string; batch_code: string; expiry_date: string; received_at: Date; inbound_line_id: string }[]>(
      `SELECT id, batch_code, to_char(expiry_date, 'YYYY-MM-DD') AS expiry_date, received_at, inbound_line_id FROM wms.lots ORDER BY received_at`,
    );
    expect(lots.map((lot) => [lot.batch_code, lot.expiry_date, lot.received_at.toISOString()])).toEqual([
      ['B1', '2026-12-30', '2026-12-15T06:00:00.000Z'],
      ['B2', '2027-01-05', '2026-12-15T06:30:00.000Z'],
    ]);
    const b1 = await destinationOf(owner, first.movementIds[0]!);
    const b2 = await destinationOf(owner, second.movementIds[0]!);
    expect(await balanceOf(b1)).toMatchObject({ quantity: 50, condition: 'PENDING_QC', location_id: w.rcv.id });

    // 90 of 100 have arrived: 10 stay outstanding (the expectation stays open, the dock claim stays).
    expect(await w.mgr.detail(order.id)).toMatchObject({ status: 'RECEIVING', expected: 100, received: 90, closedShort: 0 });
    expect((await loadOf(w, w.rcv.id))).toMatchObject({ pendingIncomingUnits: 10, physicalUnits: 90 });

    // QC: batch 1 → 40 accepted, 10 held; batch 2 → 40 accepted.
    const qc1 = await w.mgr.qcTask(b1, 50, w.fixtures.workerId);
    await w.wrk.startTask(qc1.id);
    const inspected = await w.wrk.confirmTask(qc1.id, {
      type: 'QC',
      locationScan: 'RCV-1',
      skuScan: 'MILK',
      batchScan: 'B1',
      accepted: 40,
      held: 10,
      rejected: 0,
    });
    expect(inspected.task).toMatchObject({ status: 'COMPLETED', confirmed: 50 });
    const b1Accepted = await destinationOf(owner, inspected.movementIds[0]!);
    const b1Held = await destinationOf(owner, inspected.movementIds[1]!);
    expect(await balanceOf(b1Held)).toMatchObject({ quantity: 10, condition: 'QC_HOLD' });
    const b2Accepted = await acceptAll(w, owner, b2, 40, 'MILK', 'B2');

    // Directed putaway: the suggestions show chilled storage valid and ambient refused with its reason.
    const destinations = await w.mgr.destinations(b1Accepted, 40);
    expect(destinations.items.map((d) => [d.locationCode, d.accepted, d.refusal?.code ?? null])).toEqual([
      ['C-1', true, null],
      ['C-2', true, null],
      ['A-1', false, 'INCOMPATIBLE_LOCATION'],
    ]);
    const ambient = await w.mgr.createPutawayTask({ sourceBalanceId: b1Accepted, quantity: 40, destinationLocationId: w.ambient.id, assigneeUserId: null });
    expect(ambient.status).toBe(409);
    expect(errorOf(ambient).code).toBe('INCOMPATIBLE_LOCATION');

    const put1 = await w.mgr.putawayTask(b1Accepted, 40, w.cold1.id, w.fixtures.workerId);
    const put2 = await w.mgr.putawayTask(b2Accepted, 40, w.cold1.id, w.fixtures.workerId);
    expect((await loadOf(w, w.cold1.id))).toMatchObject({ pendingIncomingUnits: 80, physicalUnits: 0 });
    for (const [task, batch] of [
      [put1, 'B1'],
      [put2, 'B2'],
    ] as const) {
      await w.wrk.startTask(task.id);
      const moved = await w.wrk.confirmTask(task.id, {
        type: 'PUTAWAY',
        quantity: 40,
        sourceLocationScan: 'RCV-1',
        skuScan: '8901234567890',
        batchScan: batch,
        destinationLocationScan: 'C-1',
      });
      expect(moved.task).toMatchObject({ status: 'COMPLETED', confirmed: 40 });
    }
    expect((await loadOf(w, w.cold1.id))).toMatchObject({ pendingIncomingUnits: 0, physicalUnits: 80 });

    // Stock: 80 accepted in chilled storage in two layers keeping their receipt time; 10 on hold at the dock.
    const balances = balanceListSchema.parse((await w.catalog.get(`/inventory/balances?skuId=${w.milk.id}`)).body);
    expect(
      balances.items
        .map((b) => [b.locationCode, b.batchCode, b.condition, b.quantity])
        .sort((a, b) => String(a).localeCompare(String(b))),
    ).toEqual([
      ['C-1', 'B1', 'ACCEPTED', 40],
      ['C-1', 'B2', 'ACCEPTED', 40],
      ['RCV-1', 'B1', 'QC_HOLD', 10],
    ]);
    const movements = await owner.query<{ type: string; n: number; units: number }[]>(
      `SELECT type, count(*)::int AS n, sum(quantity)::int AS units FROM wms.inventory_movements GROUP BY type ORDER BY type`,
    );
    expect(movements).toEqual([
      { type: 'PUTAWAY', n: 2, units: 80 },
      { type: 'QC', n: 3, units: 90 },
      { type: 'RECEIPT', n: 2, units: 90 },
    ]);
    expect(await count('lots')).toBe(2);

    // The expectation's detail traces the receipts, the stock that came from them and every task.
    const detail = await w.mgr.detail(order.id);
    expect(detail).toMatchObject({ status: 'RECEIVING', lines: [{ expected: 100, received: 90, closedShort: 0 }] });
    expect(detail.receipts.map((r) => [r.batchCode, r.quantity])).toEqual([
      ['B1', 50],
      ['B2', 40],
    ]);
    expect(detail.stock.map((s) => [s.locationCode, s.batchCode, s.condition, s.quantity]).sort()).toEqual([
      ['C-1', 'B1', 'ACCEPTED', 40],
      ['C-1', 'B2', 'ACCEPTED', 40],
      ['RCV-1', 'B1', 'QC_HOLD', 10],
    ]);
    expect(detail.tasks.map((t) => t.type).sort()).toEqual(['PUTAWAY', 'PUTAWAY', 'QC', 'QC', 'RECEIPT']);
    await expectInvariants();
  });

  it('partial receipts: excess over the remainder is refused, the manager can resume after a report, and a full receipt completes the line', async () => {
    const order = await milkOrder('IN-PART', 30);
    const detail = await w.mgr.detail(order.id);
    const taskId = detail.lines[0]!.receiptTaskId;
    const receipt = (quantity: number, batch: string) => ({
      type: 'RECEIPT' as const,
      quantity,
      locationScan: 'RCV-1',
      skuScan: 'MILK',
      batchCode: batch,
      expiryDate: '2027-01-10',
    });

    // Not started yet.
    const early = await w.wrk.confirm(taskId, receipt(10, 'B1'));
    expect([early.status, errorOf(early).code]).toEqual([409, 'INVALID_TRANSITION']);
    await w.wrk.startTask(taskId);
    expect((await w.wrk.start(taskId)).status).toBe(409);
    await w.wrk.confirmTask(taskId, receipt(10, 'B1'));
    expect((await w.mgr.detail(order.id)).status).toBe('RECEIVING');

    const before = await count('inventory_movements');
    const excess = await w.wrk.confirm(taskId, receipt(21, 'B1'));
    expect(excess.status).toBe(409);
    expect(errorOf(excess)).toMatchObject({ code: 'QUANTITY_EXCEEDS_REMAINING', details: { remaining: 20, requested: 21 } });
    expect(await count('inventory_movements')).toBe(before);

    // A discrepancy pauses the task; RESUME (manager) continues it; the report stays in history.
    await w.wrk.reportException(taskId, 'Pallet 2 delayed', null);
    const paused = await w.wrk.confirm(taskId, receipt(5, 'B1'));
    expect([paused.status, errorOf(paused).code]).toEqual([409, 'INVALID_TRANSITION']);
    const [discrepancy] = (await w.mgr.exceptions('?status=OPEN')).items;
    expect(discrepancy).toMatchObject({ type: 'TASK_DISCREPANCY', task: { id: taskId } });
    const ack = await w.mgr.resolve(discrepancy!.id, 'ACKNOWLEDGED', 'wrong outcome');
    expect([ack.status, errorOf(ack).code]).toEqual([400, 'VALIDATION_FAILED']);
    expect((await w.mgr.resolve(discrepancy!.id, 'RESUME', 'Pallet arrived')).status).toBe(200);
    expect(await w.mgr.task(taskId)).toMatchObject({ status: 'IN_PROGRESS', openException: null });

    const done = await w.wrk.confirmTask(taskId, receipt(20, 'B2'));
    expect(done.task).toMatchObject({ status: 'COMPLETED', confirmed: 30, remaining: 0 });
    expect((await w.mgr.detail(order.id)).status).toBe('RECEIVED');
    const after = await w.wrk.confirm(taskId, receipt(1, 'B2'));
    expect(after.status).toBe(409);
    // A fully received expectation closes without a reason and without closing anything short.
    const closed = resultOf(await w.mgr.closeOrder(order.id, null), inboundOrderSummarySchema);
    expect(closed).toMatchObject({ status: 'CLOSED', received: 30, closedShort: 0 });
    expect((await w.mgr.closeOrder(order.id, 'again')).status).toBe(409);
    await expectInvariants();
  });

  it('close short: an unstarted line is cancelled, a reported line closed short, an in-progress line blocks the close', async () => {
    const order = await w.mgr.order({
      code: 'IN-MIX',
      expectedDate: '2026-12-16',
      receivingLocationId: w.rcv.id,
      lines: [
        { skuId: w.milk.id, expectedQuantity: 20 },
        { skuId: w.rice.id, expectedQuantity: 15 },
      ],
      receiptAssigneeUserId: w.fixtures.workerId,
    });
    const [milkLine, riceLine] = (await w.mgr.detail(order.id)).lines;
    await w.wrk.startTask(milkLine!.receiptTaskId);
    await w.wrk.confirmTask(milkLine!.receiptTaskId, {
      type: 'RECEIPT',
      quantity: 12,
      locationScan: 'RCV-1',
      skuScan: 'MILK',
      batchCode: 'B7',
      expiryDate: '2027-01-10',
    });
    const blocked = await w.mgr.closeOrder(order.id, 'end of day');
    expect([blocked.status, errorOf(blocked).code]).toEqual([409, 'INVALID_TRANSITION']);
    // Receipt tasks are never cancelled directly: the expectation is closed instead.
    const cancel = await w.mgr.cancel(riceLine!.receiptTaskId, 'not needed');
    expect([cancel.status, errorOf(cancel).code]).toEqual([409, 'INVALID_TRANSITION']);

    // The manager may close short a reported task directly (task.close-short) ...
    await w.wrk.reportException(milkLine!.receiptTaskId, 'Only 12 on the truck', 12);
    const short = await w.mgr.closeShort(milkLine!.receiptTaskId, 'Supplier will not send the rest');
    expect(resultOf(short, taskSchema)).toMatchObject({ status: 'COMPLETED', confirmed: 12, closedShort: 8 });
    expect(await lineOf(milkLine!.id)).toEqual({ received: 12, closed_short: 8 });
    // ... and closing the expectation cancels the unstarted rice receipt.
    // Closing anything short needs a reason.
    expect(errorOf(await w.mgr.closeOrder(order.id, null)).code).toBe('VALIDATION_FAILED');
    const closed = resultOf(await w.mgr.closeOrder(order.id, 'Rice cancelled by supplier'), inboundOrderSummarySchema);
    expect(closed).toMatchObject({ status: 'CLOSED', expected: 35, received: 12, closedShort: 23 });
    expect(await w.mgr.task(riceLine!.receiptTaskId)).toMatchObject({ status: 'CANCELLED' });
    expect(await lineOf(riceLine!.id)).toEqual({ received: 0, closed_short: 15 });
    const audit = await owner.query<{ action: string }[]>(`SELECT action FROM wms.audit_events WHERE entity_id = $1 ORDER BY created_at, action`, [order.id]);
    expect(audit.map((a) => a.action).sort()).toEqual(['inbound.close', 'inbound.create']);
    // Closed: no more receipts or reports on it.
    const late = await w.mgr.reportUnexpected(order.id, { disposition: 'NOT_ACCEPTED', quantity: 1, skuScan: null, description: 'late box' });
    expect(late.status).toBe(409);
    await expectInvariants();
  });

  it('expectation validation: receiving location type, dock capacity claims, duplicate codes and SKUs, inactive SKU', async () => {
    const base = { expectedDate: '2026-12-15', receiptAssigneeUserId: null };
    const notDock = await w.mgr.createOrder({ ...base, code: 'IN-X', receivingLocationId: w.cold1.id, lines: [{ skuId: w.milk.id, expectedQuantity: 1 }] });
    expect([notDock.status, errorOf(notDock).code]).toEqual([400, 'VALIDATION_FAILED']);
    const dupSku = await w.mgr.createOrder({
      ...base,
      code: 'IN-X',
      receivingLocationId: w.rcv.id,
      lines: [
        { skuId: w.milk.id, expectedQuantity: 1 },
        { skuId: w.milk.id, expectedQuantity: 2 },
      ],
    });
    expect(dupSku.status).toBe(400);

    // A capacity-limited dock: expectations claim it, so the second one no longer fits (BP-01).
    const smallDock = await w.catalog.location(w.zone.id, 'RCV-S', { type: 'RECEIVING', unitCapacity: 50 });
    expect((await w.mgr.createOrder({ ...base, code: 'IN-A', receivingLocationId: smallDock.id, lines: [{ skuId: w.rice.id, expectedQuantity: 40 }] })).status).toBe(201);
    const full = await w.mgr.createOrder({ ...base, code: 'IN-B', receivingLocationId: smallDock.id, lines: [{ skuId: w.rice.id, expectedQuantity: 11 }] });
    expect([full.status, errorOf(full).code]).toEqual([409, 'CAPACITY_EXCEEDED']);
    // Chilled milk cannot be expected at a dock without the capability.
    const warm = await w.mgr.createOrder({ ...base, code: 'IN-C', receivingLocationId: smallDock.id, lines: [{ skuId: w.milk.id, expectedQuantity: 1 }] });
    expect([warm.status, errorOf(warm).code]).toEqual([409, 'INCOMPATIBLE_LOCATION']);
    const dupCode = await w.mgr.createOrder({ ...base, code: 'in-a', receivingLocationId: w.rcv.id, lines: [{ skuId: w.rice.id, expectedQuantity: 1 }] });
    expect([dupCode.status, errorOf(dupCode).code]).toEqual([409, 'ALREADY_EXISTS']);
    expect(await count('inbound_orders')).toBe(1);
    await expectInvariants();
  });

  it('receipt metadata: tracked SKUs need batch and expiry, untracked refuse them, one expiry per batch; nothing written on refusal', async () => {
    const order = await milkOrder('IN-META', 20);
    const taskId = (await w.mgr.detail(order.id)).lines[0]!.receiptTaskId;
    await w.wrk.startTask(taskId);
    const confirm = (batchCode: string | null, expiryDate: string | null) =>
      w.wrk.confirm(taskId, { type: 'RECEIPT', quantity: 5, locationScan: 'RCV-1', skuScan: 'MILK', batchCode, expiryDate });
    expect((await confirm(null, '2027-01-01')).status).toBe(400);
    expect((await confirm('B1', null)).status).toBe(400);
    expect((await confirm('B1', '2027-01-01')).status).toBe(200);
    const conflict = await confirm('B1', '2027-02-01');
    expect([conflict.status, errorOf(conflict).code]).toEqual([409, 'TRACKING_CONFLICT']);
    expect(await count('lots')).toBe(1);
    expect(await w.mgr.task(taskId)).toMatchObject({ confirmed: 5 });

    const rice = await w.mgr.order({
      code: 'IN-RICE',
      expectedDate: '2026-12-15',
      receivingLocationId: w.rcv.id,
      lines: [{ skuId: w.rice.id, expectedQuantity: 5 }],
      receiptAssigneeUserId: w.fixtures.workerId,
    });
    const riceTask = (await w.mgr.detail(rice.id)).lines[0]!.receiptTaskId;
    await w.wrk.startTask(riceTask);
    const tracked = await w.wrk.confirm(riceTask, { type: 'RECEIPT', quantity: 5, locationScan: 'RCV-1', skuScan: 'RICE', batchCode: 'X', expiryDate: null });
    expect(tracked.status).toBe(400);
    await expectInvariants();
  });

  it('QC: hold release by re-inspection, rejection, and authorized removal of rejected stock only', async () => {
    const received = await receiveInFull(w, owner, { skuId: w.milk.id, skuScan: 'MILK', quantity: 30, batchCode: 'B1', expiryDate: '2027-01-10' });
    const qc = await w.mgr.qcTask(received.balanceId, 30, w.fixtures.workerId);
    await w.wrk.startTask(qc.id);
    const zero = await w.wrk.confirm(qc.id, { type: 'QC', locationScan: 'RCV-1', skuScan: 'MILK', batchScan: 'B1', accepted: 0, held: 0, rejected: 0 });
    expect(zero.status).toBe(400);
    const over = await w.wrk.confirm(qc.id, { type: 'QC', locationScan: 'RCV-1', skuScan: 'MILK', batchScan: 'B1', accepted: 20, held: 6, rejected: 5 });
    expect(errorOf(over).code).toBe('QUANTITY_EXCEEDS_REMAINING');
    // Partial inspection: 10 now, 20 later.
    const part = await w.wrk.confirmTask(qc.id, { type: 'QC', locationScan: 'RCV-1', skuScan: 'MILK', batchScan: 'B1', accepted: 5, held: 5, rejected: 0 });
    expect(part.task).toMatchObject({ status: 'IN_PROGRESS', confirmed: 10, remaining: 20 });
    const rest = await w.wrk.confirmTask(qc.id, { type: 'QC', locationScan: 'RCV-1', skuScan: 'MILK', batchScan: 'B1', accepted: 15, held: 0, rejected: 5 });
    expect(rest.task).toMatchObject({ status: 'COMPLETED', confirmed: 30 });
    const held = await destinationOf(owner, part.movementIds[1]!);
    const rejected = await destinationOf(owner, rest.movementIds[1]!);
    expect(await balanceOf(held)).toMatchObject({ quantity: 5, condition: 'QC_HOLD' });
    expect(await balanceOf(rejected)).toMatchObject({ quantity: 5, condition: 'REJECTED' });
    expect(await balanceOf(received.balanceId)).toMatchObject({ quantity: 0 });

    // Re-inspect the hold: 3 released, 2 stay on hold (those units do not move).
    const release = await w.mgr.qcTask(held, 5, w.fixtures.workerId);
    await w.wrk.startTask(release.id);
    const released = await w.wrk.confirmTask(release.id, { type: 'QC', locationScan: 'RCV-1', skuScan: 'MILK', batchScan: 'B1', accepted: 3, held: 2, rejected: 0 });
    expect(released.movementIds).toHaveLength(1);
    expect(await balanceOf(held)).toMatchObject({ quantity: 2, condition: 'QC_HOLD' });

    // QC only applies to pending or held stock; removal only to rejected or restricted stock.
    const accepted = await destinationOf(owner, part.movementIds[0]!);
    expect(errorOf(await w.mgr.createQcTask({ sourceBalanceId: accepted, quantity: 1, assigneeUserId: null })).code).toBe('INVALID_TRANSITION');
    expect(errorOf(await w.mgr.removeStock(accepted, 1, 'damaged')).code).toBe('INVALID_TRANSITION');
    expect(errorOf(await w.mgr.removeStock(rejected, 6, 'returned to supplier')).code).toBe('INSUFFICIENT_STOCK');
    const removed = await w.mgr.removeStock(rejected, 5, 'Returned to supplier on the same truck');
    expect(removed.status).toBe(200);
    expect(await balanceOf(rejected)).toMatchObject({ quantity: 0 });
    const [audit] = await owner.query<{ after: Record<string, unknown> }[]>(`SELECT after FROM wms.audit_events WHERE action = 'stock.remove'`);
    expect(audit?.after).toMatchObject({ removed: 5, reason: 'Returned to supplier on the same truck', quantity: 0 });
    await expectInvariants();
  });

  it('cancelling an unstarted QC or putaway task releases its claims', async () => {
    const received = await receiveInFull(w, owner, { skuId: w.rice.id, skuScan: 'RICE', quantity: 10 });
    const qc = await w.mgr.qcTask(received.balanceId, 10, null);
    expect(errorOf(await w.mgr.createQcTask({ sourceBalanceId: received.balanceId, quantity: 1, assigneeUserId: null })).code).toBe('INSUFFICIENT_STOCK');
    expect((await w.mgr.cancel(qc.id, 'Re-plan inspection')).status).toBe(200);
    const accepted = await acceptAll(w, owner, received.balanceId, 10, 'RICE', null);
    const put = await w.mgr.putawayTask(accepted, 10, w.ambient.id, w.fixtures.workerId);
    expect((await loadOf(w, w.ambient.id))).toMatchObject({ pendingIncomingUnits: 10 });
    await w.wrk.startTask(put.id);
    // Started tasks are not cancelled; an unassigned OPEN one is.
    expect(errorOf(await w.mgr.cancel(put.id, 'stop')).code).toBe('INVALID_TRANSITION');
    await w.wrk.reportException(put.id, 'Aisle blocked by a forklift', null);
    const short = await w.mgr.closeShort(put.id, 'Re-plan to another location');
    expect(resultOf(short, taskSchema)).toMatchObject({ status: 'COMPLETED', confirmed: 0, closedShort: 10 });
    expect((await loadOf(w, w.ambient.id))).toMatchObject({ pendingIncomingUnits: 0 });
    const again = await w.mgr.putawayTask(accepted, 10, w.ambient.id, null);
    expect(again.status).toBe('OPEN');
    await expectInvariants();
  });

  it('unexpected goods: not accepted is a record only; accepted is restricted, outside the line, ineligible, and leaves by removal', async () => {
    const order = await milkOrder('IN-UNX', 10);
    const taskId = (await w.mgr.detail(order.id)).lines[0]!.receiptTaskId;
    // The assigned worker may report once they are receiving this delivery.
    const early = await w.wrk.reportUnexpected(order.id, { disposition: 'NOT_ACCEPTED', quantity: 2, skuScan: null, description: 'crate' });
    expect([early.status, errorOf(early).code]).toEqual([403, 'FORBIDDEN']);
    await w.wrk.startTask(taskId);
    const refused = await w.wrk.unexpected(order.id, { disposition: 'NOT_ACCEPTED', quantity: 2, skuScan: 'RICE', description: 'Two rice sacks not ordered; refused' });
    expect(refused).toMatchObject({ type: 'UNEXPECTED_GOODS', status: 'OPEN', balance: null, observed: { skuCode: 'RICE', quantity: 2 } });
    expect(await count('inventory_movements')).toBe(0);
    expect((await w.mgr.resolve(refused.id, 'ACKNOWLEDGED', 'Driver took them back')).status).toBe(200);

    const unknownSku = await w.wrk.reportUnexpected(order.id, { disposition: 'ACCEPTED', quantity: 4, skuScan: 'NOPE', batchCode: null, expiryDate: null, note: null });
    expect(errorOf(unknownSku).code).toBe('IDENTITY_MISMATCH');
    const accepted = await w.wrk.unexpected(order.id, { disposition: 'ACCEPTED', quantity: 4, skuScan: 'RICE', batchCode: null, expiryDate: null, note: 'Extra rice' });
    expect(accepted).toMatchObject({ status: 'OPEN', balance: { skuCode: 'RICE', condition: 'RESTRICTED', quantity: 4, locationCode: 'RCV-1' } });
    // Excess never increases the expected or received quantities.
    expect(await w.mgr.detail(order.id)).toMatchObject({ expected: 10, received: 0, lines: [{ expected: 10, received: 0 }] });
    const summary = inventorySummarySchema.parse((await w.catalog.get(`/inventory/summary?skuId=${w.rice.id}`)).body).skus[0];
    expect(summary).toMatchObject({ physical: 4, restricted: 4, eligible: 0, available: 0 });
    // Restricted stock is not QC'd or put away; only an authorized removal takes it out.
    const balanceId = accepted.balance!.id;
    expect(errorOf(await w.mgr.createQcTask({ sourceBalanceId: balanceId, quantity: 1, assigneeUserId: null })).code).toBe('INVALID_TRANSITION');
    expect(errorOf(await w.mgr.createPutawayTask({ sourceBalanceId: balanceId, quantity: 1, destinationLocationId: w.ambient.id, assigneeUserId: null })).code).toBe('INVALID_TRANSITION');
    expect((await w.mgr.removeStock(balanceId, 1, 'Returned to supplier')).status).toBe(200);
    expect(exceptionSchema.parse((await w.mgr.get(`/exceptions/${accepted.id}`)).body)).toMatchObject({ status: 'OPEN' });
    expect((await w.mgr.removeStock(balanceId, 3, 'Returned to supplier')).status).toBe(200);
    expect(exceptionSchema.parse((await w.mgr.get(`/exceptions/${accepted.id}`)).body)).toMatchObject({ status: 'RESOLVED', resolution: { outcome: 'REMOVED' } });
    await expectInvariants();
  });

  it('unidentified goods: restricted custody with occupancy and arrival age; identify 3, remove 2; never silently dropped', async () => {
    const order = await milkOrder('IN-UNID', 10);
    const unid = await w.mgr.unexpected(order.id, { disposition: 'UNIDENTIFIED', quantity: 5, identifiers: ['XJ-77'], description: 'Unlabelled chilled cartons' });
    expect(unid).toMatchObject({ type: 'UNIDENTIFIED_GOODS', unidentified: { quantity: 5, identified: 0, removed: 0, remaining: 5 }, arrivalAt: '2026-12-15T06:00:00.000Z' });
    // A scanned identifier that names a catalogued SKU is not unidentified.
    const known = await w.mgr.reportUnexpected(order.id, { disposition: 'UNIDENTIFIED', quantity: 1, identifiers: ['8901234567890'], description: 'x' });
    expect(known.status).toBe(400);
    // Occupancy counts the custody (and its weight is unknown).
    expect((await loadOf(w, w.rcv.id))).toMatchObject({ unidentifiedUnits: 5, effectiveWeightG: null });
    // Cannot resolve while units remain.
    expect(errorOf(await w.mgr.resolve(unid.id, 'ACKNOWLEDGED', 'done')).code).toBe('INVALID_TRANSITION');

    w.clock.set('2026-12-16T09:00:00.000Z');
    const identified = await w.mgr.identify(unid.id, { skuId: w.milk.id, batchCode: 'B9', expiryDate: '2027-01-20', quantity: 3 });
    expect(resultOf(identified, exceptionSchema)).toMatchObject({ status: 'OPEN', unidentified: { identified: 3, remaining: 2 } });
    const [layer] = await owner.query<{ origin: string; received_at: Date; condition: string; quantity: number }[]>(
      `SELECT lt.origin, lt.received_at, b.condition, b.quantity FROM wms.lots lt JOIN wms.inventory_balances b ON b.lot_id = lt.id
        WHERE lt.provenance_exception_id = $1`,
      [unid.id],
    );
    // D-035: the identified layer keeps the arrival time and stays restricted.
    expect(layer).toMatchObject({ origin: 'IDENTIFICATION', condition: 'RESTRICTED', quantity: 3 });
    expect(layer!.received_at.toISOString()).toBe('2026-12-15T06:00:00.000Z');
    // Identification needs all mandatory tracking metadata (D-035).
    expect((await w.mgr.identify(unid.id, { skuId: w.milk.id, batchCode: null, expiryDate: '2027-01-20', quantity: 1 })).status).toBe(400);
    expect(errorOf(await w.mgr.removeUnidentified(unid.id, 3, 'too many')).code).toBe('INSUFFICIENT_STOCK');
    const removed = await w.mgr.removeUnidentified(unid.id, 2, 'Destroyed: unidentifiable and unsafe');
    expect(resultOf(removed, exceptionSchema)).toMatchObject({
      status: 'RESOLVED',
      unidentified: { quantity: 5, identified: 3, removed: 2, remaining: 0 },
      resolution: { outcome: 'ALL_UNITS_RECONCILED' },
    });
    expect((await loadOf(w, w.rcv.id))).toMatchObject({ unidentifiedUnits: 0, physicalUnits: 3 });
    expect(errorOf(await w.mgr.identify(unid.id, { skuId: w.rice.id, batchCode: null, expiryDate: null, quantity: 1 })).code).toBe('INVALID_TRANSITION');
    await expectInvariants();
  });

  it('unidentified intake respects the dock: unit capacity and (fail-closed) weight limits', async () => {
    const limited = await w.catalog.location(w.zone.id, 'RCV-W', { type: 'RECEIVING', unitCapacity: 20, maxWeightG: 100_000 });
    const order = await w.mgr.order({
      code: 'IN-W',
      expectedDate: '2026-12-15',
      receivingLocationId: limited.id,
      lines: [{ skuId: w.rice.id, expectedQuantity: 15 }],
      receiptAssigneeUserId: null,
    });
    const weight = await w.mgr.reportUnexpected(order.id, { disposition: 'UNIDENTIFIED', quantity: 1, identifiers: [], description: 'box' });
    expect([weight.status, errorOf(weight).code]).toEqual([409, 'WEIGHT_UNKNOWN']);
    const unitsOnly = await w.catalog.location(w.zone.id, 'RCV-U', { type: 'RECEIVING', unitCapacity: 20 });
    const order2 = await w.mgr.order({
      code: 'IN-U',
      expectedDate: '2026-12-15',
      receivingLocationId: unitsOnly.id,
      lines: [{ skuId: w.rice.id, expectedQuantity: 15 }],
      receiptAssigneeUserId: null,
    });
    const capacity = await w.mgr.reportUnexpected(order2.id, { disposition: 'UNIDENTIFIED', quantity: 6, identifiers: [], description: 'boxes' });
    expect([capacity.status, errorOf(capacity).code]).toEqual([409, 'CAPACITY_EXCEEDED']);
    expect((await w.mgr.reportUnexpected(order2.id, { disposition: 'UNIDENTIFIED', quantity: 5, identifiers: [], description: 'boxes' })).status).toBe(201);
    expect(await count('exceptions')).toBe(1);
    await expectInvariants();
  });

  it('putaway rules: storage only, single SKU incl. pending, capacity with pending incoming, weight (AT-04, AT-23), blocked locations', async () => {
    const milk = await receiveInFull(w, owner, { skuId: w.milk.id, skuScan: 'MILK', quantity: 60, batchCode: 'B1', expiryDate: '2027-01-10' });
    const milkAccepted = await acceptAll(w, owner, milk.balanceId, 60, 'MILK', 'B1');
    const rice = await receiveInFull(w, owner, { skuId: w.rice.id, skuScan: 'RICE', quantity: 10 });
    const riceAccepted = await acceptAll(w, owner, rice.balanceId, 10, 'RICE', null);
    const putaway = (source: string, quantity: number, destination: string) =>
      w.mgr.createPutawayTask({ sourceBalanceId: source, quantity, destinationLocationId: destination, assigneeUserId: w.fixtures.workerId });
    const codeOf = async (res: ReturnType<typeof putaway>) => errorOf(await res).code;

    expect(await codeOf(putaway(milkAccepted, 1, w.rcv.id))).toBe('INCOMPATIBLE_LOCATION');
    expect((await putaway(milkAccepted, 50, w.cold1.id)).status).toBe(201);
    // C-1 expects milk: rice is refused even though nothing is physically there yet.
    const riceCold = await w.catalog.location(w.zone.id, 'C-3', { capabilities: ['CHILLED'], unitCapacity: 5 });
    expect(await codeOf(putaway(riceAccepted, 1, w.cold1.id))).toBe('MIXED_SKU');
    expect(await codeOf(putaway(riceAccepted, 6, riceCold.id))).toBe('CAPACITY_EXCEEDED');
    // The source claim: 50 of 60 are already claimed.
    expect(await codeOf(putaway(milkAccepted, 11, w.cold2.id))).toBe('INSUFFICIENT_STOCK');
    // Capacity counts pending incoming: 50 claimed on C-1 (100), so 51 more do not fit.
    const more = await receiveInFull(w, owner, { skuId: w.milk.id, skuScan: 'MILK', quantity: 60, batchCode: 'B2', expiryDate: '2027-01-12' });
    const moreAccepted = await acceptAll(w, owner, more.balanceId, 60, 'MILK', 'B2');
    expect(await codeOf(putaway(moreAccepted, 51, w.cold1.id))).toBe('CAPACITY_EXCEEDED');
    expect((await putaway(moreAccepted, 50, w.cold1.id)).status).toBe(201);

    // AT-23: weight limits with unknown SKU weight fail closed; known weight is enforced.
    const heavy = await w.catalog.location(w.zone.id, 'H-1', { maxWeightG: 5_000 });
    expect(await codeOf(putaway(riceAccepted, 6, heavy.id))).toBe('WEIGHT_EXCEEDED');
    expect((await putaway(riceAccepted, 5, heavy.id)).status).toBe(201);
    const flour = await w.catalog.sku('FLOUR');
    const flourIn = await receiveInFull(w, owner, { skuId: flour.id, skuScan: 'FLOUR', quantity: 2 });
    const flourAccepted = await acceptAll(w, owner, flourIn.balanceId, 2, 'FLOUR', null);
    const light = await w.catalog.location(w.zone.id, 'H-2', { maxWeightG: 5_000 });
    expect(await codeOf(putaway(flourAccepted, 1, light.id))).toBe('WEIGHT_UNKNOWN');

    // Blocked destination: no new putaway; an existing task cannot start or confirm there (D-035).
    const task = resultOf(await putaway(flourAccepted, 2, w.ambient.id), taskSchema);
    const blocked = await w.catalog.put(`/locations/${w.ambient.id}`, {
      type: 'STORAGE',
      active: true,
      blocked: true,
      capabilities: [],
      unitCapacity: null,
      maxWeightG: null,
      spatial: w.ambient.spatial,
      expectedVersion: w.ambient.version,
    });
    expect(blocked.status).toBe(200);
    expect(errorOf(await w.wrk.start(task.id)).code).toBe('LOCATION_UNAVAILABLE');
    const ambient2 = await w.catalog.location(w.zone.id, 'A-2');
    expect(await codeOf(putaway(flourAccepted, 1, w.ambient.id))).toBe('INSUFFICIENT_STOCK');
    await w.mgr.cancel(task.id, 'Destination blocked');
    expect(await codeOf(putaway(flourAccepted, 1, w.ambient.id))).toBe('LOCATION_UNAVAILABLE');
    const started = resultOf(await putaway(flourAccepted, 2, ambient2.id), taskSchema);
    await w.wrk.startTask(started.id);
    await w.catalog.put(`/locations/${ambient2.id}`, {
      type: 'STORAGE',
      active: true,
      blocked: true,
      capabilities: [],
      unitCapacity: null,
      maxWeightG: null,
      spatial: ambient2.spatial,
      expectedVersion: ambient2.version,
    });
    const confirmBlocked = await w.wrk.confirm(started.id, {
      type: 'PUTAWAY',
      quantity: 2,
      sourceLocationScan: 'RCV-1',
      skuScan: 'FLOUR',
      batchScan: null,
      destinationLocationScan: 'A-2',
    });
    expect([confirmBlocked.status, errorOf(confirmBlocked).code]).toEqual([409, 'LOCATION_UNAVAILABLE']);
    await expectInvariants();
  });

  it('read models: expectation list and states, task queue order and filters, exceptions list', async () => {
    const a = await milkOrder('IN-A', 10);
    await w.mgr.order({
      code: 'IN-B',
      expectedDate: '2026-12-17',
      receivingLocationId: w.rcv.id,
      lines: [{ skuId: w.rice.id, expectedQuantity: 5 }],
      receiptAssigneeUserId: w.worker2Id,
    });
    expect((await w.mgr.orders()).items.map((o) => [o.code, o.status])).toEqual([
      ['IN-A', 'EXPECTED'],
      ['IN-B', 'EXPECTED'],
    ]);
    await w.mgr.closeOrder(a.id, 'Cancelled by supplier');
    expect((await w.mgr.orders('?state=OPEN')).items.map((o) => o.code)).toEqual(['IN-B']);
    expect((await w.mgr.orders('?state=CLOSED')).items.map((o) => o.code)).toEqual(['IN-A']);
    expect((await w.mgr.orders('?q=in-b')).items.map((o) => o.code)).toEqual(['IN-B']);

    // Workers see only their own tasks; managers can filter by assignee.
    expect((await w.wrk.tasks()).items.map((t) => t.inbound?.orderCode)).toEqual(['IN-A']);
    expect((await w.wrk2.tasks('?status=ACTIVE')).items.map((t) => t.inbound?.orderCode)).toEqual(['IN-B']);
    expect((await w.mgr.tasks(`?assigneeUserId=${w.worker2Id}`)).page.total).toBe(1);
    expect((await w.mgr.tasks('?mine=true')).page.total).toBe(0);
    expect((await w.mgr.tasks('?type=RECEIPT&status=CANCELLED')).items).toHaveLength(1);
    const assignees = await w.mgr.get('/tasks/assignees');
    expect(assigneeListSchema.parse(assignees.body).items.map((a) => a.displayName)).toEqual(['Second Worker', 'Test Worker', 'Test Manager']);
  });
});
