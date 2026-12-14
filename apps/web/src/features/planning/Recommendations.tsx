import type { PlanningReport } from '@wms/contracts';
import { Link } from 'react-router';
import { Icon } from '@/components/icons';
import { Badge, textLink } from '@/components/page';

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

export const countBySeverity = (items: Recommendation[], severity: Recommendation['severity']): number => items.filter((item) => item.severity === severity).length;

/** Rule-based advice with its evidence, most severe first. Links lead to the authorized workflow; nothing here changes data. */
export function Recommendations({ items, limit }: { items: Recommendation[]; limit?: number }) {
  if (items.length === 0) return <p className="p-4 text-sm text-muted-foreground">No recommendation triggers in the current evidence.</p>;
  const sorted = [...items].sort((a, b) => SEVERITY[a.severity].rank - SEVERITY[b.severity].rank);
  const shown = limit === undefined ? sorted : sorted.slice(0, limit);
  return (
    <>
      <ul aria-label="Recommendations" className="divide-y">
        {shown.map((item) => (
          <li key={item.id} className="grid gap-x-4 gap-y-1 px-4 py-2.5 text-sm sm:grid-cols-[4.5rem_minmax(0,1fr)_minmax(0,15rem)] sm:items-baseline">
            <span>
              <Badge tone={SEVERITY[item.severity].tone}>{SEVERITY[item.severity].label}</Badge>
            </span>
            <span className="min-w-0">
              <span className="block font-medium">{RULE_LABELS[item.rule] ?? item.rule}</span>
              <span className="block break-words text-[0.8125rem] text-muted-foreground">{item.evidence}</span>
            </span>
            <Link className={`${textLink} text-[0.8125rem] sm:text-right`} to={item.actionHref}>
              {item.recommendation}
              <Icon name="arrowRight" className="ml-1 inline size-3.5 align-[-0.15em]" />
            </Link>
          </li>
        ))}
      </ul>
      {shown.length < sorted.length ? (
        <p className="border-t px-4 py-2.5 text-sm">
          <Link className={textLink} to="/manager/planning">
            All {sorted.length} recommendations
          </Link>
        </p>
      ) : null}
    </>
  );
}
