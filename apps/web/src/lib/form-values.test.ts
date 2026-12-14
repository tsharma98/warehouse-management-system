import { describe, expect, it } from 'vitest';
import { fieldErrors, gramsToKg, kgToGrams, splitList, wholeNumber } from './form-values';

describe('kgToGrams / gramsToKg', () => {
  it.each([
    ['', null],
    ['  ', null],
    ['0', 0],
    ['12.5', 12_500],
    ['0.001', 1],
    ['100', 100_000],
    ['1.234', 1_234],
  ])('%j kg → %s g', (kg, grams) => {
    expect(kgToGrams(kg)).toBe(grams);
  });

  it.each(['1.2345', '-1', '1e3', 'abc', '1,5', '.5'])('rejects %j', (kg) => {
    expect(kgToGrams(kg)).toBeUndefined();
  });

  it.each([
    [null, ''],
    [0, '0'],
    [1, '0.001'],
    [12_500, '12.5'],
    [100_000, '100'],
  ])('%s g → %j kg and back', (grams, kg) => {
    expect(gramsToKg(grams)).toBe(kg);
    expect(kgToGrams(kg)).toBe(grams);
  });
});

describe('wholeNumber', () => {
  it('accepts blank and whole numbers only', () => {
    expect(wholeNumber('')).toBeNull();
    expect(wholeNumber(' 120 ')).toBe(120);
    expect(wholeNumber('1.5')).toBeUndefined();
    expect(wholeNumber('-3')).toBeUndefined();
  });
});

describe('splitList', () => {
  it('splits on commas, spaces and new lines', () => {
    expect(splitList(' chilled, frozen\nDRY  ,')).toEqual(['chilled', 'frozen', 'DRY']);
  });
});

describe('fieldErrors', () => {
  it('keeps the first message per field path', () => {
    expect(
      fieldErrors([
        { path: ['code'], message: 'Required' },
        { path: ['code'], message: 'Too long' },
        { path: ['spatial', 'x'], message: 'Bad' },
        { path: [], message: 'Whole form' },
      ]),
    ).toEqual({ code: 'Required', 'spatial.x': 'Bad', form: 'Whole form' });
  });
});
