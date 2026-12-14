import { describe, expect, it } from 'vitest';
import { ApiError } from '@/lib/api';
import { refusedScan } from './refused-scan';

const scans = { location: 'DOCK-1', destination: 'A-01 ', sku: 'milk', batch: '' };
const refusal = (details?: unknown, code = 'IDENTITY_MISMATCH') => new ApiError(409, code, 'Refused', undefined, details);

describe('refusedScan', () => {
  it('marks the entry that holds the refused code, whatever its case and spaces', () => {
    expect(Object.keys(refusedScan(refusal({ field: 'location', scanned: 'A-01' }), scans))).toEqual(['destination']);
    expect(Object.keys(refusedScan(refusal({ field: 'location', scanned: 'DOCK-1' }), scans))).toEqual(['location']);
    expect(Object.keys(refusedScan(refusal({ field: 'sku', scanned: 'MILK' }), scans))).toEqual(['sku']);
  });

  it('marks nothing when source and destination hold the same code', () => {
    expect(refusedScan(refusal({ field: 'location', scanned: 'A-01' }), { ...scans, location: 'a-01' })).toEqual({});
  });

  it('marks nothing once the entry was changed, or for a scan of another form', () => {
    expect(refusedScan(refusal({ field: 'sku', scanned: 'RICE' }), scans)).toEqual({});
  });

  it('marks nothing for other errors or missing details', () => {
    expect(refusedScan(new Error('offline'), scans)).toEqual({});
    expect(refusedScan(refusal({ field: 'sku', scanned: 'MILK' }, 'CAPACITY_EXCEEDED'), scans)).toEqual({});
    expect(refusedScan(refusal(), scans)).toEqual({});
    expect(refusedScan(refusal({ field: 'batch', scanned: null }), scans)).toEqual({});
  });
});
