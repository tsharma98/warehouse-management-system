import type { Location, OperationOutcome, Order } from '@wms/contracts';
import type { UseQueryResult } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import { Field } from '@/components/field';
import { Badge, Code, ErrorMessage, Loading, Notice, Panel, Person, textLink } from '@/components/page';
import { PendingBanner } from '@/components/pending-banner';
import { Button } from '@/components/ui/button';
import { Select } from '@/components/ui/select';
import { EmptyRow, NumTD, Table, TBody, TD, TH, THead, TR } from '@/components/ui/table';
import { CONDITION_LABELS } from '@/lib/labels';
import { reachedStep, type OutboundDetail } from '../orders/data';
import { AssigneeSelect } from '../tasks/AssigneeSelect';
import { taskStatusTone, TASK_STATUS_LABELS, TASK_TYPE_LABELS, useTasks } from '../tasks/data';
import { REVALIDATE, type OrderCommand } from './useOrderCommand';

export const taskTypeLabel = (type: string): string => (TASK_TYPE_LABELS as Record<string, string>)[type] ?? type;
const taskStatusLabel = (status: string): string => (TASK_STATUS_LABELS as Record<string, string>)[status] ?? status;

/** Release and the physical steps after it: who works on what, and what comes next. */
export function FulfilmentPanel({ warehouseId, userId, order, outbound, locations, command }: { warehouseId: string; userId: string; order: Order; outbound: UseQueryResult<OutboundDetail>; locations: Location[]; command: OrderCommand }) {
  // The outbound detail has no assignee per task, so it is looked up among the open tasks.
  const active = useTasks(warehouseId, { status: 'ACTIVE', limit: 200, offset: 0 });
  const assigneeOf = new Map(active.data?.items.map((task) => [task.id, task.assignee] as const));
  const [packing, setPacking] = useState('');
  const [staging, setStaging] = useState('');
  const [assignee, setAssignee] = useState('');
  const detail = outbound.data;
  const tasks = detail?.tasks ?? [];
  const next = nextStep(order, detail);

  return (
    <Panel title="Fulfilment" label="Outbound operations" description={DESCRIPTIONS[order.lifecycle]}>
      <div className="space-y-4">
        {outbound.isPending ? <Loading /> : null}
        {outbound.isError ? <ErrorMessage error={outbound.error} onRetry={() => void outbound.refetch()} /> : null}
        {command.error != null && !command.pending ? <ErrorMessage error={command.error} /> : null}
        {command.pending ? (
          <PendingBanner label={command.pending.label} state={command.state} busy={command.busy} error={command.error} discardLabel="Discard if no work occurred" onRetry={() => void command.retry()} onCheck={() => void command.check()} onDiscard={command.discard}>
            <p>Do not repeat physical work until this is settled.</p>
          </PendingBanner>
        ) : null}
        {command.settled ? <Settled settled={command.settled} holdReason={order.holdReason} /> : null}

        {order.lifecycle === 'RESERVED' || order.lifecycle === 'RELEASED' ? (
          <div className="max-w-xs">
            <Field id="execution-assignee" label="Execution assignee" hint="Gets the tasks created below. Tasks can be reassigned later.">
              <AssigneeSelect id="execution-assignee" warehouseId={warehouseId} value={assignee} onValueChange={setAssignee} />
            </Field>
          </div>
        ) : null}

        {order.lifecycle === 'RESERVED' ? (
          <Step title="Release to the floor" note="Creates the pick tasks for the reserved stock. The order can no longer be edited." next>
            <LocationSelect id="packing-location" label="Packing location" type="PACKING" placeholder="Choose packing" locations={locations} value={packing} onChange={setPacking} />
            <Button disabled={command.locked || !packing} onClick={() => void command.send('/release', { expectedVersion: order.version, packingLocationId: packing, assigneeUserId: assignee || null }, 'Release order')}>
              Release order
            </Button>
          </Step>
        ) : null}

        {order.lifecycle === 'RELEASED' ? (
          <div className="divide-y rounded-lg border">
            <Step title="Pack" note="After every unit is picked: one task to verify and pack the whole order." next={next === 'PACK'}>
              <Button variant={next === 'PACK' ? 'default' : 'outline'} disabled={command.locked} onClick={() => void command.send('/outbound-tasks', { type: 'PACK', destinationLocationId: null, assigneeUserId: assignee || null }, 'Create packing task')}>
                Create packing task
              </Button>
            </Step>
            <Step title="Stage" note="After packing: move the package to a staging location." next={next === 'STAGE'}>
              <LocationSelect id="staging-location" label="Staging location" type="STAGING" placeholder="Choose staging" locations={locations} value={staging} onChange={setStaging} />
              <Button variant={next === 'STAGE' ? 'default' : 'outline'} disabled={command.locked || !staging} onClick={() => void command.send('/outbound-tasks', { type: 'STAGE', destinationLocationId: staging, assigneeUserId: assignee || null }, 'Create staging tasks')}>
                Create staging tasks
              </Button>
            </Step>
            <Step title="Dispatch" note="After staging: one task to confirm the complete handover." next={next === 'DISPATCH'}>
              <Button variant={next === 'DISPATCH' ? 'default' : 'outline'} disabled={command.locked} onClick={() => void command.send('/outbound-tasks', { type: 'DISPATCH', destinationLocationId: null, assigneeUserId: assignee || null }, 'Create dispatch task')}>
                Create dispatch task
              </Button>
            </Step>
            <Step title="Stock problem?" note="Replaces backing that was lost or became ineligible and creates new pick tasks for it.">
              <Button variant="outline" disabled={command.locked} onClick={() => void command.send('/reallocate', { expectedVersion: order.version }, 'Replace backing')}>
                Replace backing and regenerate picks
              </Button>
            </Step>
          </div>
        ) : null}

        {detail ? (
          <>
            <div className="space-y-2">
              <h3 className="text-sm font-semibold">Tasks</h3>
              <Table aria-label="Order tasks">
                <THead>
                  <TR>
                    <TH>Task</TH>
                    <TH>Status</TH>
                    <TH className="text-right">Remaining</TH>
                    <TH>Assignee</TH>
                    <TH>
                      <span className="sr-only">Actions</span>
                    </TH>
                  </TR>
                </THead>
                <TBody>
                  {tasks.length === 0 ? <EmptyRow colSpan={5}>{order.lifecycle === 'OPEN' || order.lifecycle === 'RESERVED' ? 'Tasks are created when the order is released.' : 'No tasks.'}</EmptyRow> : null}
                  {tasks.map((task) => {
                    const person = assigneeOf.get(task.id);
                    const open = assigneeOf.has(task.id);
                    return (
                      <TR key={task.id}>
                        <TD className="font-medium">{taskTypeLabel(task.type)}</TD>
                        <TD>
                          <Badge tone={taskStatusTone(task.status as Parameters<typeof taskStatusTone>[0])}>{taskStatusLabel(task.status)}</Badge>
                        </TD>
                        <NumTD>{task.remaining}</NumTD>
                        <TD>{open ? <Person name={person?.displayName} /> : <span className="text-muted-foreground">—</span>}</TD>
                        <TD className="text-right">
                          {open && person?.userId === userId ? (
                            <Link className={textLink} to={`/manager/my-tasks/tasks/${task.id}`}>
                              Start my task
                            </Link>
                          ) : null}
                        </TD>
                      </TR>
                    );
                  })}
                </TBody>
              </Table>
              <p className="text-xs text-muted-foreground">
                Reassign, cancel or short-close on the{' '}
                <Link className={textLink} to="/manager/tasks">
                  task board
                </Link>
                .
              </p>
            </div>
            {detail.custody.length > 0 ? (
              <div className="space-y-2">
                <h3 className="text-sm font-semibold">Picked goods in this order&apos;s custody</h3>
                <Table aria-label="Order custody">
                  <THead>
                    <TR>
                      <TH>SKU</TH>
                      <TH>Batch</TH>
                      <TH>Expiry</TH>
                      <TH>Location</TH>
                      <TH>Condition</TH>
                      <TH className="text-right">Quantity</TH>
                    </TR>
                  </THead>
                  <TBody>
                    {detail.custody.map((row) => (
                      <TR key={row.balanceId}>
                        <TD>
                          <Code>{row.skuCode}</Code>
                        </TD>
                        <TD>{row.batchCode ? <Code>{row.batchCode}</Code> : '—'}</TD>
                        <TD>{row.expiryDate ?? '—'}</TD>
                        <TD>
                          <Code>{row.locationCode}</Code>
                        </TD>
                        <TD>{(CONDITION_LABELS as Record<string, string>)[row.condition] ?? row.condition}</TD>
                        <NumTD>{row.quantity}</NumTD>
                      </TR>
                    ))}
                  </TBody>
                </Table>
              </div>
            ) : null}
          </>
        ) : null}
      </div>
    </Panel>
  );
}

const DESCRIPTIONS: Record<Order['lifecycle'], string> = {
  OPEN: 'Allocate eligible stock first. Every unit is reserved, or none.',
  RESERVED: 'All units are reserved in storage. Release the order to start picking.',
  RELEASED: 'Pick, pack, stage and hand over. Each step is verified by scan.',
  CANCELLING: 'Work has stopped. Verify it and account for every picked unit before the order closes.',
  CANCELLED: 'No further work.',
  DISPATCHED: 'The complete package has left the warehouse.',
};

/** Suggestion only: highlights the next button. The server decides what is allowed. */
function nextStep(order: Order, detail: OutboundDetail | undefined): 'PACK' | 'STAGE' | 'DISPATCH' | null {
  if (!detail || order.holdReason || detail.tasks.some((task) => ['OPEN', 'IN_PROGRESS', 'EXCEPTION'].includes(task.status))) return null;
  const step = reachedStep(order, detail.package?.status);
  return step === 'Picked' ? 'PACK' : step === 'Packed' ? 'STAGE' : step === 'Staged' ? 'DISPATCH' : null;
}

function Step({ title, note, next = false, children }: { title: string; note: string; next?: boolean; children: ReactNode }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3 px-3.5 py-3 only:rounded-lg only:border">
      <div className="min-w-56 flex-1 space-y-0.5 self-center">
        <p className="flex items-center gap-2 text-sm font-medium">
          {title}
          {next ? <Badge tone="info">Next step</Badge> : null}
        </p>
        <p className="text-[0.8125rem] text-muted-foreground">{note}</p>
      </div>
      <div className="flex flex-wrap items-end gap-2">{children}</div>
    </div>
  );
}

function LocationSelect({ id, label, type, placeholder, locations, value, onChange }: { id: string; label: string; type: Location['type']; placeholder: string; locations: Location[]; value: string; onChange: (value: string) => void }) {
  return (
    <div className="w-48">
      <Field id={id} label={label}>
        <Select id={id} value={value} onChange={(event) => onChange(event.target.value)}>
          <option value="">{placeholder}</option>
          {locations
            .filter((location) => location.type === type)
            .map((location) => (
              <option key={location.id} value={location.id}>
                {location.code}
              </option>
            ))}
        </Select>
      </Field>
    </div>
  );
}

/** A committed hold is not success: the requested tasks or release were not created. */
function Settled({ settled, holdReason }: { settled: { label: string; outcome: OperationOutcome; result: unknown }; holdReason: string | null }) {
  if (settled.outcome === 'APPLIED') {
    return (
      <Notice tone="good" role="status">
        <p>{settled.label}: recorded.</p>
      </Notice>
    );
  }
  const exception = typeof settled.result === 'object' && settled.result !== null && 'exceptionId' in settled.result;
  return (
    <Notice tone="warn" role="alert">
      <p>{exception ? `${settled.label}: recorded as an open exception. The order stays blocked.` : `${settled.label}: ${settled.label === REVALIDATE ? 'checked' : 'not done'}. The order is on hold${holdReason ? `: ${holdReason}` : '.'}`}</p>
    </Notice>
  );
}
