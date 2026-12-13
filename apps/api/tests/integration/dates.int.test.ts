import type { DataSource } from 'typeorm';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { createTestDataSource } from '../helpers/database.js';

/**
 * Business dates travel as YYYY-MM-DD strings end to end (OID 1082 parser). The same values
 * must come back whatever the Node process time zone and the database session time zone are.
 */
describe('DATE transport', () => {
  let runtime: DataSource;
  const originalTz = process.env.TZ;

  beforeAll(async () => {
    runtime = createTestDataSource('runtime');
    await runtime.initialize();
  });
  afterAll(async () => {
    await runtime.destroy();
  });
  afterEach(() => {
    if (originalTz === undefined) delete process.env.TZ;
    else process.env.TZ = originalTz;
  });

  it.each([
    ['UTC', 0],
    ['Asia/Kolkata', -330],
  ])('round-trips unchanged with process and session time zone %s', async (zone, offsetMinutes) => {
    process.env.TZ = zone;
    // The Node process really is in that zone (IST is UTC+05:30).
    expect(new Date('2026-12-16T00:00:00Z').getTimezoneOffset()).toBe(offsetMinutes);

    const row = await runtime.transaction(async (manager) => {
      await manager.query(`SELECT set_config('TimeZone', $1, true)`, [zone]);
      const [result] = await manager.query<Record<string, unknown>[]>(
        `SELECT $1::date AS param,
                '2026-12-16'::date AS literal,
                '2028-02-29'::date + 1 AS after_leap_day,
                '2026-12-16T00:30:00+05:30'::timestamptz::date AS local_date_of_instant,
                $2::timestamptz AS instant,
                current_setting('TimeZone') AS session_zone`,
        ['2026-01-01', '2026-12-15T19:00:00.000Z'],
      );
      return result;
    });

    expect(row).toEqual({
      param: '2026-01-01',
      literal: '2026-12-16',
      after_leap_day: '2028-03-01',
      // 2026-12-15T19:00Z is still the 15th in UTC but already the 16th in India.
      local_date_of_instant: zone === 'UTC' ? '2026-12-15' : '2026-12-16',
      instant: new Date('2026-12-15T19:00:00.000Z'),
      session_zone: zone,
    });
  });
});
