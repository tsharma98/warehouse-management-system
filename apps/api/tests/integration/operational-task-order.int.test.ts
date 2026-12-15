import { randomUUID } from 'node:crypto';
import { assignmentOverviewSchema, allocationResultSchema, commandResponseSchema } from '@wms/contracts';
import type { DataSource } from 'typeorm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestDataSource } from '../helpers/database.js';
import { setupInboundWorld } from '../helpers/inbound.js';

describe('INT-02 assignment ordering retains stored timestamp precision', () => {
  let db: DataSource, owner: DataSource;
  beforeAll(async () => { db = createTestDataSource('runtime'); owner = createTestDataSource('migrator'); await Promise.all([db.initialize(), owner.initialize()]); });
  afterAll(async () => { await Promise.all([db.destroy(), owner.destroy()]); });
  it('keeps SQL creation order when timestamps differ within one millisecond', async () => {
    const w = await setupInboundWorld(db, owner);
    const ids: string[] = [];
    for (let i = 0; i < 2; i++) {
      const o = await w.mgr.order({ code: `PRECISION-${randomUUID().slice(0, 8)}`, expectedDate: '2026-12-16', receivingLocationId: w.rcv.id, receiptAssigneeUserId: null, lines: [{ skuId: w.rice.id, expectedQuantity: 1 }] });
      ids.push((await w.mgr.detail(o.id)).lines[0]!.receiptTaskId);
    }
    const [newer, older] = ids.sort();
    await owner.query('UPDATE wms.tasks SET created_at=$2::timestamptz WHERE id=$1', [older, '2026-12-16T00:00:00.000100Z']);
    await owner.query('UPDATE wms.tasks SET created_at=$2::timestamptz WHERE id=$1', [newer, '2026-12-16T00:00:00.000900Z']);
    const member = assignmentOverviewSchema.parse((await w.mgr.get('/assignment')).body).members.find(m => m.userId === w.worker.userId)!;
    expect((await w.mgr.post(`/assignment/members/${member.userId}/availability`, { available: true, expectedVersion: member.version, reason: 'Available for precision regression' })).status).toBe(200);
    const r = await w.mgr.post('/assignment/allocate', { reason: 'Preserve stored queue order' });
    expect(r.status).toBe(200);
    expect(allocationResultSchema.parse(commandResponseSchema.parse(r.body).result).decisions.map(d => d.taskId)).toEqual([older, newer]);
  });
});
