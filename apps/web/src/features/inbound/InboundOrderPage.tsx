import { closeInboundOrderSchema, createPutawayTaskSchema, createQcTaskSchema, exceptionSchema, inboundOrderSummarySchema, removeStockSchema, taskSchema, type InboundOrderDetail, type InboundStock } from '@wms/contracts';
import { useState } from 'react';
import { useParams } from 'react-router';
import { clearSettled, CommandDialog } from '@/components/command-dialog';
import { Dialog, DialogBody } from '@/components/dialog';
import { Field } from '@/components/field';
import { Icon } from '@/components/icons';
import { Meter } from '@/components/meter';
import { Badge, Code, ErrorMessage, Loading, Notice, PageHeader, Panel } from '@/components/page';
import { Stat, StatGrid } from '@/components/stat';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { EmptyRow, NumTD, QtyTD, Table, TBody, TD, TH, THead, TR } from '@/components/ui/table';
import { useCommand } from '@/lib/command';
import { fieldErrors, optionalText, wholeNumber } from '@/lib/form-values';
import { CONDITION_LABELS, CONDITION_TONES } from '@/lib/labels';
import { useInventorySummary } from '../inventory/data';
import { warehouseKey, warehousePath } from '../setup/data';
import { AssigneeSelect } from '../tasks/AssigneeSelect';
import { formatDateTime, TASK_STATUS_LABELS, taskStatusTone } from '../tasks/data';
import { ExceptionCard, RemoveDialog } from '../tasks/ExceptionsPage';
import { TaskActions } from '../tasks/TaskActions';
import { TaskTable } from '../tasks/TaskTable';
import { INBOUND_STATUS_LABELS, inboundStatusTone, isOverdue, useInboundOrder, usePutawayDestinations } from './data';
import { UnexpectedGoodsForm } from './UnexpectedGoodsForm';

const ANY_RESULT = { parse: (value: unknown) => value };

/**
 * One inbound expectation end to end: lines and their receiving tasks, the current custody of what
 * was received (with the QC, putaway and removal actions that apply to it), every task, exception
 * and receipt layer, and closing the expectation.
 */
export function InboundOrderPage({ warehouseId, timezone }: { warehouseId: string; timezone?: string }) {
  const { orderId } = useParams();
  const order = useInboundOrder(warehouseId, orderId);
  const businessDate = useInventorySummary(warehouseId).data?.businessDate;
  const [open, setOpen] = useState<'unexpected' | 'close' | null>(null);
  // Outside the drawers, so reopening one after a lost answer reuses the same request key.
  const report = useCommand(exceptionSchema, warehouseKey(warehouseId));
  const close = useCommand(inboundOrderSummarySchema, warehouseKey(warehouseId));
  if (order.isPending) return <Loading />;
  if (order.isError) return <ErrorMessage error={order.error} onRetry={() => void order.refetch()} />;
  const detail = order.data;
  const overdue = isOverdue(detail, businessDate);
  const openExceptions = detail.exceptions.filter((exception) => exception.status === 'OPEN').length;

  return (
    <div className="space-y-5">
      <PageHeader
        title={`Expectation ${detail.code}`}
        back={{ to: '/manager/inbound', label: 'Inbound' }}
        status={
          <>
            <Badge dot tone={inboundStatusTone(detail.status)}>
              {INBOUND_STATUS_LABELS[detail.status]}
            </Badge>
            {overdue ? <Badge tone="warn">Overdue</Badge> : null}
          </>
        }
        description={
          <>
            Expected {detail.expectedDate} at <Code>{detail.receivingLocation.code}</Code>
            {detail.closedAt ? ` · closed ${formatDateTime(detail.closedAt, timezone)}` : ''}
          </>
        }
        actions={
          detail.status === 'CLOSED' ? null : (
            <>
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  clearSettled(report);
                  setOpen('unexpected');
                }}
              >
                Report unexpected goods…
              </Button>
              <Button
                type="button"
                variant="danger"
                onClick={() => {
                  clearSettled(close);
                  setOpen('close');
                }}
              >
                Close expectation…
              </Button>
            </>
          )
        }
      />
      {report.isSuccess && open === null ? (
        <Notice tone="good" role="status">
          <p>Unexpected goods reported. Review them under Exceptions below.</p>
        </Notice>
      ) : null}
      <StatGrid>
        <Stat label="Units expected" value={detail.expected} />
        <Stat label="Units received" value={detail.received} note={detail.expected > 0 ? `${Math.floor((detail.received / detail.expected) * 100)}%` : undefined} />
        <Stat label="Outstanding" value={detail.remaining} tone={overdue ? 'warn' : 'neutral'} note={detail.closedShort ? `${detail.closedShort} closed short` : undefined} />
        <Stat label="Exceptions to resolve" value={openExceptions} tone={openExceptions ? 'warn' : 'neutral'} icon={openExceptions ? 'alert' : undefined} />
      </StatGrid>
      <Lines warehouseId={warehouseId} detail={detail} />
      <Stock warehouseId={warehouseId} detail={detail} />
      {detail.exceptions.length > 0 ? (
        <section className="space-y-3" aria-label="Exceptions">
          <h2 className="text-sm font-semibold">Exceptions</h2>
          <ul className="space-y-3">
            {[...detail.exceptions]
              .sort((a, b) => Number(a.status === 'RESOLVED') - Number(b.status === 'RESOLVED'))
              .map((exception) => (
                <ExceptionCard key={exception.id} warehouseId={warehouseId} exception={exception} timezone={timezone} />
              ))}
          </ul>
        </section>
      ) : null}
      <Panel title="Tasks" flush>
        <TaskTable flush warehouseId={warehouseId} tasks={detail.tasks} label="Expectation tasks" empty="No tasks." />
      </Panel>
      <Panel title="Receipts" description="One record per receipt, never merged: its receipt time stays with the goods and decides picking order." flush>
        <Table flush aria-label="Receipts">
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
      </Panel>

      {open === 'unexpected' ? (
        <Dialog title="Unexpected goods" busy={report.isPending} onClose={() => setOpen(null)}>
          <DialogBody>
            <UnexpectedGoodsForm
              warehouseId={warehouseId}
              orderId={detail.id}
              skuBatch={false}
              disabled={report.isPending}
              send={(request) =>
                report.mutateAsync(request).then(
                  () => {
                    setOpen(null);
                    return true;
                  },
                  () => false,
                )
              }
            >
              {report.isError ? <ErrorMessage error={report.error} /> : null}
            </UnexpectedGoodsForm>
          </DialogBody>
        </Dialog>
      ) : null}
      {open === 'close' ? (
        <CloseDialog
          detail={detail}
          command={close}
          onClose={() => setOpen(null)}
          onSubmit={(body) => close.mutate({ method: 'POST', path: `${warehousePath(warehouseId)}/inbound-orders/${detail.id}/close`, body }, { onSuccess: () => setOpen(null) })}
        />
      ) : null}
    </div>
  );
}

function Lines({ warehouseId, detail }: { warehouseId: string; detail: InboundOrderDetail }) {
  const taskById = new Map(detail.tasks.map((task) => [task.id, task]));
  return (
    <Panel title="Expected lines" flush>
      <Table flush aria-label="Expected lines">
        <THead>
          <TR>
            <TH>SKU</TH>
            <TH className="text-right">Expected</TH>
            <TH className="text-right">Received</TH>
            <TH className="text-right">Outstanding</TH>
            <TH className="text-right">Closed short</TH>
            <TH>Progress</TH>
            <TH>Receiving task</TH>
          </TR>
        </THead>
        <TBody>
          {detail.lines.map((line) => {
            const task = taskById.get(line.receiptTaskId);
            return (
              <TR key={line.id} data-line={line.sku.code}>
                <TD>
                  <span className="font-mono font-medium">{line.sku.code}</span>
                  <span className="block text-xs text-muted-foreground">{line.sku.name}</span>
                </TD>
                <NumTD>{line.expected}</NumTD>
                <QtyTD value={line.received} />
                <QtyTD value={line.remaining} className={line.remaining > 0 ? 'font-semibold' : undefined} />
                <QtyTD value={line.closedShort} />
                <TD className="min-w-28 align-middle">
                  <Meter value={line.received} total={line.expected} tone={line.received >= line.expected ? 'good' : 'info'} label={`${line.received} of ${line.expected} units received`} />
                </TD>
                <TD>
                  {task ? (
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge dot tone={taskStatusTone(task.status)}>
                        {TASK_STATUS_LABELS[task.status]}
                      </Badge>
                      <TaskActions warehouseId={warehouseId} task={task} />
                    </div>
                  ) : null}
                </TD>
              </TR>
            );
          })}
        </TBody>
      </Table>
    </Panel>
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
  const [open, setOpen] = useState<{ stock: InboundStock; action: StockAction } | null>(null);
  // Outside the drawers, so reopening one after a lost answer reuses the same request key.
  const create = useCommand(taskSchema, warehouseKey(warehouseId));
  const remove = useCommand(ANY_RESULT, warehouseKey(warehouseId));
  const close = () => setOpen(null);
  const post = (path: string) => (body: unknown) => create.mutate({ method: 'POST', path: `${warehousePath(warehouseId)}/inbound/${path}`, body }, { onSuccess: close });
  return (
    <Panel title="Received goods" description="Where the received goods are now and what they need next. Restricted unexpected goods never become available; they leave by verified removal." flush>
      <Table flush aria-label="Received goods">
        <THead>
          <TR>
            <TH>Location</TH>
            <TH>SKU</TH>
            <TH>Batch / expiry</TH>
            <TH>Condition</TH>
            <TH className="text-right">Quantity</TH>
            <TH className="text-right">In tasks</TH>
            <TH>
              <span className="sr-only">Actions</span>
            </TH>
          </TR>
        </THead>
        <TBody>
          {detail.stock.length === 0 ? <EmptyRow colSpan={7}>No received goods in custody.</EmptyRow> : null}
          {detail.stock.map((stock) => (
            <TR key={stock.balanceId} data-balance={`${stock.locationCode}:${stock.batchCode ?? ''}:${stock.condition}`}>
              <TD className="font-mono">{stock.locationCode}</TD>
              <TD className="font-mono">{stock.skuCode}</TD>
              <TD>
                <span className="font-mono">{stock.batchCode ?? '—'}</span>
                {stock.expiryDate ? <span className="block text-xs text-muted-foreground">exp {stock.expiryDate}</span> : null}
              </TD>
              <TD>
                <Badge tone={CONDITION_TONES[stock.condition]}>{CONDITION_LABELS[stock.condition]}</Badge>
                {stock.unexpected ? <span className="mt-0.5 block text-xs text-amber-800">Unexpected goods</span> : null}
              </TD>
              <NumTD className="font-medium">{stock.quantity}</NumTD>
              <QtyTD value={stock.claimed} />
              <TD>
                <div className="flex flex-wrap justify-end gap-2">
                  {actionsFor(stock).map((action) => (
                    <Button
                      key={action}
                      type="button"
                      size="sm"
                      variant={action === 'remove' ? 'danger' : 'outline'}
                      onClick={() => {
                        clearSettled(create);
                        clearSettled(remove);
                        setOpen({ stock, action });
                      }}
                    >
                      {action === 'remove' ? null : <Icon name={action === 'qc' ? 'inspect' : 'putaway'} />}
                      {ACTION_LABELS[action]}
                    </Button>
                  ))}
                </div>
              </TD>
            </TR>
          ))}
        </TBody>
      </Table>
      {open?.action === 'qc' ? <QcTaskDialog warehouseId={warehouseId} stock={open.stock} command={create} onSubmit={post('qc-tasks')} onClose={close} /> : null}
      {open?.action === 'putaway' ? <PutawayTaskDialog warehouseId={warehouseId} stock={open.stock} command={create} onSubmit={post('putaway-tasks')} onClose={close} /> : null}
      {open?.action === 'remove' ? (
        <RemoveDialog
          title="Remove goods"
          submitLabel="Record removal"
          max={open.stock.quantity - open.stock.claimed}
          quantityLabel={`Units removed (max ${open.stock.quantity - open.stock.claimed})`}
          reasonLabel="Reason"
          schema={removeStockSchema}
          command={remove}
          onClose={close}
          onSubmit={(body) => remove.mutate({ method: 'POST', path: `${warehousePath(warehouseId)}/inbound/balances/${open.stock.balanceId}/remove`, body }, { onSuccess: close })}
        />
      ) : null}
    </Panel>
  );
}

interface StockDialogProps {
  warehouseId: string;
  stock: InboundStock;
  command: Parameters<typeof clearSettled>[0];
  onSubmit: (body: unknown) => void;
  onClose: () => void;
}

const describeStock = (stock: InboundStock) => `${stock.skuCode}${stock.batchCode ? ` · batch ${stock.batchCode}` : ''} at ${stock.locationCode}`;

function QcTaskDialog({ warehouseId, stock, command, onSubmit, onClose }: StockDialogProps) {
  const free = stock.quantity - stock.claimed;
  const [quantity, setQuantity] = useState(String(free));
  const [assignee, setAssignee] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  return (
    <CommandDialog
      title="Create QC task"
      description={describeStock(stock)}
      submitLabel="Create QC task"
      command={command}
      onClose={onClose}
      onSubmit={() => {
        const parsed = createQcTaskSchema.safeParse({ sourceBalanceId: stock.balanceId, quantity: wholeNumber(quantity) ?? Number.NaN, assigneeUserId: assignee || null });
        if (!parsed.success) return setErrors(fieldErrors(parsed.error.issues));
        setErrors({});
        onSubmit(parsed.data);
      }}
    >
      <Field id="qc-quantity" label={`Units to inspect (max ${free})`} error={errors.quantity}>
        <Input id="qc-quantity" inputMode="numeric" value={quantity} onChange={(event) => setQuantity(event.target.value)} />
      </Field>
      <Field id="qc-assignee" label="Inspector">
        <AssigneeSelect id="qc-assignee" warehouseId={warehouseId} value={assignee} onValueChange={setAssignee} />
      </Field>
    </CommandDialog>
  );
}

function PutawayTaskDialog({ warehouseId, stock, command, onSubmit, onClose }: StockDialogProps) {
  const free = stock.quantity - stock.claimed;
  const [quantity, setQuantity] = useState(String(free));
  const [destination, setDestination] = useState('');
  const [assignee, setAssignee] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const amount = wholeNumber(quantity) ?? null;
  const destinations = usePutawayDestinations(warehouseId, stock.balanceId, amount);
  return (
    <CommandDialog
      title="Create putaway task"
      description={describeStock(stock)}
      submitLabel="Create putaway task"
      command={command}
      onClose={onClose}
      onSubmit={() => {
        const parsed = createPutawayTaskSchema.safeParse({ sourceBalanceId: stock.balanceId, quantity: amount ?? Number.NaN, destinationLocationId: destination, assigneeUserId: assignee || null });
        if (!parsed.success) return setErrors(fieldErrors(parsed.error.issues));
        setErrors({});
        onSubmit(parsed.data);
      }}
    >
      <Field id="putaway-quantity" label={`Units (max ${free})`} error={errors.quantity}>
        <Input id="putaway-quantity" inputMode="numeric" value={quantity} onChange={(event) => setQuantity(event.target.value)} />
      </Field>
      <Field id="putaway-destination" label="Destination" hint="Checked against compatibility, single-SKU storage, capacity and weight including pending putaways." error={errors.destinationLocationId}>
        <Select id="putaway-destination" value={destination} onChange={(event) => setDestination(event.target.value)}>
          <option value="">{destinations.isFetching ? 'Checking locations…' : 'Choose…'}</option>
          {destinations.data?.items.map((item) => (
            <option key={item.locationId} value={item.locationId} disabled={!item.accepted}>
              {item.locationCode} ({item.zoneCode}){item.accepted ? ` · ${item.effectiveUnits}${item.unitCapacity !== null ? `/${item.unitCapacity}` : ''} units` : ` · ${item.refusal?.message ?? 'not allowed'}`}
            </option>
          ))}
        </Select>
      </Field>
      {destinations.isError ? <ErrorMessage error={destinations.error} onRetry={() => void destinations.refetch()} /> : null}
      <Field id="putaway-assignee" label="Assignee">
        <AssigneeSelect id="putaway-assignee" warehouseId={warehouseId} value={assignee} onValueChange={setAssignee} />
      </Field>
    </CommandDialog>
  );
}

function CloseDialog({ detail, command, onSubmit, onClose }: { detail: InboundOrderDetail; command: Parameters<typeof clearSettled>[0]; onSubmit: (body: unknown) => void; onClose: () => void }) {
  const [reason, setReason] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  return (
    <CommandDialog
      danger
      title="Close expectation"
      description={
        detail.remaining > 0
          ? `${detail.remaining} units are still outstanding and will be closed short (unstarted receiving is cancelled). A receipt in progress must report its outcome first.`
          : 'Everything expected has been received. A closed expectation cannot be reopened.'
      }
      submitLabel="Close expectation"
      command={command}
      onClose={onClose}
      onSubmit={() => {
        const parsed = closeInboundOrderSchema.safeParse({ reason: optionalText(reason) });
        if (!parsed.success) return setErrors(fieldErrors(parsed.error.issues));
        setErrors({});
        onSubmit(parsed.data);
      }}
    >
      <Field id="close-reason" label={detail.remaining > 0 ? 'Reason (required)' : 'Note (optional)'} error={errors.reason}>
        <Input id="close-reason" value={reason} onChange={(event) => setReason(event.target.value)} />
      </Field>
    </CommandDialog>
  );
}
