import { randomUUID } from 'node:crypto';
import { orderSchema, commandResponseSchema, inventorySummarySchema, locationSchema, type Order } from '@wms/contracts';
import type { Express } from 'express';
import type { DataSource } from 'typeorm';
import { beforeAll, afterAll, beforeEach, describe, it, expect } from 'vitest';
import { buildApp, ORIGIN, cookieHeader } from '../helpers/app.js';
import { createTestDataSource, truncateAll } from '../helpers/database.js';
import { seedFixtures, PASSWORDS, type Fixtures } from '../helpers/fixtures.js';
import { FixedClock, signInActor, catalogApi, placeStock, type Actor, type CatalogApi, runTestCommand, insertTask } from '../helpers/inventory.js';
import { expectInventoryInvariants } from '../helpers/inventory-oracle.js';
import { ORDER_INVARIANTS } from '../helpers/orders-oracle.js';
import { createCommandRunner, type CommandRunner } from '../../src/modules/operations/run-command.js';
import { moveStock } from '../../src/modules/inventory/ledger.js';
import { shiftCommitment } from '../../src/modules/inventory/commitments.js';
import { holdLock, lockWaiters, release, track } from '../helpers/locks.js';
import request from 'supertest';
describe('RESERVE-ADJUST vertical slice', () => {
    let db: DataSource, owner: DataSource, observer: DataSource, app: Express, runner: CommandRunner, actor: Actor, worker: Actor, other: Actor, f: Fixtures, api: CatalogApi;
    let sku: string, storage: string, receiving: string, clock: FixedClock;
    const now = '2026-12-15T06:00:00.000Z';
    beforeAll(async () => { db = createTestDataSource('runtime'); owner = createTestDataSource('migrator'); observer = createTestDataSource('runtime'); await Promise.all([db.initialize(), owner.initialize(), observer.initialize()]); });
    afterAll(async () => { await Promise.all([db.destroy(), owner.destroy(), observer.destroy()]); });
    beforeEach(async () => { await truncateAll(owner); f = await seedFixtures(db); clock = new FixedClock(new Date(now)); app = buildApp(db, {}, clock); runner = createCommandRunner({ dataSource: db, clock }); actor = await signInActor(app, db, 'manager', PASSWORDS.manager); worker = await signInActor(app, db, 'worker', PASSWORDS.worker); other = await signInActor(app, db, 'other-manager', PASSWORDS.otherManager); api = catalogApi(app, f.warehouseId, actor.token); const zone = await api.zone('Z'); sku = (await api.sku('SKU', { unitWeightG: 1000, unitCost: '12.5' })).id; storage = (await api.location(zone.id, 'STORAGE')).id; receiving = (await api.location(zone.id, 'RECEIVING', { type: 'RECEIVING' })).id; });
    const post = (path: string, body: object, key = randomUUID(), who = actor) => request(app).post(`/api/v1/warehouses/${f.warehouseId}${path}`).set('Origin', ORIGIN).set('Cookie', cookieHeader(who.token)).set('Idempotency-Key', key).send(body);
    const get = async (id: string) => orderSchema.parse((await api.get('/orders/' + id)).body);
    const create = async (lines: {
        skuId: string;
        quantity: number;
    }[]) => { const r = await post('/orders', { code: randomUUID(), lines }); expect(r.status, r.text).toBe(201); return orderSchema.parse(commandResponseSchema.parse(r.body).result); };
    const order = (q: number) => create([{ skuId: sku, quantity: q }]);
    const stock = (q: number, locationId = storage) => placeStock(runner, f.warehouseId, actor, { skuId: sku, locationId, quantity: q });
    const reserve = async (o: Order) => { const r = await post(`/orders/${o.id}/reserve`, { expectedVersion: o.version }); expect(r.status, r.text).toBe(200); return orderSchema.parse(commandResponseSchema.parse(r.body).result); };
    const counts = async () => owner.query<{
        operations: number;
        movements: number;
        audit: number;
    }[]>('SELECT (SELECT count(*) FROM wms.operations)::int AS operations,(SELECT count(*) FROM wms.inventory_movements)::int AS movements,(SELECT count(*) FROM wms.audit_events)::int AS audit');
    const assertOrders = async () => {
        await expectInventoryInvariants(owner, ORDER_INVARIANTS);
    };
    it('creates and edits unallocated lines with versions, warehouse local demand date, audit and idempotency', async () => {
        const key = randomUUID(), payload = { code: 'ORDER', lines: [{ skuId: sku, quantity: 5 }] };
        const a = await post('/orders', payload, key);
        const b = await post('/orders', payload, key);
        expect([a.status, b.status]).toEqual([201, 201]);
        expect(commandResponseSchema.parse(b.body).replayed).toBe(true);
        const o = orderSchema.parse(commandResponseSchema.parse(a.body).result);
        expect(o.demandDate).toBe('2026-12-15');
        const edit = await api.put(`/orders/${o.id}/lines`, { expectedVersion: o.version, lines: [{ skuId: sku, quantity: 7 }, { skuId: sku, quantity: 2 }] });
        expect(edit.status).toBe(200);
        expect(orderSchema.parse(commandResponseSchema.parse(edit.body).result).lines.map((l: {
            quantity: number;
        }) => l.quantity)).toEqual([7, 2]);
        expect((await api.put(`/orders/${o.id}/lines`, { expectedVersion: o.version, lines: [{ skuId: sku, quantity: 1 }] })).status).toBe(409);
        await assertOrders();
    });
    it('aggregates repeated SKU demand and commits no partial allocation when total demand exceeds stock', async () => { await stock(10); const o = await create([{ skuId: sku, quantity: 6 }, { skuId: sku, quantity: 6 }]); const result = await reserve(o); expect(result.lifecycle).toBe('OPEN'); expect(result.holdReason).toBeTruthy(); expect(result.commitments).toHaveLength(0); await assertOrders(); });
    it('plans all SKUs before reserving any stock', async () => { await stock(10); const missing = (await api.sku('MISSING')).id; const o = await create([{ skuId: sku, quantity: 5 }, { skuId: missing, quantity: 1 }]); expect((await reserve(o)).commitments).toHaveLength(0); await assertOrders(); });
    it('atomically reserves repeated lines and prevents editing a reserved order', async () => { await stock(12); const o = await create([{ skuId: sku, quantity: 6 }, { skuId: sku, quantity: 6 }]); const result = await reserve(o); expect(result.lifecycle).toBe('RESERVED'); expect(result.lines.map(l => l.storage)).toEqual([6, 6]); expect((await api.put(`/orders/${o.id}/lines`, { expectedVersion: result.version, lines: [{ skuId: sku, quantity: 1 }] })).status).toBe(409); await assertOrders(); });
    it('serializes concurrent full orders against limited stock', async () => { await stock(100); const a = await order(60), b = await order(60); const barrier = await holdLock(owner, 'SELECT id FROM wms.warehouses WHERE id=$1 FOR UPDATE', [f.warehouseId]); let results: Order[]; try {
        const pending = [track(reserve(a)), track(reserve(b))];
        await lockWaiters(observer, 2, pending);
        await release(barrier, 'commit');
        results = await Promise.all(pending.map(p => p.promise));
    }
    finally {
        await release(barrier, 'rollback');
    } expect(results.map(o => o.lifecycle).sort()).toEqual(['OPEN', 'RESERVED']); await assertOrders(); });
    it('uses FIFO across receipt layers and excludes non-storage and restricted stock', async () => { const later = await placeStock(runner, f.warehouseId, actor, { skuId: sku, locationId: storage, quantity: 5, receivedAt: new Date('2026-12-10T00:00:00Z') }); const first = await placeStock(runner, f.warehouseId, actor, { skuId: sku, locationId: storage, quantity: 5, receivedAt: new Date('2026-12-01T00:00:00Z') }); await stock(20, receiving); await placeStock(runner, f.warehouseId, actor, { skuId: sku, locationId: storage, quantity: 20, condition: 'QC_HOLD' }); const result = await reserve(await order(7)); expect(result.commitments.find(c => c.sourceBalanceId === first.balanceId)?.q).toBe(5); expect(result.commitments.find(c => c.sourceBalanceId === later.balanceId)?.q).toBe(2); await assertOrders(); });
    it('uses FEFO, excludes expired stock and lazily creates deficits when reserved stock expires', async () => {
        const exp = (await api.sku('MILK', { batchTracked: true, expiryTracked: true })).id;
        const placed = await placeStock(runner, f.warehouseId, actor, { skuId: exp, locationId: storage, quantity: 10, batchCode: 'A', expiryDate: '2026-12-16' });
        await placeStock(runner, f.warehouseId, actor, { skuId: exp, locationId: storage, quantity: 10, batchCode: 'B', expiryDate: '2026-12-20' });
        await placeStock(runner, f.warehouseId, actor, { skuId: exp, locationId: storage, quantity: 100, batchCode: 'OLD', expiryDate: '2026-12-15' });
        const o = await reserve(await create([{ skuId: exp, quantity: 10 }]));
        expect(o.commitments[0]?.sourceBalanceId).toBe(placed.balanceId);
        clock.set('2026-12-16T06:00:00Z');
        const re = await post(`/orders/${o.id}/revalidate`, { expectedVersion: o.version });
        expect(orderSchema.parse(commandResponseSchema.parse(re.body).result).lines[0]?.deficit).toBe(10);
        expect(orderSchema.parse(commandResponseSchema.parse(re.body).result).lines[0]?.storage).toBe(0);
        await assertOrders();
    });
    it('records 100/80/30 loss as 70 on hand, 10 deficit, snapshots cost and replays once', async () => {
        const b = await stock(100);
        const o = await reserve(await order(80));
        const key = randomUUID(), payload = { balanceId: b.balanceId, expectedVersion: 1, quantity: 30, reason: 'Verified loss' };
        const loss = await post('/inventory/adjustments/loss', payload, key);
        expect(loss.status, loss.text).toBe(200);
        expect(commandResponseSchema.parse((await post('/inventory/adjustments/loss', payload, key)).body).replayed).toBe(true);
        expect((await post('/inventory/adjustments/loss', { ...payload, quantity: 1 }, key)).status).toBe(409);
        expect((await get(o.id)).lines[0]).toMatchObject({ storage: 70, deficit: 10 });
        const [m] = await owner.query<{
            unit_cost_snapshot: string;
        }[]>("SELECT unit_cost_snapshot FROM wms.inventory_movements WHERE type='ADJUSTMENT_LOSS'");
        expect(m?.unit_cost_snapshot).toBe('12.5000');
        const summary = await api.get('/inventory/summary');
        expect(inventorySummarySchema.parse(summary.body).skus[0]).toMatchObject({ physical: 70, available: 0, deficit: 10 });
        await assertOrders();
    });
    it('preserves oldest reservations on loss and requires stale-version protection', async () => { const b = await stock(100); const first = await reserve(await order(50)); clock.set('2026-12-15T06:01:00Z'); const second = await reserve(await order(30)); expect((await post('/inventory/adjustments/loss', { balanceId: b.balanceId, expectedVersion: 0, quantity: 30, reason: 'old observation' })).status).toBe(409); expect((await post('/inventory/adjustments/loss', { balanceId: b.balanceId, expectedVersion: 1, quantity: 30, reason: 'verified' })).status).toBe(200); expect((await get(first.id)).lines[0]?.storage).toBe(50); expect((await get(second.id)).lines[0]).toMatchObject({ storage: 20, deficit: 10 }); await assertOrders(); });
    it('reallocates deficits atomically with D→R replacement lineage', async () => { const b = await stock(10); let o = await reserve(await order(10)); await post('/inventory/adjustments/loss', { balanceId: b.balanceId, expectedVersion: 1, quantity: 5, reason: 'loss' }); o = await get(o.id); const failed = await post(`/orders/${o.id}/reallocate`, { expectedVersion: o.version }); expect(commandResponseSchema.parse(failed.body).outcome).toBe('HELD'); expect(orderSchema.parse(commandResponseSchema.parse(failed.body).result).commitments).toHaveLength(1); await stock(5); o = await get(o.id); const re = await post(`/orders/${o.id}/reallocate`, { expectedVersion: o.version }); expect(re.status, re.text).toBe(200); const c = orderSchema.parse(commandResponseSchema.parse(re.body).result).commitments; expect(c).toHaveLength(2); const old = c.find(c => c.r === 5); expect(old).toMatchObject({ s: 5, d: 0, r: 5 }); expect(c.find(c => c.replacesCommitmentId === old?.id)).toMatchObject({ s: 5 }); await assertOrders(); });
    it('records unknown-age gains with discovery provenance and restricts missing expiry metadata', async () => { const exp = (await api.sku('EXP', { batchTracked: true, expiryTracked: true })).id; const p = { skuId: exp, locationId: storage, quantity: 4, batchCode: 'B', expiryDate: null, receivedAt: null, discoveredAt: now, reason: 'Found stock' }; const r = await post('/inventory/adjustments/gain', p); expect(r.status, r.text).toBe(200); const [lot] = await owner.query<{
        origin: string;
        received_at: Date | null;
        discovered_at: Date;
    }[]>('SELECT * FROM wms.lots'); expect(lot).toMatchObject({ origin: 'ADJUSTMENT', received_at: null, discovered_at: new Date(now) }); const alloc = await reserve(await create([{ skuId: exp, quantity: 1 }])); expect(alloc.lifecycle).toBe('OPEN'); expect((await post('/inventory/adjustments/gain', { ...p, batchCode: null })).status).toBe(400); await assertOrders(); });
    it('retains physical gains that violate placement as explicit restricted blocked custody', async () => { const z = await api.zone('SMALL'); const loc = await api.location(z.id, 'SMALL', { unitCapacity: 1 }); const r = await post('/inventory/adjustments/gain', { skuId: sku, locationId: loc.id, quantity: 3, batchCode: null, expiryDate: null, receivedAt: null, discoveredAt: now, reason: 'Physical count' }); expect(r.status, r.text).toBe(200); expect((commandResponseSchema.parse(r.body).result as {
        frozen: boolean;
    }).frozen).toBe(true); expect(locationSchema.parse((await api.get('/locations/' + loc.id)).body).blocked).toBe(true); expect(inventorySummarySchema.parse((await api.get('/inventory/summary')).body).skus[0]).toMatchObject({ physical: 3, available: 0, restricted: 3 }); await assertOrders(); });
    it('preserves unsupported started claims as frozen uncertainty after real loss', async () => { const b = await stock(10, receiving); await runTestCommand(runner, f.warehouseId, actor, ctx => insertTask(ctx, { type: 'PUTAWAY', status: 'IN_PROGRESS', skuId: sku, lotId: b.lotId, sourceBalanceId: b.balanceId, destinationLocationId: storage, planned: 10 })); const r = await post('/inventory/adjustments/loss', { balanceId: b.balanceId, expectedVersion: 1, quantity: 5, reason: 'Loss during interrupted work' }); expect(r.status, r.text).toBe(200); expect((commandResponseSchema.parse(r.body).result as {
        frozen: boolean;
    }).frozen).toBe(true); const [t] = await owner.query<{
        status: string;
    }[]>('SELECT status FROM wms.tasks'); expect(t?.status).toBe('IN_PROGRESS'); await assertOrders(); });
    it('denies worker and cross-warehouse mutations without writes', async () => { const before = await counts(); for (const who of [worker, other])
        expect((await post('/orders', { code: 'X', lines: [{ skuId: sku, quantity: 1 }] }, randomUUID(), who)).status).toBe(403); expect(await counts()).toEqual(before); });
    it('rolls back allocation when operation insertion fails', async () => { await stock(10); const o = await order(10); const before = await counts(); await owner.query('REVOKE INSERT ON wms.operations FROM wms_runtime'); try {
        expect((await post(`/orders/${o.id}/reserve`, { expectedVersion: o.version })).status).toBe(500);
    }
    finally {
        await owner.query('GRANT INSERT ON wms.operations TO wms_runtime');
    } expect((await get(o.id)).commitments).toHaveLength(0); expect(await counts()).toEqual(before); await assertOrders(); });
    it('replaces blocked backing only with a complete alternative plan and preserves stock', async () => {
        await stock(10);
        let o = await reserve(await order(10));
        const loc = (await api.get('/locations/' + storage)).body as unknown;
        const parsed = locationSchema.parse(loc);
        await api.put('/locations/' + storage, { type: parsed.type, active: true, blocked: true, capabilities: parsed.capabilities, unitCapacity: parsed.unitCapacity, maxWeightG: parsed.maxWeightG, spatial: parsed.spatial, expectedVersion: parsed.version });
        let result = await post(`/orders/${o.id}/reallocate`, { expectedVersion: o.version });
        o = orderSchema.parse(commandResponseSchema.parse(result.body).result);
        expect(o.commitments[0]?.s).toBe(10);
        expect(o.commitments[0]?.d).toBe(0);
        expect(o.holdReason).toBeTruthy();
        const zone = await api.zone('ALT');
        const alt = await api.location(zone.id, 'ALT');
        await stock(10, alt.id);
        result = await post(`/orders/${o.id}/reallocate`, { expectedVersion: o.version });
        const after = orderSchema.parse(commandResponseSchema.parse(result.body).result);
        expect(after.lines[0]?.invalidBacking).toBe(0);
        expect(after.commitments.find(c => c.r === 10)).toBeDefined();
        expect(inventorySummarySchema.parse((await api.get('/inventory/summary')).body).skus[0]?.physical).toBe(20);
        await assertOrders();
    });
    it('pairs fulfilment loss with F-to-D and retains truthful custody', async () => {
        const b = await stock(10);
        const o = await reserve(await order(10));
        const c = o.commitments[0]!;
        const z = await api.zone('PACK');
        const pack = await api.location(z.id, 'PACK', { type: 'PACKING' });
        const picked = await runTestCommand(runner, f.warehouseId, actor, async (ctx) => { const move = await moveStock(ctx, { type: 'PICK', fromBalanceId: b.balanceId, to: { locationId: pack.id, condition: 'ACCEPTED', commitmentId: c.id }, quantity: 5 }); await shiftCommitment(ctx, { commitmentId: c.id, from: 'S', to: 'F', quantity: 5 }); return move.destination; });
        const custody = picked.body.result as {
            id: string;
            version: number;
        };
        const result = await post('/inventory/adjustments/loss', { balanceId: custody.id, expectedVersion: custody.version, quantity: 3, reason: 'Verified damage removal' });
        expect(result.status, result.text).toBe(200);
        expect((await get(o.id)).lines[0]).toMatchObject({ storage: 5, custody: 2, deficit: 3 });
        expect(inventorySummarySchema.parse((await api.get('/inventory/summary')).body).skus[0]?.physical).toBe(7);
        await assertOrders();
    });
    it('does not replace demand while expired fulfilment remains in custody', async () => {
        const milk = (await api.sku('EXPIRING', { batchTracked: true, expiryTracked: true })).id;
        const b = await placeStock(runner, f.warehouseId, actor, { skuId: milk, locationId: storage, quantity: 10, batchCode: 'OLD', expiryDate: '2026-12-16' });
        let o = await reserve(await create([{ skuId: milk, quantity: 10 }]));
        const z = await api.zone('P');
        const pack = await api.location(z.id, 'P', { type: 'PACKING' });
        await runTestCommand(runner, f.warehouseId, actor, async (ctx) => { await moveStock(ctx, { type: 'PICK', fromBalanceId: b.balanceId, to: { locationId: pack.id, condition: 'ACCEPTED', commitmentId: o.commitments[0]!.id }, quantity: 5 }); await shiftCommitment(ctx, { commitmentId: o.commitments[0]!.id, from: 'S', to: 'F', quantity: 5 }); });
        await placeStock(runner, f.warehouseId, actor, { skuId: milk, locationId: storage, quantity: 20, batchCode: 'NEW', expiryDate: '2026-12-20' });
        clock.set('2026-12-16T06:00:00Z');
        o = await get(o.id);
        const re = await post(`/orders/${o.id}/reallocate`, { expectedVersion: o.version });
        expect(commandResponseSchema.parse(re.body).outcome).toBe('HELD');
        const result = orderSchema.parse(commandResponseSchema.parse(re.body).result);
        expect(result.commitments).toHaveLength(1);
        expect(result.lines[0]).toMatchObject({ storage: 0, custody: 5, deficit: 5 });
        await assertOrders();
    });
    it('serializes concurrent observations so one stale loss cannot apply twice', async () => {
        const b = await stock(10);
        const lock = await holdLock(owner, 'SELECT id FROM wms.warehouses WHERE id=$1 FOR UPDATE', [f.warehouseId]);
        let statuses: number[];
        try {
            const ps = [1, 2].map(() => track(post('/inventory/adjustments/loss', { balanceId: b.balanceId, expectedVersion: 1, quantity: 7, reason: 'Same observed count' })));
            await lockWaiters(observer, 2, ps);
            await release(lock, 'commit');
            statuses = (await Promise.all(ps.map(p => p.promise))).map(r => r.status);
        }
        finally {
            await release(lock, 'rollback');
        }
        expect(statuses.sort()).toEqual([200, 409]);
        expect(inventorySummarySchema.parse((await api.get('/inventory/summary')).body).skus[0]?.physical).toBe(3);
        await assertOrders();
    });
    it('refuses to resolve a physical violation while the violation remains', async () => {
        const zone = await api.zone('TINY');
        const loc = await api.location(zone.id, 'TINY', { unitCapacity: 1 });
        const gain = await post('/inventory/adjustments/gain', { skuId: sku, locationId: loc.id, quantity: 3, batchCode: null, expiryDate: null, receivedAt: null, discoveredAt: now, reason: 'Found count' });
        const result = commandResponseSchema.parse(gain.body).result as {
            balanceId: string;
        };
        const [ex] = await owner.query<{
            id: string;
        }[]>('SELECT id FROM wms.exceptions WHERE balance_id=$1', [result.balanceId]);
        expect((await post('/inventory/adjustments/reconcile', { exceptionId: ex!.id, balanceId: result.balanceId, expectedVersion: 1, observedQuantity: 3, reason: 'Verified' })).status).toBe(409);
        await assertOrders();
    });
    it('checks the order-line equation at commit and rolls back invalid demand edits', async () => { await stock(10); const o = await reserve(await order(10)); await expect(db.query('UPDATE wms.order_lines SET requested=11 WHERE id=$1', [o.lines[0]!.id])).rejects.toMatchObject({ code: '23514' }); expect((await get(o.id)).lines[0]?.quantity).toBe(10); await assertOrders(); });
    it('closes an exception only after a corrected physical count without reversing movements', async () => {
        const zone = await api.zone('CORRECT');
        const loc = await api.location(zone.id, 'CORRECT', { unitCapacity: 1 });
        const gain = await post('/inventory/adjustments/gain', { skuId: sku, locationId: loc.id, quantity: 3, batchCode: null, expiryDate: null, receivedAt: null, discoveredAt: now, reason: 'Observed excess' });
        const result = commandResponseSchema.parse(gain.body).result as {
            balanceId: string;
        };
        const [ex] = await owner.query<{
            id: string;
        }[]>('SELECT id FROM wms.exceptions WHERE balance_id=$1', [result.balanceId]);
        expect((await post('/inventory/adjustments/loss', { balanceId: result.balanceId, expectedVersion: 1, quantity: 2, reason: 'Verified physical removal' })).status).toBe(200);
        expect((await post('/inventory/adjustments/reconcile', { exceptionId: ex!.id, balanceId: result.balanceId, expectedVersion: 2, observedQuantity: 1, reason: 'Source verified' })).status).toBe(200);
        const [b] = await owner.query<{
            quantity: number;
            condition: string;
        }[]>('SELECT quantity,condition FROM wms.inventory_balances WHERE id=$1', [result.balanceId]);
        expect(b).toMatchObject({ quantity: 1, condition: 'RESTRICTED' });
        expect(locationSchema.parse((await api.get('/locations/' + loc.id)).body).blocked).toBe(true);
        await assertOrders();
    });
    it('protects all adjustment commands and reads from workers and other warehouses',async()=>{
      const b=await stock(10);const before=await counts();
      for(const who of [worker,other]){
        for(const [path,payload] of [
          ['/inventory/adjustments/gain',{skuId:sku,locationId:storage,quantity:1,batchCode:null,expiryDate:null,receivedAt:null,discoveredAt:now,reason:'Unauthorized'}],
          ['/inventory/adjustments/loss',{balanceId:b.balanceId,expectedVersion:1,quantity:1,reason:'Unauthorized'}],
          ['/inventory/adjustments/reconcile',{exceptionId:randomUUID(),balanceId:b.balanceId,expectedVersion:1,observedQuantity:10,reason:'Unauthorized'}],
        ] as const)expect((await post(path,payload,randomUUID(),who)).status).toBe(403);
        expect((await request(app).get(`/api/v1/warehouses/${f.warehouseId}/inventory/adjustments`).set('Cookie',cookieHeader(who.token))).status).toBe(403);
      }
      expect(await counts()).toEqual(before);await assertOrders();
    });
    it('retains started pick uncertainty until its unsupported work is reconciled',async()=>{
      const b=await stock(10);const o=await reserve(await order(10));
      const zone=await api.zone('PICK');const pack=await api.location(zone.id,'PACK',{type:'PACKING'});
      await runTestCommand(runner,f.warehouseId,actor,ctx=>insertTask(ctx,{type:'PICK',status:'IN_PROGRESS',skuId:sku,lotId:b.lotId,sourceBalanceId:b.balanceId,destinationLocationId:pack.id,commitmentId:o.commitments[0]!.id,planned:10}));
      const loss=await post('/inventory/adjustments/loss',{balanceId:b.balanceId,expectedVersion:1,quantity:5,reason:'Verified source loss'});expect(loss.status,loss.text).toBe(200);expect(commandResponseSchema.parse(loss.body).result).toMatchObject({frozen:true});
      const [ex]=await owner.query<{id:string}[]>("SELECT id FROM wms.exceptions WHERE balance_id=$1 AND status='OPEN'",[b.balanceId]);
      expect((await post('/inventory/adjustments/reconcile',{exceptionId:ex!.id,balanceId:b.balanceId,expectedVersion:2,observedQuantity:5,reason:'Count verified but work unresolved'})).status).toBe(409);
      expect((await get(o.id)).lines[0]).toMatchObject({storage:5,deficit:5,invalidBacking:5});await assertOrders();
    });

});
