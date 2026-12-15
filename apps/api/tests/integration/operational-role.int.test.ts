import type { DataSource } from 'typeorm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createTestDataSource } from '../helpers/database.js';
import { dedicate, expect200, REPLENISHMENT_INVARIANTS, setupReplenishmentWorld, type ReplenishmentWorld } from '../helpers/replenishment.js';
import { replenishmentExecutionReason } from '../../src/modules/replenishment/replenishment.execution.js';

describe('INT-02 R02: role transitions preserve outstanding replenishment', () => {
  let db: DataSource, owner: DataSource, w: ReplenishmentWorld;
  beforeAll(async () => { db = createTestDataSource('runtime'); owner = createTestDataSource('migrator'); await Promise.all([db.initialize(), owner.initialize()]); });
  afterAll(async () => { await Promise.all([db.destroy(), owner.destroy()]); });
  beforeEach(async () => { w = await setupReplenishmentWorld(db, owner); });
  async function task() {
    await w.place(w.reserve1, w.rice.id, 100);
    await dedicate(w, w.pick, w.rice.id, { min: 20, max: 50 });
    return (await w.rep.planned()).createdTaskIds[0]!;
  }
  it.each(['OPEN', 'IN_PROGRESS', 'EXCEPTION'] as const)('protects a reserve source used by %s work', async status => {
    const id = await task();
    if (status !== 'OPEN') { expect200(await w.mgr.assign(id, w.worker.userId)); await w.wrk.startTask(id); }
    if (status === 'EXCEPTION') expect200(await w.wrk.reportException(id, 'Verify source before changing its role'));
    const source = (await w.rep.locations()).find(l => l.id === w.reserve1.id)!;
    const changed = await w.rep.setRole(source.id, true, source.version);
    expect(changed.status).toBe(409);
    expect(await owner.query<unknown[]>(REPLENISHMENT_INVARIANTS[2]!.sql)).toEqual([]);
    expect((await w.rep.locations()).find(l => l.id === source.id)?.forwardPick).toBe(false);
    expect((await w.mgr.task(id)).status).toBe(status);
  });
  it('permits the role change after explicit cancellation releases the outgoing claim', async () => {
    const id = await task(); expect200(await w.mgr.cancel(id, 'Replace the plan before reclassifying storage'));
    const source = (await w.rep.locations()).find(l => l.id === w.reserve1.id)!;
    expect200(await w.rep.setRole(source.id, true, source.version));
    expect((await w.rep.locations()).find(l => l.id === source.id)?.forwardPick).toBe(true);
  });
  it('fails closed on an inconsistent pre-correction source role, in provider and start', async () => {
    const id = await task();
    // Represents records an older version could create; public commands must no longer allow it.
    await owner.query('UPDATE wms.locations SET forward_pick=true WHERE id=$1', [w.reserve1.id]);
    expect(await replenishmentExecutionReason({ manager: db.manager, warehouse: { id: w.fixtures.warehouseId }, businessDate: '2026-12-15' }, { id })).toContain('reserve');
    expect200(await w.mgr.assign(id, w.worker.userId));
    expect((await w.wrk.start(id)).status).toBe(409);
    expect((await w.mgr.task(id)).status).toBe('OPEN');
  });
});
