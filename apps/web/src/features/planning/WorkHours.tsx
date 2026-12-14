import type { PlanningReport } from '@wms/contracts';
import { share } from '@/components/meter';

export const OPERATION_LABELS = { receiving: 'Receiving', putaway: 'Putaway', picking: 'Picking', packing: 'Packing' } as const;

type Operation = PlanningReport['workforce']['operations'][number];

/** Hours of recorded work and of forecast work, at the configured rate. Null where an input is missing. */
export function workHours({ knownWorkload, forecastWorkload, rate }: Pick<Operation, 'knownWorkload' | 'forecastWorkload' | 'rate'>): { known: number | null; forecast: number | null } {
  if (rate === null) return { known: null, forecast: null };
  return { known: Number(knownWorkload) / Number(rate), forecast: forecastWorkload === null ? null : Number(forecastWorkload) / Number(rate) };
}

const text = (hours: number): string => `${hours.toFixed(1)} h`;

export const maxHours = (operations: Operation[]): number => Math.max(0, ...operations.map(workHours).map((row) => (row.known ?? 0) + (row.forecast ?? 0)));

/** Recorded work solid, forecast work hatched. The numbers stand beside it. */
export function HoursBar({ operation, max }: { operation: Operation; max: number }) {
  const { known, forecast } = workHours(operation);
  return (
    <span aria-hidden="true" className="flex h-2.5 gap-0.5">
      {known ? <span className="min-w-0.5 rounded-sm bg-chart-available" style={{ width: `${share(known, max)}%` }} /> : null}
      {forecast ? <span className="hatched min-w-0.5 rounded-sm bg-chart-available" style={{ width: `${share(forecast, max)}%` }} /> : null}
    </span>
  );
}

/** Hours per operation on one scale: recorded work solid, forecast work hatched. */
export function WorkHours({ operations }: { operations: Operation[] }) {
  const rows = operations.map((operation) => ({ ...operation, ...workHours(operation) }));
  const max = maxHours(operations);
  const anyForecast = rows.some((row) => (row.forecast ?? 0) > 0);
  return (
    <div className="space-y-2.5">
      <ul aria-label="Hours by operation" className="space-y-2">
        {rows.map((row) => (
          <li key={row.operation} className="grid grid-cols-[5.5rem_minmax(0,1fr)_7rem] items-center gap-3 text-[0.8125rem]">
            <span>{OPERATION_LABELS[row.operation]}</span>
            <HoursBar operation={row} max={max} />
            <span className="text-right tabular-nums">
              {row.known === null ? (
                <span className="text-muted-foreground">No rate set</span>
              ) : (
                <>
                  <span className="font-medium">{text(row.known + (row.forecast ?? 0))}</span>
                  {row.forecast === null ? <span className="text-muted-foreground"> known</span> : null}
                </>
              )}
            </span>
          </li>
        ))}
      </ul>
      <ul aria-label="Legend" className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
        <li className="flex items-center gap-1.5">
          <span aria-hidden="true" className="size-2.5 rounded-[3px] bg-chart-available" />
          Recorded work
        </li>
        {anyForecast ? (
          <li className="flex items-center gap-1.5">
            <span aria-hidden="true" className="hatched size-2.5 rounded-[3px] bg-chart-available" />
            From the forecast
          </li>
        ) : null}
      </ul>
    </div>
  );
}
