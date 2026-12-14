import type { PlanningReport } from '@wms/contracts';
import { Link } from 'react-router';
import { Badge } from '@/components/page';

type Recommendation = PlanningReport['recommendations'][number];

const RULE_LABELS: Record<string, string> = {
  SHORTAGE: 'Projected shortage',
  NEAR_EXPIRY: 'Near expiry',
  EXPIRED: 'Expired stock',
  DEFICIT: 'Order without backing',
  LABOUR_GAP: 'Labour gap',
  CAPACITY_UNIT: 'Location nearly full',
  CAPACITY_WEIGHT: 'Location near weight limit',
  DISCREPANCY: 'Open exception',
};
const SEVERITY = { CRITICAL: { tone: 'bad', label: 'Critical', rank: 0 }, WARNING: { tone: 'warn', label: 'Warning', rank: 1 }, INFO: { tone: 'neutral', label: 'Info', rank: 2 } } as const;

/** Rule-based advice with its evidence, most severe first. Links lead to the authorized workflow; nothing here changes data. */
export function Recommendations({ items, limit }: { items: Recommendation[]; limit?: number }) {
  if (items.length === 0) return <p className="text-sm text-muted-foreground">No recommendation triggers in the current evidence.</p>;
  const sorted = [...items].sort((a, b) => SEVERITY[a.severity].rank - SEVERITY[b.severity].rank);
  const shown = limit === undefined ? sorted : sorted.slice(0, limit);
  return (
    <div className="space-y-2">
      <ul aria-label="Recommendations" className="space-y-2">
        {shown.map((item) => (
          <li key={item.id} className="rounded-md border p-3 text-sm">
            <p className="flex flex-wrap items-center gap-2 font-medium">
              <Badge tone={SEVERITY[item.severity].tone}>{SEVERITY[item.severity].label}</Badge>
              {RULE_LABELS[item.rule] ?? item.rule}
            </p>
            <p className="mt-1">{item.evidence}</p>
            <Link className="underline underline-offset-4" to={item.actionHref}>
              {item.recommendation}
            </Link>
          </li>
        ))}
      </ul>
      {shown.length < sorted.length ? (
        <Link className="text-sm underline underline-offset-4" to="/manager/planning">
          All {sorted.length} recommendations
        </Link>
      ) : null}
    </div>
  );
}
