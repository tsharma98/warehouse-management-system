import type { InboundOrderDetail } from '@wms/contracts';
import { SegmentedBar } from '@/components/meter';
import { Panel } from '@/components/page';
import { units } from '../floor-plan/load';
import { receivedGoods } from './received';

/** One picture of the delivery: what arrived, and where those units are now. */
export function WhereReceived({ detail }: { detail: InboundOrderDetail }) {
  const goods = receivedGoods(detail);
  if (detail.received === 0 || goods === null) return null;
  return (
    <Panel title={`${units(detail.received)} received. Where are they now?`} label="Received units by state">
      <div className="space-y-3">
        <SegmentedBar
          label="Received units"
          segments={[
            { label: 'Waiting for inspection', value: goods.waitingForQc, color: 'bg-chart-pending' },
            { label: 'Accepted, outside storage', value: goods.toPutAway, color: 'bg-chart-other' },
            { label: 'In storage', value: goods.stored, color: 'bg-chart-available' },
            { label: 'Held or rejected', value: goods.outOfUse, color: 'bg-chart-restricted' },
            { label: 'No longer in this list', value: goods.left, color: 'bg-chart-track' },
          ]}
        />
        {goods.left > 0 ? <p className="text-[0.8125rem] text-muted-foreground">Units leave this list when they are picked, dispatched, removed or recorded as lost. The movements under Inventory show each one.</p> : null}
        {goods.unexpected > 0 ? <p className="text-[0.8125rem]">In addition, {units(goods.unexpected)} of unexpected goods, listed below.</p> : null}
      </div>
    </Panel>
  );
}
