import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { DataSource } from 'typeorm';
import { commandResponseSchema, planningReportSchema, planningSettingsSchema, orderSchema, skuSchema, type PlanningReport } from '@wms/contracts';
import { createTestDataSource } from '../helpers/database.js';
import { setupInboundWorld, receiveInFull, acceptAll, destinationOf, INBOUND_INVARIANTS, type InboundWorld } from '../helpers/inbound.js';
import { expectInventoryInvariants } from '../helpers/inventory-oracle.js';
import { ORDER_INVARIANTS } from '../helpers/orders-oracle.js';
import { cookieHeader } from '../helpers/app.js';
import { holdLock, lockWaiters, release, track } from '../helpers/locks.js';
import { readSnapshot } from '../../src/db/read-snapshot.js';
import { report } from '../../src/modules/planning/planning.report.js';
describe('PLAN-INTEL production handlers', () => {
    let db: DataSource, owner: DataSource, w: InboundWorld;
    beforeAll(async () => { db = createTestDataSource('runtime'); owner = createTestDataSource('migrator'); await Promise.all([db.initialize(), owner.initialize()]); });
    afterAll(async () => { await Promise.all([db.destroy(), owner.destroy()]); });
    beforeEach(async () => { w = await setupInboundWorld(db, owner); w.clock.set('2026-12-14T06:00:00Z'); });
    async function read(query = ''): Promise<PlanningReport> { const r = await w.mgr.get(`/planning/report${query}`); expect(r.status, r.text).toBe(200); return planningReportSchema.parse(r.body); }
    async function configure(p: Record<string, unknown> = {}) { const r = await w.mgr.get('/planning/settings'); const { version, ...s } = planningSettingsSchema.parse(r.body); const response = await w.mgr.post('/planning/settings', { ...s, historyStartDate: '2026-12-07', productiveHoursPerDay: '8', availableWorkers: 1, receivingRate: '10', putawayRate: '10', pickingRate: '10', packingRate: '2', hourlyLabourCost: '1.2345', ...p, expectedVersion: version }); expect(response.status, response.text).toBe(200); return response; }
    async function order(n: number, sku = w.rice.id) { return w.mgr.result(await w.mgr.post('/orders', { code: `O-${randomUUID().slice(0, 8)}`, lines: [{ skuId: sku, quantity: n }] }), orderSchema); }
    async function synthetic(rows: {
        date: string;
        skuId: string;
        orderKey: string;
        units: number;
    }[], coverageStart = '2026-12-07', coverageEnd = '2026-12-13') { const r = await w.mgr.post('/planning/synthetic-history', { coverageStart, coverageEnd, rows }); expect(r.status, r.text).toBe(200); return r; }
    async function stored(n: number, sku = w.rice, expiryDate?: string) { const r = await receiveInFull(w, owner, { skuId: sku.id, skuScan: sku.code, quantity: n, ...(expiryDate ? { batchCode: 'B1', expiryDate } : {}) }); const a = await acceptAll(w, owner, r.balanceId, n, sku.code, expiryDate ? 'B1' : null); const t = await w.mgr.putawayTask(a, n, expiryDate ? w.cold1.id : w.ambient.id, w.fixtures.workerId); await w.wrk.startTask(t.id); const c = await w.wrk.confirmTask(t.id, { type: 'PUTAWAY', quantity: n, sourceLocationScan: w.rcv.code, destinationLocationScan: expiryDate ? w.cold1.code : w.ambient.code, skuScan: sku.code, batchScan: expiryDate ? 'B1' : null }); return destinationOf(owner, c.movementIds[0]!); }
    async function changeCost(id: string, cost: string) { const sku = skuSchema.parse((await w.mgr.get(`/skus/${id}`)).body); const { name, batchTracked, expiryTracked, requiredCapabilities, unitWeightG, active, identifiers } = sku; const r = await request(w.app).put(`/api/v1/warehouses/${w.fixtures.warehouseId}/skus/${id}`).set('Cookie', cookieHeader(w.manager.token)).set('Origin', 'http://app.test').set('Idempotency-Key', randomUUID()).send({ name, batchTracked, expiryTracked, requiredCapabilities, unitWeightG, active, identifiers, unitCost: cost, expectedVersion: sku.version }); expect(r.status, r.text).toBe(200); }
    const scenario = async () => { await configure({ upliftPct: '20' }); await synthetic([{ date: '2026-12-08', skuId: w.rice.id, orderKey: 'H1', units: 70 }]); };
    it('AT-18 reference: 70/7×7×1.2=84; 50 available +20 backlog yields shortage54', async () => { await scenario(); await stored(50); await order(20); const r = await read('?historySource=SYNTHETIC'); expect(r.history).toMatchObject({ units: '70', distinctOrders: '1', coveredDays: 7, source: 'SYNTHETIC', confidence: 'AVAILABLE' }); expect(r.forecast.find(f => f.skuId === w.rice.id)).toMatchObject({ forecastUnits: '84', available: '50', unbackedBacklog: '20', shortage: '54' }); expect(r.recommendations.find(x => x.rule === 'SHORTAGE')?.evidence).toContain('shortage 54'); await expectInventoryInvariants(owner, [...INBOUND_INVARIANTS, ...ORDER_INVARIANTS]); });
    it('real demand uses local creation date, repeated lines and non-dispatched orders; excludes cancellations', async () => { await configure(); w.clock.set('2026-12-07T18:31:00Z'); const a = await order(30); const cancelled = await order(99); await w.mgr.post(`/orders/${cancelled.id}/cancel`, { expectedVersion: cancelled.version, reason: 'Cancelled test order' }); w.clock.set('2026-12-13T18:31:00Z'); await order(40); w.clock.set('2026-12-14T06:00:00Z'); const r = await read(); expect(r.history.units).toBe('30'); expect(r.history.distinctOrders).toBe('1'); expect(r.forecast.find(f => f.skuId === w.rice.id)?.forecastUnits).toBe('30'); expect(a.lifecycle).toBe('OPEN'); });
    it('missing coverage is unavailable; partial coverage uses covered days; known zeros count', async () => { let r = await read(); expect(r.history.confidence).toBe('UNAVAILABLE'); expect(r.forecast[0]?.forecastUnits).toBeNull(); expect(r.workforce.totalHours).toBeNull(); await configure({ historyStartDate: '2026-12-12' }); r = await read(); expect(r.history).toMatchObject({ coveredDays: 2, confidence: 'LOW' }); expect(r.forecast.every(f => f.forecastUnits === '0')).toBe(true); await configure(); r = await read(); expect(r.history).toMatchObject({ coveredDays: 7, confidence: 'AVAILABLE', units: '0' }); expect(r.workforce.forecastOrders).toBeNull(); });
    it('synthetic coverage gaps and known zeros stay separate from real history', async () => { await scenario(); await order(9); const real = await read(), syn = await read('?historySource=SYNTHETIC'); expect(real.history.units).toBe('0'); expect(syn.history.units).toBe('70'); await synthetic([], '2026-12-10', '2026-12-12'); expect((await read('?historySource=SYNTHETIC')).history).toMatchObject({ coveredDays: 3, confidence: 'LOW', units: '0' }); });
    it('AT-19 distinct-order estimate across SKUs and multi-day pooled denominator', async () => { await configure({ horizonDays: 7, availableWorkers: 0 }); await synthetic([{ date: '2026-12-08', skuId: w.rice.id, orderKey: 'H1', units: 35 }, { date: '2026-12-08', skuId: w.milk.id, orderKey: 'H1', units: 35 }]); await w.mgr.post('/orders', { code: 'MULTI', lines: [{ skuId: w.rice.id, quantity: 10 }, { skuId: w.milk.id, quantity: 10 }, { skuId: w.rice.id, quantity: 10 }] }); const r = await read('?historySource=SYNTHETIC'); expect(r.history.distinctOrders).toBe('1'); expect(r.workforce).toMatchObject({ forecastOrders: '1', existingOrders: '1', totalHours: '11.0000', requiredWorkers: '1', gap: '1' }); expect(r.workforce.operations.find(o => o.operation === 'picking')).toMatchObject({ knownWorkload: '30', forecastWorkload: '70', hours: '10.0000' }); expect(r.workforce.operations.find(o => o.operation === 'packing')).toMatchObject({ knownWorkload: '1', forecastWorkload: '1', hours: '1.0000' }); expect(r.workforce.labourCost).toEqual({ exact: '13.5795', display: '13.58' }); });
    it('receiving and putaway count due/overdue remainder once and exclude outside-window expectations', async () => { await scenario(); await w.mgr.order({ code: 'DUE', expectedDate: '2026-12-14', receivingLocationId: w.rcv.id, receiptAssigneeUserId: null, lines: [{ skuId: w.rice.id, expectedQuantity: 40 }] }); await w.mgr.order({ code: 'LATER', expectedDate: '2026-12-30', receivingLocationId: w.rcv.id, receiptAssigneeUserId: null, lines: [{ skuId: w.rice.id, expectedQuantity: 100 }] }); const a = await receiveInFull(w, owner, { skuId: w.rice.id, skuScan: w.rice.code, quantity: 10 }); await acceptAll(w, owner, a.balanceId, 10, w.rice.code, null); const r = await read('?historySource=SYNTHETIC'); expect(r.workforce.operations.find(o => o.operation === 'receiving')?.knownWorkload).toBe('40'); expect(r.workforce.operations.find(o => o.operation === 'putaway')?.knownWorkload).toBe('50'); });
    it('valid backed S excluded from unbacked backlog; read-time expired S counted without mutation', async () => { await configure(); await stored(30, w.milk, '2026-12-16'); const o = await order(20, w.milk.id); w.mgr.result(await w.mgr.post(`/orders/${o.id}/reserve`, { expectedVersion: o.version }), orderSchema); let r = await read(); expect(r.forecast.find(f => f.skuId === w.milk.id)).toMatchObject({ available: '10', unbackedBacklog: '0', invalidBacking: '0' }); w.clock.set('2026-12-16T06:00:00Z'); r = await read(); expect(r.forecast.find(f => f.skuId === w.milk.id)).toMatchObject({ available: '0', unbackedBacklog: '20', invalidBacking: '20' }); const [c] = await owner.query<{
        s: string;
        d: string;
    }[]>('SELECT sum(s)::text AS s,sum(d)::text AS d FROM wms.commitments'); expect(c).toEqual({ s: '20', d: '0' }); });
    it('valid picked custody reduces picking and backlog; expired F retained once for planning', async () => { await configure(); await stored(30, w.milk, '2026-12-16'); let o = await order(20, w.milk.id); o = w.mgr.result(await w.mgr.post(`/orders/${o.id}/reserve`, { expectedVersion: o.version }), orderSchema); const pack = await w.catalog.location(w.zone.id, 'PACK', { type: 'PACKING', capabilities: ['CHILLED'] }); o = w.mgr.result(await w.mgr.post(`/orders/${o.id}/release`, { expectedVersion: o.version, packingLocationId: pack.id, assigneeUserId: w.fixtures.workerId }), orderSchema); const [t] = await owner.query<{
        id: string;
    }[]>("SELECT id FROM wms.tasks WHERE order_id=$1 AND type='PICK'", [o.id]); await w.wrk.startTask(t!.id); await w.wrk.confirmTask(t!.id, { type: 'PICK', quantity: 10, sourceLocationScan: w.cold1.code, destinationLocationScan: pack.code, skuScan: w.milk.code, batchScan: 'B1' }); let r = await read(); expect(r.forecast.find(f => f.skuId === w.milk.id)).toMatchObject({ unbackedBacklog: '0', invalidBacking: '0' }); expect(r.workforce.operations.find(o => o.operation === 'picking')?.knownWorkload).toBe('10'); w.clock.set('2026-12-16T06:00:00Z'); r = await read(); expect(r.forecast.find(f => f.skuId === w.milk.id)).toMatchObject({ unbackedBacklog: '20', invalidBacking: '20' }); expect(r.workforce.operations.find(o => o.operation === 'picking')?.knownWorkload).toBe('20'); });
    it('AT-21 exact current valuation, unknown cost and immutable loss snapshots despite later SKU cost edits/retries', async () => { await configure(); const sku = w.mgr.result(await w.mgr.post('/skus', { code: 'COST', name: 'Cost SKU', batchTracked: false, expiryTracked: false, requiredCapabilities: [], identifiers: [], unitCost: '1.2345', unitWeightG: 100 }), skuSchema); const balance = await stored(3, sku); await receiveInFull(w, owner, { skuId: w.rice.id, skuScan: w.rice.code, quantity: 2 }); let r = await read(); expect(r.financials.physical).toEqual({ exact: '3.7035', display: '3.70', unknownUnits: '2' }); const [b] = await owner.query<{
        version: number;
    }[]>('SELECT version FROM wms.inventory_balances WHERE id=$1', [balance]); const payload = { balanceId: balance, expectedVersion: b!.version, quantity: 1, reason: 'Verified loss' }, key = randomUUID(); expect((await w.mgr.post('/inventory/adjustments/loss', payload, key)).status).toBe(200); expect((await w.mgr.post('/inventory/adjustments/loss', payload, key)).status).toBe(200); await changeCost(sku.id, '9'); r = await read(); expect(r.financials.loss).toEqual({ exact: '1.2345', display: '1.23', unknownUnits: '0' }); expect(r.financials.losses).toHaveLength(1); expect(r.financials.losses[0]?.unitCostSnapshot).toBe('1.2345'); expect(r.financials.physical.exact).toBe('18.0000'); });
    it('unknown loss costs stay unknown and cannot be retroactively priced', async () => { await configure(); const b = await stored(3); const [v] = await owner.query<{
        version: number;
    }[]>('SELECT version FROM wms.inventory_balances WHERE id=$1', [b]); await w.mgr.post('/inventory/adjustments/loss', { balanceId: b, expectedVersion: v!.version, quantity: 2, reason: 'Counted loss' }); await changeCost(w.rice.id, '7'); const r = await read(); expect(r.financials.loss).toMatchObject({ exact: '0.0000', unknownUnits: '2' }); });
    it('AT-22 expiry, capacity and staffing evidence: read-only repeated HTTP GETs change no operational state', async () => { await scenario(); await stored(90, w.milk, '2026-12-16'); const before = await state(); let r = await read('?historySource=SYNTHETIC'); expect(r.recommendations.some(x => x.rule === 'NEAR_EXPIRY')).toBe(true); expect(r.recommendations.some(x => x.rule === 'CAPACITY_UNIT' && x.entityId === w.cold1.id)).toBe(true); expect(r.locations.find(x => x.locationId === w.cold1.id)).toMatchObject({ effectiveUnits: '90', unitUtilizationPct: '90.00' }); await read('?historySource=SYNTHETIC'); expect(await state()).toEqual(before); w.clock.set('2026-12-16T06:00:00Z'); r = await read('?historySource=SYNTHETIC'); expect(r.recommendations.some(x => x.rule === 'EXPIRED')).toBe(true); expect(r.financials.nearExpiry.exact).toBe('0.0000'); });
    async function state() { return owner.query<{
        entity: string;
        value: unknown;
    }[]>(`SELECT * FROM (SELECT 'balances' AS entity,to_jsonb(b) AS value FROM wms.inventory_balances b UNION ALL SELECT 'commitments',to_jsonb(c) FROM wms.commitments c UNION ALL SELECT 'tasks',to_jsonb(t) FROM wms.tasks t UNION ALL SELECT 'operations',to_jsonb(o) FROM wms.operations o UNION ALL SELECT 'audit',to_jsonb(a) FROM wms.audit_events a UNION ALL SELECT 'orders',to_jsonb(o) FROM wms.orders o) state ORDER BY entity,value::text`); }
    it('warehouse isolation, worker denial and manager-only settings mutation', async () => { for (const path of ['/planning/report', '/planning/settings', '/intelligence/recommendations', '/intelligence/financials']) {
        expect((await w.wrk.get(path)).status).toBe(403);
        expect((await request(w.app).get(`/api/v1/warehouses/${w.fixtures.warehouseId}${path}`).set('Cookie', cookieHeader(w.otherManager.token))).status).toBe(403);
    } const { version, ...s } = planningSettingsSchema.parse((await w.mgr.get('/planning/settings')).body); expect((await w.wrk.post('/planning/settings', { ...s, expectedVersion: version })).status).toBe(403); expect((await w.wrk.post('/planning/synthetic-history', { coverageStart: '2026-12-07', coverageEnd: '2026-12-13', rows: [] })).status).toBe(403); });
    it('settings replay, mismatch conflict, stale concurrent saves and audit attribution', async () => { const { version, ...s } = planningSettingsSchema.parse((await w.mgr.get('/planning/settings')).body), key = randomUUID(), body = { ...s, expectedVersion: version }; const [a, b] = await Promise.all([w.mgr.post('/planning/settings', body, key), w.mgr.post('/planning/settings', body, key)]); expect([a.status, b.status]).toEqual([200, 200]); expect([commandResponseSchema.parse(a.body).replayed, commandResponseSchema.parse(b.body).replayed].sort()).toEqual([false, true]); expect((await w.mgr.post('/planning/settings', { ...body, upliftPct: '30' }, key)).status).toBe(409); expect((await w.mgr.post('/planning/settings', body)).status).toBe(409); const events = await owner.query<{
        actor_user_id: string;
        action: string;
    }[]>("SELECT o.actor_user_id,a.action FROM wms.audit_events a JOIN wms.operations o ON o.id=a.operation_id WHERE a.action='planning.configured'"); expect(events).toEqual([{ actor_user_id: w.manager.userId, action: 'planning.configured' }]); });
    it('settings rollback after downstream operation insert failure', async () => { const { version, ...s } = planningSettingsSchema.parse((await w.mgr.get('/planning/settings')).body); await owner.query("CREATE FUNCTION wms.fail_planning() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.command='planning.configure' THEN RAISE EXCEPTION 'injected'; END IF; RETURN NEW; END $$"); await owner.query('CREATE TRIGGER fail_planning BEFORE INSERT ON wms.operations FOR EACH ROW EXECUTE FUNCTION wms.fail_planning()'); try {
        expect((await w.mgr.post('/planning/settings', { ...s, expectedVersion: version, upliftPct: '15' })).status).toBe(500);
        expect(planningSettingsSchema.parse((await w.mgr.get('/planning/settings')).body)).toMatchObject({ version, upliftPct: '0.0000' });
    }
    finally {
        await owner.query('DROP TRIGGER fail_planning ON wms.operations');
        await owner.query('DROP FUNCTION wms.fail_planning()');
    } });
    it('revoked manager cannot configure while waiting for warehouse lock', async () => { const { version, ...s } = planningSettingsSchema.parse((await w.mgr.get('/planning/settings')).body); const barrier = await holdLock(owner, 'SELECT id FROM wms.warehouses WHERE id=$1 FOR UPDATE', [w.fixtures.warehouseId]); try {
        const pending = track(w.mgr.post('/planning/settings', { ...s, expectedVersion: version }));
        await lockWaiters(db, 1, [pending]);
        await barrier.query('UPDATE wms.warehouse_memberships SET active=false WHERE warehouse_id=$1 AND user_id=$2', [w.fixtures.warehouseId, w.manager.userId]);
        await release(barrier, 'commit');
        expect((await pending.promise).status).toBe(403);
    }
    finally {
        await release(barrier, 'rollback');
    } });
    it('snapshot remains consistent across concurrent settings commit', async () => { await configure(); await readSnapshot(db, async (manager) => { await manager.query('SELECT id FROM wms.warehouses'); await configure({ upliftPct: '50' }); const r = await report(manager, w.fixtures.warehouseId, w.clock.now(), { historySource: 'REAL' }); expect(r.settings.upliftPct).toBe('0.0000'); }); expect((await read()).settings.upliftPct).toBe('50.0000'); });
    it('synthetic imports reject other-warehouse SKUs and invalid dates; snapshots append-only with exact retry', async () => { const key = randomUUID(), body = { coverageStart: '2026-12-07', coverageEnd: '2026-12-13', rows: [{ date: '2026-12-08', skuId: w.rice.id, orderKey: 'A', units: 7 }] }; expect((await w.mgr.post('/planning/synthetic-history', body, key)).status).toBe(200); expect(commandResponseSchema.parse((await w.mgr.post('/planning/synthetic-history', body, key)).body).replayed).toBe(true); await synthetic([]); expect((await read('?historySource=SYNTHETIC')).history.units).toBe('0'); expect((await owner.query<unknown[]>('SELECT * FROM wms.synthetic_demand')).length).toBe(1); await expect(db.query('DELETE FROM wms.synthetic_demand')).rejects.toThrow(); expect((await w.mgr.post('/planning/synthetic-history', { ...body, rows: [{ ...body.rows[0], skuId: randomUUID() }] })).status).toBe(404); expect((await w.mgr.post('/planning/synthetic-history', { ...body, coverageEnd: '2026-12-14' })).status).toBe(400); });
    it('AT-22/23 pending unit and weight claims trigger at85%, and confirmation does not double count occupancy', async () => {
        const loc = await w.catalog.location(w.zone.id, 'LIMITED', { capabilities: ['CHILLED'], unitCapacity: 100, maxWeightG: 100000 });
        const receipt = await receiveInFull(w, owner, { skuId: w.milk.id, skuScan: w.milk.code, quantity: 85, batchCode: 'B1', expiryDate: '2026-12-20' });
        const accepted = await acceptAll(w, owner, receipt.balanceId, 85, w.milk.code, 'B1');
        const t = await w.mgr.putawayTask(accepted, 85, loc.id, w.fixtures.workerId);
        let r = await read();
        expect(r.locations.find(l => l.locationId === loc.id)).toMatchObject({ physicalUnits: '0', pendingUnits: '85', effectiveUnits: '85', effectiveGrams: '85000', unitUtilizationPct: '85.00', weightUtilizationPct: '85.00' });
        expect(r.recommendations.filter(x => x.entityId === loc.id).map(x => x.rule).sort()).toEqual(['CAPACITY_UNIT', 'CAPACITY_WEIGHT']);
        await w.wrk.startTask(t.id);
        await w.wrk.confirmTask(t.id, { type: 'PUTAWAY', quantity: 5, sourceLocationScan: w.rcv.code, destinationLocationScan: loc.code, skuScan: w.milk.code, batchScan: 'B1' });
        r = await read();
        expect(r.locations.find(l => l.locationId === loc.id)).toMatchObject({ physicalUnits: '5', pendingUnits: '80', effectiveUnits: '85', effectiveGrams: '85000' });
        await expectInventoryInvariants(owner, INBOUND_INVARIANTS);
    });
    it('unknown stock weights stay unknown in utilization, and missing rates prevent complete staffing totals', async () => {
        const sku = await w.catalog.sku('UNKNOWN-WEIGHT');
        await receiveInFull(w, owner, { skuId: sku.id, skuScan: sku.code, quantity: 2 });
        await configure({ receivingRate: null });
        const r = await read();
        expect(r.locations.find(l => l.locationId === w.rcv.id)).toMatchObject({ effectiveGrams: null, weightUtilizationPct: null });
        expect(r.workforce.totalHours).toBeNull();
        expect(r.workforce.requiredWorkers).toBeNull();
        expect(r.workforce.limitations).toContain('Missing receiving productivity rate.');
    });
    it('commitment deficit and physical discrepancy recommendations retain entity evidence', async () => {
        const b = await stored(10);
        let o = await order(10);
        o = w.mgr.result(await w.mgr.post(`/orders/${o.id}/reserve`, { expectedVersion: o.version }), orderSchema);
        const [v] = await owner.query<{
            version: number;
        }[]>('SELECT version FROM wms.inventory_balances WHERE id=$1', [b]);
        expect((await w.mgr.post('/inventory/adjustments/loss', { balanceId: b, expectedVersion: v!.version, quantity: 3, reason: 'Verified stock loss' })).status).toBe(200);
        const r = await read();
        expect(r.recommendations.find(x => x.rule === 'DEFICIT')).toMatchObject({ entityId: o.id, evidence: `Order ${o.code}: 3 commitment deficit units.`, actionHref: `/manager/orders?order=${o.id}` });
        expect(r.forecast.find(f => f.skuId === w.rice.id)).toMatchObject({ available: '0', unbackedBacklog: '3', deficit: '3' });
    });
    it('historical demand retains requested cancellation until cancellation is terminal', async () => {
        await configure();w.clock.set('2026-12-08T06:00:00Z');await stored(10);
        let o=await order(10);o=w.mgr.result(await w.mgr.post(`/orders/${o.id}/reserve`,{expectedVersion:o.version}),orderSchema);
        const packing=await w.catalog.location(w.zone.id,'PACK',{type:'PACKING'});
        o=w.mgr.result(await w.mgr.post(`/orders/${o.id}/release`,{expectedVersion:o.version,packingLocationId:packing.id,assigneeUserId:w.fixtures.workerId}),orderSchema);
        const [t]=await owner.query<{id:string}[]>("SELECT id FROM wms.tasks WHERE order_id=$1 AND type='PICK'",[o.id]);await w.wrk.startTask(t!.id);
        o=orderSchema.parse((await w.mgr.get(`/orders/${o.id}`)).body);
        o=w.mgr.result(await w.mgr.post(`/orders/${o.id}/cancel`,{expectedVersion:o.version,reason:'Requested cancellation; execution needs reconciliation'}),orderSchema);
        expect(o.lifecycle).toBe('CANCELLING');w.clock.set('2026-12-14T06:00:00Z');
        const r=await read();expect(r.history).toMatchObject({units:'10',distinctOrders:'1'});expect(r.workforce.existingOrders).toBe('0');
    });

    it('near-expiry exposure includes restricted/pending stock and labels the eligible subset', async () => {
        await receiveInFull(w,owner,{skuId:w.milk.id,skuScan:w.milk.code,quantity:3,batchCode:'PENDING',expiryDate:'2026-12-16'});
        const before=await state(),r=await read();
        expect(r.forecast.find(f=>f.skuId===w.milk.id)?.nearExpiry).toBe('3');
        expect(r.recommendations.find(x=>x.rule==='NEAR_EXPIRY')?.evidence).toContain('0 units are eligible for FEFO allocation');
        expect(await state()).toEqual(before);
    });

});
