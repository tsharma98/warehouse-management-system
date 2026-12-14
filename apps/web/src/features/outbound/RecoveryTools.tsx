import type { Location, Order, StockCondition } from '@wms/contracts';
import { useState, type FormEvent, type ReactNode } from 'react';
import { Checkbox, Field } from '@/components/field';
import { Disclosure, Panel } from '@/components/page';
import { advanceOnEnter, ScanField } from '@/components/scan-field';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { CONDITION_LABELS, humanize } from '@/lib/labels';
import type { OutboundDetail } from '../orders/data';
import { AssigneeSelect } from '../tasks/AssigneeSelect';
import { ContentsFields, contentsBody, type ContentScans } from './contents';
import { taskTypeLabel } from './FulfilmentPanel';
import type { OrderCommand } from './useOrderCommand';

/** Cancelling stops the order for good, so it stands apart and needs its own reason. */
export function CancelOrder({ order, command }: { order: Order; command: OrderCommand }) {
  const [reason, setReason] = useState('');
  return (
    <section aria-label="Cancel order" className="space-y-3 rounded-lg border border-red-200 bg-card p-4 shadow-xs">
      <div className="space-y-1">
        <h2 className="text-sm font-semibold">Cancel order</h2>
        <p className="text-[0.8125rem] leading-5 text-muted-foreground">
          {order.lifecycle === 'RELEASED' ? 'Cannot be undone. Work stops, and every picked unit must be returned by scan or recorded as lost before the order closes.' : 'Cannot be undone. Reserved stock becomes available again.'}
        </p>
      </div>
      <Field id="cancel-reason" label="Cancellation reason">
        <Input id="cancel-reason" value={reason} onChange={(event) => setReason(event.target.value)} />
      </Field>
      <Button variant="danger" disabled={command.locked || !reason.trim()} onClick={() => void command.send('/cancel', { expectedVersion: order.version, reason }, 'Request order cancellation')}>
        Request cancellation
      </Button>
    </section>
  );
}

/** Controlled ways out when physical work and records need to be brought back together. */
export function RecoveryTools({ warehouseId, order, outbound, locations, command }: { warehouseId: string; order: Order; outbound: OutboundDetail; locations: Location[]; command: OrderCommand }) {
  return (
    <Panel title="Recovery" description="Only for goods and work that were physically verified. Record a physical loss under Adjustments first.">
      <div className="space-y-3">
        <RecoveryTask warehouseId={warehouseId} outbound={outbound} locations={locations} command={command} />
        <ReconcileTask outbound={outbound} command={command} />
        {order.lifecycle === 'CANCELLING' ? <ActualDeparture outbound={outbound} command={command} /> : null}
      </div>
    </Panel>
  );
}

const PURPOSES = { CANCEL: 'Cancellation return', REPLACE: 'Recover before replacement', REPACK: 'Return custody to packing' } as const;
const DIRECTED_CONDITIONS: StockCondition[] = ['ACCEPTED', 'RESTRICTED', 'DAMAGED', 'REJECTED'];

function RecoveryTask({ warehouseId, outbound, locations, command }: { warehouseId: string; outbound: OutboundDetail; locations: Location[]; command: OrderCommand }) {
  const [balance, setBalance] = useState('');
  const [quantity, setQuantity] = useState('');
  const [destination, setDestination] = useState('');
  const [purpose, setPurpose] = useState('CANCEL');
  const [condition, setCondition] = useState('RESTRICTED');
  const [assignee, setAssignee] = useState('');
  const [reason, setReason] = useState('');
  const submit = (event: FormEvent) => {
    event.preventDefault();
    void command.send('/recovery-tasks', { balanceId: balance, quantity: Number(quantity), destinationLocationId: destination, condition, purpose, assigneeUserId: assignee || null, reason }, 'Create recovery task');
  };
  return (
    <Disclosure title="Direct verified physical recovery" description="Create a task that moves picked goods out of this order's custody.">
      <form aria-label="Create recovery task" className="space-y-4" onSubmit={submit}>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field id="recovery-custody" label="Custody to recover">
            <Select id="recovery-custody" value={balance} onChange={(event) => setBalance(event.target.value)} required>
              <option value="">Choose custody</option>
              {outbound.custody.map((row) => (
                <option key={row.balanceId} value={row.balanceId}>
                  {row.skuCode} {row.batchCode} · {row.quantity} at {row.locationCode}
                </option>
              ))}
            </Select>
          </Field>
          <Field id="recovery-quantity" label="Recovery quantity">
            <Input id="recovery-quantity" type="number" min="1" value={quantity} onChange={(event) => setQuantity(event.target.value)} required />
          </Field>
          <Field id="recovery-destination" label="Recovery destination">
            <Select id="recovery-destination" value={destination} onChange={(event) => setDestination(event.target.value)} required>
              <option value="">Choose destination</option>
              {locations.map((location) => (
                <option key={location.id} value={location.id}>
                  {location.code} · {humanize(location.type)}
                </option>
              ))}
            </Select>
          </Field>
          <Field id="recovery-purpose" label="Recovery purpose">
            <Select id="recovery-purpose" value={purpose} onChange={(event) => setPurpose(event.target.value)}>
              {Object.entries(PURPOSES).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </Select>
          </Field>
          <Field id="recovery-condition" label="Directed condition" hint="The condition the goods are recorded in on arrival.">
            <Select id="recovery-condition" value={condition} onChange={(event) => setCondition(event.target.value)}>
              {DIRECTED_CONDITIONS.map((value) => (
                <option key={value} value={value}>
                  {CONDITION_LABELS[value]}
                </option>
              ))}
            </Select>
          </Field>
          <Field id="recovery-assignee" label="Recovery assignee">
            <AssigneeSelect id="recovery-assignee" warehouseId={warehouseId} value={assignee} onValueChange={setAssignee} />
          </Field>
        </div>
        <Field id="recovery-reason" label="Recovery reason">
          <Input id="recovery-reason" value={reason} onChange={(event) => setReason(event.target.value)} />
        </Field>
        <Button type="submit" disabled={command.locked || !reason.trim()}>
          Create recovery task
        </Button>
      </form>
    </Disclosure>
  );
}

function ReconcileTask({ outbound, command }: { outbound: OutboundDetail; command: OrderCommand }) {
  const [taskId, setTask] = useState('');
  const [source, setSource] = useState('');
  const [sku, setSku] = useState('');
  const [batch, setBatch] = useState('');
  const [observed, setObserved] = useState('');
  const [packageScan, setPackage] = useState('');
  const [scans, setScans] = useState<ContentScans>({});
  const [noMovement, setNoMovement] = useState(false);
  const [reason, setReason] = useState('');
  const waiting = outbound.tasks.filter((task) => task.status === 'EXCEPTION');
  const task = waiting.find((item) => item.id === taskId);
  const wholePackage = task?.type === 'PACK' || task?.type === 'DISPATCH';
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (command.locked || !task || !noMovement || !reason.trim()) return;
    void command.send(
      '/reconcile-task',
      {
        taskId: task.id,
        noMovement: true,
        sourceLocationScan: source || null,
        // Package work is verified by its complete contents, item work by its one source.
        skuScan: wholePackage ? null : sku || null,
        batchScan: wholePackage ? null : batch || null,
        observedQuantity: wholePackage || observed === '' ? null : Number(observed),
        packageScan: wholePackage ? packageScan || null : null,
        ...(wholePackage ? { contents: contentsBody(outbound.custody, scans) } : {}),
        reason,
      },
      'Reconcile verified task remainder',
    );
  };
  return (
    <Disclosure
      title="Verify stopped work or a found short-pick remainder"
      description={waiting.length === 0 ? 'No task of this order is waiting for a manager.' : `${waiting.length} ${waiting.length === 1 ? 'task is' : 'tasks are'} waiting for a manager.`}
    >
      <form aria-label="Reconcile task remainder" className="space-y-4" onSubmit={submit} onKeyDown={advanceOnEnter}>
        <Field id="reconcile-task" label="Exception task">
          <Select id="reconcile-task" value={taskId} onChange={(event) => setTask(event.target.value)}>
            <option value="">Choose exception task</option>
            {waiting.map((item) => (
              <option key={item.id} value={item.id}>
                {taskTypeLabel(item.type)} · {item.remaining} remaining · {item.id.slice(0, 8)}
              </option>
            ))}
          </Select>
        </Field>
        <ScanField id="reconcile-source" label="Scan verified source or package location" value={source} onChange={setSource} />
        {wholePackage ? (
          <>
            <ScanField id="reconcile-package" label="Scan verified package" value={packageScan} onChange={setPackage} />
            <ContentsFields custody={outbound.custody} scans={scans} onChange={setScans} idPrefix="reconcile" labels={VERIFIED_CONTENTS} />
          </>
        ) : (
          <TwoColumns>
            <ScanField id="reconcile-item" label="Scan verified item" value={sku} onChange={setSku} />
            <ScanField id="reconcile-batch" label="Scan verified batch" value={batch} onChange={setBatch} />
            <Field id="reconcile-count" label="Verified source count" hint="Every unit counted at the source, not only this task's.">
              <Input id="reconcile-count" type="number" min="0" value={observed} onChange={(event) => setObserved(event.target.value)} />
            </Field>
          </TwoColumns>
        )}
        <Field id="reconcile-reason" label="Reconciliation reason">
          <Input id="reconcile-reason" value={reason} onChange={(event) => setReason(event.target.value)} />
        </Field>
        <Checkbox id="reconcile-no-movement" label="I verified that no unrecorded movement occurred" checked={noMovement} onChange={setNoMovement} />
        <Button type="submit" disabled={command.locked || !task || !noMovement || !reason.trim()}>
          Reconcile task remainder
        </Button>
      </form>
    </Disclosure>
  );
}

const VERIFIED_CONTENTS = { item: 'Verified package item', batch: 'Verified package batch', count: 'Verified package count' };

/** The package left although the order was being cancelled. Recorded as it happened, or held open. */
function ActualDeparture({ outbound, command }: { outbound: OutboundDetail; command: OrderCommand }) {
  const [packageScan, setPackage] = useState('');
  const [location, setLocation] = useState('');
  const [scans, setScans] = useState<ContentScans>({});
  const [complete, setComplete] = useState(false);
  const [reason, setReason] = useState('');
  const blocked = command.locked || !packageScan || !location || !reason.trim();
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (blocked) return;
    void command.send('/actual-departure', { complete, packageScan, locationScan: location, contents: contentsBody(outbound.custody, scans), reason }, complete ? 'Record verified actual departure' : 'Record unresolved physical departure');
  };
  return (
    <Disclosure title="Record an actual departure" description="For a package that physically left while the order was being cancelled.">
      <form aria-label="Record actual departure" className="space-y-4" onSubmit={submit} onKeyDown={advanceOnEnter}>
        <ScanField id="departure-package" label="Scan departed package" value={packageScan} onChange={setPackage} />
        <ScanField id="departure-location" label="Scan departure location" value={location} onChange={setLocation} />
        <ContentsFields custody={outbound.custody} scans={scans} onChange={setScans} idPrefix="departure" labels={{ item: 'Departed item', batch: 'Departed batch', count: 'Departed count' }} />
        <Field id="departure-reason" label="Departure reason">
          <Input id="departure-reason" value={reason} onChange={(event) => setReason(event.target.value)} />
        </Field>
        <Checkbox id="departure-complete" label="Complete actual departure and identity were verified" hint="Leave this off if anything is uncertain: the order then stays blocked with an open exception." checked={complete} onChange={setComplete} />
        <Button type="submit" variant="danger" disabled={blocked}>
          Record actual departure observation
        </Button>
      </form>
    </Disclosure>
  );
}

const TwoColumns = ({ children }: { children: ReactNode }) => <div className="grid gap-4 sm:grid-cols-2">{children}</div>;
