import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { DataSource } from 'typeorm';
import {
  allocationResultSchema, assignmentOverviewSchema, commandResponseSchema, qualificationsResultSchema, zoneEquipmentResultSchema,
  type Equipment, type WorkerSkill,
} from '@wms/contracts';
import { createTestDataSource } from '../helpers/database.js';
import { acceptAll, receiveInFull, setupInboundWorld, type InboundWorld } from '../helpers/inbound.js';

/** WF-03: skills, permitted zones and equipment authorizations through production commands and PostgreSQL. */
describe('WF-03 skill-aware workforce allocation', () => {
  let db: DataSource, owner: DataSource, w: InboundWorld;
  beforeAll(async () => { db = createTestDataSource('runtime'); owner = createTestDataSource('migrator'); await Promise.all([db.initialize(), owner.initialize()]); });
  afterAll(async () => { await Promise.all([db.destroy(), owner.destroy()]); });
  beforeEach(async () => { w = await setupInboundWorld(db, owner); });

  const read = async () => assignmentOverviewSchema.parse((await w.mgr.get('/assignment')).body);
  async function qualify(userId: string, profile: { skills: WorkerSkill[] | null; zoneIds: string[] | null; equipment?: Equipment[] }) {
    const m = (await read()).members.find(x => x.userId === userId)!;
    const r = await w.mgr.post(`/assignment/members/${userId}/qualifications`, { equipment: [], ...profile, expectedVersion: m.version, reason: 'Recorded worker profile' });
    expect(r.status, r.text).toBe(200);
    return qualificationsResultSchema.parse(commandResponseSchema.parse(r.body).result);
  }
  async function requireEquipment(zoneId: string, requiredEquipment: Equipment[]) {
    const z = (await read()).zones.find(x => x.id === zoneId)!;
    const r = await w.mgr.post(`/assignment/zones/${zoneId}/equipment`, { requiredEquipment, expectedVersion: z.version, reason: 'High-bay racking' });
    expect(r.status, r.text).toBe(200);
    return zoneEquipmentResultSchema.parse(commandResponseSchema.parse(r.body).result);
  }
  async function available(userId: string) {
    const m = (await read()).members.find(x => x.userId === userId)!;
    expect((await w.mgr.post(`/assignment/members/${userId}/availability`, { available: true, expectedVersion: m.version, reason: 'On shift' })).status).toBe(200);
  }
  async function receipt(assignee: string | null = null) {
    const order = await w.mgr.order({ code: `WF-${randomUUID().slice(0, 8)}`, expectedDate: '2026-12-15', receivingLocationId: w.rcv.id, lines: [{ skuId: w.rice.id, expectedQuantity: 2 }], receiptAssigneeUserId: assignee });
    return (await w.mgr.detail(order.id)).lines[0]!.receiptTaskId;
  }
  async function allocate() {
    const r = await w.mgr.post('/assignment/allocate', { reason: 'Allocate available work' });
    expect(r.status, r.text).toBe(200);
    return allocationResultSchema.parse(commandResponseSchema.parse(r.body).result);
  }
  /** Accepted RICE at RCV-1 (zone Z) and a high-bay zone HB with one storage location. */
  async function crossZone() {
    const received = await receiveInFull(w, owner, { skuId: w.rice.id, skuScan: 'RICE', quantity: 6 });
    const balanceId = await acceptAll(w, owner, received.balanceId, 6, 'RICE', null);
    const hb = await w.catalog.zone('HB');
    const high = await w.catalog.location(hb.id, 'HB-1');
    return { balanceId, hb, high };
  }
  const notQualified = (r: { status: number; body: { error?: { code?: string; message?: string } } }) => {
    expect(r.status).toBe(409);
    expect(r.body.error?.code).toBe('NOT_QUALIFIED');
    return r.body.error!.message!;
  };

  it('keeps existing profiles unrestricted and zones without requirements (backward compatibility)', async () => {
    const o = await read();
    expect(o.members.every(m => m.skills === null && m.zoneIds === null && m.equipment.length === 0)).toBe(true);
    expect(o.zones.every(z => z.requiredEquipment.length === 0)).toBe(true);
    const id = await receipt(w.fixtures.workerId);
    expect((await w.wrk.start(id)).status).toBe(200);
    await available(w.worker2.userId);
    const next = await receipt(); await allocate();
    expect((await w.mgr.task(next)).assignee?.userId).toBe(w.worker2.userId);
  });

  it('ranks only qualified workers: an unqualified, less loaded worker is skipped with a reason', async () => {
    await available(w.worker.userId); await available(w.worker2.userId);
    await receipt(w.worker.userId); await receipt(w.worker.userId); // worker carries more work
    await qualify(w.worker2.userId, { skills: ['PICKING'], zoneIds: null });
    const id = await receipt();
    const queued = (await read()).queue.find(t => t.taskId === id)!;
    expect(queued.ineligible).toEqual([{ userId: w.worker2.userId, reasons: ['Lacks the Receiving skill required for RECEIPT tasks.'] }]);
    expect(queued.reason).not.toContain('skill'); // a qualified member exists
    const result = await allocate();
    expect(result.decisions.find(d => d.taskId === id)?.assigneeUserId).toBe(w.worker.userId);
    const [audit] = await owner.query<{ after: { ineligible: unknown[] } }[]>("SELECT after FROM wms.audit_events WHERE entity_id=$1 AND action='task.auto-assign'", [id]);
    expect(audit?.after.ineligible).toEqual([{ userId: w.worker2.userId, reasons: ['Lacks the Receiving skill required for RECEIPT tasks.'] }]);
  });

  it('restricts workers to their zones', async () => {
    const other = await w.catalog.zone('ZB');
    await qualify(w.worker.userId, { skills: null, zoneIds: [other.id] });
    await qualify(w.worker2.userId, { skills: ['RECEIVING'], zoneIds: [w.zone.id] });
    await available(w.worker.userId); await available(w.worker2.userId);
    const id = await receipt(); await allocate();
    expect((await w.mgr.task(id)).assignee?.userId).toBe(w.worker2.userId);
    expect(notQualified(await w.mgr.assign(id, w.worker.userId))).toContain('Not permitted in zone Z.');
  });

  it('checks both source and destination zones of a movement', async () => {
    const { balanceId, hb, high } = await crossZone();
    await qualify(w.worker2.userId, { skills: ['PUTAWAY'], zoneIds: [w.zone.id] });
    await qualify(w.worker.userId, { skills: ['PUTAWAY'], zoneIds: [hb.id] });
    const put = await w.mgr.putawayTask(balanceId, 6, high.id, null);
    expect(notQualified(await w.mgr.assign(put.id, w.worker2.userId))).toContain('Not permitted in zone HB.');
    expect(notQualified(await w.mgr.assign(put.id, w.worker.userId))).toContain('Not permitted in zone Z.');
    await qualify(w.worker2.userId, { skills: ['PUTAWAY'], zoneIds: [w.zone.id, hb.id] });
    expect((await w.mgr.assign(put.id, w.worker2.userId)).status).toBe(200);
    expect((await w.wrk2.start(put.id)).status).toBe(200);
  });

  it('requires an explicitly configured equipment authorization, even for unrestricted profiles', async () => {
    const { balanceId, hb, high } = await crossZone();
    await requireEquipment(hb.id, ['FORKLIFT']);
    const put = await w.mgr.putawayTask(balanceId, 6, high.id, null);
    expect(notQualified(await w.mgr.assign(put.id, w.worker.userId))).toContain('Zone HB requires forklift authorization.');
    await qualify(w.worker2.userId, { skills: null, zoneIds: null, equipment: ['FORKLIFT'] });
    await available(w.worker.userId); await available(w.worker2.userId);
    await allocate();
    expect((await w.mgr.task(put.id)).assignee?.userId).toBe(w.worker2.userId);
  });

  it('keeps work queued with reasons when no worker is eligible', async () => {
    await available(w.worker.userId); await available(w.worker2.userId);
    await qualify(w.worker.userId, { skills: [], zoneIds: null });
    await qualify(w.worker2.userId, { skills: null, zoneIds: [] });
    await qualify(w.manager.userId, { skills: ['PICKING'], zoneIds: null });
    const id = await receipt(); const result = await allocate();
    expect(result.decisions.find(d => d.taskId === id)?.assigneeUserId).toBeNull();
    const queued = (await read()).queue.find(t => t.taskId === id)!;
    expect(queued.reason).toBe('No member meets the skill, zone and equipment requirements of this task.');
    expect(queued.ineligible.find(i => i.userId === w.worker.userId)?.reasons).toEqual(['No permitted skills.']);
    expect(queued.ineligible.find(i => i.userId === w.worker2.userId)?.reasons).toEqual(['No permitted zones.']);
    expect((await w.mgr.task(id)).assignee).toBeNull();
  });

  it('manual override keeps working for qualified members only, including assignment at creation', async () => {
    await qualify(w.worker2.userId, { skills: ['PICKING'], zoneIds: null });
    // Unavailable but qualified: the manager override still applies.
    const id = await receipt();
    expect((await w.mgr.assign(id, w.worker.userId)).status).toBe(200);
    expect(notQualified(await w.mgr.assign(id, w.worker2.userId))).toMatch(/^Second Worker is not qualified for this task: Lacks the Receiving skill/);
    const before = (await w.mgr.tasks()).items.length;
    const refused = await w.mgr.createOrder({ code: 'WF-CREATE', expectedDate: '2026-12-15', receivingLocationId: w.rcv.id, lines: [{ skuId: w.rice.id, expectedQuantity: 1 }], receiptAssigneeUserId: w.worker2.userId });
    notQualified(refused);
    expect((await w.mgr.tasks()).items.length).toBe(before); // the whole command rolled back
  });

  it('refuses to start work the assignee no longer qualifies for, and reports it to the manager', async () => {
    const id = await receipt(w.worker.userId);
    const result = await qualify(w.worker.userId, { skills: ['PACKING'], zoneIds: null });
    expect(result.unqualifiedAssignedTaskIds).toEqual([id]);
    expect(notQualified(await w.wrk.start(id))).toMatch(/^You are not qualified for this task/);
    expect((await w.mgr.task(id)).status).toBe('OPEN');
    await qualify(w.worker.userId, { skills: null, zoneIds: null });
    expect((await w.wrk.start(id)).status).toBe(200);
  });

  it('validates, versions, audits and authorizes profile and zone changes', async () => {
    const m = (await read()).members.find(x => x.userId === w.worker.userId)!;
    const body = { skills: ['PICKING', 'PICKING'], zoneIds: null, equipment: ['FORKLIFT'], expectedVersion: m.version, reason: 'Forklift authorization recorded' };
    expect((await w.wrk.post(`/assignment/members/${w.worker.userId}/qualifications`, body)).status).toBe(403);
    expect((await w.wrk.post(`/assignment/zones/${w.zone.id}/equipment`, { requiredEquipment: [], expectedVersion: 1, reason: 'x' })).status).toBe(403);
    expect((await w.mgr.post(`/assignment/members/${w.worker.userId}/qualifications`, { ...body, zoneIds: [randomUUID()] })).status).toBe(400);
    expect((await w.mgr.post(`/assignment/members/${w.worker.userId}/qualifications`, { ...body, skills: ['FLYING'] })).status).toBe(400);
    const ok = await w.mgr.post(`/assignment/members/${w.worker.userId}/qualifications`, body);
    expect(qualificationsResultSchema.parse(commandResponseSchema.parse(ok.body).result)).toMatchObject({ skills: ['PICKING'], equipment: ['FORKLIFT'], version: m.version + 1 });
    expect((await w.mgr.post(`/assignment/members/${w.worker.userId}/qualifications`, { ...body, skills: null })).status).toBe(409); // stale version
    expect((await w.mgr.post(`/assignment/members/${w.otherManager.userId}/qualifications`, body)).status).toBe(404); // other warehouse
    const [audit] = await owner.query<{ before: object; after: object }[]>("SELECT before,after FROM wms.audit_events WHERE entity_id=$1 AND action='assignment.qualifications'", [w.worker.userId]);
    expect(audit?.before).toMatchObject({ skills: null, zoneIds: null, equipment: [] });
    expect(audit?.after).toMatchObject({ skills: ['PICKING'], equipment: ['FORKLIFT'], reason: 'Forklift authorization recorded' });
  });
});
