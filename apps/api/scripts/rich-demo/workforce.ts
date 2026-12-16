import {
  assignmentOverviewSchema, qualificationsResultSchema, zoneEquipmentResultSchema,
  type AssignmentOverview, type Equipment, type WorkerSkill,
} from '@wms/contracts';
import { PEOPLE, w } from './catalog.js';
import type { Actor } from './client.js';

/**
 * WF-03 workforce profiles of FC01 (SYNTHETIC): realistic specializations, permitted zones and
 * recorded equipment authorizations. They match the work the populate fixture assigns, so every
 * assigned task stays executable. Forklift authorization here stands for an externally established
 * qualification; the application does not certify anyone.
 *
 * Applied through the public manager API, so it works on a freshly populated FC01 and on one that
 * was populated before WF-03. Non-destructive and repeatable: a zone or member that still has the
 * default (unrestricted, no equipment) configuration is set; one that already matches is skipped;
 * one a manager has changed is kept and reported. No task, stock or order is touched.
 */
export const WORKFORCE_VERSION = 'wf03-v1';

/** Heavy and bulky goods are moved with a forklift. */
export const ZONE_EQUIPMENT: Readonly<Record<string, Equipment[]>> = { HVY: ['FORKLIFT'] };

export interface ProfilePlan { role: string; skills: WorkerSkill[]; zones: string[]; equipment: Equipment[] }
const STORAGE = ['RSV', 'FWD', 'CLD', 'CHM', 'ELC', 'HVY', 'GEN'];
const PICK_ZONES = [...STORAGE, 'PCK'];

/** Managers keep the unrestricted default; workers get the profiles below. */
export const PROFILES: Readonly<Record<string, ProfilePlan>> = {
  [w(1)]: { role: 'Receiving lead', skills: ['RECEIVING', 'QUALITY_CONTROL'], zones: ['RCV', 'QRN'], equipment: [] },
  [w(2)]: { role: 'Receiving', skills: ['RECEIVING'], zones: ['RCV', 'QRN'], equipment: [] },
  [w(3)]: { role: 'Receiving', skills: ['RECEIVING'], zones: ['RCV'], equipment: [] },
  [w(4)]: { role: 'Receiving, cross-trained on putaway', skills: ['RECEIVING', 'PUTAWAY'], zones: ['RCV', 'QRN', 'RSV', 'FWD', 'GEN'], equipment: [] },
  [w(5)]: { role: 'Quality control', skills: ['QUALITY_CONTROL'], zones: ['RCV', 'QRN'], equipment: [] },
  [w(6)]: { role: 'Quality control and receiving', skills: ['QUALITY_CONTROL', 'RECEIVING'], zones: ['RCV', 'QRN'], equipment: [] },
  [w(7)]: { role: 'Quality control, cold chain', skills: ['QUALITY_CONTROL'], zones: ['RCV', 'QRN', 'CLD'], equipment: [] },
  [w(8)]: { role: 'Putaway and replenishment driver', skills: ['PUTAWAY', 'REPLENISHMENT'], zones: ['RCV', 'QRN', ...STORAGE], equipment: ['FORKLIFT'] },
  [w(9)]: { role: 'Putaway and replenishment driver', skills: ['PUTAWAY', 'REPLENISHMENT'], zones: ['RCV', 'QRN', ...STORAGE], equipment: ['FORKLIFT', 'REACH_TRUCK'] },
  [w(10)]: { role: 'Putaway, forklift training pending', skills: ['PUTAWAY', 'REPLENISHMENT'], zones: ['RCV', 'QRN', 'RSV', 'FWD', 'GEN', 'HVY'], equipment: [] },
  // Pickers take mixed-category orders in rotation, so they may work in every storage zone; all drive
  // order-picker trucks. Their specialisms show in their other skills.
  [w(11)]: { role: 'Order picker, bulk goods', skills: ['PICKING', 'REPLENISHMENT'], zones: PICK_ZONES, equipment: ['FORKLIFT'] },
  [w(12)]: { role: 'Order picker', skills: ['PICKING'], zones: PICK_ZONES, equipment: ['FORKLIFT'] },
  [w(13)]: { role: 'Order picker and returns', skills: ['PICKING', 'PUTAWAY'], zones: PICK_ZONES, equipment: ['FORKLIFT'] },
  [w(14)]: { role: 'Order picker, heavy goods', skills: ['PICKING'], zones: PICK_ZONES, equipment: ['FORKLIFT', 'REACH_TRUCK'] },
  [w(15)]: { role: 'Order picker, packing backup', skills: ['PICKING', 'PACKING'], zones: PICK_ZONES, equipment: ['FORKLIFT'] },
  [w(16)]: { role: 'Order picker', skills: ['PICKING'], zones: PICK_ZONES, equipment: ['FORKLIFT'] },
  [w(17)]: { role: 'Packer', skills: ['PACKING'], zones: ['PCK'], equipment: [] },
  [w(18)]: { role: 'Packer and dispatch', skills: ['PACKING', 'DISPATCH'], zones: ['PCK', 'DSP'], equipment: [] },
  [w(19)]: { role: 'Staging and dispatch', skills: ['DISPATCH'], zones: ['PCK', 'DSP'], equipment: [] },
  [w(20)]: { role: 'Dispatch and dock loading', skills: ['DISPATCH'], zones: ['PCK', 'DSP'], equipment: ['FORKLIFT'] },
};

type Member = AssignmentOverview['members'][number];
const same = (a: readonly string[] | null, b: readonly string[] | null) =>
  a === null || b === null ? a === b : a.length === b.length && [...a].sort().every((v, i) => v === [...b].sort()[i]);
const isDefault = (m: Pick<Member, 'skills' | 'zoneIds' | 'equipment'>) => m.skills === null && m.zoneIds === null && m.equipment.length === 0;

export interface WorkforceReport { applied: string[]; unchanged: string[]; kept: string[]; unqualifiedAssignedTaskIds: string[] }

/** Resolves every planned zone and person first, so a mismatch changes nothing. */
export function resolvePlan(overview: AssignmentOverview) {
  const zones = new Map(overview.zones.map(z => [z.code, z]));
  for (const code of new Set([...Object.keys(ZONE_EQUIPMENT), ...Object.values(PROFILES).flatMap(p => p.zones)])) {
    if (!zones.has(code)) throw new Error(`Zone ${code} is missing in this warehouse; nothing was changed.`);
  }
  const members = new Map<string, Member>();
  for (const username of Object.keys(PROFILES)) {
    const person = PEOPLE.find(p => p.username === username);
    const found = overview.members.filter(m => m.displayName === person?.displayName);
    if (found.length !== 1) throw new Error(`Exactly one active member named after ${username} is required (found ${found.length}); nothing was changed.`);
    members.set(username, found[0]!);
  }
  return { zones, members };
}

export async function applyWorkforce(manager: Actor, say: (text: string) => void): Promise<WorkforceReport> {
  const report: WorkforceReport = { applied: [], unchanged: [], kept: [], unqualifiedAssignedTaskIds: [] };
  const reason = 'Demo workforce profile (synthetic WF-03 fixture)';
  const { zones, members } = resolvePlan(await manager.get('/assignment', assignmentOverviewSchema));

  // Members first, so the authorizations exist before a zone requires them.
  for (const [username, plan] of Object.entries(PROFILES)) {
    const member = members.get(username)!;
    const zoneIds = plan.zones.map(code => zones.get(code)!.id);
    if (same(member.skills, plan.skills) && same(member.zoneIds, zoneIds) && same(member.equipment, plan.equipment)) { report.unchanged.push(username); continue; }
    if (!isDefault(member)) { report.kept.push(username); continue; }
    const result = await manager.run(`${WORKFORCE_VERSION}:member:${username}:v${member.version}`, `/assignment/members/${member.userId}/qualifications`,
      { skills: plan.skills, zoneIds, equipment: plan.equipment, expectedVersion: member.version, reason }, qualificationsResultSchema);
    report.applied.push(username);
    report.unqualifiedAssignedTaskIds.push(...result.unqualifiedAssignedTaskIds);
  }
  for (const [code, requiredEquipment] of Object.entries(ZONE_EQUIPMENT)) {
    const zone = zones.get(code)!;
    if (same(zone.requiredEquipment, requiredEquipment)) { report.unchanged.push(`zone ${code}`); continue; }
    if (zone.requiredEquipment.length > 0) { report.kept.push(`zone ${code}`); continue; }
    const result = await manager.run(`${WORKFORCE_VERSION}:zone:${code}:v${zone.version}`, `/assignment/zones/${zone.id}/equipment`,
      { requiredEquipment, expectedVersion: zone.version, reason }, zoneEquipmentResultSchema);
    report.applied.push(`zone ${code}`);
    // A zone change reports every unstarted assignment of the warehouse: the final, complete check.
    report.unqualifiedAssignedTaskIds = [...result.unqualifiedAssignedTaskIds];
  }
  report.unqualifiedAssignedTaskIds = [...new Set(report.unqualifiedAssignedTaskIds)];
  say(`  workforce    ${report.applied.length} applied, ${report.unchanged.length} already configured, ${report.kept.length} kept (changed by a manager)`);
  if (report.kept.length) say(`  kept         ${report.kept.join(', ')}`);
  if (report.unqualifiedAssignedTaskIds.length) say(`  WARNING      ${report.unqualifiedAssignedTaskIds.length} unstarted assigned task(s) need a qualified assignee: ${report.unqualifiedAssignedTaskIds.join(', ')}`);
  return report;
}
