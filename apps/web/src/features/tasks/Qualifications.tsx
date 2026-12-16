import {
  EQUIPMENT_LABELS, SKILL_LABELS, equipmentSchema, qualificationsResultSchema, workerSkillSchema, zoneEquipmentResultSchema,
  type AssignmentOverview, type Equipment, type WorkerSkill,
} from '@wms/contracts';
import { useState } from 'react';
import { ErrorMessage } from '@/components/page';
import { Button } from '@/components/ui/button';
import { useCommand } from '@/lib/command';
import { warehouseKey } from '../setup/data';

type Member = AssignmentOverview['members'][number];
type Zone = AssignmentOverview['zones'][number];
const SKILLS = workerSkillSchema.options;
const EQUIPMENT = equipmentSchema.options;
const toggle = <T,>(list: readonly T[], value: T) => list.includes(value) ? list.filter(v => v !== value) : [...list, value];

/** One-line summary: unrestricted profiles (every member before WF-03) read "All". */
export function profileSummary(member: Member, zones: Zone[]): string {
  const skills = member.skills === null ? 'All skills' : member.skills.length === 0 ? 'No skills' : member.skills.map(s => SKILL_LABELS[s]).join(', ');
  const codes = new Map(zones.map(z => [z.id, z.code]));
  const zoneText = member.zoneIds === null ? 'all zones' : member.zoneIds.length === 0 ? 'no zones' : member.zoneIds.map(id => codes.get(id) ?? '?').join(', ');
  const equipment = member.equipment.length ? ` · ${member.equipment.map(e => EQUIPMENT_LABELS[e]).join(', ')}` : '';
  return `${skills} · ${zoneText}${equipment}`;
}

/** Manager editor for one member: skill checkboxes, zone multi-selection, recorded equipment authorizations. */
export function QualificationEditor({ warehouseId, path, member, zones, reason, onDone }: {
  warehouseId: string; path: string; member: Member; zones: Zone[]; reason: string; onDone: () => void;
}) {
  const save = useCommand(qualificationsResultSchema, warehouseKey(warehouseId));
  const [allSkills, setAllSkills] = useState(member.skills === null);
  const [skills, setSkills] = useState<WorkerSkill[]>(member.skills ?? []);
  const [allZones, setAllZones] = useState(member.zoneIds === null);
  const [zoneIds, setZoneIds] = useState<string[]>(member.zoneIds ?? []);
  const [equipment, setEquipment] = useState<Equipment[]>(member.equipment);
  const submit = () => save.mutate({ method: 'POST', path: `${path}/members/${member.userId}/qualifications`, body: {
    skills: allSkills ? null : skills, zoneIds: allZones ? null : zoneIds, equipment, expectedVersion: member.version, reason,
  } }, { onSuccess: r => { if (r.unqualifiedAssignedTaskIds.length === 0) onDone(); } });
  return (
    <form aria-label={`Qualifications of ${member.displayName}`} className="mt-2 space-y-3 rounded-md border bg-muted/30 p-3" onSubmit={e => { e.preventDefault(); submit(); }}>
      <fieldset className="space-y-1"><legend className="font-medium">Skills</legend>
        <label className="flex items-center gap-2"><input type="checkbox" checked={allSkills} onChange={e => setAllSkills(e.target.checked)} />Unrestricted (all task types)</label>
        <div className="grid grid-cols-2 gap-1">
          {SKILLS.map(s => <label key={s} className="flex items-center gap-2"><input type="checkbox" disabled={allSkills} checked={!allSkills && skills.includes(s)} onChange={() => setSkills(toggle(skills, s))} />{SKILL_LABELS[s]}</label>)}
        </div>
      </fieldset>
      <fieldset className="space-y-1"><legend className="font-medium">Permitted zones</legend>
        <label className="flex items-center gap-2"><input type="checkbox" checked={allZones} onChange={e => setAllZones(e.target.checked)} />All zones</label>
        <select multiple aria-label={`Permitted zones of ${member.displayName}`} disabled={allZones} className="block h-28 w-full rounded-md border bg-background p-1"
          value={allZones ? [] : zoneIds} onChange={e => setZoneIds([...e.target.selectedOptions].map(o => o.value))}>
          {zones.map(z => <option key={z.id} value={z.id}>{z.code} — {z.name}</option>)}
        </select>
      </fieldset>
      <fieldset className="space-y-1"><legend className="font-medium">Equipment authorizations</legend>
        <p className="text-xs text-muted-foreground">Records an authorization established outside this application; it does not certify anyone.</p>
        {EQUIPMENT.map(item => <label key={item} className="flex items-center gap-2"><input type="checkbox" checked={equipment.includes(item)} onChange={() => setEquipment(toggle(equipment, item))} />{EQUIPMENT_LABELS[item]}</label>)}
      </fieldset>
      {!reason.trim() ? <p className="text-xs text-muted-foreground">Enter a reason for change above to save.</p> : null}
      <div className="flex gap-2"><Button type="submit" disabled={save.isPending || !reason.trim()}>Save qualifications</Button><Button type="button" variant="ghost" onClick={onDone}>Close</Button></div>
      {save.error ? <ErrorMessage error={save.error} /> : null}
      {save.data && save.data.unqualifiedAssignedTaskIds.length > 0
        ? <p role="status">Saved. {save.data.unqualifiedAssignedTaskIds.length} unstarted task(s) assigned to {member.displayName} now need another assignee.</p> : null}
    </form>
  );
}

/** Explicit equipment requirements per zone (for example forklift operation in a high-bay zone). */
export function ZoneEquipment({ warehouseId, path, zones, reason }: { warehouseId: string; path: string; zones: Zone[]; reason: string }) {
  const save = useCommand(zoneEquipmentResultSchema, warehouseKey(warehouseId));
  return (
    <details><summary className="cursor-pointer font-medium">Zone equipment requirements</summary>
      <ul aria-label="Zone equipment requirements" className="mt-2 divide-y">
        {zones.map(z => <li key={z.id} className="flex flex-wrap items-center gap-4 py-2">
          <span className="w-48 font-medium">{z.code} <span className="font-normal text-muted-foreground">{z.name}</span></span>
          {EQUIPMENT.map(item => <label key={item} className="flex items-center gap-2"><input type="checkbox" aria-label={`${z.code} requires ${EQUIPMENT_LABELS[item]}`} disabled={save.isPending || !reason.trim()}
            checked={z.requiredEquipment.includes(item)} onChange={() => save.mutate({ method: 'POST', path: `${path}/zones/${z.id}/equipment`, body: { requiredEquipment: toggle(z.requiredEquipment, item), expectedVersion: z.version, reason } })} />{EQUIPMENT_LABELS[item]} required</label>)}
        </li>)}
      </ul>
      {save.error ? <ErrorMessage error={save.error} /> : null}
      {save.data && save.data.unqualifiedAssignedTaskIds.length > 0 ? <p role="status">{save.data.unqualifiedAssignedTaskIds.length} unstarted assigned task(s) now need a qualified assignee.</p> : null}
    </details>
  );
}
