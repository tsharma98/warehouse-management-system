import { SegmentedBar, SplitBar, type Segment } from '@/components/meter';
import type { StockTotals } from './data';

/** Physical stock split by what it can be used for. Unidentified custody is not part of it. */
export function StockBreakdown({ totals }: { totals: StockTotals }) {
  if (totals.other === null) {
    return <p className="text-sm text-muted-foreground">Some stock is counted in more than one state right now (for example picked goods that were later restricted), so a split of the physical total would mislead. See each SKU under Inventory.</p>;
  }
  return <SegmentedBar label="Physical stock by state, in units" segments={segments(totals, totals.other)} />;
}

/** The same split for one product, small. The numbers are in its table row. */
export function StockSplit({ totals, label }: { totals: StockTotals; label: string }) {
  if (totals.other === null) return null;
  return <SplitBar label={label} segments={segments(totals, totals.other)} className="my-1.5 h-2 w-44" />;
}

const segments = (totals: StockTotals, other: number): Segment[] => [
  { label: 'Available to reserve', value: totals.available, color: 'bg-chart-available' },
  { label: 'Reserved for orders', value: totals.reserved, color: 'bg-chart-reserved' },
  { label: 'Picked, in order custody', value: totals.custody, color: 'bg-chart-custody' },
  { label: 'Pending QC', value: totals.pendingQc, color: 'bg-chart-pending' },
  { label: 'Held or restricted', value: totals.restricted, color: 'bg-chart-restricted' },
  { label: 'Accepted, not reservable now', value: other, color: 'bg-chart-other' },
];
