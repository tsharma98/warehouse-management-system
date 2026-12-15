import type { IneligibilityReason, LotOrigin, MovementType, Order, StockCondition } from '@wms/contracts';
import type { Tone } from '@/components/tone';

/** Human-readable names of domain values. Distinct states keep distinct names: nothing is merged for brevity. */

export const CONDITION_LABELS: Record<StockCondition, string> = {
  PENDING_QC: 'Pending QC',
  ACCEPTED: 'Accepted',
  QC_HOLD: 'QC hold',
  REJECTED: 'Rejected',
  DAMAGED: 'Damaged',
  RESTRICTED: 'Restricted',
};

export const CONDITION_TONES: Record<StockCondition, Tone> = {
  PENDING_QC: 'info',
  ACCEPTED: 'good',
  QC_HOLD: 'warn',
  REJECTED: 'bad',
  DAMAGED: 'bad',
  RESTRICTED: 'warn',
};

export const REASON_LABELS: Record<IneligibilityReason, string> = {
  NOT_ACCEPTED: 'Not accepted',
  NOT_STORAGE: 'Not in storage',
  LOCATION_INACTIVE: 'Location inactive',
  LOCATION_BLOCKED: 'Location blocked',
  INCOMPATIBLE_LOCATION: 'Incompatible location',
  COMMITTED_CUSTODY: 'Order custody',
  EXPIRED: 'Expired',
  FROZEN: 'Frozen (open exception)',
  MISSING_METADATA: 'Tracking data missing',
};

export const ORIGIN_LABELS: Record<LotOrigin, string> = {
  RECEIPT: 'Receipt',
  IDENTIFICATION: 'Identified goods',
  ADJUSTMENT: 'Adjustment',
};

export const MOVEMENT_LABELS: Record<MovementType, string> = {
  RECEIPT: 'Receipt',
  ADJUSTMENT_GAIN: 'Adjustment gain',
  IDENTIFICATION: 'Identification',
  DISPATCH: 'Dispatch',
  ADJUSTMENT_LOSS: 'Adjustment loss',
  REMOVAL: 'Removal',
  QC: 'Quality check',
  PUTAWAY: 'Putaway',
  PICK: 'Pick',
  STAGE: 'Stage',
  RECOVERY: 'Recovery',
  RESTRICTION: 'Restriction',
  REPLENISHMENT: 'Replenishment',
};

type Lifecycle = Order['lifecycle'];

export const ORDER_LABELS: Record<Lifecycle, string> = {
  OPEN: 'Open',
  RESERVED: 'Reserved',
  RELEASED: 'Released',
  CANCELLING: 'Cancelling',
  CANCELLED: 'Cancelled',
  DISPATCHED: 'Dispatched',
};

export const ORDER_TONES: Record<Lifecycle, Tone> = {
  OPEN: 'neutral',
  RESERVED: 'info',
  RELEASED: 'info',
  CANCELLING: 'warn',
  CANCELLED: 'neutral',
  DISPATCHED: 'good',
};

export const PACKAGE_LABELS: Record<string, string> = {
  REPACK_REQUIRED: 'Needs packing',
  PACKED: 'Packed',
  STAGED: 'Staged',
  DISPATCHED: 'Dispatched',
  VOID: 'Void',
};

/** SOME_CODE or some.code → "Some code", for values without a dedicated label. */
export function humanize(value: string): string {
  const text = value.replaceAll(/[_.-]+/g, ' ').trim().toLowerCase();
  return text.charAt(0).toUpperCase() + text.slice(1);
}
