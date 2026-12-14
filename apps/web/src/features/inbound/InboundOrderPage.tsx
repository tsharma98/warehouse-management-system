import {
  closeInboundOrderSchema,
  createPutawayTaskSchema,
  createQcTaskSchema,
  inboundOrderSummarySchema,
  removeStockSchema,
  taskSchema,
  type InboundOrderDetail,
  type InboundStock,
} from '@wms/contracts';
import { useState, type FormEvent, type ReactNode } from 'react';
import { Link, useParams } from 'react-router';
import { Field } from '@/components/field';
import { Badge, ErrorMessage, Loading, PageHeader } from '@/components/page';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { EmptyRow, NumTD, Table, TBody, TD, TH, THead, TR } from '@/components/ui/table';
import { useCommand } from '@/lib/command';
import { fieldErrors, optionalText, wholeNumber } from '@/lib/form-values';
import { warehouseKey, warehousePath } from '../setup/data';
import { CONDITION_LABELS, formatDateTime, TASK_STATUS_LABELS, TASK_TYPE_LABELS, taskRoute, taskStatusTone, useAssignees } from '../tasks/data';
import { ExceptionCard } from '../tasks/ExceptionsPage';
import { TaskActions } from '../tasks/TaskActions';
import { INBOUND_STATUS_LABELS, inboundStatusTone, useInboundOrder, usePutawayDestinations } from './data';
import { UnexpectedGoodsForm } from './UnexpectedGoodsForm';

/**
 * One inbound expectation end to end: lines and their receiving tasks, the receipt layers, the
 * current custody of what was received (with the QC, putaway and removal actions that apply to
 * it), every task and every exception, and closing the expectation.
 */
export function InboundOrderPage({ warehouseId, timezone }: { warehouseId: string; timezone?: string }) {
  const { orderId } = useParams();
  const order = useInboundOrder(warehouseId, orderId);
  if (order.isPending) return <Loading />;
  if (order.isError) return <ErrorMessage error={order.error} onRetry={() => void order.refetch()} />;
  const detail = order.data;
  const closed = detail.status === 'CLOSED';
  return (
    <div className="space-y-8">
      <Link to="/manager/inbound" className="text-sm text-muted-foreground underline-offset-4 hover:underline">
        ← Inbound
      </Link>
      <PageHeader
        title={`Expectation ${detail.code}`}
        description={`Expected ${detail.expectedDate} at ${detail.receivingLocation.code}. ${detail.received} of ${detail.expected} received, ${detail.remaining} outstanding${detail.closedShort ? `, ${detail.closedShort} closed short` : ''}.`}
        actions={<Badge tone={inboundStatusTone(detail.status)}>{INBOUND_STATUS_LABELS[detail.status]}</Badge>}
      />
      <Lines warehouseId={warehouseId} detail={detail} />
      <Section title="Received goods" description="Current custody of what was received on this expectation. Restricted unexpected goods never become available here; they leave by verified removal.">
        <Stock warehouseId={warehouseId} detail={detail} />
      </Section>
      <Section title="Receipts" description="One receipt layer per receipt, never merged; its receipt time stays with the goods.">
        <Table aria-label="Receipts">
          <THead>
            <TR>
              <TH>SKU</TH>
              <TH>Batch</TH>
              <TH>Expiry</TH>
              <TH>Received</TH>
              <TH className="text-right">Quantity</TH>
            </TR>
          </THead>
          <TBody>
            {detail.receipts.length === 0 ? <EmptyRow colSpan={5}>Nothing received yet.</EmptyRow> : null}
            {detail.receipts.map((receipt) => (
              <TR key={receipt.lotId}>
                <TD className="font-mono">{receipt.skuCode}</TD>
                <TD className="font-mono">{receipt.batchCode ?? '—'}</TD>
                <TD>{receipt.expiryDate ?? '—'}</TD>
                <TD>{formatDateTime(receipt.receivedAt, timezone)}</TD>
                <NumTD>{receipt.quantity}</NumTD>
              </TR>
            ))}
          </TBody>
        </Table>
      </Section>
      <Section title="Tasks">
        <Table aria-label="Expectation tasks">
          <THead>
            <TR>
              <TH>Task</TH>
              <TH>Where</TH>
              <TH>Status</TH>
              <TH className="text-right">Done / planned</TH>
              <TH>Assignee and actions</TH>
            </TR>
          </THead>
          <TBody>
            {detail.tasks.map((task) => (
              <TR key={task.id}>
                <TD>
                  {TASK_TYPE_LABELS[task.type]} <span className="font-mono">{task.sku?.code}</span>
                  {task.lot?.batchCode ? <span className="block text-xs text-muted-foreground">Batch {task.lot.batchCode}</span> : null}
                </TD>
                <TD className="font-mono">{taskRoute(task)}</TD>
                <TD>
                  <Badge tone={taskStatusTone(task.status)}>{TASK_STATUS_LABELS[task.status]}</Badge>
                  {task.openException?.note ? <span className="block max-w-56 text-xs text-amber-800">“{task.openException.note}”</span> : null}
                </TD>
                <NumTD>
                  {task.confirmed} / {task.planned}
                  {task.closedShort ? <span className="block text-xs text-muted-foreground">{task.closedShort} short</span> : null}
                </NumTD>
                <TD>
                  {task.status === 'OPEN' ? null : <span className="mr-2 text-sm">{task.assignee?.displayName ?? 'Unassigned'}</span>}
                  <TaskActions warehouseId={warehouseId} task={task} />
                </TD>
              </TR>
            ))}
          </TBody>
        </Table>
      </Section>
      <Section title="Exceptions">
        {detail.exceptions.length === 0 ? <p className="text-sm text-muted-foreground">None.</p> : null}
        <ul className="space-y-3">
          {detail.exceptions.map((exception) => (
            <ExceptionCard key={exception.id} warehouseId={warehouseId} exception={exception} timezone={timezone} />
          ))}
        </ul>
      </Section>
      {!closed ? (
        <div className="grid gap-6 lg:grid-cols-2">
          <Section title="Report unexpected goods">
            <div className="rounded-lg border bg-card p-4">
              <UnexpectedGoodsForm warehouseId={warehouseId} orderId={detail.id} skuBatch={false} />
            </div>
          </Section>
          <Section title="Close expectation">
            <CloseForm warehouseId={warehouseId} detail={detail} />
          </Section>
        </div>
      ) : (
        <p className="text-sm text-muted-foreground">Closed {formatDateTime(detail.closedAt, timezone)}.</p>
      )}
    </div>
  );
}

function Section({ title, description, children }: { title: string; description?: string; children: ReactNode }) {
  return (
    <section className="space-y-3" aria-label={title}>
      <div>
        <h2 className="text-lg font-semibold">{title}</h2>
        {description ? <p className="text-sm text-muted-foreground">{description}</p> : null}
      </div>
      {children}
    </section>
  );
}

function Lines({ warehouseId, detail }: { warehouseId: string; detail: InboundOrderDetail }) {
  const taskById = new Map(detail.tasks.map((task) => [task.id, task]));
  return (
    <Table aria-label="Expected lines">
      <THead>
        <TR>
          <TH>#</TH>
          <TH>SKU</TH>
          <TH className="text-right">Expected</TH>
          <TH className="text-right">Received</TH>
          <TH className="text-right">Outstanding</TH>
          <TH className="text-right">Closed short</TH>
          <TH>Receiving task</TH>
        </TR>
      </THead>
      <TBody>
        {detail.lines.map((line) => {
          const task = taskById.get(line.receiptTaskId);
          return (
            <TR key={line.id} data-line={line.sku.code}>
              <TD>{line.lineNo}</TD>
              <TD>
                <span className="font-mono font-medium">{line.sku.code}</span>
                <span className="block text-xs text-muted-foreground">{line.sku.name}</span>
              </TD>
              <NumTD>{line.expected}</NumTD>
              <NumTD>{line.received}</NumTD>
              <NumTD className={line.remaining > 0 ? 'font-semibold' : undefined}>{line.remaining}</NumTD>
              <NumTD>{line.closedShort}</NumTD>
              <TD>
                {task ? (
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge tone={taskStatusTone(task.status)}>{TASK_STATUS_LABELS[task.status]}</Badge>
                    {task.status !== 'OPEN' ? <span className="text-sm">{task.assignee?.displayName ?? 'Unassigned'}</span> : null}
                    <TaskActions warehouseId={warehouseId} task={task} />
                  </div>
                ) : null}
              </TD>
            </TR>
          );
        })}
      </TBody>
    </Table>
  );
}

type StockAction = 'qc' | 'putaway' | 'remove';

function actionsFor(stock: InboundStock): StockAction[] {
  if (stock.quantity - stock.claimed <= 0) return [];
  if (stock.condition === 'PENDING_QC' || stock.condition === 'QC_HOLD') return ['qc'];
  if (stock.condition === 'ACCEPTED' && stock.locationType !== 'STORAGE') return ['putaway'];
  if (stock.condition === 'REJECTED' || stock.condition === 'RESTRICTED') return ['remove'];
  return [];
}

const ACTION_LABELS: Record<StockAction, string> = { qc: 'Inspect…', putaway: 'Put away…', remove: 'Remove…' };

function Stock({ warehouseId, detail }: { warehouseId: string; detail: InboundOrderDetail }) {
  const [open, setOpen] = useState<{ balanceId: string; action: StockAction } | null>(null);
  return (
    <Table aria-label="Received goods">
      <THead>
        <TR>
          <TH>Location</TH>
          <TH>SKU</TH>
          <TH>Batch / expiry</TH>
          <TH>Condition</TH>
          <TH className="text-right">Quantity</TH>
          <TH className="text-right">In tasks</TH>
          <TH>Actions</TH>
        </TR>
      </THead>
      <TBody>
        {detail.stock.length === 0 ? <EmptyRow colSpan={7}>No received goods in custody.</EmptyRow> : null}
        {detail.stock.map((stock) => {
          const active = open?.balanceId === stock.balanceId ? open.action : null;
          return (
            <TR key={stock.balanceId} data-balance={`${stock.locationCode}:${stock.batchCode ?? ''}:${stock.condition}`}>
              <TD className="font-mono">{stock.locationCode}</TD>
              <TD className="font-mono">{stock.skuCode}</TD>
              <TD>
                <span className="font-mono">{stock.batchCode ?? '—'}</span>
                {stock.expiryDate ? <span className="block text-xs text-muted-foreground">exp {stock.expiryDate}</span> : null}
              </TD>
              <TD>
                {CONDITION_LABELS[stock.condition]}
                {stock.unexpected ? <span className="block text-xs text-amber-800">Unexpected goods</span> : null}
              </TD>
              <NumTD>{stock.quantity}</NumTD>
              <NumTD>{stock.claimed}</NumTD>
              <TD className="min-w-64">
                <div className="flex flex-wrap gap-2">
                  {actionsFor(stock).map((action) => (
                    <Button key={action} type="button" size="sm" variant={active === action ? 'default' : 'outline'} onClick={() => setOpen(active === action ? null : { balanceId: stock.balanceId, action })}>
                      {ACTION_LABELS[action]}
                    </Button>
                  ))}
                </div>
                {active === 'qc' ? <QcTaskForm warehouseId={warehouseId} stock={stock} onDone={() => setOpen(null)} /> : null}
                {active === 'putaway' ? <PutawayTaskForm warehouseId={warehouseId} stock={stock} onDone={() => setOpen(null)} /> : null}
                {active === 'remove' ? <RemoveForm warehouseId={warehouseId} stock={stock} onDone={() => setOpen(null)} /> : null}
              </TD>
            </TR>
          );
        })}
      </TBody>
    </Table>
  );
}

function AssigneeSelect({ id, warehouseId, value, onChange }: { id: string; warehouseId: string; value: string; onChange: (value: string) => void }) {
  const assignees = useAssignees(warehouseId);
  return (
    <Select id={id} value={value} onChange={(e) => onChange(e.target.value)}>
      <option value="">Unassigned</option>
      {assignees.data?.items.map((person) => (
        <option key={person.userId} value={person.userId}>
          {person.displayName}
          {person.role === 'MANAGER' ? ' (manager)' : ''}
        </option>
      ))}
    </Select>
  );
}

function InlineForm({ onSubmit, children, label }: { onSubmit: (event: FormEvent) => void; children: ReactNode; label: string }) {
  return (
    <form onSubmit={onSubmit} aria-label={label} className="mt-3 space-y-3 rounded-md border bg-muted/40 p-3">
      {children}
    </form>
  );
}

function QcTaskForm({ warehouseId, stock, onDone }: { warehouseId: string; stock: InboundStock; onDone: () => void }) {
  const free = stock.quantity - stock.claimed;
  const [quantity, setQuantity] = useState(String(free));
  const [assignee, setAssignee] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const create = useCommand(taskSchema, warehouseKey(warehouseId));
  function submit(event: FormEvent) {
    event.preventDefault();
    const parsed = createQcTaskSchema.safeParse({ sourceBalanceId: stock.balanceId, quantity: wholeNumber(quantity) ?? Number.NaN, assigneeUserId: assignee || null });
    if (!parsed.success) return setErrors(fieldErrors(parsed.error.issues));
    setErrors({});
    create.mutate({ method: 'POST', path: `${warehousePath(warehouseId)}/inbound/qc-tasks`, body: parsed.data }, { onSuccess: onDone });
  }
  return (
    <InlineForm onSubmit={submit} label="Create QC task">
      <Field id={`qc-qty-${stock.balanceId}`} label={`Units to inspect (max ${free})`} error={errors.quantity}>
        <Input id={`qc-qty-${stock.balanceId}`} inputMode="numeric" value={quantity} onChange={(e) => setQuantity(e.target.value)} />
      </Field>
      <Field id={`qc-assignee-${stock.balanceId}`} label="Inspector">
        <AssigneeSelect id={`qc-assignee-${stock.balanceId}`} warehouseId={warehouseId} value={assignee} onChange={setAssignee} />
      </Field>
      {create.isError ? <ErrorMessage error={create.error} /> : null}
      <Button type="submit" size="sm" disabled={create.isPending}>
        Create QC task
      </Button>
    </InlineForm>
  );
}

function PutawayTaskForm({ warehouseId, stock, onDone }: { warehouseId: string; stock: InboundStock; onDone: () => void }) {
  const free = stock.quantity - stock.claimed;
  const [quantity, setQuantity] = useState(String(free));
  const [destination, setDestination] = useState('');
  const [assignee, setAssignee] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const amount = wholeNumber(quantity) ?? null;
  const destinations = usePutawayDestinations(warehouseId, stock.balanceId, amount);
  const create = useCommand(taskSchema, warehouseKey(warehouseId));
  function submit(event: FormEvent) {
    event.preventDefault();
    const parsed = createPutawayTaskSchema.safeParse({
      sourceBalanceId: stock.balanceId,
      quantity: amount ?? Number.NaN,
      destinationLocationId: destination,
      assigneeUserId: assignee || null,
    });
    if (!parsed.success) return setErrors(fieldErrors(parsed.error.issues));
    setErrors({});
    create.mutate({ method: 'POST', path: `${warehousePath(warehouseId)}/inbound/putaway-tasks`, body: parsed.data }, { onSuccess: onDone });
  }
  return (
    <InlineForm onSubmit={submit} label="Create putaway task">
      <Field id={`put-qty-${stock.balanceId}`} label={`Units (max ${free})`} error={errors.quantity}>
        <Input id={`put-qty-${stock.balanceId}`} inputMode="numeric" value={quantity} onChange={(e) => setQuantity(e.target.value)} />
      </Field>
      <Field id={`put-dest-${stock.balanceId}`} label="Destination" hint="Checked against compatibility, single-SKU storage, capacity and weight including pending putaways." error={errors.destinationLocationId}>
        <Select id={`put-dest-${stock.balanceId}`} value={destination} onChange={(e) => setDestination(e.target.value)}>
          <option value="">{destinations.isFetching ? 'Checking locations…' : 'Choose…'}</option>
          {destinations.data?.items.map((item) => (
            <option key={item.locationId} value={item.locationId} disabled={!item.accepted}>
              {item.locationCode} ({item.zoneCode}){item.accepted ? ` · ${item.effectiveUnits}${item.unitCapacity !== null ? `/${item.unitCapacity}` : ''} units` : ` · ${item.refusal?.message ?? 'not allowed'}`}
            </option>
          ))}
        </Select>
      </Field>
      <Field id={`put-assignee-${stock.balanceId}`} label="Assignee">
        <AssigneeSelect id={`put-assignee-${stock.balanceId}`} warehouseId={warehouseId} value={assignee} onChange={setAssignee} />
      </Field>
      {create.isError ? <ErrorMessage error={create.error} /> : null}
      <Button type="submit" size="sm" disabled={create.isPending}>
        Create putaway task
      </Button>
    </InlineForm>
  );
}

function RemoveForm({ warehouseId, stock, onDone }: { warehouseId: string; stock: InboundStock; onDone: () => void }) {
  const free = stock.quantity - stock.claimed;
  const [quantity, setQuantity] = useState(String(free));
  const [reason, setReason] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const remove = useCommand({ parse: (value: unknown) => value }, warehouseKey(warehouseId));
  function submit(event: FormEvent) {
    event.preventDefault();
    const parsed = removeStockSchema.safeParse({ quantity: wholeNumber(quantity) ?? Number.NaN, reason });
    if (!parsed.success) return setErrors(fieldErrors(parsed.error.issues));
    setErrors({});
    remove.mutate({ method: 'POST', path: `${warehousePath(warehouseId)}/inbound/balances/${stock.balanceId}/remove`, body: parsed.data }, { onSuccess: onDone });
  }
  return (
    <InlineForm onSubmit={submit} label="Remove goods">
      <p className="text-xs text-muted-foreground">Record only goods that have physically left custody (returned, destroyed).</p>
      <Field id={`rm-qty-${stock.balanceId}`} label={`Units removed (max ${free})`} error={errors.quantity}>
        <Input id={`rm-qty-${stock.balanceId}`} inputMode="numeric" value={quantity} onChange={(e) => setQuantity(e.target.value)} />
      </Field>
      <Field id={`rm-reason-${stock.balanceId}`} label="Reason" error={errors.reason}>
        <Input id={`rm-reason-${stock.balanceId}`} value={reason} onChange={(e) => setReason(e.target.value)} />
      </Field>
      {remove.isError ? <ErrorMessage error={remove.error} /> : null}
      <Button type="submit" size="sm" disabled={remove.isPending}>
        Record removal
      </Button>
    </InlineForm>
  );
}

function CloseForm({ warehouseId, detail }: { warehouseId: string; detail: InboundOrderDetail }) {
  const [reason, setReason] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const close = useCommand(inboundOrderSummarySchema, warehouseKey(warehouseId));
  function submit(event: FormEvent) {
    event.preventDefault();
    const parsed = closeInboundOrderSchema.safeParse({ reason: optionalText(reason) });
    if (!parsed.success) return setErrors(fieldErrors(parsed.error.issues));
    setErrors({});
    close.mutate({ method: 'POST', path: `${warehousePath(warehouseId)}/inbound-orders/${detail.id}/close`, body: parsed.data });
  }
  return (
    <form onSubmit={submit} className="space-y-3 rounded-lg border bg-card p-4" aria-label="Close expectation">
      <p className="text-sm text-muted-foreground">
        {detail.remaining > 0
          ? `${detail.remaining} units are still outstanding and will be closed short (unstarted receiving is cancelled). A receipt in progress must report its outcome first.`
          : 'Everything expected has been received.'}
      </p>
      <Field id="close-reason" label={detail.remaining > 0 ? 'Reason (required)' : 'Note (optional)'} error={errors.reason}>
        <Input id="close-reason" value={reason} onChange={(e) => setReason(e.target.value)} />
      </Field>
      {close.isError ? <ErrorMessage error={close.error} /> : null}
      <Button type="submit" variant="outline" disabled={close.isPending}>
        Close expectation
      </Button>
    </form>
  );
}
