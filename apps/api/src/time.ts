/**
 * Business time (ARCHITECTURE §5, D-027). Commands read the injected clock once, after taking the
 * warehouse lock, and pass the resulting instant and local date to SQL as parameters (never SQL
 * `now()`), so tests can move the date.
 */
export interface Clock {
  now(): Date;
}

export const systemClock: Clock = { now: () => new Date() };

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

/** The calendar date `YYYY-MM-DD` of an instant in an IANA time zone, e.g. a warehouse's business date. */
export function localDate(instant: Date, timeZone: string): string {
  if (Number.isNaN(instant.getTime())) throw new RangeError('Invalid instant.');
  // Throws RangeError for an unknown time zone.
  const parts = new Intl.DateTimeFormat('en-US-u-ca-gregory-nu-latn', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(instant);
  const part = (type: 'year' | 'month' | 'day') => parts.find((candidate) => candidate.type === type)?.value ?? '';
  const date = `${part('year').padStart(4, '0')}-${part('month')}-${part('day')}`;
  if (!ISO_DATE.test(date)) throw new RangeError(`Instant is outside the supported date range: ${instant.toISOString()}`);
  return date;
}

/** Adds whole calendar days to a `YYYY-MM-DD` date; no time zone is involved. */
export function addDays(date: string, days: number): string {
  if (!ISO_DATE.test(date)) throw new RangeError(`Not a YYYY-MM-DD date: ${date}`);
  if (!Number.isSafeInteger(days)) throw new RangeError(`Not a whole number of days: ${days}`);
  const instant = new Date(`${date}T00:00:00.000Z`);
  // Rejects impossible dates such as 2026-02-30, which Date would otherwise roll over.
  if (Number.isNaN(instant.getTime()) || instant.toISOString().slice(0, 10) !== date) {
    throw new RangeError(`Not a calendar date: ${date}`);
  }
  instant.setUTCDate(instant.getUTCDate() + days);
  const result = instant.toISOString().slice(0, 10);
  if (!ISO_DATE.test(result)) throw new RangeError('Date is outside the supported range.');
  return result;
}
