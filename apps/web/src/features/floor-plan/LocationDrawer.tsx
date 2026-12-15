import type { Location, Task, WarehouseException } from '@wms/contracts';
import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { Dialog } from '@/components/dialog';
import { Icon } from '@/components/icons';
import { Meter, utilizationTone } from '@/components/meter';
import { Badge, ErrorMessage, Facts, Loading, Notice, textLink } from '@/components/page';
import { Button } from '@/components/ui/button';
import { QtyTD, Table, TBody, TD, TH, THead, TR } from '@/components/ui/table';
import { formatKg } from '@/lib/form-values';
import { cn } from '@/lib/utils';
import { CONDITION_LABELS, CONDITION_TONES, humanize } from '@/lib/labels';
import { LOCATION_TYPE_LABELS } from '../setup/data';
import { EXCEPTION_TYPE_LABELS, formatDateTime, TASK_STATUS_LABELS, TASK_TYPE_ICONS, TASK_TYPE_LABELS, taskStatusTone } from '../tasks/data';
import { useLocationStock } from './data';
import { percentText, units, utilization } from './load';

type Props = { warehouseId: string; timezone?: string; location: Location; zoneName: string; tasks: Task[]; exceptions: WarehouseException[]; marksKnown: boolean };

/** Everything known about one place, with links to the screens where it is changed or worked on. */
export function LocationDrawer({ onClose, ...props }: Props & { onClose: () => void }) {
  return (
    <Dialog
      title={props.location.code}
      description={
        <>
          {LOCATION_TYPE_LABELS[props.location.type]} · {props.zoneName}
        </>
      }
      onClose={onClose}
    >
      <LocationDetails {...props} className="px-5 py-4" />
    </Dialog>
  );
}

/** The drawer's content, also shown beside the 3D schematic. */
export function LocationDetails({ warehouseId, timezone, location, tasks, exceptions, marksKnown, className }: Props & { className?: string }) {
  const stock = useLocationStock(warehouseId, location.id);
  const { load, spatial } = location;
  const used = utilization(location);
  const position = [spatial.aisle ? `Aisle ${spatial.aisle}` : null, spatial.rack ? `rack ${spatial.rack}` : null, spatial.level ? `level ${spatial.level}` : null].filter(Boolean).join(', ');
  return (
    <div className={cn('space-y-5', className)}>
      {location.blocked ? (
        <Notice tone="warn">
          <p>Blocked: takes no new goods. Stock that is already here stays recorded.</p>
        </Notice>
      ) : null}
      {location.active ? null : (
        <Notice>
          <p>Inactive: not used for new work.</p>
        </Notice>
      )}

      <Section title="Load and limits">
        <Limit name="Units" used={load.effectiveUnits} limit={location.unitCapacity} text={`${load.effectiveUnits}`} limitText={location.unitCapacity === null ? null : `${location.unitCapacity}`} />
        <Limit name="Weight" used={load.effectiveWeightG} limit={location.maxWeightG} text={load.effectiveWeightG === null ? 'Unknown' : formatKg(load.effectiveWeightG)} limitText={location.maxWeightG === null ? null : formatKg(location.maxWeightG)} />
        {used && location.unitCapacity !== null && location.maxWeightG !== null && !used.weightUnknown ? (
          <p className="text-[0.8125rem] text-muted-foreground">
            The {used.by === 'weight' ? 'weight' : 'unit'} limit is the tighter one: {percentText(used.percent)}.
          </p>
        ) : null}
        {load.effectiveWeightG === null ? <p className="text-[0.8125rem] text-muted-foreground">The weight is unknown because a product has no unit weight, or goods here are unidentified.</p> : null}
        <Facts
          items={[
            ['Stored', units(load.physicalUnits)],
            ['On the way', units(load.pendingIncomingUnits)],
            ['Unidentified', units(load.unidentifiedUnits)],
            ['Position', position || 'Not recorded'],
            ['Storage tags', location.capabilities.length ? location.capabilities.join(', ') : 'None'],
          ]}
        />
      </Section>

      <Section title="Stock here">
        {stock.isPending ? <Loading /> : null}
        {stock.isError ? <ErrorMessage error={stock.error} onRetry={() => void stock.refetch()} /> : null}
        {stock.data && stock.data.items.length === 0 ? <p className="text-sm text-muted-foreground">No identified stock.</p> : null}
        {stock.data && stock.data.items.length > 0 ? (
          <Table aria-label={`Stock at ${location.code}`}>
            <THead>
              <TR>
                <TH>Product</TH>
                <TH>Batch, expiry</TH>
                <TH>Condition</TH>
                <TH className="text-right">Units</TH>
              </TR>
            </THead>
            <TBody>
              {stock.data.items.map((balance) => (
                <TR key={balance.id}>
                  <TD className="font-mono font-medium">{balance.skuCode}</TD>
                  <TD>
                    <span className="font-mono">{balance.batchCode ?? '—'}</span>
                    {balance.expiryDate ? <span className="block whitespace-nowrap text-xs text-muted-foreground">{balance.expiryDate}</span> : null}
                  </TD>
                  <TD>
                    <Badge tone={CONDITION_TONES[balance.condition]}>{CONDITION_LABELS[balance.condition]}</Badge>
                    {balance.commitmentId ? <span className="block text-xs text-muted-foreground">picked for an order</span> : null}
                  </TD>
                  <QtyTD value={balance.quantity} className="font-medium" />
                </TR>
              ))}
            </TBody>
          </Table>
        ) : null}
        {stock.data && !stock.data.complete ? <p className="text-[0.8125rem] text-muted-foreground">Only the first {stock.data.items.length} entries are shown.</p> : null}
      </Section>

      <Section title="Open exceptions">
        {exceptions.length === 0 ? <p className="text-sm text-muted-foreground">{marksKnown ? 'None at this place.' : 'Unavailable right now.'}</p> : null}
        <ul className="space-y-2">
          {exceptions.map((exception) => (
            <li key={exception.id} className="flex gap-2 text-sm">
              <Icon name="alert" className="mt-0.5 size-4 text-red-700" />
              <span className="min-w-0">
                <span className="font-medium">{EXCEPTION_TYPE_LABELS[exception.type] ?? humanize(exception.type)}</span>
                {exception.unidentified ? `: ${units(exception.unidentified.remaining)}` : null}
                {typeof exception.observed?.note === 'string' ? <span className="block text-muted-foreground">“{exception.observed.note}”</span> : null}
                <span className="block text-xs text-muted-foreground">Since {formatDateTime(exception.createdAt, timezone)}</span>
              </span>
            </li>
          ))}
        </ul>
        {exceptions.length > 0 ? (
          <Link className={`${textLink} text-sm`} to="/manager/exceptions">
            Resolve exceptions
          </Link>
        ) : null}
      </Section>

      <Section title="Active work">
        {tasks.length === 0 ? <p className="text-sm text-muted-foreground">{marksKnown ? 'No active task at this place.' : 'Unavailable right now.'}</p> : null}
        <ul className="divide-y">
          {tasks.slice(0, 8).map((task) => (
            <li key={task.id} className="flex flex-wrap items-center gap-x-2 gap-y-1 py-2 text-sm first:pt-0">
              <Icon name={TASK_TYPE_ICONS[task.type]} className="size-4 text-muted-foreground" />
              <span className="font-medium">{TASK_TYPE_LABELS[task.type]}</span>
              <span className="font-mono">{task.sku?.code}</span>
              <span className="tabular-nums text-muted-foreground">{units(task.remaining)} left</span>
              <Badge dot tone={taskStatusTone(task.status)} className="ml-auto">
                {TASK_STATUS_LABELS[task.status]}
              </Badge>
            </li>
          ))}
        </ul>
        {tasks.length > 0 ? (
          <Link className={`${textLink} text-sm`} to="/manager/tasks">
            {tasks.length > 8 ? `All ${tasks.length} on the task list` : 'Task list'}
          </Link>
        ) : null}
      </Section>

      <div className="flex flex-wrap gap-2 border-t pt-4">
        <Button asChild variant="outline" size="sm">
          <Link to={`/manager/inventory?tab=balances&location=${location.id}`}>Balances</Link>
        </Button>
        <Button asChild variant="outline" size="sm">
          <Link to={`/manager/inventory?tab=movements&location=${location.id}`}>Movements</Link>
        </Button>
        <Button asChild variant="outline" size="sm">
          <Link to={`/manager/setup/locations/${location.id}`}>Location settings</Link>
        </Button>
      </div>
    </div>
  );
}

const Section = ({ title, children }: { title: string; children: ReactNode }) => (
  <section aria-label={title} className="space-y-2">
    <h3 className="text-sm font-semibold">{title}</h3>
    {children}
  </section>
);

function Limit({ name, used, limit, text, limitText }: { name: string; used: number | null; limit: number | null; text: string; limitText: string | null }) {
  const percent = used !== null && limit !== null ? percentText((used * 100) / limit) : null;
  return (
    <div className="space-y-1 text-sm">
      <p className="flex justify-between gap-3 tabular-nums">
        <span className="text-muted-foreground">{name}</span>
        <span>
          <span className="font-semibold">{text}</span> {limitText === null ? '· no limit' : `of ${limitText}`}
          {percent ? <span className="text-muted-foreground"> · {percent}</span> : null}
        </span>
      </p>
      {used !== null && limit !== null ? <Meter className="h-2" value={used} total={limit} tone={utilizationTone(used, limit)} label={`${name}: ${text} of ${limitText}`} /> : null}
    </div>
  );
}
