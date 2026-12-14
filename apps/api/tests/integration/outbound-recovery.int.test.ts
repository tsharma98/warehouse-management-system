import { randomUUID } from 'node:crypto';
import { commandResponseSchema, orderSchema, outboundDetailSchema, type ConfirmTaskRequest, type Order } from '@wms/contracts';
import type { DataSource } from 'typeorm';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createTestDataSource } from '../helpers/database.js';
import { setupInboundWorld, receiveInFull, acceptAll, destinationOf, INBOUND_INVARIANTS, type InboundWorld } from '../helpers/inbound.js';
import { expectInventoryInvariants } from '../helpers/inventory-oracle.js';
import { ORDER_INVARIANTS } from '../helpers/orders-oracle.js';
import { OUTBOUND_INVARIANTS } from '../helpers/outbound-oracle.js';
import { errorOf } from '../helpers/app.js';
import { holdLock, lockWaiters, release, track } from '../helpers/locks.js';
describe('OUTBOUND + RECOVERY production lifecycle', () => {
    let db: DataSource, owner: DataSource, w: InboundWorld, packing: {
        id: string;
        code: string;
    }, staging: {
        id: string;
        code: string;
    }, quarantine: {
        id: string;
        code: string;
    };
    beforeAll(async () => { db = createTestDataSource('runtime'); owner = createTestDataSource('migrator'); await Promise.all([db.initialize(), owner.initialize()]); });
    afterAll(async () => { await Promise.all([db.destroy(), owner.destroy()]); });
    beforeEach(async () => { w = await setupInboundWorld(db, owner); packing = await w.catalog.location(w.zone.id, 'PACK', { type: 'PACKING', capabilities: ['CHILLED'], unitCapacity: 100 }); staging = await w.catalog.location(w.zone.id, 'STAGE', { type: 'STAGING', capabilities: ['CHILLED'], unitCapacity: 100 }); quarantine = await w.catalog.location(w.zone.id, 'QUAR', { type: 'QUARANTINE', capabilities: ['CHILLED'] }); });
    const invariants = () => expectInventoryInvariants(owner, [...INBOUND_INVARIANTS, ...ORDER_INVARIANTS, ...OUTBOUND_INVARIANTS]);
    afterEach(invariants);
    const post = (path: string, body: unknown, key?: string) => w.mgr.post(path, body, key);
    const current = async (id: string) => orderSchema.parse((await w.mgr.get(`/orders/${id}`)).body);
    const detail = async (id: string) => outboundDetailSchema.parse((await w.mgr.get(`/orders/${id}/outbound`)).body);
    async function stored(n = 10, milk = false) { const sku = milk ? w.milk : w.rice; const r = await receiveInFull(w, owner, { skuId: sku.id, skuScan: sku.code, quantity: n, ...(milk ? { batchCode: 'B1', expiryDate: '2026-12-16' } : {}) }); const a = await acceptAll(w, owner, r.balanceId, n, sku.code, milk ? 'B1' : null); const task = await w.mgr.putawayTask(a, n, milk ? w.cold1.id : w.ambient.id, w.fixtures.workerId); await w.wrk.startTask(task.id); const c = await w.wrk.confirmTask(task.id, { type: 'PUTAWAY', quantity: n, sourceLocationScan: w.rcv.code, destinationLocationScan: milk ? w.cold1.code : w.ambient.code, skuScan: sku.code, batchScan: milk ? 'B1' : null }); return destinationOf(owner, c.movementIds[0]!); }
    async function reserved(n = 8, milk = false) { await stored(10, milk); const o = w.mgr.result(await post('/orders', { code: `O-${randomUUID().slice(0, 8)}`, lines: [{ skuId: milk ? w.milk.id : w.rice.id, quantity: n }] }), orderSchema); return w.mgr.result(await post(`/orders/${o.id}/reserve`, { expectedVersion: o.version }), orderSchema); }
    async function released(n = 8, milk = false) { const o = await reserved(n, milk); return w.mgr.result(await post(`/orders/${o.id}/release`, { expectedVersion: o.version, packingLocationId: packing.id, assigneeUserId: w.fixtures.workerId }), orderSchema); }
    async function picks(id: string) { const d = await detail(id); return d.tasks.filter(t => t.type === 'PICK' && ['OPEN', 'IN_PROGRESS', 'EXCEPTION'].includes(t.status)); }
    const pickBody = (quantity: number, milk = false): ConfirmTaskRequest => ({ type: 'PICK', quantity, sourceLocationScan: milk ? w.cold1.code : w.ambient.code, destinationLocationScan: packing.code, skuScan: milk ? 'MILK' : 'RICE', batchScan: milk ? 'B1' : null });
    async function pickAll(o: Order, milk = false) { for (const t of await picks(o.id)) {
        if (t.status === 'OPEN')
            await w.wrk.startTask(t.id);
        await w.wrk.confirmTask(t.id, pickBody(t.remaining, milk));
    } await invariants(); }
    async function makeTask(id: string, type: 'PACK' | 'STAGE' | 'DISPATCH') { const r = await post(`/orders/${id}/outbound-tasks`, { type, destinationLocationId: type === 'STAGE' ? staging.id : null, assigneeUserId: w.fixtures.workerId }); expect(r.status, r.text).toBe(201); return (commandResponseSchema.parse(r.body).result as {
        taskIds: string[];
    }).taskIds; }
    async function packageBody(id: string, type: 'PACK' | 'DISPATCH') { const d = await detail(id); return { type, packageScan: d.package!.code, locationScan: d.custody[0]!.locationCode, destinationLocationScan: null, contents: d.custody.map(b => ({ balanceId: b.balanceId, skuScan: b.skuCode, batchScan: b.batchCode, quantity: b.quantity })) }; }
    async function pack(o: Order) { const [id] = await makeTask(o.id, 'PACK'); await w.wrk.startTask(id!); await w.wrk.confirmTask(id!, await packageBody(o.id, 'PACK')); await invariants(); }
    async function stage(o: Order) { const ids = await makeTask(o.id, 'STAGE'); for (const id of ids) {
        await w.wrk.startTask(id);
        const t = await w.mgr.task(id);
        await w.wrk.confirmTask(id, { type: 'STAGE', quantity: t.remaining, sourceLocationScan: t.source!.locationCode, destinationLocationScan: staging.code, skuScan: t.sku!.code, batchScan: t.lot!.batchCode, packageScan: (await detail(o.id)).package!.code });
    } await invariants(); }
    async function cancel(o: Order) { const c = await current(o.id); return w.mgr.result(await post(`/orders/${o.id}/cancel`, { expectedVersion: c.version, reason: 'Customer cancelled' }), orderSchema); }
    async function loss(id: string, n: number) { const [b] = await owner.query<{
        version: number;
    }[]>('SELECT version FROM wms.inventory_balances WHERE id=$1', [id]); const r = await post('/inventory/adjustments/loss', { balanceId: id, expectedVersion: b!.version, quantity: n, reason: 'Verified actual loss' }); expect(r.status, r.text).toBe(200); }
    async function stop(id: string, taskId: string) {
        if ((await current(id)).lifecycle === 'CANCELLING')
            expect((await w.wrk.post(`/tasks/${taskId}/acknowledge-stop`, { noMovement: true, note: 'Stopped and no unrecorded movement occurred' })).status).toBe(200);
        const task = await w.mgr.task(taskId);
        const d = await detail(id);
        const b = task.source;
        const payload = { taskId, noMovement: true, sourceLocationScan: b?.locationCode ?? d.custody[0]?.locationCode ?? packing.code, skuScan: task.sku?.code ?? null, batchScan: task.lot?.batchCode ?? null, observedQuantity: b?.quantity ?? null, packageScan: d.package?.code ?? null, contents: d.custody.map(b => ({ balanceId: b.balanceId, quantity: b.quantity, skuScan: b.skuCode, batchScan: b.batchCode })), reason: 'Verified no unrecorded movement; counted source and stopped' };
        const r = await post(`/orders/${id}/reconcile-task`, payload);
        expect(r.status, r.text).toBe(200);
        return r;
    }
    async function recovery(o: Order, purpose: 'CANCEL' | 'REPLACE' | 'REPACK', condition: 'ACCEPTED' | 'RESTRICTED' = 'ACCEPTED', destination: {
        id: string;
        code: string;
    } = w.ambient) {
        const d = await detail(o.id);
        for (const b of d.custody) {
            const r = await post(`/orders/${o.id}/recovery-tasks`, { balanceId: b.balanceId, quantity: b.quantity, destinationLocationId: destination.id, purpose, condition, assigneeUserId: w.fixtures.workerId, reason: 'Verified physical recovery' });
            expect(r.status, r.text).toBe(201);
            const id = (commandResponseSchema.parse(r.body).result as {
                taskId: string;
            }).taskId;
            await w.wrk.startTask(id);
            await w.wrk.confirmTask(id, { type: 'RECOVERY', quantity: b.quantity, sourceLocationScan: b.locationCode, destinationLocationScan: destination.code, skuScan: b.skuCode, batchScan: b.batchCode, condition, expiryDate: b.expiryDate });
        }
        await invariants();
    }
    it('AT-01/13: receives through dispatch, one shipment and one deduction after lost-response replay', async () => { const o = await released(); await pickAll(o); await pack(o); await stage(o); const [t] = await makeTask(o.id, 'DISPATCH'); await w.wrk.startTask(t!); const payload = await packageBody(o.id, 'DISPATCH'), key = randomUUID(); const r = await w.wrk.confirm(t!, payload, key); expect(r.status, r.text).toBe(200); expect(commandResponseSchema.parse((await w.wrk.confirm(t!, payload, key)).body).replayed).toBe(true); expect((await w.wrk.confirm(t!, payload)).status).toBe(409); expect((await current(o.id)).lifecycle).toBe('DISPATCHED'); expect((await current(o.id)).lines[0]).toMatchObject({ dispatched: 8, storage: 0, custody: 0 }); expect((await cancelResponse(o.id)).status).toBe(409); expect(await owner.query("SELECT sum(quantity)::int AS n FROM wms.inventory_balances")).toEqual([{ n: 2 }]); expect(await owner.query("SELECT count(*)::int AS n FROM wms.inventory_movements WHERE type='DISPATCH'")).toEqual([{ n: 1 }]); });
    async function cancelResponse(id: string) { return post(`/orders/${id}/cancel`, { expectedVersion: (await current(id)).version, reason: 'Late cancel' }); }
    it('requires explicit release/start/current assignment and raw scan identity', async () => { const o = await released(), [t] = await picks(o.id); expect((await w.mgr.confirm(t!.id, pickBody(1))).status).toBe(403); expect((await w.wrk.confirm(t!.id, pickBody(1))).status).toBe(409); await w.wrk.startTask(t!.id); const body = pickBody(1); for (const change of [{ skuScan: 'MILK' }, { sourceLocationScan: 'PACK' }, { destinationLocationScan: 'STAGE' }, { batchScan: 'FAKE' }]) {
        const r = await w.wrk.confirm(t!.id, { ...body, ...change });
        expect([r.status, errorOf(r).code]).toEqual([409, 'IDENTITY_MISMATCH']);
    } expect((await w.wrk.confirm(t!.id, pickBody(9))).status).toBe(409); expect((await w.wrk.post(`/orders/${o.id}/release`, { expectedVersion: o.version, packingLocationId: packing.id, assigneeUserId: w.fixtures.workerId })).status).toBe(403); });
    it('partial picking preserves exact S/F and pending destination capacity', async () => { const o = await released(), [t] = await picks(o.id); await w.wrk.startTask(t!.id); await w.wrk.confirmTask(t!.id, pickBody(3)); expect((await current(o.id)).lines[0]).toMatchObject({ storage: 5, custody: 3 }); expect((await w.mgr.task(t!.id)).remaining).toBe(5); expect((await post(`/orders/${o.id}/outbound-tasks`, { type: 'PACK', destinationLocationId: null, assigneeUserId: null })).status).toBe(409); await w.wrk.confirmTask(t!.id, pickBody(5)); });
    it('AT-10: short pick freezes source and holds without inventing loss; FOUND regenerates remainder', async () => { const o = await released(), [t] = await picks(o.id); await w.wrk.startTask(t!.id); await w.wrk.confirmTask(t!.id, pickBody(3)); await w.wrk.reportException(t!.id, 'Could not find remaining units', 2); expect((await current(o.id)).lines[0]).toMatchObject({ storage: 5, custody: 3, deficit: 0 }); expect((await current(o.id)).holdReason).toBeTruthy(); expect((await w.wrk.confirm(t!.id, pickBody(1))).status).toBe(409); expect((await w.mgr.closeShort(t!.id, 'No bypass')).status).toBe(409); await stop(o.id, t!.id); const [next] = await picks(o.id); expect(next!.remaining).toBe(5); await w.mgr.assign(next!.id, w.fixtures.workerId); await pickAll(o); });
    it('short pick LOSS uses real adjustment and complete released-order replacement with lineage', async () => { const o = await released(), [t] = await picks(o.id); await w.wrk.startTask(t!.id); await w.wrk.confirmTask(t!.id, pickBody(3)); await w.wrk.reportException(t!.id, 'Verified source loss', 2); const source = (await w.mgr.task(t!.id)).source!.balanceId; await loss(source, 5); await stop(o.id, t!.id); const [e] = await owner.query<{
        id: string;
    }[]>("SELECT id FROM wms.exceptions WHERE balance_id=$1 AND type='ADJUSTMENT_RECONCILIATION' AND status='OPEN'", [source]); if (e) {
        const [b] = await owner.query<{
            version: number;
            quantity: number;
        }[]>('SELECT version,quantity FROM wms.inventory_balances WHERE id=$1', [source]);
        expect((await post('/inventory/adjustments/reconcile', { balanceId: source, exceptionId: e.id, expectedVersion: b!.version, observedQuantity: b!.quantity, reason: 'Task stopped and verified' })).status).toBe(200);
    } let c = await current(o.id); const held = await post(`/orders/${o.id}/reallocate`, { expectedVersion: c.version }); expect(commandResponseSchema.parse(held.body).outcome).toBe('HELD'); await stored(10); c = await current(o.id); const replaced = w.mgr.result(await post(`/orders/${o.id}/reallocate`, { expectedVersion: c.version }), orderSchema); expect(replaced.lifecycle).toBe('RELEASED'); expect(replaced.commitments.some(c => c.replacesCommitmentId)).toBe(true); for (const t of await picks(o.id))
        await w.mgr.assign(t.id, w.fixtures.workerId); await pickAll(replaced); });
    it('AT-08: expiry before release commits hold and S→D; expired stock cannot execute', async () => { const o = await reserved(8, true); w.clock.set('2026-12-16T06:00:00Z'); const r = await post(`/orders/${o.id}/release`, { expectedVersion: o.version, packingLocationId: packing.id, assigneeUserId: w.fixtures.workerId }); expect(commandResponseSchema.parse(r.body).outcome).toBe('HELD'); expect((await current(o.id)).lines[0]).toMatchObject({ storage: 0, deficit: 8 }); expect((await picks(o.id))).toHaveLength(0); });
    it('expiry after pick blocks dispatch; verified restricted recovery precedes replacement and repack', async () => { const o = await released(8, true); await pickAll(o, true); await pack(o); await stage(o); const [t] = await makeTask(o.id, 'DISPATCH'); w.clock.set('2026-12-16T06:00:00Z'); const start = await w.wrk.start(t!); expect(commandResponseSchema.parse(start.body).outcome).toBe('HELD'); expect((await current(o.id)).lines[0]).toMatchObject({ custody: 8, deficit: 0 }); await cancelOpenTasks(o.id); await recovery(o, 'REPLACE', 'RESTRICTED', quarantine); expect((await current(o.id)).lines[0]).toMatchObject({ custody: 0, deficit: 8 }); expect((await detail(o.id)).package!.status).toBe('REPACK_REQUIRED'); });
    async function cancelOpenTasks(id: string) { const o = await current(id); const r = await post(`/orders/${id}/reallocate`, { expectedVersion: o.version }); expect(r.status, r.text).toBe(200); }
    it('AT-11: cancel before start releases S, cancels tasks and prevents late start', async () => { const o = await released(), [t] = await picks(o.id); expect((await cancel(o)).lifecycle).toBe('CANCELLED'); expect((await w.wrk.start(t!.id)).status).toBe(409); expect((await current(o.id)).commitments[0]!.r).toBe(8); });
    it('AT-11: cancel partial pick retains custody and started remainder until verified stop/recovery', async () => { const o = await released(), [t] = await picks(o.id); await w.wrk.startTask(t!.id); await w.wrk.confirmTask(t!.id, pickBody(3)); expect((await cancel(o)).lifecycle).toBe('CANCELLING'); expect((await current(o.id)).lines[0]).toMatchObject({ storage: 5, custody: 3 }); expect((await w.wrk.confirm(t!.id, pickBody(1))).status).toBe(409); expect((await w.mgr.assign(t!.id, w.worker2Id)).status).toBe(409); await stop(o.id, t!.id); expect((await current(o.id)).lines[0]).toMatchObject({ storage: 0, custody: 3 }); await recovery(o, 'CANCEL'); expect((await current(o.id)).lifecycle).toBe('CANCELLED'); });
    it('staged cancellation requires real physical recovery and voids package', async () => { const o = await released(); await pickAll(o); await pack(o); await stage(o); expect((await cancel(o)).lifecycle).toBe('CANCELLING'); expect((await detail(o.id)).custody[0]!.locationCode).toBe('STAGE'); await recovery(o, 'CANCEL'); expect((await current(o.id)).lifecycle).toBe('CANCELLED'); expect((await detail(o.id)).package!.status).toBe('VOID'); });
    it('post-pack loss invalidates snapshot, preserves F→D, and prohibits incomplete dispatch', async () => { const o = await released(); await pickAll(o); await pack(o); const d = await detail(o.id); await loss(d.custody[0]!.balanceId, 2); expect((await detail(o.id)).package!.status).toBe('REPACK_REQUIRED'); expect((await current(o.id)).lines[0]).toMatchObject({ custody: 6, deficit: 2 }); const r = await post(`/orders/${o.id}/outbound-tasks`, { type: 'DISPATCH', destinationLocationId: null, assigneeUserId: w.fixtures.workerId }); expect(commandResponseSchema.parse(r.body).outcome).toBe('HELD'); });
    it('verified complete actual departure after cancellation uses the same single deduction guard', async () => { const o = await released(); await pickAll(o); await pack(o); await stage(o); const [t] = await makeTask(o.id, 'DISPATCH'); await w.wrk.startTask(t!); const payload = await packageBody(o.id, 'DISPATCH'); await cancel(o); const key = randomUUID(), p = { complete: true, packageScan: payload.packageScan, locationScan: payload.locationScan, contents: payload.contents, reason: 'Verified complete actual departure before cancellation stop' }; const r = await post(`/orders/${o.id}/actual-departure`, p, key); expect(r.status, r.text).toBe(200); expect(commandResponseSchema.parse((await post(`/orders/${o.id}/actual-departure`, p, key)).body).replayed).toBe(true); expect((await current(o.id)).lifecycle).toBe('DISPATCHED'); expect((await post(`/orders/${o.id}/actual-departure`, p)).status).toBe(409); });
    it('incomplete actual departure is a persisted blocking exception, with no invented terminal policy', async () => { const o = await released(); await pickAll(o); await pack(o); await stage(o); const [t] = await makeTask(o.id, 'DISPATCH'); await w.wrk.startTask(t!); const payload = await packageBody(o.id, 'DISPATCH'); await cancel(o); const p = { complete: false, packageScan: payload.packageScan, locationScan: payload.locationScan, contents: payload.contents, reason: 'Only part reportedly left; identity uncertain' }; const r = await post(`/orders/${o.id}/actual-departure`, p); expect(commandResponseSchema.parse(r.body).outcome).toBe('HELD'); expect((await current(o.id)).lifecycle).toBe('CANCELLING'); expect((await detail(o.id)).exceptions.some(e => e.type === 'ACTUAL_DEPARTURE_UNRESOLVED')).toBe(true); expect((await post(`/orders/${o.id}/actual-departure`, { ...p, complete: true })).status).toBe(409); });
    it.each(['cancel-first', 'start-first'] as const)('serializes cancellation/start: %s', async (ordering) => { const o = await released(), [t] = await picks(o.id), c = await current(o.id); const barrier = await holdLock(owner, 'SELECT id FROM wms.warehouses WHERE id=$1 FOR UPDATE', [w.fixtures.warehouseId]); const cancelCall = () => post(`/orders/${o.id}/cancel`, { expectedVersion: c.version, reason: 'Concurrent cancel' }); try {
        const a = track(ordering === 'cancel-first' ? cancelCall() : w.wrk.start(t!.id));
        await lockWaiters(db, 1, [a]);
        const b = track(ordering === 'cancel-first' ? w.wrk.start(t!.id) : cancelCall());
        await lockWaiters(db, 2, [a, b]);
        await release(barrier, 'commit');
        const [first, second] = await Promise.all([a.promise, b.promise]);
        expect(first.status).toBe(200);
        if (ordering === 'cancel-first') {
            expect(second.status).toBe(409);
            expect((await current(o.id)).lifecycle).toBe('CANCELLED');
        }
        else {
            expect(second.status).toBe(409);
            expect(errorOf(second).code).toBe('STALE_VERSION');
            await cancel(o);
            expect((await current(o.id)).lifecycle).toBe('CANCELLING');
            await stop(o.id, t!.id);
            expect((await current(o.id)).lifecycle).toBe('CANCELLED');
        }
    }
    finally {
        await release(barrier, 'rollback');
    } });
    it('manager cannot release started backing before the current assignee acknowledges stop', async () => { const o = await released(), [t] = await picks(o.id); await w.wrk.startTask(t!.id); await cancel(o); const task = await w.mgr.task(t!.id); const payload = { taskId: t!.id, noMovement: true, sourceLocationScan: task.source!.locationCode, skuScan: task.sku!.code, batchScan: null, observedQuantity: task.source!.quantity, packageScan: null, reason: 'Counted but no acknowledgement' }; expect((await post(`/orders/${o.id}/reconcile-task`, payload)).status).toBe(409); expect((await w.mgr.post(`/tasks/${t!.id}/acknowledge-stop`, { noMovement: true, note: 'Not my task' })).status).toBe(403); await stop(o.id, t!.id); expect((await current(o.id)).lifecycle).toBe('CANCELLED'); });
    it('loss while a pick is started freezes confirmation without releasing its pending packing claim', async () => { const o = await released(), [t] = await picks(o.id); await w.wrk.startTask(t!.id); const source = (await w.mgr.task(t!.id)).source!.balanceId; await loss(source, 5); const r = await w.wrk.confirm(t!.id, pickBody(1)); expect(commandResponseSchema.parse(r.body).outcome).toBe('HELD'); expect((await w.mgr.task(t!.id)).remaining).toBe(8); expect((await current(o.id)).lines[0]).toMatchObject({ storage: 5, deficit: 3, custody: 0 }); });
    it('packed loss recovery, replacement and physical return from staging require a new immutable pack sequence', async () => { const o = await released(); await pickAll(o); await pack(o); await stage(o); await loss((await detail(o.id)).custody[0]!.balanceId, 2); await stored(10); let c = await current(o.id); const r = await post(`/orders/${o.id}/reallocate`, { expectedVersion: c.version }); expect(commandResponseSchema.parse(r.body).outcome).toBe('APPLIED'); for (const t of await picks(o.id))
        await w.mgr.assign(t.id, w.fixtures.workerId); await pickAll(o); const d = await detail(o.id); const staged = d.custody.find(b => b.locationCode === 'STAGE')!; const rec = await post(`/orders/${o.id}/recovery-tasks`, { balanceId: staged.balanceId, quantity: staged.quantity, destinationLocationId: packing.id, purpose: 'REPACK', condition: 'ACCEPTED', assigneeUserId: w.fixtures.workerId, reason: 'Physically return for repack' }); expect(rec.status, rec.text).toBe(201); const task = (commandResponseSchema.parse(rec.body).result as {
        taskId: string;
    }).taskId; await w.wrk.startTask(task); await w.wrk.confirmTask(task, { type: 'RECOVERY', quantity: staged.quantity, sourceLocationScan: staging.code, destinationLocationScan: packing.code, skuScan: 'RICE', batchScan: null, condition: 'ACCEPTED', expiryDate: null }); await pack(o); expect((await detail(o.id)).package!.packSeq).toBe(2); expect(await owner.query('SELECT DISTINCT pack_seq FROM wms.package_contents ORDER BY pack_seq')).toEqual([{ pack_seq: 1 }, { pack_seq: 2 }]); await stage(o); const [dispatch] = await makeTask(o.id, 'DISPATCH'); await w.wrk.startTask(dispatch!); await w.wrk.confirmTask(dispatch!, await packageBody(o.id, 'DISPATCH')); c = await current(o.id); expect(c.lines[0]).toMatchObject({ dispatched: 8, custody: 0, deficit: 0 }); });
    it('stage task creation reserves capacity across orders and rejects excess atomically', async () => { const small = await w.catalog.location(w.zone.id, 'SMALL-STAGE', { type: 'STAGING', unitCapacity: 10 }); const a = await released(6), b = await released(6); await pickAll(a); await pack(a); await pickAll(b); await pack(b); const body = { type: 'STAGE', destinationLocationId: small.id, assigneeUserId: w.fixtures.workerId }; expect((await post(`/orders/${a.id}/outbound-tasks`, body)).status).toBe(201); const r = await post(`/orders/${b.id}/outbound-tasks`, body); expect([r.status, errorOf(r).code]).toEqual([409, 'CAPACITY_EXCEEDED']); expect((await detail(b.id)).tasks.filter(t => t.type === 'STAGE')).toHaveLength(0); });
    it('pack snapshot writes and dispatch movements roll back on downstream failures', async () => { const o = await released(); await pickAll(o); const [packTask] = await makeTask(o.id, 'PACK'); await w.wrk.startTask(packTask!); await owner.query('REVOKE INSERT ON wms.package_contents FROM wms_runtime'); try {
        expect((await w.wrk.confirm(packTask!, await packageBody(o.id, 'PACK'))).status).toBe(500);
    }
    finally {
        await owner.query('GRANT INSERT ON wms.package_contents TO wms_runtime');
    } expect((await detail(o.id)).package!.packSeq).toBe(0); await w.wrk.confirmTask(packTask!, await packageBody(o.id, 'PACK')); await stage(o); const [dispatch] = await makeTask(o.id, 'DISPATCH'); await w.wrk.startTask(dispatch!); await owner.query('REVOKE UPDATE ON wms.commitments FROM wms_runtime'); try {
        expect((await w.wrk.confirm(dispatch!, await packageBody(o.id, 'DISPATCH'))).status).toBe(500);
    }
    finally {
        await owner.query('GRANT UPDATE ON wms.commitments TO wms_runtime');
    } expect((await current(o.id)).lines[0]).toMatchObject({ custody: 8, dispatched: 0 }); expect((await detail(o.id)).package!.status).toBe('STAGED'); expect(await owner.query("SELECT id FROM wms.inventory_movements WHERE type='DISPATCH'")).toHaveLength(0); });
    it('package confirmation rejects missing, duplicate and wrong scanned contents without mutation', async () => { const o = await released(); await pickAll(o); const [t] = await makeTask(o.id, 'PACK'); await w.wrk.startTask(t!); const body = await packageBody(o.id, 'PACK'); const before = await owner.query<{
        id: string;
    }[]>('SELECT id FROM wms.operations'); for (const bad of [{ ...body, packageScan: 'WRONG' }, { ...body, locationScan: 'STAGE' }, { ...body, contents: [{ ...body.contents[0]!, quantity: 7 }] }, { ...body, contents: [body.contents[0]!, body.contents[0]!] }])
        expect((await w.wrk.confirm(t!, bad)).status).toBe(409); expect(await owner.query('SELECT id FROM wms.operations')).toEqual(before); expect((await detail(o.id)).package!.packSeq).toBe(0); });
    it('recovery validates condition, expiry, scans, claim quantity and assignee at confirmation', async () => { const o = await released(); await pickAll(o); await cancel(o); const b = (await detail(o.id)).custody[0]!; const r = await post(`/orders/${o.id}/recovery-tasks`, { balanceId: b.balanceId, quantity: 8, destinationLocationId: w.ambient.id, purpose: 'CANCEL', condition: 'ACCEPTED', assigneeUserId: w.fixtures.workerId, reason: 'Verified return' }); const id = (commandResponseSchema.parse(r.body).result as {
        taskId: string;
    }).taskId; await w.wrk.startTask(id); const body: ConfirmTaskRequest = { type: 'RECOVERY', quantity: 8, sourceLocationScan: packing.code, destinationLocationScan: w.ambient.code, skuScan: 'RICE', batchScan: null, condition: 'ACCEPTED', expiryDate: null }; expect((await w.mgr.confirm(id, body)).status).toBe(403); expect((await w.wrk.confirm(id, { ...body, condition: 'RESTRICTED' })).status).toBe(409); expect((await w.wrk.confirm(id, { ...body, expiryDate: '2027-01-01' })).status).toBe(409); expect((await w.wrk.confirm(id, { ...body, destinationLocationScan: 'STAGE' })).status).toBe(409); const key = randomUUID(); await w.wrk.confirmTask(id, body); expect((await current(o.id)).lifecycle).toBe('CANCELLED'); expect((await w.wrk.confirm(id, body, key)).status).toBe(409); });
    it.each(['cancel-first', 'dispatch-first'] as const)('serializes dispatch/cancellation with one terminal outcome: %s', async (ordering) => { const o = await released(); await pickAll(o); await pack(o); await stage(o); const [task] = await makeTask(o.id, 'DISPATCH'); await w.wrk.startTask(task!); const c = await current(o.id), body = await packageBody(o.id, 'DISPATCH'); const barrier = await holdLock(owner, 'SELECT id FROM wms.warehouses WHERE id=$1 FOR UPDATE', [w.fixtures.warehouseId]); const cancelCall = () => post(`/orders/${o.id}/cancel`, { expectedVersion: c.version, reason: 'Concurrent cancel' }), dispatchCall = () => w.wrk.confirm(task!, body); try {
        const a = track(ordering === 'cancel-first' ? cancelCall() : dispatchCall());
        await lockWaiters(db, 1, [a]);
        const b = track(ordering === 'cancel-first' ? dispatchCall() : cancelCall());
        await lockWaiters(db, 2, [a, b]);
        await release(barrier, 'commit');
        const [first, second] = await Promise.all([a.promise, b.promise]);
        expect(first.status, first.text).toBe(200);
        expect(second.status, second.text).toBe(409);
        expect((await current(o.id)).lifecycle).toBe(ordering === 'cancel-first' ? 'CANCELLING' : 'DISPATCHED');
    }
    finally {
        await release(barrier, 'rollback');
    } });
    it('partial staging discrepancy resumes only the unstaged quantity, preserving the original snapshot', async () => { const o = await released(); await pickAll(o); await pack(o); const [id] = await makeTask(o.id, 'STAGE'); await w.wrk.startTask(id!); const body = { type: 'STAGE' as const, quantity: 3, sourceLocationScan: packing.code, destinationLocationScan: staging.code, skuScan: 'RICE', batchScan: null, packageScan: (await detail(o.id)).package!.code }; await w.wrk.confirmTask(id!, body); await w.wrk.reportException(id!, 'Stopped before moving the remaining five', 5); await stop(o.id, id!); const remaining = await makeTask(o.id, 'STAGE'); expect(remaining).toHaveLength(1); expect((await w.mgr.task(remaining[0]!)).remaining).toBe(5); await w.wrk.startTask(remaining[0]!); await w.wrk.confirmTask(remaining[0]!, { ...body, quantity: 5 }); expect((await detail(o.id)).package!.status).toBe('STAGED'); expect((await detail(o.id)).package!.packSeq).toBe(1); });
    it('expiry after pick start is revalidated and persisted before any confirmation movement', async () => { const o = await released(8, true), [t] = await picks(o.id); await w.wrk.startTask(t!.id); w.clock.set('2026-12-16T06:00:00Z'); const r = await w.wrk.confirm(t!.id, pickBody(1, true)); expect(commandResponseSchema.parse(r.body).outcome).toBe('HELD'); expect((await current(o.id)).lines[0]).toMatchObject({ storage: 0, deficit: 8, custody: 0 }); expect((await w.mgr.task(t!.id)).confirmed).toBe(0); });
    it('new history is append-only and task/content references cannot cross orders', async () => { const o = await released(); await pickAll(o); await pack(o); const d = await detail(o.id); await expect(db.query('UPDATE wms.package_contents SET quantity=quantity')).rejects.toMatchObject({ code: '42501' }); await expect(db.query('DELETE FROM wms.package_contents')).rejects.toMatchObject({ code: '42501' }); await expect(db.query('TRUNCATE wms.package_contents')).rejects.toMatchObject({ code: '42501' }); await expect(owner.query('UPDATE wms.package_contents SET quantity=quantity')).rejects.toMatchObject({ code: '23001' }); const other = await released(); const [t] = await picks(other.id); await expect(owner.query('UPDATE wms.tasks SET order_id=$2 WHERE id=$1', [t!.id, o.id])).rejects.toMatchObject({ code: '23514' }); expect(d.package!.packSeq).toBe(1); });
    it('a loss during started recovery freezes confirmation until verified stop, count reconciliation and replacement recovery',async()=>{
        const o=await released();await pickAll(o);await cancel(o);const b=(await detail(o.id)).custody[0]!;
        const r=await post(`/orders/${o.id}/recovery-tasks`,{balanceId:b.balanceId,quantity:8,destinationLocationId:w.ambient.id,purpose:'CANCEL',condition:'ACCEPTED',assigneeUserId:w.fixtures.workerId,reason:'Verified return'});
        const id=(commandResponseSchema.parse(r.body).result as {taskId:string}).taskId;await w.wrk.startTask(id);await loss(b.balanceId,4);
        const refused=await w.wrk.confirm(id,{type:'RECOVERY',quantity:1,sourceLocationScan:packing.code,destinationLocationScan:w.ambient.code,skuScan:'RICE',batchScan:null,condition:'ACCEPTED',expiryDate:null});expect(refused.status).toBe(409);expect((await w.mgr.task(id)).confirmed).toBe(0);
        await w.wrk.reportException(id,'No movement occurred after loss; four remain',4);await stop(o.id,id);
        const [e]=await owner.query<{id:string}[]>("SELECT id FROM wms.exceptions WHERE balance_id=$1 AND type='ADJUSTMENT_RECONCILIATION' AND status='OPEN'",[b.balanceId]);
        const [balance]=await owner.query<{version:number}[]>('SELECT version FROM wms.inventory_balances WHERE id=$1',[b.balanceId]);expect((await post('/inventory/adjustments/reconcile',{balanceId:b.balanceId,exceptionId:e!.id,expectedVersion:balance!.version,observedQuantity:4,reason:'Verified count, stopped unsupported recovery'})).status).toBe(200);
        await recovery(o,'CANCEL');expect((await current(o.id)).lifecycle).toBe('CANCELLED');
    });

    it('unresolved abnormal departure blocks already-started recovery as well as new recovery',async()=>{
        const o=await released();await pickAll(o);await pack(o);await stage(o);await cancel(o);
        const b=(await detail(o.id)).custody[0]!,p={balanceId:b.balanceId,quantity:8,destinationLocationId:w.ambient.id,purpose:'CANCEL',condition:'ACCEPTED',assigneeUserId:w.fixtures.workerId,reason:'Verified return'};
        const r=await post(`/orders/${o.id}/recovery-tasks`,p);const id=(commandResponseSchema.parse(r.body).result as {taskId:string}).taskId;await w.wrk.startTask(id);
        const observation=await packageBody(o.id,'DISPATCH');await post(`/orders/${o.id}/actual-departure`,{complete:false,packageScan:observation.packageScan,locationScan:observation.locationScan,contents:observation.contents,reason:'Physical departure became identity-uncertain'});
        expect((await post(`/orders/${o.id}/recovery-tasks`,p)).status).toBe(409);
        expect((await w.wrk.confirm(id,{type:'RECOVERY',quantity:1,sourceLocationScan:staging.code,destinationLocationScan:w.ambient.code,skuScan:'RICE',batchScan:null,condition:'ACCEPTED',expiryDate:null})).status).toBe(409);
        expect((await w.mgr.task(id)).confirmed).toBe(0);
    });

    it('AT-08: expired packed custody is physically recovered, replaced from a new receipt layer, repacked and dispatched',async()=>{
        const o=await released(8,true);await pickAll(o,true);await pack(o);await stage(o);w.clock.set('2026-12-16T06:00:00Z');
        let c=await current(o.id);await post(`/orders/${o.id}/revalidate`,{expectedVersion:c.version});
        await recovery(o,'REPLACE','RESTRICTED',quarantine);
        const received=await receiveInFull(w,owner,{skuId:w.milk.id,skuScan:'MILK',quantity:8,batchCode:'B2',expiryDate:'2026-12-20'});
        const accepted=await acceptAll(w,owner,received.balanceId,8,'MILK','B2');const put=await w.mgr.putawayTask(accepted,8,w.cold1.id,w.fixtures.workerId);await w.wrk.startTask(put.id);await w.wrk.confirmTask(put.id,{type:'PUTAWAY',quantity:8,sourceLocationScan:w.rcv.code,destinationLocationScan:w.cold1.code,skuScan:'MILK',batchScan:'B2'});
        c=await current(o.id);const allocated=w.mgr.result(await post(`/orders/${o.id}/reallocate`,{expectedVersion:c.version}),orderSchema);expect(allocated.commitments.some(c=>c.lotId===received.lotId&&c.replacesCommitmentId!==null)).toBe(true);
        for(const t of await picks(o.id)){await w.mgr.assign(t.id,w.fixtures.workerId);await w.wrk.startTask(t.id);await w.wrk.confirmTask(t.id,{type:'PICK',quantity:t.remaining,sourceLocationScan:w.cold1.code,destinationLocationScan:packing.code,skuScan:'MILK',batchScan:'B2'});}
        await pack(o);expect((await detail(o.id)).package!.packSeq).toBe(2);await stage(o);const [dispatch]=await makeTask(o.id,'DISPATCH');await w.wrk.startTask(dispatch!);await w.wrk.confirmTask(dispatch!,await packageBody(o.id,'DISPATCH'));
        expect((await current(o.id)).lines[0]).toMatchObject({dispatched:8,custody:0,deficit:0});expect(await owner.query("SELECT sum(b.quantity)::int AS n FROM wms.inventory_balances b JOIN wms.lots l ON l.id=b.lot_id WHERE l.batch_code='B1'")).toEqual([{n:10}]);
    });

});
