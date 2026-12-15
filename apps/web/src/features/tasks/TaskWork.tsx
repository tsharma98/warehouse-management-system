import {
  confirmTaskResultSchema,
  confirmTaskSchema,
  reportTaskExceptionSchema,
  type ConfirmTaskRequest,
  type OperationOutcome,
  type StockCondition,
  type Task,
} from '@wms/contracts';
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Link, useParams } from 'react-router';
import { Field } from '@/components/field';
import { Icon } from '@/components/icons';
import { Meter } from '@/components/meter';
import { Badge, Code, ErrorMessage, Facts, Loading, Notice } from '@/components/page';
import { PendingBanner } from '@/components/pending-banner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { advanceOnEnter, QuantityField, ScanField } from '@/components/scan-field';
import { fieldErrors, wholeNumber } from '@/lib/form-values';
import { CONDITION_LABELS } from '@/lib/labels';
import { usePendingCommand } from '@/lib/pending-command';
import { PackageWork } from '../outbound/PackageWork';
import { refusedScan } from './refused-scan';
import { UnexpectedGoodsForm } from '../inbound/UnexpectedGoodsForm';
import { TRIGGER_LABELS } from '../replenishment/data';
import { warehouseKey, warehousePath } from '../setup/data';
import { TASK_STATUS_LABELS, TASK_TYPE_ICONS, TASK_TYPE_LABELS, taskStatusTone, useTask } from './data';

/**
 * Scanner-style execution of one assigned task (FR-012): start, confirm actual quantities with the
 * scanned location / SKU / batch codes (the server resolves and compares them; AT-17), report a
 * problem, and for receipts report unexpected goods. Physical commands persist their key and exact
 * payload before sending (ARCHITECTURE §4), so a lost response survives a reload and is retried,
 * never repeated as a new action.
 */
export function TaskWork({ warehouseId, userId, taskId, backTo }: { warehouseId: string; userId: string; taskId: string; backTo: string }) {
  const task = useTask(warehouseId, taskId);
  const command = usePendingCommand({
    userId,
    scope: `task:${taskId}`,
    operationsPath: `${warehousePath(warehouseId)}/operations`,
    schema: { parse: (value: unknown) => value },
    invalidate: warehouseKey(warehouseId),
  });
  const base = `${warehousePath(warehouseId)}/tasks/${taskId}`;

  return (
    <div className="space-y-4">
      <Link to={backTo} className="-ml-1 inline-flex min-h-11 items-center gap-1 rounded-sm pr-2 text-sm font-medium text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
        <Icon name="arrowLeft" />
        Back to my tasks
      </Link>
      {task.isPending ? <Loading /> : null}
      {task.isError ? <ErrorMessage error={task.error} onRetry={() => void task.refetch()} /> : null}
      {/* Directly above the form, so that the result and the next scan are on the screen together. */}
      {task.data ? (
        <>
          <TaskSummary task={task.data} />
          <CommandResult command={command} />
          <Actions task={task.data} base={base} command={command} warehouseId={warehouseId} />
        </>
      ) : (
        <CommandResult command={command} />
      )}
    </div>
  );
}

/**
 * What happened to the last command: on its way, not confirmed yet, refused, or recorded. It shows
 * the state of `usePendingCommand` and decides nothing. Every new result is scrolled into view,
 * because *Confirm* is far below it. Focus follows only if the worker has not gone on to another field.
 */
function CommandResult({ command }: { command: PendingCommand }) {
  const { pending, state, error, settled, busy } = command;
  const area = useRef<HTMLDivElement>(null);
  const sentFrom = useRef<Element | null>(null);

  useEffect(() => {
    if (!pending && !error && !settled) return;
    area.current?.scrollIntoView({ block: 'start' });
    if (state === 'sending') {
      sentFrom.current = document.activeElement;
      return;
    }
    const focused = document.activeElement;
    if (focused === document.body || focused === sentFrom.current) {
      // The refused entry if the answer names one, else the message. After a success the next form takes the focus.
      const refused = document.querySelector<HTMLElement>('form[aria-label="Confirm task"] [aria-invalid="true"]');
      (error && !pending && refused ? refused : area.current)?.focus({ preventScroll: !refused });
    }
  }, [pending, state, error, settled]);

  return (
    <div ref={area} tabIndex={-1} data-testid="command-result" className="scroll-mt-18 space-y-4 rounded-lg empty:hidden focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
      {pending ? <PendingBanner size="lg" label={pending.label} state={state} busy={busy} error={error} onRetry={() => void command.retry()} onCheck={() => void command.check()} onDiscard={command.discard} /> : null}
      {!pending && error ? <ErrorMessage error={error} /> : null}
      {settled ? <Recorded settled={settled} /> : null}
    </div>
  );
}

/** Route element: the task id comes from the `:taskId` path segment. */
export function TaskWorkRoute(props: { warehouseId: string; userId: string; backTo: string }) {
  const { taskId } = useParams();
  if (!taskId) return null;
  return <TaskWork key={taskId} {...props} taskId={taskId} />;
}

/** The worker must see at a glance whether stock moved in the system (APPLIED) or not (HELD). */
function Recorded({ settled }: { settled: { label: string; outcome: OperationOutcome; result: unknown } }) {
  if (settled.outcome === 'HELD') {
    return (
      <div role="alert" className="flex gap-3 rounded-lg border-2 border-amber-500 bg-amber-50 p-4 text-amber-950">
        <Icon name="stop" className="mt-0.5 size-6 text-amber-700" />
        <div className="space-y-1 text-sm">
          <p className="text-base font-semibold">Not recorded: {settled.label}.</p>
          <p>The order is on hold, so the system did not move any stock. Stop here. If you already moved goods, report a problem and say where they are.</p>
        </div>
      </div>
    );
  }
  const confirmed = confirmTaskResultSchema.safeParse(settled.result);
  const completed = confirmed.success && confirmed.data.task.status === 'COMPLETED';
  return (
    <div role="status" className="flex gap-3 rounded-lg border-2 border-emerald-600 bg-emerald-50 p-4 text-emerald-950">
      <Icon name="checkCircle" className="size-6 text-emerald-700" />
      <p className="text-base font-semibold">
        {settled.label}: recorded.{completed ? ' Task completed.' : ''}
      </p>
    </div>
  );
}

type PendingCommand = ReturnType<typeof usePendingCommand<unknown>>;

/** What to do, where, and how much is left: readable at arm's length. */
function TaskSummary({ task }: { task: Task }) {
  const from = task.source?.locationCode;
  const to = task.destination?.locationCode;
  return (
    <section aria-label="Task" className="overflow-hidden rounded-lg border bg-card shadow-xs">
      <div className="space-y-4 p-4">
        <div className="flex items-start justify-between gap-3">
          <div className="flex min-w-0 items-start gap-3">
            <span className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-secondary text-secondary-foreground">
              <Icon name={TASK_TYPE_ICONS[task.type]} className="size-5" />
            </span>
            <div className="min-w-0">
              <h2 className="break-words text-lg font-semibold leading-tight">
                {TASK_TYPE_LABELS[task.type]} · <span className="font-mono">{task.sku?.code ?? task.outbound?.orderCode ?? '—'}</span>
              </h2>
              <p className="text-sm text-muted-foreground">{task.sku?.name}</p>
            </div>
          </div>
          <Badge dot tone={taskStatusTone(task.status)}>
            {TASK_STATUS_LABELS[task.status]}
          </Badge>
        </div>
        {from || to ? (
          <div className="flex items-stretch gap-2">
            {from ? <Place label={to ? 'From' : 'At'} code={from} /> : null}
            {from && to ? <Icon name="arrowRight" className="size-5 self-center text-muted-foreground" /> : null}
            {to ? <Place label={from ? 'To' : 'At'} code={to} /> : null}
          </div>
        ) : null}
        <div className="space-y-2">
          <p className="flex items-baseline gap-2">
            <span className="text-4xl font-semibold tabular-nums tracking-tight" data-testid="remaining">
              {task.remaining}
            </span>
            <span className="text-sm text-muted-foreground">
              remaining of {task.planned} · {task.confirmed} done{task.closedShort ? ` · ${task.closedShort} closed short` : ''}
            </span>
          </p>
          <Meter className="h-2" value={task.confirmed} total={task.planned} tone={task.status === 'COMPLETED' ? 'good' : 'info'} label={`${task.confirmed} of ${task.planned} units done`} />
        </div>
        <Facts
          items={[
            task.lot?.batchCode ? ['Batch', <Code key="batch">{task.lot.batchCode}</Code>] : null,
            task.lot?.expiryDate ? ['Expiry', task.lot.expiryDate] : null,
            task.source ? ['Stock', CONDITION_LABELS[task.source.condition]] : null,
            task.replenishment ? ['Why', TRIGGER_LABELS[task.replenishment.trigger]] : null,
            task.inbound && !task.outbound ? ['Delivery', <Code key="delivery">{task.inbound.orderCode}</Code>] : null,
            task.outbound ? ['Order', <Code key="order">{task.outbound.orderCode}</Code>] : null,
            task.outbound?.packageCode && task.type !== 'PICK' && task.type !== 'RECOVERY' ? ['Package', <Code key="package" className="break-all">{task.outbound.packageCode}</Code>] : null,
          ]}
        />
      </div>
    </section>
  );
}

const Place = ({ label, code }: { label: string; code: string }) => (
  <div className="min-w-0 flex-1 rounded-md bg-muted px-3 py-2">
    <p className="text-xs text-muted-foreground">{label}</p>
    <p className="break-all font-mono text-lg font-semibold leading-tight">{code}</p>
  </div>
);

function Actions({ task, base, command, warehouseId }: { task: Task; base: string; command: PendingCommand; warehouseId: string }) {
  // Conflicting actions stay disabled while a command on this task is unresolved.
  const locked = command.pending !== null || command.busy;
  if (task.outbound?.holdReason && task.type !== 'RECOVERY' && ['OPEN', 'IN_PROGRESS'].includes(task.status)) {
    return (
      <div className="space-y-4">
        <Notice tone="warn" role="status" title="Stop: this order is on hold">
          <p>{task.outbound.holdReason} A manager must reconcile this order before execution.</p>
        </Notice>
        {task.status === 'IN_PROGRESS' ? (
          <section className="space-y-3 rounded-lg border bg-card p-4 shadow-xs">
            <h3 className="text-base font-semibold">Report a problem</h3>
            <ReportProblemForm task={task} base={base} command={command} locked={locked} />
          </section>
        ) : null}
      </div>
    );
  }
  if (task.status === 'OPEN') {
    return (
      <Button type="button" size="lg" className="w-full" disabled={locked} onClick={() => void command.run({ method: 'POST', path: `${base}/start`, body: {} }, 'Start task')}>
        Start task
      </Button>
    );
  }
  if (task.status === 'EXCEPTION' && task.outbound) {
    return (
      <div className="space-y-4">
        <Notice tone="warn" role="status">
          <p className="font-semibold">Stopped pending manager verification.</p>
          <p>Do not continue normal work. Report any actual unrecorded movement to the manager.</p>
        </Notice>
        {task.outbound.lifecycle === 'CANCELLING' && !task.outbound.stopAcknowledged ? (
          <section aria-label="Order cancelled" className="space-y-3 rounded-lg border-2 border-amber-500 bg-card p-4">
            <h3 className="text-base font-semibold">This order is being cancelled</h3>
            <p className="text-sm">Confirm only if you stopped and moved nothing beyond what you already recorded here. Otherwise, tell the manager first.</p>
            <Button
              size="lg"
              className="h-auto min-h-13 w-full whitespace-normal py-3"
              disabled={locked}
              onClick={() => void command.run({ method: 'POST', path: `${base}/acknowledge-stop`, body: { noMovement: true, note: 'Stopped; I confirm no unrecorded physical movement occurred.' } }, 'Acknowledge verified stop')}
            >
              Acknowledge stop: no unrecorded movement
            </Button>
          </section>
        ) : null}
      </div>
    );
  }
  if (task.status === 'EXCEPTION') {
    return (
      <Notice tone="warn" role="status">
        <p>Waiting for a manager to review the reported problem{task.openException?.note ? `: “${task.openException.note}”` : ''}.</p>
      </Notice>
    );
  }
  if (task.status !== 'IN_PROGRESS') {
    return (
      <Notice tone={task.status === 'COMPLETED' ? 'good' : 'neutral'} role="status">
        <p>This task is {TASK_STATUS_LABELS[task.status].toLowerCase()}.</p>
      </Notice>
    );
  }
  return (
    <div className="space-y-4">
      <ConfirmForm key={task.version} task={task} base={base} command={command} locked={locked} />
      <Collapsible title="Report a problem">
        <ReportProblemForm task={task} base={base} command={command} locked={locked} />
      </Collapsible>
      {task.type === 'RECEIPT' && task.inbound ? (
        <Collapsible title="Report unexpected goods">
          <UnexpectedGoodsForm
            warehouseId={warehouseId}
            orderId={task.inbound.orderId}
            skuBatch={task.sku?.batchTracked ?? false}
            disabled={locked}
            send={async (request, label) => (await command.run(request, label)) !== null}
          />
        </Collapsible>
      ) : null}
    </div>
  );
}

function Collapsible({ title, children }: { title: string; children: ReactNode }) {
  return (
    <details className="group rounded-lg border bg-card shadow-xs">
      <summary className="flex min-h-13 cursor-pointer select-none items-center justify-between gap-3 rounded-lg px-4 text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
        {title}
        <Icon name="chevronDown" className="size-5 text-muted-foreground transition-transform group-open:rotate-180" />
      </summary>
      <div className="border-t p-4">{children}</div>
    </details>
  );
}

const MOVE_VERB = { PUTAWAY: 'Put away', PICK: 'Pick', STAGE: 'Stage', RECOVERY: 'Return', REPLENISHMENT: 'Replenish' } as const;

const units = (count: number) => `${count} ${count === 1 ? 'unit' : 'units'}`;

const confirmLabel = (body: ConfirmTaskRequest): string => {
  switch (body.type) {
    case 'RECEIPT':
      return `Receive ${units(body.quantity)}`;
    case 'QC':
      return `Inspect ${units(body.accepted + body.held + body.rejected)} (${body.accepted} accepted, ${body.held} held, ${body.rejected} rejected)`;
    case 'PICK':
    case 'STAGE':
    case 'RECOVERY':
    case 'PUTAWAY':
    case 'REPLENISHMENT':
      return `${MOVE_VERB[body.type]} ${units(body.quantity)} to ${body.destinationLocationScan.trim().toUpperCase()}`;
    case 'PACK':
      return 'Verify and pack complete contents';
    case 'DISPATCH':
      return 'Confirm actual handover';
  }
};

function ConfirmForm({ task, base, command, locked }: { task: Task; base: string; command: PendingCommand; locked: boolean }) {
  const [values, setValues] = useState<Record<string, string>>({ quantity: String(task.remaining), accepted: String(task.remaining), held: '0', rejected: '0' });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const set = (name: string) => (value: string) => setValues((current) => ({ ...current, [name]: value }));
  const text = (name: string) => values[name] ?? '';
  const number = (name: string) => wholeNumber(text(name)) ?? Number.NaN;
  const batchTracked = task.sku?.batchTracked ?? false;
  const expiryTracked = task.sku?.expiryTracked ?? false;
  const lotHasBatch = task.lot?.batchCode != null;
  /** The entry that the server refused, until it is changed. */
  const refused = command.pending ? {} : refusedScan(command.error, { location: text('location'), destination: text('destination'), sku: text('sku'), batch: text('batch') });

  function body(): unknown {
    switch (task.type) {
      case 'RECEIPT':
        return {
          type: 'RECEIPT',
          quantity: number('quantity'),
          locationScan: text('location'),
          skuScan: text('sku'),
          batchCode: batchTracked ? text('batch').trim().toUpperCase() || null : null,
          expiryDate: expiryTracked ? text('expiry') || null : null,
        };
      case 'QC':
        return {
          type: 'QC',
          locationScan: text('location'),
          skuScan: text('sku'),
          batchScan: lotHasBatch ? text('batch') || null : null,
          accepted: number('accepted'),
          held: number('held'),
          rejected: number('rejected'),
        };
      default:
        return {
          type: task.type,
          quantity: number('quantity'),
          sourceLocationScan: text('location'),
          skuScan: text('sku'),
          batchScan: lotHasBatch ? text('batch') || null : null,
          destinationLocationScan: text('destination'),
          ...(task.type === 'STAGE' ? { packageScan: text('package') } : {}),
          ...(task.type === 'RECOVERY' ? { condition: text('condition'), expiryDate: text('expiry') || null } : {}),
        };
    }
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (task.type === 'RECOVERY' && !text('condition')) return setErrors({ condition: 'Choose the condition you verified.' });
    const parsed = confirmTaskSchema.safeParse(body());
    if (!parsed.success) return setErrors(fieldErrors(parsed.error.issues));
    if (task.type === 'RECEIPT' && batchTracked && !text('batch').trim()) return setErrors({ batchCode: 'Enter the batch printed on the goods.' });
    if (task.type === 'RECEIPT' && expiryTracked && !text('expiry')) return setErrors({ expiryDate: 'Enter the expiry date printed on the goods.' });
    if (task.type === 'RECOVERY' && expiryTracked && !text('expiry')) return setErrors({ expiryDate: 'Enter the expiry date printed on the goods.' });
    setErrors({});
    await command.run({ method: 'POST', path: `${base}/confirm`, body: parsed.data }, confirmLabel(parsed.data));
  }

  if (task.type === 'PACK' || task.type === 'DISPATCH') return <PackageWork task={task} base={base} command={command} locked={locked} />;
  const moves = ['PUTAWAY', 'PICK', 'STAGE', 'RECOVERY', 'REPLENISHMENT'].includes(task.type);
  const sourceHint = task.source ? `Go to ${task.source.locationCode}` : task.destination ? `Go to ${task.destination.locationCode}` : undefined;
  return (
    <form onSubmit={(e) => void submit(e)} onKeyDown={advanceOnEnter} className="space-y-5 rounded-lg border bg-card p-4 shadow-xs" aria-label="Confirm task" noValidate>
      <h3 className="text-base font-semibold">Confirm what you did</h3>
      <ScanField id="scan-location" label={moves ? 'Scan source location' : 'Scan location'} expected={task.source?.locationCode ?? task.destination?.locationCode} value={text('location')} onChange={set('location')} error={errors.locationScan ?? errors.sourceLocationScan ?? refused.location} hint={sourceHint} autoFocus />
      <ScanField id="scan-sku" label="Scan item (SKU or barcode)" value={text('sku')} onChange={set('sku')} error={errors.skuScan ?? refused.sku} />
      {task.type === 'RECEIPT' && batchTracked ? <ScanField id="scan-batch" label="Batch" value={text('batch')} onChange={set('batch')} error={errors.batchCode} /> : null}
      {task.type === 'RECEIPT' && expiryTracked ? (
        <Field id="expiry" label="Expiry date" error={errors.expiryDate}>
          <Input id="expiry" type="date" value={text('expiry')} onChange={(e) => set('expiry')(e.target.value)} />
        </Field>
      ) : null}
      {task.type !== 'RECEIPT' && lotHasBatch ? <ScanField id="scan-batch" label="Scan batch" value={text('batch')} onChange={set('batch')} error={errors.batchScan ?? refused.batch} /> : null}
      {moves ? (
        <ScanField id="scan-destination" label="Scan destination location" expected={task.destination?.locationCode} value={text('destination')} onChange={set('destination')} error={errors.destinationLocationScan ?? refused.destination} hint={task.destination ? `Take it to ${task.destination.locationCode}` : undefined} />
      ) : null}
      {task.type === 'STAGE' ? <ScanField id="scan-package" label="Scan package" value={text('package')} onChange={set('package')} error={errors.packageScan} hint={task.outbound?.packageCode ? `Expected ${task.outbound.packageCode}` : undefined} /> : null}
      {task.type === 'RECOVERY' ? (
        <>
          <Field id="recovery-condition" label="Verified condition" error={errors.condition} hint={`The manager directed ${CONDITION_LABELS[(task.outbound?.recoveryCondition ?? 'RESTRICTED') as StockCondition].toLowerCase()}. If the goods differ, report a problem instead.`}>
            <Select id="recovery-condition" value={text('condition')} onChange={(e) => set('condition')(e.target.value)}>
              <option value="">Choose what you see…</option>
              {(['ACCEPTED', 'RESTRICTED', 'DAMAGED', 'REJECTED'] as const).map((condition) => (
                <option key={condition} value={condition}>
                  {CONDITION_LABELS[condition]}
                </option>
              ))}
            </Select>
          </Field>
          {expiryTracked ? (
            <Field id="recovery-expiry" label="Verified expiry date" error={errors.expiryDate}>
              <Input id="recovery-expiry" type="date" value={text('expiry')} onChange={(e) => set('expiry')(e.target.value)} />
            </Field>
          ) : null}
        </>
      ) : null}
      {task.type === 'QC' ? (
        <div className="grid grid-cols-3 gap-3">
          <QuantityField id="qc-accepted" label="Accepted" value={text('accepted')} onChange={set('accepted')} error={errors.accepted} />
          <QuantityField id="qc-held" label="Hold" value={text('held')} onChange={set('held')} error={errors.held} />
          <QuantityField id="qc-rejected" label="Rejected" value={text('rejected')} onChange={set('rejected')} error={errors.rejected} />
        </div>
      ) : (
        <QuantityField id="quantity" label="Actual quantity" stepper max={task.remaining} value={text('quantity')} onChange={set('quantity')} error={errors.quantity} hint={`${task.remaining} remaining`} />
      )}
      <Button type="submit" size="lg" className="w-full" disabled={locked}>
        Confirm
      </Button>
    </form>
  );
}

function ReportProblemForm({ task, base, command, locked }: { task: Task; base: string; command: PendingCommand; locked: boolean }) {
  const [note, setNote] = useState('');
  const [observed, setObserved] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});

  async function submit(event: FormEvent) {
    event.preventDefault();
    const observedQuantity = wholeNumber(observed);
    const parsed = reportTaskExceptionSchema.safeParse({ note, observedQuantity: observedQuantity === undefined ? Number.NaN : observedQuantity });
    if (!parsed.success) return setErrors(fieldErrors(parsed.error.issues));
    setErrors({});
    await command.run({ method: 'POST', path: `${base}/report-exception`, body: parsed.data }, 'Report a problem');
  }

  return (
    <form onSubmit={(e) => void submit(e)} className="space-y-3" aria-label="Report a problem">
      <p className="text-sm text-muted-foreground">
        Use this when the physical situation does not match the task (fewer units, damaged goods, blocked location). The task pauses until a manager reviews it.
      </p>
      <Field id="problem-note" label="What did you find?" error={errors.note}>
        <Input id="problem-note" value={note} onChange={(e) => setNote(e.target.value)} />
      </Field>
      <QuantityField id="problem-observed" label={`Units actually there (optional; ${task.remaining} expected)`} value={observed} onChange={setObserved} error={errors.observedQuantity} />
      <Button type="submit" variant="danger" size="lg" className="w-full" disabled={locked}>
        Report problem
      </Button>
    </form>
  );
}
