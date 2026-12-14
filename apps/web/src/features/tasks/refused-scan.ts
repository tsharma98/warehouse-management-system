import { ApiError } from '@/lib/api';

type Scans = Record<'location' | 'destination' | 'sku' | 'batch', string>;

/** Which field of the API's refusal belongs to which entries of the form. */
const ENTRIES: Record<string, (keyof Scans)[]> = { location: ['location', 'destination'], sku: ['sku'], batch: ['batch'] };

/**
 * The entry that a refused confirmation (`IDENTITY_MISMATCH`) was about. The API names the kind of
 * scan and the refused code, but not whether a location was the source or the destination. An entry
 * is therefore marked only if it is the single one that holds that code; otherwise the message above
 * the form has to be enough. The mark disappears as soon as the entry is changed.
 */
export function refusedScan(error: unknown, scans: Scans): Partial<Scans> {
  if (!(error instanceof ApiError) || error.code !== 'IDENTITY_MISMATCH') return {};
  const details = error.details as { field?: unknown; scanned?: unknown } | undefined;
  if (typeof details?.field !== 'string' || typeof details.scanned !== 'string' || !details.scanned) return {};
  const matches = (ENTRIES[details.field] ?? []).filter((entry) => scans[entry].trim().toUpperCase() === details.scanned);
  return matches.length === 1 ? { [matches[0]!]: 'Not accepted. Check it and scan again.' } : {};
}
