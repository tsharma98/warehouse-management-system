import { randomUUID } from 'node:crypto';
import { orderListSchema, orderSchema } from '@wms/contracts';
import type { DataSource } from 'typeorm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createTestDataSource } from '../helpers/database.js';
import { setupInboundWorld, type InboundWorld } from '../helpers/inbound.js';
import { inboundApi } from '../helpers/inbound.js';
import { readSnapshot } from '../../src/db/read-snapshot.js';
import { listOrders } from '../../src/modules/orders/orders.queries.js';

describe('manager order pagination (FRV-03)', () => {
  let db: DataSource;
  let owner: DataSource;
  let w: InboundWorld;
  beforeAll(async () => {
    db = createTestDataSource('runtime');
    owner = createTestDataSource('migrator');
    await Promise.all([db.initialize(), owner.initialize()]);
  });
  afterAll(async () => { await Promise.all([db.destroy(), owner.destroy()]); });
  beforeEach(async () => { w = await setupInboundWorld(db, owner); });

  // Deliberately equal creation times prove that the stable ID tie-breaker orders page boundaries.
  async function fixtures(count: number, warehouseId = w.fixtures.warehouseId, prefix = 'PAGE') {
    await owner.query(`INSERT INTO wms.orders(warehouse_id,code,demand_date,created_at,updated_at)
      SELECT $1, $2::text || '-' || n::text, '2026-12-15'::date,
             '2026-12-15T06:00:00Z'::timestamptz,'2026-12-15T06:00:00Z'::timestamptz
      FROM generate_series(1,$3) n`, [warehouseId, prefix, count]);
    return owner.query<{ id: string }[]>('SELECT id FROM wms.orders WHERE warehouse_id=$1 ORDER BY created_at DESC,id ASC', [warehouseId]);
  }
  const list = async (query = '') => {
    const response = await w.mgr.get(`/orders${query}`);
    expect(response.status, response.text).toBe(200);
    return orderListSchema.parse(response.body);
  };

  it.each([0, 1, 200, 205])('pages %i orders without omissions or duplicates', async count => {
    const ids = await fixtures(count);
    const first = await list('?limit=200&offset=0');
    const second = await list('?limit=200&offset=200');
    expect(first.page).toEqual({ limit: 200, offset: 0, total: count });
    expect(second.page).toEqual({ limit: 200, offset: 200, total: count });
    expect([...first.items, ...second.items].map(o => o.id)).toEqual(ids.map(o => o.id));
    expect(new Set([...first.items, ...second.items].map(o => o.id)).size).toBe(count);
    expect((await list()).page).toEqual({ limit: 50, offset: 0, total: count });
    const beyond = await list('?offset=999');
    expect(beyond.items).toEqual([]);
    expect(beyond.page.total).toBe(count);
  });

  it('returns recorded held/cancelling older orders through filters and preserves detail reads', async () => {
    const ids = await fixtures(205);
    const oldest = ids.at(-1)!.id;
    await owner.query("UPDATE wms.orders SET lifecycle='CANCELLING',reserve_failed_reason='Verified stop needed' WHERE id=$1", [oldest]);
    const filtered = await list('?lifecycle=CANCELLING&held=true&limit=1&offset=0&q=page');
    expect(filtered.page.total).toBe(1);
    expect(filtered.items[0]).toMatchObject({ id: oldest, lifecycle: 'CANCELLING', holdReason: 'Verified stop needed' });
    const detail = await w.mgr.get(`/orders/${oldest}`);
    expect(orderSchema.parse(detail.body).id).toBe(oldest);
    expect((await list('?held=false')).page.total).toBe(204);
    expect((await list('?lifecycle=OPEN')).page.total).toBe(204);
    expect((await list('?lifecycle=CANCELLING&held=false')).page.total).toBe(0);
  });

  it('escapes wildcard characters and treats code search as a literal case-insensitive substring', async () => {
    await fixtures(1, w.fixtures.warehouseId, 'A_B');
    await fixtures(1, w.fixtures.warehouseId, 'AXB');
    expect((await list('?q=a_b')).items.map(o => o.code)).toEqual(['A_B-1']);
    expect((await list('?q=%25')).page.total).toBe(0);
    expect((await list('?q=%5C')).page.total).toBe(0);
  });

  it.each(['limit=0', 'limit=201', 'limit=1.5', 'limit=1e2', 'limit=', 'limit=1&limit=2', 'offset=-1',
    'offset=1000001', 'offset=', 'offset=1.5', 'offset=abc', 'offset[]=1', 'held=1', 'lifecycle=HELD', 'q=' + 'a'.repeat(65)])(
    'refuses invalid query %s', async query => { expect((await w.mgr.get(`/orders?${query}`)).status).toBe(400); },
  );

  it('scopes items and counts to the warehouse and denies workers/foreign membership', async () => {
    const local = await fixtures(2);
    const foreign = await fixtures(3, w.fixtures.otherWarehouseId, 'FOREIGN');
    expect((await list()).page.total).toBe(2);
    expect((await list()).items.map(o => o.id)).toEqual(local.map(o => o.id));
    expect((await w.wrk.get('/orders?limit=1')).status).toBe(403);
    const foreignManager = inboundApi(w.app, w.fixtures.warehouseId, w.otherManager.token);
    expect((await foreignManager.get('/orders')).status).toBe(403);
    const other = inboundApi(w.app, w.fixtures.otherWarehouseId, w.otherManager.token);
    const result = orderListSchema.parse((await other.get('/orders')).body);
    expect(result.page.total).toBe(3);
    expect(result.items.map(o => o.id)).toEqual(foreign.map(o => o.id));
    expect((await w.mgr.get(`/orders/${foreign[0]!.id}`)).status).toBe(404);
  });

  it('counts and pages from one read-only snapshot while another connection inserts an order', async () => {
    await fixtures(1);
    await readSnapshot(db, async manager => {
      // Establish the snapshot, then commit a concurrent insertion outside it.
      await manager.query('SELECT id FROM wms.orders WHERE warehouse_id=$1', [w.fixtures.warehouseId]);
      await owner.query(`INSERT INTO wms.orders(id,warehouse_id,code,demand_date,created_at,updated_at)
        VALUES($1,$2,'LATER','2026-12-15',now(),now())`, [randomUUID(), w.fixtures.warehouseId]);
      const page = await listOrders({ manager, warehouse: { id: w.fixtures.warehouseId, code: 'DEMO', timezone: 'Asia/Kolkata', currency: 'INR' }, businessDate: '2026-12-15' }, { limit: 200, offset: 0 });
      expect(page.items).toHaveLength(1);
      expect(page.page.total).toBe(1);
      await expect(manager.query("UPDATE wms.orders SET code='INVALID'")).rejects.toMatchObject({ code: '25006' });
    });
    expect((await list()).page.total).toBe(2);
  });
});
