import { describe, it, expect } from 'vitest';
import { Exact } from '../../src/modules/planning/exact.js';
describe('planning exact arithmetic', () => {
    it('ceil forecast and backlog reference', () => { const forecast = new Exact(70n, 7n).mul(new Exact(7n)).mul(Exact.decimal('1.2')).ceil(); expect(forecast).toBe(84n); expect(forecast + 20n - 50n).toBe(54n); });
    it('four-place money and HALF UP displays', () => { const value = new Exact(3n).mul(Exact.decimal('1.2345')); expect(value.format(4)).toBe('3.7035'); expect(value.format(2)).toBe('3.70'); expect(Exact.decimal('1.0050').format(2)).toBe('1.01'); });
    it('staffing uses exact sums before ceilings and multi-day denominator', () => { const h = new Exact(1n, 3n).add(new Exact(1n, 7n)); expect(h.div(new Exact(8n * 7n)).ceil()).toBe(1n); expect(new Exact(112n).div(new Exact(8n * 7n)).ceil()).toBe(2n); expect(h.fraction()).toEqual({ numerator: '10', denominator: '21' }); });
    it('does not lose precision above safe integer range', () => { expect(new Exact(9007199254740993n).mul(Exact.decimal('1.2345')).format(4)).toBe('11119387479977755.8585'); });
});
