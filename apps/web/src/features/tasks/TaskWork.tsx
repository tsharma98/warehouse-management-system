import {
  confirmTaskResultSchema,
  confirmTaskSchema,
  reportTaskExceptionSchema,
  type ConfirmTaskRequest,
  type OperationOutcome,
  type StockCondition,
  type Task,
} from '@wms/contracts';
import { useState, type FormEvent, type ReactNode } from 'react';
import { Link, useParams } from 'react-router';
import { Field } from '@/components/field';
import { Badge, ErrorMessage, Loading } from '@/components/page';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { advanceOnEnter, QuantityField, ScanField } from '@/components/scan-field';
import { fieldErrors, wholeNumber } from '@/lib/form-values';
import { usePendingCommand } from '@/lib/pending-command';
import { PackageWork } from '../outbound/PackageWork';
import { UnexpectedGoodsForm } from '../inbound/UnexpectedGoodsForm';
import { warehouseKey, warehousePath } from '../setup/data';
import { CONDITION_LABELS, TASK_STATUS_LABELS, TASK_TYPE_LABELS, taskRoute, taskStatusTone, useTask } from './data';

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
      <Link to={backTo} className="text-sm text-muted-foreground underline-offset-4 hover:underline">
        ← Back to my tasks
      </Link>
      {command.pending ? <RecoveryBanner command={command} /> : null}
      {!command.pending && command.error ? <ErrorMessage error={command.error} /> : null}
      {command.settled ? <Recorded settled={command.settled} /> : null}
      {task.isPending ? <Loading /> : null}
      {task.isError ? <ErrorMessage error={task.error} onRetry={() => void task.refetch()} /> : null}
      {task.data ? (
        <>
          <TaskSummary task={task.data} />
          <Actions task={task.data} base={base} command={command} warehouseId={warehouseId} />
        </>
      ) : null}
    </div>
  );
}

/** Route element: the task id comes from the `:taskId` path segment. */
export function TaskWorkRoute(props: { warehouseId: string; userId: string; backTo: string }) {
  const { taskId } = useParams();
  if (!taskId) return null;
  return <TaskWork key={taskId} {...props} taskId={taskId} />;
}

function Recorded({ settled }: { settled: { label: string; outcome: OperationOutcome; result: unknown } }) {
  if (settled.outcome === 'HELD') {
    return (
      <div role="alert" className="space-y-1 rounded-md border border-amber-400 bg-amber-50 px-3 py-2 text-sm text-amber-950">
        <p className="font-medium">Not recorded: {settled.label}.</p>
        <p>The order is on hold, so the system did not move any stock. Stop here. If you already moved goods, report a problem and say where they are.</p>
      </div>
    );
  }
  const confirmed = confirmTaskResultSchema.safeParse(settled.result);
  const completed = confirmed.success && confirmed.data.task.status === 'COMPLETED';
  return (
    <p role="status" className="rounded-md bg-emerald-50 px-3 py-2 text-sm text-emerald-900">
      {settled.label}: recorded.{completed ? ' Task completed.' : ''}
    </p>
  );
}

type PendingCommand = ReturnType<typeof usePendingCommand<unknown>>;

function RecoveryBanner({ command }: { command: PendingCommand }) {
  const { pending, state } = command;
  if (!pending) return null;
  return (
    <div role="alert" className="space-y-3 rounded-lg border border-amber-400 bg-amber-50 p-4 text-sm text-amber-950">
      <p className="font-medium">{state === 'sending' ? `Sending: ${pending.label}…` : `Not confirmed yet: ${pending.label}`}</p>
      {state === 'unknown' ? (
        <p>No answer was received, so it may or may not have been recorded. Retry sends exactly the same request: it is recorded at most once.</p>
      ) : null}
      {state === 'not-found' ? (
        <p>The server has no record of it yet. Retry it, or discard it only if you did not do this physically.</p>
      ) : null}
      {command.error && state !== 'sending' ? <p className="text-amber-900">{command.error instanceof Error ? command.error.message : 'Request failed.'}</p> : null}
      <div className="flex flex-wrap gap-2">
        <Button type="button" size="lg" disabled={command.busy} onClick={() => void command.retry()}>
          Retry same request
        </Button>
        <Button type="button" size="lg" variant="outline" disabled={command.busy} onClick={() => void command.check()}>
          Check status
        </Button>
        {state === 'not-found' ? (
          <Button type="button" size="lg" variant="ghost" disabled={command.busy} onClick={command.discard}>
            Discard
          </Button>
        ) : null}
      </div>
    </div>
  );
}

function TaskSummary({ task }: { task: Task }) {
  return (
    <section aria-label="Task" className="space-y-3 rounded-lg border bg-card p-4">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold">
            {TASK_TYPE_LABELS[task.type]} · <span className="font-mono">{task.sku?.code ?? task.outbound?.orderCode ?? '—'}</span>
          </h2>
          <p className="text-sm text-muted-foreground">{task.sku?.name}</p>
        </div>
        <Badge tone={taskStatusTone(task.status)}>{TASK_STATUS_LABELS[task.status]}</Badge>
      </div>
      <dl className="grid grid-cols-[7rem_1fr] gap-y-1.5 text-sm">
        <dt className="text-muted-foreground">Where</dt>
        <dd className="font-mono">{taskRoute(task)}</dd>
        {task.lot ? (
          <>
            <dt className="text-muted-foreground">Batch</dt>
            <dd className="font-mono">
              {task.lot.batchCode ?? '—'}
              {task.lot.expiryDate ? <span className="text-muted-foreground"> · exp {task.lot.expiryDate}</span> : null}
            </dd>
          </>
        ) : null}
        {task.source ? (
          <>
            <dt className="text-muted-foreground">Stock</dt>
            <dd>{CONDITION_LABELS[task.source.condition]}</dd>
          </>
        ) : null}
        {task.inbound && !task.outbound ? (
          <>
            <dt className="text-muted-foreground">Delivery</dt>
            <dd className="font-mono">{task.inbound.orderCode}</dd>
          </>
        ) : null}
        {task.outbound&&<><dt className="text-muted-foreground">Order</dt><dd>{task.outbound.orderCode} · {task.outbound.packageCode}</dd></>}
        <dt className="text-muted-foreground">Quantity</dt>
        <dd>
          <span className="text-xl font-semibold tabular-nums" data-testid="remaining">
            {task.remaining}
          </span>{' '}
          <span className="text-muted-foreground">
            remaining of {task.planned} · {task.confirmed} done{task.closedShort ? ` · ${task.closedShort} closed short` : ''}
          </span>
        </dd>
      </dl>
    </section>
  );
}

function Actions({ task, base, command, warehouseId }: { task: Task; base: string; command: PendingCommand; warehouseId: string }) {
  // Conflicting actions stay disabled while a command on this task is unresolved.
  const locked = command.pending !== null || command.busy;
  if (task.outbound?.holdReason && task.type !== 'RECOVERY' && ['OPEN', 'IN_PROGRESS'].includes(task.status)) {
    return (
      <div className="space-y-4">
        <Notice>{task.outbound.holdReason} A manager must reconcile this order before execution.</Notice>
        {task.status === 'IN_PROGRESS' ? (
          <section className="space-y-3 rounded-lg border bg-card p-4">
            <h3 className="font-semibold">Report a problem</h3>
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
  if (task.status === 'EXCEPTION' && task.outbound) return <div className="space-y-3"><Notice>Stopped pending manager verification. Do not continue normal work. Report any actual unrecorded movement to the manager.</Notice>{task.outbound.lifecycle==='CANCELLING'&&!task.outbound.stopAcknowledged&&<Button disabled={locked} onClick={()=>void command.run({method:'POST',path:`${base}/acknowledge-stop`,body:{noMovement:true,note:'Stopped; I confirm no unrecorded physical movement occurred.'}},'Acknowledge verified stop')}>Acknowledge stop: no unrecorded movement</Button>}</div>;
  if (task.status === 'EXCEPTION') {
    return (
      <Notice>
        Waiting for a manager to review the reported problem{task.openException?.note ? `: “${task.openException.note}”` : ''}.
      </Notice>
    );
  }
  if (task.status !== 'IN_PROGRESS') return <Notice>This task is {TASK_STATUS_LABELS[task.status].toLowerCase()}.</Notice>;
  return (
    <div className="space-y-4">
      <ConfirmForm key={task.version} task={task} base={base} command={command} locked={locked} />
      <Collapsible title="Report a problem">
        <ReportProblemForm task={task} base={base} command={command} locked={locked} />
      </Collapsible>
      {task.type === 'RECEIPT' && task.inbound ? (
        <Collapsible title="Report unexpected goods">
          <UnexpectedGoodsForm warehouseId={warehouseId} orderId={task.inbound.orderId} skuBatch={task.sku?.batchTracked ?? false} taskCommand={command} />
        </Collapsible>
      ) : null}
    </div>
  );
}

function Notice({ children }: { children: ReactNode }) {
  return (
    <p role="status" className="rounded-lg border bg-card p-4 text-sm">
      {children}
    </p>
  );
}

function Collapsible({ title, children }: { title: string; children: ReactNode }) {
  return (
    <details className="rounded-lg border bg-card">
      <summary className="cursor-pointer select-none p-4 text-sm font-medium">{title}</summary>
      <div className="border-t p-4">{children}</div>
    </details>
  );
}

const MOVE_VERB = { PUTAWAY: 'Put away', PICK: 'Pick', STAGE: 'Stage', RECOVERY: 'Return' } as const;

export const confirmLabel = (body: ConfirmTaskRequest): string => {
  switch (body.type) {
    case 'RECEIPT':
      return `Receive ${body.quantity} units`;
    case 'QC':
      return `Inspect ${body.accepted + body.held + body.rejected} units (${body.accepted} accepted, ${body.held} held, ${body.rejected} rejected)`;
    case 'PICK':
    case 'STAGE':
    case 'RECOVERY':
    case 'PUTAWAY':
      return `${MOVE_VERB[body.type]} ${body.quantity} units to ${body.destinationLocationScan.trim().toUpperCase()}`;
    case 'PACK': return 'Verify and pack complete contents';
    case 'DISPATCH': return 'Confirm actual handover';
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
          ...(task.type==='STAGE'?{packageScan:text('package')}:{}),
          ...(task.type==='RECOVERY'?{condition:text('condition'),expiryDate:text('expiry')||null}:{}),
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

  if (task.type==='PACK'||task.type==='DISPATCH') return <PackageWork task={task} base={base} command={command} locked={locked}/>;
  const sourceHint = task.source ? `Go to ${task.source.locationCode}` : task.destination ? `Go to ${task.destination.locationCode}` : undefined;
  return (
    <form onSubmit={(e) => void submit(e)} onKeyDown={advanceOnEnter} className="space-y-4 rounded-lg border bg-card p-4" aria-label="Confirm task" noValidate>
      <h3 className="font-semibold">Confirm what you did</h3>
      <ScanField id="scan-location" label={['PUTAWAY','PICK','STAGE','RECOVERY'].includes(task.type) ? 'Scan source location' : 'Scan location'} value={text('location')} onChange={set('location')} error={errors.locationScan ?? errors.sourceLocationScan} hint={sourceHint} autoFocus />
      <ScanField id="scan-sku" label="Scan item (SKU or barcode)" value={text('sku')} onChange={set('sku')} error={errors.skuScan} />
      {task.type === 'RECEIPT' && batchTracked ? <ScanField id="scan-batch" label="Batch" value={text('batch')} onChange={set('batch')} error={errors.batchCode} /> : null}
      {task.type === 'RECEIPT' && expiryTracked ? (
        <Field id="expiry" label="Expiry date" error={errors.expiryDate}>
          <Input id="expiry" type="date" value={text('expiry')} onChange={(e) => set('expiry')(e.target.value)} />
        </Field>
      ) : null}
      {task.type !== 'RECEIPT' && lotHasBatch ? <ScanField id="scan-batch" label="Scan batch" value={text('batch')} onChange={set('batch')} error={errors.batchScan} /> : null}
      {['PUTAWAY','PICK','STAGE','RECOVERY'].includes(task.type) ? (
        <ScanField id="scan-destination" label="Scan destination location" value={text('destination')} onChange={set('destination')} error={errors.destinationLocationScan} hint={task.destination ? `Take it to ${task.destination.locationCode}` : undefined} />
      ) : null}
      {task.type==='STAGE'&&<ScanField id="scan-package" label="Scan package" value={text('package')} onChange={set('package')} hint={task.outbound?.packageCode??undefined}/>}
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
        <QuantityField id="quantity" label="Actual quantity" value={text('quantity')} onChange={set('quantity')} error={errors.quantity} />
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
      <Button type="submit" variant="outline" disabled={locked}>
        Report problem
      </Button>
    </form>
  );
}
