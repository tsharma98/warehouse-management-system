import { describe, expect, it } from 'vitest';
import { addDays, localDate, systemClock } from '../../src/time.js';

describe('localDate', () => {
  it.each([
    ['2026-12-15T18:29:59.999Z', 'Asia/Kolkata', '2026-12-15'],
    ['2026-12-15T18:30:00.000Z', 'Asia/Kolkata', '2026-12-16'],
    // 00:00 to 05:30 in India: a new day there while UTC still has the day before.
    ['2026-12-15T21:41:00.000Z', 'Asia/Kolkata', '2026-12-16'],
    ['2026-12-15T23:59:59.999Z', 'Asia/Kolkata', '2026-12-16'],
    ['2026-12-16T00:00:00.000Z', 'Asia/Kolkata', '2026-12-16'],
    ['2026-12-31T18:30:00.000Z', 'Asia/Kolkata', '2027-01-01'],
    ['2026-12-15T23:59:59.999Z', 'UTC', '2026-12-15'],
    ['2026-12-16T00:00:00.000Z', 'UTC', '2026-12-16'],
    // New York is UTC-4 in summer and UTC-5 in winter.
    ['2026-07-01T03:59:59.000Z', 'America/New_York', '2026-06-30'],
    ['2026-01-01T04:59:59.000Z', 'America/New_York', '2025-12-31'],
    ['2028-02-29T12:00:00.000Z', 'Asia/Kolkata', '2028-02-29'],
  ])('%s in %s is %s', (instant, zone, expected) => {
    expect(localDate(new Date(instant), zone)).toBe(expected);
  });

  it('does not depend on the process time zone', () => {
    const original = process.env.TZ;
    try {
      process.env.TZ = 'Pacific/Kiritimati'; // UTC+14
      expect(localDate(new Date('2026-12-15T19:00:00Z'), 'UTC')).toBe('2026-12-15');
    } finally {
      if (original === undefined) delete process.env.TZ;
      else process.env.TZ = original;
    }
  });

  it('rejects an unknown time zone or an invalid instant', () => {
    expect(() => localDate(new Date(), 'Mars/Olympus_Mons')).toThrow(RangeError);
    expect(() => localDate(new Date(Number.NaN), 'UTC')).toThrow(RangeError);
  });

  it('the system clock returns the current instant', () => {
    const before = Date.now();
    const now = systemClock.now().getTime();
    expect(now).toBeGreaterThanOrEqual(before);
    expect(now).toBeLessThanOrEqual(Date.now());
  });
});

describe('addDays', () => {
  it.each([
    ['2026-12-31', 1, '2027-01-01'],
    ['2026-02-28', 1, '2026-03-01'],
    ['2028-02-28', 1, '2028-02-29'],
    ['2026-03-01', -1, '2026-02-28'],
    ['2026-12-16', 7, '2026-12-23'],
    ['2026-12-16', 0, '2026-12-16'],
  ])('%s plus %i days is %s', (date, days, expected) => {
    expect(addDays(date, days)).toBe(expected);
  });

  it.each([['2026-02-29'], ['2026-13-01'], ['2026-1-01'], ['2026-12-16T00:00:00Z'], ['0099-01-01x']])(
    'rejects %s',
    (date) => {
      expect(() => addDays(date, 1)).toThrow(RangeError);
    },
  );

  it('rejects fractional days', () => {
    expect(() => addDays('2026-12-16', 0.5)).toThrow(RangeError);
  });
});
