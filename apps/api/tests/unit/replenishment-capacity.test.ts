import { describe, expect, it } from 'vitest';
import { configuredFaceMaximum } from '../../src/modules/replenishment/replenishment.capacity.js';

describe('configured pick-face capacity', () => {
  it('uses the strictest configured policy/unit/whole-unit weight limit', () => {
    expect(configuredFaceMaximum({ max_quantity: 50, unit_capacity: 30, max_weight_g: null, unit_weight_g: 1000 })).toBe(30);
    expect(configuredFaceMaximum({ max_quantity: 50, unit_capacity: 60, max_weight_g: '30999', unit_weight_g: 1000 })).toBe(30);
    expect(configuredFaceMaximum({ max_quantity: 20, unit_capacity: 60, max_weight_g: '30000', unit_weight_g: 1000 })).toBe(20);
  });
  it('does not classify unknown weight as zero capacity or divide by a zero-gram SKU', () => {
    expect(configuredFaceMaximum({ max_quantity: 50, unit_capacity: 60, max_weight_g: '30000', unit_weight_g: null })).toBe(50);
    expect(configuredFaceMaximum({ max_quantity: 50, unit_capacity: 60, max_weight_g: '30000', unit_weight_g: 0 })).toBe(50);
  });
});
