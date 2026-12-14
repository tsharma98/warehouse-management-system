import { identifyGoodsSchema, removeStockSchema, removeUnidentifiedSchema, resolveExceptionSchema, type WarehouseException } from '@wms/contracts';
import { useState } from 'react';
import { Link } from 'react-router';
import { clearSettled, CommandDialog } from '@/components/command-dialog';
import { Field } from '@/components/field';
import { Badge, Code, CodeLink, EmptyState, ErrorMessage, Facts, Loading, PageHeader, Pager, textLink, Toolbar } from '@/components/page';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { fieldErrors, optionalText, wholeNumber } from '@/lib/form-values';
import { CONDITION_LABELS, humanize } from '@/lib/labels';
import { CustodyRecovery } from '../inbound/CustodyRecovery';
import { useCustodyCommand, type CustodyCommand } from '../inbound/useCustodyCommand';
import { useSkus } from '../setup/data';
import { EXCEPTION_TYPE_LABELS, formatDateTime, RESOLUTION_LABELS, TASK_TYPE_LABELS, useExceptions } from './data';

const PAGE = 50;
type Status = 'OPEN' | 'RESOLVED' | '';

/**
 * Manager exception queue (BP-12–BP-15): resume a paused task, acknowledge unexpected goods, remove
 * restricted goods, and identify or remove unidentified goods. Nothing here makes stock eligible.
 */
export function ExceptionsPage({ warehouseId, userId, timezone }: { warehouseId: string; userId: string; timezone?: string }) {
  const command = useCustodyCommand(warehouseId, userId);
  const [status, setStatus] = useState<Status>('OPEN');
  const [type, setType] = useState('');
  const [offset, setOffset] = useState(0);
  const exceptions = useExceptions(warehouseId, { status: status || undefined, type: type || undefined, limit: PAGE, offset });
  return (
    <div className="space-y-4">
      <PageHeader title="Exceptions" description="Reported problems and goods held apart. Unidentified goods still take up space where they are, until every unit is identified or removed." />
      <CustodyRecovery command={command} />
      <Toolbar label="Filter exceptions">
        <Select aria-label="Status" className="sm:w-40" value={status} onChange={(event) => { setStatus(event.target.value as Status); setOffset(0); }}>
          <option value="OPEN">Open</option>
          <option value="RESOLVED">Resolved</option>
          <option value="">All</option>
        </Select>
        <Select aria-label="Type" className="sm:w-56" value={type} onChange={(event) => { setType(event.target.value); setOffset(0); }}>
          <option value="">All types</option>
          {Object.entries(EXCEPTION_TYPE_LABELS).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </Select>
      </Toolbar>
      {exceptions.isPending ? <Loading /> : null}
      {exceptions.isError ? <ErrorMessage error={exceptions.error} onRetry={() => void exceptions.refetch()} /> : null}
      {exceptions.data ? (
        <>
          {exceptions.data.items.length === 0 ? <EmptyState title="No exceptions">{status === 'OPEN' ? 'Nothing is waiting for a decision.' : 'Nothing matches these filters.'}</EmptyState> : null}
          <ul className="space-y-3" aria-label="Exceptions">
            {exceptions.data.items.map((exception) => (
              <ExceptionCard key={exception.id} warehouseId={warehouseId} exception={exception} timezone={timezone} command={command} />
            ))}
          </ul>
          <Pager limit={PAGE} offset={offset} total={exceptions.data.page.total} onChange={setOffset} />
        </>
      ) : null}
    </div>
  );
}

const describe = (value: unknown): string | null => (typeof value === 'string' && value.length > 0 ? value : null);
/** A recorded scalar for display; anything else shows nothing. */
const show = (value: unknown): string => (typeof value === 'string' || typeof value === 'number' ? String(value) : '');
const DISPOSITIONS: Record<string, string> = { NOT_ACCEPTED: 'refused', ACCEPTED: 'taken in', UNIDENTIFIED: 'unidentified' };

export function ExceptionCard({ warehouseId, exception, timezone, command }: { warehouseId: string; exception: WarehouseException; timezone?: string; command: CustodyCommand }) {
  const observed = exception.observed ?? {};
  const note = describe(observed.note) ?? describe(observed.description) ?? describe(observed.reason);
  const open = exception.status === 'OPEN';
  const { balance, unidentified, resolution } = exception;
  return (
    <li className={`rounded-lg border bg-card shadow-xs ${open ? 'border-l-4 border-l-amber-400' : ''}`} data-exception={exception.id}>
      <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3 p-4">
        <div className="min-w-0 flex-1 basis-96 space-y-2.5">
          <div className="space-y-0.5">
            <p className="flex flex-wrap items-center gap-2 text-sm font-semibold">
              {EXCEPTION_TYPE_LABELS[exception.type] ?? humanize(exception.type)}
              <Badge tone={open ? 'warn' : 'good'}>{open ? 'Open' : 'Resolved'}</Badge>
              {exception.inboundOrder ? <CodeLink to={`/manager/inbound/${exception.inboundOrder.id}`}>{exception.inboundOrder.code}</CodeLink> : null}
              {exception.outboundOrder ? <CodeLink to={`/manager/orders/${exception.outboundOrder.id}`}>{exception.outboundOrder.code}</CodeLink> : null}
            </p>
            <p className="text-xs text-muted-foreground">
              Reported {formatDateTime(exception.createdAt, timezone)}
              {exception.task ? ` · ${TASK_TYPE_LABELS[exception.task.type]} task` : ''}
              {exception.location ? ` · at ${exception.location.code}` : ''}
            </p>
          </div>
          <Facts
            items={[
              note ? ['Report', `“${note}”`] : null,
              typeof observed.disposition === 'string'
                ? [
                    'Observed',
                    `${show(observed.quantity)} units · ${DISPOSITIONS[observed.disposition] ?? humanize(observed.disposition)}${describe(observed.skuCode) ? ` · ${show(observed.skuCode)}` : ''}${Array.isArray(observed.identifiers) && observed.identifiers.length > 0 ? ` · codes ${observed.identifiers.join(', ')}` : ''}`,
                  ]
                : null,
              typeof observed.observedQuantity === 'number' ? ['Units found', observed.observedQuantity] : null,
              balance
                ? [
                    exception.type === 'UNEXPECTED_GOODS' ? 'Held stock' : 'Stock involved',
                    <span key="held">
                      {balance.quantity} × <Code>{balance.skuCode}</Code> · {CONDITION_LABELS[balance.condition]} at <Code>{balance.locationCode}</Code>
                    </span>,
                  ]
                : null,
              unidentified
                ? [
                    'Unidentified units',
                    <span key="unidentified">
                      <span className="font-semibold">{unidentified.remaining}</span> remaining of {unidentified.quantity} · {unidentified.identified} identified · {unidentified.removed} removed · arrived {formatDateTime(exception.arrivalAt, timezone)}
                    </span>,
                  ]
                : null,
              resolution
                ? [
                    'Resolution',
                    <span key="resolution">
                      {RESOLUTION_LABELS[show(resolution.outcome)] ?? humanize(show(resolution.outcome))}
                      {describe(resolution.reason) ? ` · “${show(resolution.reason)}”` : ''}
                      {exception.resolvedBy ? ` · ${exception.resolvedBy.displayName}, ${formatDateTime(exception.resolvedAt, timezone)}` : ''}
                    </span>,
                  ]
                : null,
            ]}
          />
        </div>
        {open ? <ExceptionActions warehouseId={warehouseId} exception={exception} command={command} /> : null}
      </div>
    </li>
  );
}

type Action = 'resume' | 'acknowledge' | 'remove-stock' | 'identify' | 'remove-unidentified';
type Send = (path: string, body: unknown, label: string) => void;

function ExceptionActions({ warehouseId, exception, command }: { warehouseId: string; exception: WarehouseException; command: CustodyCommand }) {
  const [action, setAction] = useState<Action | null>(null);
  if (action && command.unresolved) setAction(null);
  const close = () => setAction(null);
  const about = exception.inboundOrder ? ` on ${exception.inboundOrder.code}` : '';
  const send: Send = (path, body, label) => void command.send(path, body, `${label}${about}`).then((recorded) => recorded && close());

  if (exception.outboundOrder) {
    return (
      <Link className={`${textLink} text-sm`} to={`/manager/orders/${exception.outboundOrder.id}`}>
        Verify and reconcile on the order
      </Link>
    );
  }
  if (exception.type === 'ADJUSTMENT_RECONCILIATION') {
    return (
      <Link className={`${textLink} text-sm`} to="/manager/adjustments">
        Count and reconcile in Adjustments
      </Link>
    );
  }
  const available: { id: Action; label: string; primary?: boolean }[] = [];
  if (exception.type === 'TASK_DISCREPANCY') available.push({ id: 'resume', label: 'Resume task', primary: true });
  if (exception.type === 'UNEXPECTED_GOODS') {
    available.push({ id: 'acknowledge', label: 'Acknowledge', primary: true });
    if (exception.balance && exception.balance.quantity > 0) available.push({ id: 'remove-stock', label: 'Remove goods' });
  }
  if (exception.type === 'UNIDENTIFIED_GOODS') available.push({ id: 'identify', label: 'Identify units', primary: true }, { id: 'remove-unidentified', label: 'Remove units' });

  return (
    <div className="max-w-xs space-y-2">
      <div className="flex flex-wrap gap-2">
        {available.map((item) => (
          <Button
            key={item.id}
            type="button"
            size="sm"
            variant={item.primary ? 'default' : 'danger'}
            disabled={command.locked}
            onClick={() => {
              clearSettled(command.dialog);
              setAction(item.id);
            }}
          >
            {item.label}…
          </Button>
        ))}
      </div>
      {exception.type === 'TASK_DISCREPANCY' ? <p className="text-xs text-muted-foreground">To stop the task instead, close it short from Tasks.</p> : null}
      {action === 'resume' || action === 'acknowledge' ? <ResolveDialog exception={exception} outcome={action === 'resume' ? 'RESUME' : 'ACKNOWLEDGED'} command={command.dialog} send={send} onClose={close} /> : null}
      {action === 'remove-stock' && exception.balance ? (
        <RemoveDialog title="Remove goods from custody" submitLabel="Remove from custody" max={exception.balance.quantity} schema={removeStockSchema} command={command.dialog} onSubmit={(body) => send(`/inbound/balances/${exception.balance!.id}/remove`, body, `Remove ${exception.balance!.skuCode}`)} onClose={close} />
      ) : null}
      {action === 'remove-unidentified' && exception.unidentified ? (
        <RemoveDialog title="Remove unidentified units" submitLabel="Remove unidentified units" max={exception.unidentified.remaining} schema={removeUnidentifiedSchema} command={command.dialog} onSubmit={(body) => send(`/exceptions/${exception.id}/remove-unidentified`, body, 'Remove unidentified units')} onClose={close} />
      ) : null}
      {action === 'identify' && exception.unidentified ? <IdentifyDialog warehouseId={warehouseId} exception={exception} command={command.dialog} send={send} onClose={close} /> : null}
    </div>
  );
}

type AnyCommand = Parameters<typeof clearSettled>[0];

function ResolveDialog({ exception, outcome, command, send, onClose }: { exception: WarehouseException; outcome: 'RESUME' | 'ACKNOWLEDGED'; command: AnyCommand; send: Send; onClose: () => void }) {
  const [reason, setReason] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const resume = outcome === 'RESUME';
  return (
    <CommandDialog
      title={resume ? 'Resume the paused task' : 'Acknowledge unexpected goods'}
      description={resume ? 'The same person continues with the remaining quantity.' : 'Marks the report as reviewed. Goods that were taken in stay restricted until they are removed.'}
      submitLabel={resume ? 'Resume task' : 'Acknowledge'}
      command={command}
      onClose={onClose}
      onSubmit={() => {
        const parsed = resolveExceptionSchema.safeParse({ outcome, reason });
        if (!parsed.success) return setErrors(fieldErrors(parsed.error.issues));
        setErrors({});
        send(`/exceptions/${exception.id}/resolve`, parsed.data, resume ? 'Resume the paused task' : 'Acknowledge unexpected goods');
      }}
    >
      <Field id="resolve-reason" label="Reason" error={errors.reason}>
        <Input id="resolve-reason" value={reason} onChange={(event) => setReason(event.target.value)} />
      </Field>
    </CommandDialog>
  );
}

/** Verified removal: the goods have already left the building. */
export function RemoveDialog({ title, formLabel, submitLabel, max, schema, command, onSubmit, onClose, reasonLabel = 'Reason (verified removal)', quantityLabel = `Quantity (max ${max})` }: { title: string; formLabel?: string; submitLabel: string; max: number; schema: typeof removeStockSchema; command: AnyCommand; onSubmit: (body: unknown) => void; onClose: () => void; reasonLabel?: string; quantityLabel?: string }) {
  const [quantity, setQuantity] = useState(String(max));
  const [reason, setReason] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  return (
    <CommandDialog
      danger
      title={title}
      formLabel={formLabel}
      description="Record only goods that have physically left custody (returned, destroyed). This cannot be undone."
      submitLabel={submitLabel}
      command={command}
      onClose={onClose}
      onSubmit={() => {
        const parsed = schema.safeParse({ quantity: wholeNumber(quantity) ?? Number.NaN, reason });
        if (!parsed.success) return setErrors(fieldErrors(parsed.error.issues));
        setErrors({});
        onSubmit(parsed.data);
      }}
    >
      <Field id="remove-quantity" label={quantityLabel} error={errors.quantity}>
        <Input id="remove-quantity" inputMode="numeric" value={quantity} onChange={(event) => setQuantity(event.target.value)} />
      </Field>
      <Field id="remove-reason" label={reasonLabel} error={errors.reason}>
        <Input id="remove-reason" value={reason} onChange={(event) => setReason(event.target.value)} />
      </Field>
    </CommandDialog>
  );
}

function IdentifyDialog({ warehouseId, exception, command, send, onClose }: { warehouseId: string; exception: WarehouseException; command: AnyCommand; send: Send; onClose: () => void }) {
  const skus = useSkus(warehouseId, { active: true, limit: 200, offset: 0 });
  const [skuId, setSkuId] = useState('');
  const [batch, setBatch] = useState('');
  const [expiry, setExpiry] = useState('');
  const [quantity, setQuantity] = useState(String(exception.unidentified?.remaining ?? ''));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const sku = skus.data?.items.find((item) => item.id === skuId);
  return (
    <CommandDialog
      title="Identify units"
      description="Records which SKU the units are. They stay restricted and cannot be reserved."
      submitLabel="Identify (stays restricted)"
      command={command}
      onClose={onClose}
      onSubmit={() => {
        const parsed = identifyGoodsSchema.safeParse({ skuId, batchCode: optionalText(batch)?.toUpperCase() ?? null, expiryDate: optionalText(expiry), quantity: wholeNumber(quantity) ?? Number.NaN });
        if (!parsed.success) return setErrors(fieldErrors(parsed.error.issues));
        setErrors({});
        send(`/exceptions/${exception.id}/identify`, parsed.data, `Identify ${parsed.data.quantity} units`);
      }}
    >
      <Field id="identify-sku" label="SKU" error={errors.skuId}>
        <Select id="identify-sku" value={skuId} onChange={(event) => setSkuId(event.target.value)}>
          <option value="">Choose…</option>
          {skus.data?.items.map((item) => (
            <option key={item.id} value={item.id}>
              {item.code} · {item.name}
            </option>
          ))}
        </Select>
      </Field>
      {sku?.batchTracked ? (
        <Field id="identify-batch" label="Batch" error={errors.batchCode}>
          <Input id="identify-batch" value={batch} onChange={(event) => setBatch(event.target.value)} />
        </Field>
      ) : null}
      {sku?.expiryTracked ? (
        <Field id="identify-expiry" label="Expiry date" error={errors.expiryDate}>
          <Input id="identify-expiry" type="date" value={expiry} onChange={(event) => setExpiry(event.target.value)} />
        </Field>
      ) : null}
      <Field id="identify-quantity" label="Quantity" error={errors.quantity}>
        <Input id="identify-quantity" inputMode="numeric" value={quantity} onChange={(event) => setQuantity(event.target.value)} />
      </Field>
    </CommandDialog>
  );
}
