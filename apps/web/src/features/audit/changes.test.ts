import { describe, expect, it } from 'vitest';
import { actionLabel, fieldChanges, recordName } from './changes';

const SKU = '7fd2ae1d-e109-4ff3-8f2c-929a18c173fb';
const PERSON = 'eb13e16b-8c77-4efe-ab96-731e39a0f8a0';
const UNKNOWN = '71fc5946-d9d4-497f-8a6b-25797bfb5e94';
const context = { names: new Map([[SKU, 'MILK-1L'], [PERSON, 'Demo Worker']]), timezone: 'UTC' };
const changes = (entityType: string, before: unknown, after: unknown, reason: string | null = null) => fieldChanges({ entityType, before, after, reason }, context);

describe('audit field changes', () => {
  it('shows only what changed, with both values', () => {
    expect(changes('task', { status: 'OPEN', planned: 6, confirmed: 0 }, { status: 'IN_PROGRESS', planned: 6, confirmed: 0 })).toEqual([{ label: 'Status', before: 'Not started', after: 'In progress' }]);
  });

  it('names commitment buckets instead of showing letters', () => {
    expect(changes('commitment', { q: 6, s: 6, f: 0 }, { q: 6, s: 0, f: 6 })).toEqual([
      { label: 'Reserved in storage', before: '6', after: '0' },
      { label: 'Picked, in custody', before: '0', after: '6' },
    ]);
  });

  it('does not claim a removal when a command did not record a field', () => {
    expect(changes('order', { lifecycle: 'RESERVED', code: 'SO-1' }, { packingLocationId: UNKNOWN })).toEqual([{ label: 'Packing location', before: undefined, after: '71fc5946…' }]);
  });

  it('resolves people and SKUs and keeps scanned codes untouched', () => {
    const result = changes('task', null, { type: 'PICK', skuId: SKU, assigneeUserId: PERSON, skuScan: 'MILK-1L', batchScan: 'B_1' });
    expect(result.map((change) => `${change.label}=${change.after}`)).toEqual(['Type=Pick', 'SKU=MILK-1L', 'Assignee=Demo Worker', 'Sku scan=MILK-1L', 'Batch scan=B_1']);
  });

  it('states unassigning explicitly', () => {
    expect(changes('task', { assigneeUserId: PERSON }, { assigneeUserId: null })).toEqual([{ label: 'Assignee', before: 'Demo Worker', after: 'Unassigned' }]);
  });

  it('formats weights and lines, and opens nested values', () => {
    expect(changes('location', { maxWeightG: 250500, spatial: { aisle: 'A', level: null } }, { maxWeightG: null, spatial: { aisle: 'A', level: 'L2' } })).toEqual([
      { label: 'Maximum weight', before: '250.5 kg', after: 'None' },
      { label: 'Spatial: level', before: 'None', after: 'L2' },
    ]);
    expect(changes('order', null, { lines: [{ skuId: SKU, skuCode: 'MILK-1L', quantity: 6 }] })).toEqual([{ label: 'Lines', before: undefined, after: 'MILK-1L × 6' }]);
  });

  it('shows an allocation as a change of the line, not as two equal texts', () => {
    const line = { skuCode: 'MILK-1L', quantity: 6, storage: 0, custody: 0 };
    expect(changes('order', { lines: [line] }, { lines: [{ ...line, storage: 6 }] })).toEqual([{ label: 'Lines', before: 'MILK-1L × 6', after: 'MILK-1L × 6 (6 reserved)' }]);
  });

  it('puts real changes first and unreadable ids last, without empty buckets', () => {
    expect(changes('commitment', null, { d: 0, q: 6, s: 6, sourceBalanceId: UNKNOWN }).map((change) => change.label)).toEqual(['Committed in total', 'Reserved in storage', 'Source balance']);
    expect(changes('task', { confirmed: 0 }, { lotId: UNKNOWN, quantity: 5, confirmed: 5 }).map((change) => change.label)).toEqual(['Confirmed', 'Quantity', 'Lot']);
  });

  it('leaves out technical fields and a reason already shown', () => {
    expect(changes('order', { version: 1 }, { id: UNKNOWN, version: 2, reason: 'Customer cancelled' }, 'Customer cancelled')).toEqual([]);
    expect(changes('order', null, { reason: 'Another reason' }, 'Customer cancelled')).toHaveLength(1);
  });

  it('handles events without recorded values', () => {
    expect(changes('order', null, null)).toEqual([]);
    expect(changes('order', null, {})).toEqual([]);
  });

  it('names the record and the action', () => {
    expect(recordName({ entityId: SKU, before: null, after: null }, context)).toBe('MILK-1L');
    expect(recordName({ entityId: UNKNOWN, before: { code: 'SO-1' }, after: {} }, context)).toBe('SO-1');
    expect(recordName({ entityId: UNKNOWN, before: null, after: {} }, context)).toBe('71fc5946…');
    expect(actionLabel('commitment.s-to-f')).toBe('Reserved stock picked');
    expect(actionLabel('something.new-action')).toBe('Something new action');
  });
});
