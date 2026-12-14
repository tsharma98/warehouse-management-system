import { describe, expect, it } from 'vitest';
import { byUtilization, highestUtilization } from './utilization';

const location = (code: string, unit: string | null, weight: string | null) => ({
  locationId: code,
  code,
  physicalUnits: '0',
  pendingUnits: '0',
  unidentifiedUnits: '0',
  effectiveUnits: '0',
  effectiveGrams: null,
  unitCapacity: null,
  maxWeightGrams: null,
  unitUtilizationPct: unit,
  weightUtilizationPct: weight,
});

describe('location utilization', () => {
  it('uses the tighter of the two limits', () => {
    expect(highestUtilization(location('A', '40.0', '92.5'))).toBe(92.5);
    expect(highestUtilization(location('A', '40.0', null))).toBe(40);
  });

  it('keeps an unknown utilization unknown instead of calling it empty', () => {
    expect(highestUtilization(location('A', null, null))).toBeNull();
  });

  it('sorts the fullest first and the unknown last', () => {
    const sorted = byUtilization([location('Z', null, null), location('B', '0.0', null), location('C', '10.0', '101.0'), location('D', '99.0', null)]);
    expect(sorted.map((item) => item.code)).toEqual(['C', 'D', 'B', 'Z']);
  });
});
