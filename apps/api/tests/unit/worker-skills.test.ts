import { TASK_SKILL, taskTypeSchema } from '@wms/contracts';
import { describe, expect, it } from 'vitest';
import { qualificationGaps, type Requirement } from '../../src/modules/auto-assignment/qualifications.js';
import { PEOPLE, ZONES } from '../../scripts/rich-demo/catalog.js';
import { PROFILES, ZONE_EQUIPMENT } from '../../scripts/rich-demo/workforce.js';

const move: Requirement = { type: 'PUTAWAY', skill: 'PUTAWAY', zones: [{ id: 'z-rcv', code: 'RCV', requiredEquipment: [] }, { id: 'z-hvy', code: 'HVY', requiredEquipment: ['FORKLIFT'] }] };

describe('WF-03 qualification gaps', () => {
  it('maps every task type to one skill', () => {
    expect(taskTypeSchema.options.every(type => TASK_SKILL[type] !== undefined)).toBe(true);
  });
  it('treats null lists as unrestricted but still requires configured equipment', () => {
    expect(qualificationGaps({ skills: null, zoneIds: null, equipment: ['FORKLIFT'] }, move)).toEqual([]);
    expect(qualificationGaps({ skills: null, zoneIds: null, equipment: [] }, move)).toEqual(['Zone HVY requires forklift authorization.']);
  });
  it('distinguishes explicitly empty lists from unrestricted ones', () => {
    expect(qualificationGaps({ skills: [], zoneIds: [], equipment: ['FORKLIFT'] }, move)).toEqual(['No permitted skills.', 'No permitted zones.']);
  });
  it('checks the skill and both zones of a movement', () => {
    expect(qualificationGaps({ skills: ['PICKING'], zoneIds: ['z-rcv'], equipment: ['FORKLIFT'] }, move))
      .toEqual(['Lacks the Putaway and returns skill required for PUTAWAY tasks.', 'Not permitted in zone HVY.']);
  });
});

describe('FC01 workforce fixture', () => {
  it('profiles every synthetic worker, using only existing zones', () => {
    const workers = PEOPLE.filter(p => p.role === 'WORKER').map(p => p.username);
    expect(Object.keys(PROFILES).sort()).toEqual(workers.sort());
    const codes = new Set(ZONES.map(z => z.code));
    for (const plan of Object.values(PROFILES)) expect(plan.zones.every(code => codes.has(code))).toBe(true);
    expect(Object.keys(ZONE_EQUIPMENT).every(code => codes.has(code))).toBe(true);
  });
  it('authorizes enough forklift operators for every zone that requires one', () => {
    for (const [code, equipment] of Object.entries(ZONE_EQUIPMENT)) {
      const operators = Object.values(PROFILES).filter(p => p.zones.includes(code) && equipment.every(e => p.equipment.includes(e)));
      expect(operators.length).toBeGreaterThanOrEqual(2);
    }
  });
});
