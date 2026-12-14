import { describe, expect, it } from 'vitest';
import { toBigInt, toSafeInteger, trimDecimal } from '../../src/db/numbers.js';
import { normalizeScan } from '../../src/modules/catalog/scan.js';

describe('toSafeInteger', () => {
  it('converts int8/numeric strings exactly and defaults null to the fallback', () => {
    expect(toSafeInteger('9007199254740991')).toBe(Number.MAX_SAFE_INTEGER);
    expect(toSafeInteger(' 42 ')).toBe(42);
    expect(toSafeInteger(null)).toBe(0);
    expect(toSafeInteger(undefined, -1)).toBe(-1);
  });

  it('throws instead of rounding an aggregate outside the safe range', () => {
    expect(() => toSafeInteger('9007199254740992')).toThrow(RangeError);
    expect(() => toSafeInteger('-9007199254740992')).toThrow(RangeError);
  });
});

describe('toBigInt', () => {
  it('keeps totals beyond the safe range exact and null as null', () => {
    expect(toBigInt('18014398509481984')).toBe(18014398509481984n);
    expect(toBigInt(null)).toBeNull();
  });
});

describe('trimDecimal', () => {
  it.each([
    ['12.5000', '12.5'],
    ['12.0000', '12'],
    ['0.0000', '0'],
    ['100', '100'],
    ['0.0010', '0.001'],
  ])('%s → %s', (stored, shown) => {
    expect(trimDecimal(stored)).toBe(shown);
  });
});

describe('normalizeScan', () => {
  it('trims and upper-cases a keyboard-wedge scan', () => {
    expect(normalizeScan('  s-01\n')).toBe('S-01');
  });
});
