import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { DataSource } from 'typeorm';
import { allocationResultSchema, assignmentOverviewSchema, commandResponseSchema, locationSchema, orderSchema } from '@wms/contracts';
import { createTestDataSource } from '../helpers/database.js';
import { acceptAll, receiveInFull, setupInboundWorld, type InboundWorld } from '../helpers/inbound.js';
import { cookieHeader, ORIGIN } from '../helpers/app.js';
import { holdLock, lockWaiters, release, track } from '../helpers/locks.js';
import { createCommandRunner } from '../../src/modules/operations/run-command.js';
import { runTestCommand } from '../helpers/inventory.js';
import { createAssignmentEngine } from '../../src/modules/auto-assignment/assignment.service.js';
import { executableProviders } from '../../src/modules/auto-assignment/eligibility.js';

describe('AUTO-01/02 through production commands and PostgreSQL', () => {
  let db: DataSource, owner: DataSource, w: InboundWorld;
  beforeAll(async () => { db = createTestDataSource('runtime'); owner = createTestDataSource('migrator'); await Promise.all([db.initialize(), owner.initialize()]); });
  afterAll(async () => { await Promise.all([db.destroy(), owner.destroy()]); });
  beforeEach(async () => { w = await setupInboundWorld(db, owner); });
  const read = async () => assignmentOverviewSchema.parse((await w.mgr.get('/assignment')).body);
  async function available(userId: string, value = true) {
    const m = (await read()).members.find(m => m.userId === userId)!;
    const r = await w.mgr.post(`/assignment/members/${userId}/availability`, { available: value, expectedVersion: m.version, reason: 'Manager verified availability' });
    expect(r.status, r.text).toBe(200); return r;
  }
  async function mode(value: 'MANUAL' | 'AUTOMATIC') {
    const s = (await read()).settings;
    const r = await w.mgr.post('/assignment/settings', { mode: value, expectedVersion: s.version, reason: 'Manager selected assignment mode' });
    expect(r.status, r.text).toBe(200); return r;
  }
  async function receipt(assignee: string | null = null) {
    const order = await w.mgr.order({ code: `AUTO-${randomUUID().slice(0, 8)}`, expectedDate: '2026-12-15', receivingLocationId: w.rcv.id, lines: [{ skuId: w.rice.id, expectedQuantity: 2 }], receiptAssigneeUserId: assignee });
    return (await w.mgr.detail(order.id)).lines[0]!.receiptTaskId;
  }
  async function allocate(key = randomUUID()) {
    const r = await w.mgr.post('/assignment/allocate', { reason: 'Allocate available work' }, key);
    expect(r.status, r.text).toBe(200); return { response: r, result: allocationResultSchema.parse(commandResponseSchema.parse(r.body).result) };
  }
  it('defaults existing warehouses to manual and members unavailable; manual assignments remain functional', async () => {
    expect((await read()).settings).toEqual({ mode: 'MANUAL', version: 1 });
    expect((await read()).members.every(m => !m.available)).toBe(true);
    await available(w.worker.userId);
    const id = await receipt(); expect((await w.mgr.task(id)).assignee).toBeNull();
    expect((await w.mgr.assign(id, w.worker.userId)).status).toBe(200);
    expect((await w.wrk.start(id)).status).toBe(200);
  });
  it('automatic mode assigns new executable tasks and audits the initiator, trigger and workload', async () => {
    await available(w.worker.userId); await mode('AUTOMATIC'); const id = await receipt();
    expect((await w.mgr.task(id)).assignee?.userId).toBe(w.worker.userId);
    const [a] = await owner.query<{ actor_user_id: string; after: object }[]>("SELECT o.actor_user_id,a.after FROM wms.audit_events a JOIN wms.operations o ON o.id=a.operation_id WHERE a.entity_id=$1 AND a.action='task.auto-assign'", [id]);
    expect(a?.actor_user_id).toBe(w.manager.userId);
    expect(a?.after).toMatchObject({ assigneeUserId: w.worker.userId, workloadBefore: 0, policy: 'oldest-least-tasks-v1', trigger: 'inbound.create' });
  });
  it('prefers less loaded available eligible members and increments workload across a pass', async () => {
    await available(w.worker.userId); await available(w.worker2.userId);
    await receipt(w.worker.userId); await receipt(w.worker.userId);
    const a = await receipt(), b = await receipt(); await allocate();
    expect((await w.mgr.task(a)).assignee?.userId).toBe(w.worker2.userId);
    expect((await w.mgr.task(b)).assignee?.userId).toBe(w.worker2.userId);
  });
  it('uses task age and stable worker ID ties and records an explainable reason', async () => {
    await available(w.worker.userId); await available(w.worker2.userId);
    const first = await receipt(); w.clock.set('2026-12-15T08:00:01Z'); const second = await receipt();
    const { result } = await allocate();
    expect(result.decisions.map(d => d.taskId)).toEqual([first, second]);
    expect(result.decisions[0]?.assigneeUserId).toBe([w.worker.userId, w.worker2.userId].sort()[0]);
    expect(result.decisions[0]?.reason).toContain('ties use ascending user ID');
    expect(result.decisions[1]?.assigneeUserId).not.toBe(result.decisions[0]?.assigneeUserId);
  });
  it.each(['user', 'membership', 'foreign', 'unavailable'] as const)('never chooses an ineligible or unavailable member: %s', async kind => {
    await available(w.worker.userId); await available(w.worker2.userId);
    if (kind === 'user') await owner.query('UPDATE wms.users SET active=false WHERE id=$1', [w.worker2.userId]);
    if (kind === 'membership') await owner.query('UPDATE wms.warehouse_memberships SET active=false WHERE warehouse_id=$1 AND user_id=$2', [w.fixtures.warehouseId, w.worker2.userId]);
    if (kind === 'foreign') await owner.query('DELETE FROM wms.warehouse_memberships WHERE warehouse_id=$1 AND user_id=$2', [w.fixtures.warehouseId, w.worker2.userId]);
    if (kind === 'unavailable') await available(w.worker2.userId, false);
    await receipt(w.worker.userId); const id = await receipt(); await allocate();
    expect((await w.mgr.task(id)).assignee?.userId).toBe(w.worker.userId);
  });
  it('keeps work queued with a meaningful reason when no member is available', async () => {
    await mode('AUTOMATIC'); const id = await receipt();
    expect((await w.mgr.task(id)).assignee).toBeNull();
    expect((await read()).queue.find(t => t.taskId === id)?.reason).toContain('No active warehouse member');
    expect((await read()).recent.find(t => t.taskId === id)?.assigneeUserId).toBeNull();
  });
  it('availability changes automatically allocate existing executable work', async () => {
    await mode('AUTOMATIC'); const id = await receipt(); await available(w.worker.userId);
    expect((await w.mgr.task(id)).assignee?.userId).toBe(w.worker.userId);
  });
  it('blocked locations stay queued; unblocking through lifecycle commands triggers allocation', async () => {
    const id = await receipt(); await available(w.worker.userId);
    await owner.query('UPDATE wms.locations SET blocked=true WHERE id=$1', [w.rcv.id]);
    await mode('AUTOMATIC'); expect((await w.mgr.task(id)).assignee).toBeNull();
    expect((await read()).queue.find(t => t.taskId === id)?.reason).toContain('blocked');
    const loc = locationSchema.parse((await w.mgr.get(`/locations/${w.rcv.id}`)).body);
    const r = await request(w.app).put(`/api/v1/warehouses/${w.fixtures.warehouseId}/locations/${w.rcv.id}`).set('Cookie', cookieHeader(w.manager.token)).set('Origin', ORIGIN).set('Idempotency-Key', randomUUID()).send({ type: loc.type, active: loc.active, capabilities: loc.capabilities, unitCapacity: loc.unitCapacity, maxWeightG: loc.maxWeightG, spatial: loc.spatial, expectedVersion: loc.version, blocked: false });
    expect(r.status, r.text).toBe(200);
    expect((await w.mgr.task(id)).assignee?.userId).toBe(w.worker.userId);
  });
  it('never replaces existing OPEN assignments or started/exception work; manager reassign/unassign stays explicit', async () => {
    const accepted = await receipt(w.worker.userId), started = await receipt(w.worker.userId);
    await w.wrk.startTask(started); await available(w.worker2.userId); await mode('AUTOMATIC'); await allocate();
    expect((await w.mgr.task(accepted)).assignee?.userId).toBe(w.worker.userId);
    expect((await w.mgr.task(started)).assignee?.userId).toBe(w.worker.userId);
    expect((await w.mgr.assign(accepted, w.worker2.userId)).status).toBe(200);
    expect((await w.mgr.assign(accepted, null)).status).toBe(200);
    expect((await w.mgr.task(accepted)).assignee).toBeNull();
    expect((await w.mgr.assign(started, w.worker2.userId)).status).toBe(409);
    await w.wrk.reportException(started, 'Verify goods first'); await allocate();
    expect((await w.mgr.task(started)).status).toBe('EXCEPTION');
    expect((await w.mgr.task(started)).assignee?.userId).toBe(w.worker.userId);
  });
  it('allocation, availability and settings enforce manager role and warehouse scope', async () => {
    for (const path of ['/assignment', '/assignment/allocate', '/assignment/settings', `/assignment/members/${w.worker.userId}/availability`]) {
      const body = path.endsWith('settings') ? { mode: 'AUTOMATIC', expectedVersion: 1, reason: 'x' } : path.endsWith('availability') ? { available: true, expectedVersion: 1, reason: 'x' } : { reason: 'x' };
      const r = path === '/assignment' ? await w.wrk.get(path) : await w.wrk.post(path, body);
      expect(r.status, r.text).toBe(403);
    }
    const r = await w.mgr.post(`/assignment/members/${w.otherManager.userId}/availability`, { available: true, expectedVersion: 1, reason: 'Wrong warehouse' }); expect(r.status).toBe(404);
  });
  it('replays allocation without another decision, rejects conflicting key and stale configuration', async () => {
    await available(w.worker.userId); await receipt(); const key = randomUUID(); const first = await allocate(key), again = await allocate(key);
    expect(commandResponseSchema.parse(again.response.body).replayed).toBe(true);
    expect(again.result).toEqual(first.result);
    expect((await owner.query<unknown[]>("SELECT id FROM wms.audit_events WHERE action='task.auto-assign'")).length).toBe(1);
    expect((await w.mgr.post('/assignment/allocate', { reason: 'Changed request' }, key)).status).toBe(409);
    await mode('AUTOMATIC'); expect((await w.mgr.post('/assignment/settings', { mode: 'MANUAL', expectedVersion: 1, reason: 'Stale' })).status).toBe(409);
  });
  it('concurrent allocation and manual assignment serialize without conflicting writes', async () => {
    await available(w.worker.userId); const id = await receipt();
    const barrier = await holdLock(owner, 'SELECT id FROM wms.warehouses WHERE id=$1 FOR UPDATE', [w.fixtures.warehouseId]);
    try {
      const auto = track(w.mgr.post('/assignment/allocate', { reason: 'Concurrent pass' }));
      await lockWaiters(db, 1, [auto]);
      const manual = track(w.mgr.assign(id, w.worker2.userId));
      await lockWaiters(db, 2, [auto, manual]); await release(barrier, 'commit');
      expect((await auto.promise).status).toBe(200); expect((await manual.promise).status).toBe(200);
      expect((await w.mgr.task(id)).assignee?.userId).toBe(w.worker2.userId);
    } finally { await release(barrier, 'rollback'); }
  });
  it('a waiting pass sees committed availability withdrawal and keeps the task queued', async () => {
    await available(w.worker.userId); const id = await receipt();
    const barrier = await holdLock(owner, 'SELECT id FROM wms.warehouses WHERE id=$1 FOR UPDATE', [w.fixtures.warehouseId]);
    try {
      const pending = track(w.mgr.post('/assignment/allocate', { reason: 'Waiting pass' })); await lockWaiters(db, 1, [pending]);
      await barrier.query('UPDATE wms.warehouse_memberships SET auto_assignment_available=false WHERE warehouse_id=$1 AND user_id=$2', [w.fixtures.warehouseId, w.worker.userId]);
      await release(barrier, 'commit'); expect((await pending.promise).status).toBe(200);
      expect((await w.mgr.task(id)).assignee).toBeNull();
    } finally { await release(barrier, 'rollback'); }
  });
  it('candidate user deactivation cannot race a pending automatic assignment', async () => {
    await available(w.worker.userId); const id = await receipt();
    const barrier = await holdLock(owner, 'SELECT id FROM wms.users WHERE id=$1 FOR UPDATE', [w.worker.userId]);
    try {
      const pending = track(w.mgr.post('/assignment/allocate', { reason: 'Check current user eligibility' }));
      await lockWaiters(db, 1, [pending]);
      await barrier.query('UPDATE wms.users SET active=false WHERE id=$1', [w.worker.userId]);
      await release(barrier, 'commit');
      expect((await pending.promise).status).toBe(200);
      expect((await w.mgr.task(id)).assignee).toBeNull();
    } finally { await release(barrier, 'rollback'); }
  });
  it('provider-specific eligibility excludes a less-loaded member; unknown executable providers fail closed', async () => {
    await available(w.worker.userId); await available(w.worker2.userId); await receipt(w.worker.userId); const id = await receipt();
    const engine = createAssignmentEngine({ workerEligibility: (_ctx, _task, userId) => Promise.resolve(userId === w.worker.userId) });
    const runner = createCommandRunner({ dataSource: db, clock: w.clock });
    await runTestCommand(runner, w.fixtures.warehouseId, w.manager, ctx => engine.allocate(ctx, 'integration-provider'));
    expect((await w.mgr.task(id)).assignee?.userId).toBe(w.worker.userId);
    const next = await receipt();
    const unsupported = createAssignmentEngine({ providers: {} });
    await runTestCommand(runner, w.fixtures.warehouseId, w.manager, ctx => unsupported.allocate(ctx, 'unknown-provider'));
    expect((await w.mgr.task(next)).assignee).toBeNull();
    expect((await read()).recent.find(d => d.taskId === next)?.reason).toContain('no executable-state provider');
  });
  it('provider failure rolls back assignments and audit together with the originating command', async () => {
    await available(w.worker.userId); const id = await receipt(); w.clock.set(new Date(w.clock.now().getTime() + 1_000).toISOString()); const next = await receipt();
    const engine = createAssignmentEngine({ providers: { ...executableProviders, RECEIPT: (_ctx, task) => { if (task.id === next) throw new Error('provider failed'); return Promise.resolve(null); } } });
    const runner = createCommandRunner({ dataSource: db, clock: w.clock });
    await expect(runTestCommand(runner, w.fixtures.warehouseId, w.manager, ctx => engine.allocate(ctx, 'rollback'))).rejects.toThrow('provider failed');
    expect((await w.mgr.task(id)).assignee).toBeNull();
    expect(await owner.query("SELECT id FROM wms.audit_events WHERE action='task.auto-assign'")).toHaveLength(0);
  });
  it('new QC and putaway tasks use the same policy', async () => {
    const received = await receiveInFull(w, owner, { skuId: w.rice.id, skuScan: w.rice.code, quantity: 4 });
    await available(w.worker2.userId); await mode('AUTOMATIC');
    const qc = await w.mgr.qcTask(received.balanceId, 2, null); expect((await w.mgr.task(qc.id)).assignee?.userId).toBe(w.worker2.userId);
    await w.wrk2.startTask(qc.id); const c = await w.wrk2.confirmTask(qc.id, { type: 'QC', locationScan: w.rcv.code, skuScan: w.rice.code, batchScan: null, accepted: 2, held: 0, rejected: 0 });
    const [dest] = await owner.query<{ destination_balance_id: string }[]>('SELECT destination_balance_id FROM wms.inventory_movements WHERE id=$1', [c.movementIds[0]]);
    const putaway = await w.mgr.putawayTask(dest!.destination_balance_id, 2, w.ambient.id, null);
    expect((await w.mgr.task(putaway.id)).assignee?.userId).toBe(w.worker2.userId);
  });

  it('frozen source tasks stay queued without releasing or changing claims', async () => {
    const received = await receiveInFull(w, owner, { skuId: w.rice.id, skuScan: w.rice.code, quantity: 4 });
    const running = await w.mgr.qcTask(received.balanceId, 2, w.worker.userId);
    const waiting = await w.mgr.qcTask(received.balanceId, 2, null);
    await w.wrk.startTask(running.id); await w.wrk.reportException(running.id, 'Source needs verification');
    await available(w.worker2.userId); await mode('AUTOMATIC');
    expect((await w.mgr.task(waiting.id)).assignee).toBeNull();
    expect((await read()).queue.find(t => t.taskId === waiting.id)?.reason).toContain('frozen');
    expect((await w.mgr.task(waiting.id)).remaining).toBe(2);
  });
  it('concurrent automatic passes assign a task exactly once', async () => {
    await available(w.worker.userId); const id = await receipt();
    const results = await Promise.all([allocate(), allocate()]);
    expect(results.flatMap(r => r.result.decisions).filter(d => d.taskId === id)).toHaveLength(1);
    expect(await owner.query("SELECT id FROM wms.audit_events WHERE entity_id=$1 AND action='task.auto-assign'", [id])).toHaveLength(1);
  });
  it('hook failure rolls back the initiating change and automatic effects, and replay skips the hook', async () => {
    await available(w.worker.userId); const id = await receipt();
    const [before] = await owner.query<{ name: string }[]>('SELECT name FROM wms.warehouses WHERE id=$1', [w.fixtures.warehouseId]);
    const runner = createCommandRunner({ dataSource: db, clock: w.clock, afterExecute: async ctx => {
      await createAssignmentEngine().allocate(ctx, 'failing-hook'); throw new Error('after-execute failed');
    } });
    await expect(runTestCommand(runner, w.fixtures.warehouseId, w.manager, async ctx => {
      await ctx.manager.query("UPDATE wms.warehouses SET name='Must roll back' WHERE id=$1", [ctx.warehouse.id]); return null;
    })).rejects.toThrow('after-execute failed');
    expect((await owner.query<{ name: string }[]>('SELECT name FROM wms.warehouses WHERE id=$1', [w.fixtures.warehouseId]))[0]).toEqual(before);
    expect((await w.mgr.task(id)).assignee).toBeNull();
    const key = randomUUID();
    const ok = createCommandRunner({ dataSource: db, clock: w.clock });
    await runTestCommand(ok, w.fixtures.warehouseId, w.manager, () => Promise.resolve(null), { key });
    const replay = await runTestCommand(runner, w.fixtures.warehouseId, w.manager, () => Promise.resolve(null), { key });
    expect(commandResponseSchema.parse(replay.body).replayed).toBe(true);
  });
  it('held outbound work is not automatically assigned', async () => {
    const r = await receiveInFull(w, owner, { skuId: w.rice.id, skuScan: w.rice.code, quantity: 2 });
    const b = await acceptAll(w, owner, r.balanceId, 2, w.rice.code, null); const t = await w.mgr.putawayTask(b, 2, w.ambient.id, w.worker.userId);
    await w.wrk.startTask(t.id); await w.wrk.confirmTask(t.id, { type: 'PUTAWAY', quantity: 2, sourceLocationScan: w.rcv.code, destinationLocationScan: w.ambient.code, skuScan: w.rice.code, batchScan: null });
    let o = w.mgr.result(await w.mgr.post('/orders', { code: 'AUTO-OUT', lines: [{ skuId: w.rice.id, quantity: 2 }] }), orderSchema);
    o = w.mgr.result(await w.mgr.post(`/orders/${o.id}/reserve`, { expectedVersion: o.version }), orderSchema);
    const pack = await w.catalog.location(w.zone.id, 'PACK', { type: 'PACKING' });
    await w.mgr.post(`/orders/${o.id}/release`, { expectedVersion: o.version, packingLocationId: pack.id, assigneeUserId: null });
    await owner.query("UPDATE wms.orders SET reserve_failed_reason='Verify backing' WHERE id=$1", [o.id]);
    await available(w.worker.userId); await mode('AUTOMATIC');
    expect((await read()).queue.some(t => t.type === 'PICK' && t.reason.includes('Verify backing'))).toBe(true);
  });
});
