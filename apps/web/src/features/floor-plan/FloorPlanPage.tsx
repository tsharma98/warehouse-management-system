import { PageHeader, Panel } from '@/components/page';
import { FloorPlan } from './FloorPlan';

export function FloorPlanPage({ warehouseId, timezone }: { warehouseId: string; timezone?: string }) {
  return (
    <div className="space-y-4">
      <PageHeader title="Floor plan" description="Where goods, work and problems are. Choose a zone to see only that zone, or a location for its stock and limits." />
      <Panel title="Zones and locations">
        <FloorPlan warehouseId={warehouseId} timezone={timezone} />
      </Panel>
    </div>
  );
}
