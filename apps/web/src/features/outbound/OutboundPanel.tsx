import { outboundDetailSchema, type OperationOutcome, type Order } from '@wms/contracts';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { ErrorMessage } from '@/components/page';
import { apiRequest } from '@/lib/api';
import { usePendingCommand } from '@/lib/pending-command';
import { useLocations, warehouseKey, warehousePath } from '../setup/data';
import { TASK_STATUS_LABELS, TASK_TYPE_LABELS, useAssignees } from '../tasks/data';
const taskType = (type: string) => (TASK_TYPE_LABELS as Record<string, string>)[type] ?? type;
const taskStatus = (status: string) => (TASK_STATUS_LABELS as Record<string, string>)[status] ?? status;
export function OutboundPanel({ warehouseId, userId, order }: {
    warehouseId: string;
    userId: string;
    order: Order;
}) {
    const queryClient = useQueryClient();
    const root = warehousePath(warehouseId), base = `${root}/orders/${order.id}`;
    const data = useQuery({ queryKey: [...warehouseKey(warehouseId), 'outbound', order.id], queryFn: () => apiRequest(`${base}/outbound`, { schema: outboundDetailSchema }) });
    const locations = useLocations(warehouseId, { active: true, limit: 200, offset: 0 }), assignees = useAssignees(warehouseId);
    const command = usePendingCommand({ userId, scope: `outbound:${warehouseId}:${order.id}`, operationsPath: `${root}/operations`, schema: { parse: (v: unknown) => v }, invalidate: warehouseKey(warehouseId) });
    const [packing, setPacking] = useState(''), [staging, setStaging] = useState(''), [assignee, setAssignee] = useState(''), [reason, setReason] = useState('');
    const [balance, setBalance] = useState(''), [quantity, setQuantity] = useState(''), [destination, setDestination] = useState(''), [purpose, setPurpose] = useState('CANCEL'), [condition, setCondition] = useState('RESTRICTED');
    const [taskId, setTask] = useState(''), [sourceScan, setSource] = useState(''), [skuScan, setSku] = useState(''), [batchScan, setBatch] = useState(''), [observed, setObserved] = useState(''), [noMovement, setNoMovement] = useState(false);
    const [packageScan, setPackage] = useState(''), [complete, setComplete] = useState(false), [scans, setScans] = useState<Record<string, {
        sku: string;
        batch: string;
        quantity: string;
    }>>({});
    const locked = command.pending !== null || command.busy;
    const send = (path: string, body: unknown, label: string) => command.run({ method: 'POST', path: base + path, body }, label);
    const contents = () => data.data?.custody.map(b => ({ balanceId: b.balanceId, skuScan: scans[b.balanceId]?.sku ?? '', batchScan: b.batchCode ? scans[b.balanceId]?.batch ?? '' : null, quantity: Number(scans[b.balanceId]?.quantity) })) ?? [];
    const locationOptions = (type?: string) => locations.data?.items.filter(l => !type || l.type === type).map(l => <option key={l.id} value={l.id}>{l.code} · {l.type}</option>);
    return <section aria-label="Outbound operations" className="space-y-4 rounded border p-4">
  <Button variant="outline" onClick={() => void queryClient.invalidateQueries({ queryKey: warehouseKey(warehouseId) })}>Refresh order</Button>
  <h2 className="text-lg font-semibold">{order.code} fulfilment and recovery</h2>
  <p>{order.lifecycle} · {order.holdReason ?? 'No recorded hold'} · Package {data.data?.package?.code ?? 'created on release'} · {data.data?.package?.status} · sequence {data.data?.package?.packSeq ?? 0}</p>
  {data.data?.package?.shipmentRef && <p>Shipment: {data.data.package.shipmentRef}</p>}
  {data.error && <ErrorMessage error={data.error}/>} {command.error != null && <ErrorMessage error={command.error}/>}
  {command.pending && <div role="alert" className="space-x-2 rounded border border-amber-500 p-3"><p>{command.pending.label}: outcome not confirmed. Retry sends the saved request. Do not repeat physical work.</p><Button disabled={command.busy} onClick={() => void command.retry()}>Retry same request</Button><Button variant="outline" disabled={command.busy} onClick={() => void command.check()}>Check status</Button>{command.state === 'not-found' && <Button variant="ghost" onClick={command.discard}>Discard if no work occurred</Button>}</div>}
  {command.settled && <Settled settled={command.settled} holdReason={order.holdReason}/>}
  <label className="block">Execution assignee<Select aria-label="Execution assignee" value={assignee} onChange={e => setAssignee(e.target.value)}><option value="">Unassigned</option>{assignees.data?.items.map(a => <option key={a.userId} value={a.userId}>{a.displayName}</option>)}</Select></label>
  {order.lifecycle === 'RESERVED' && <div className="flex gap-2"><label>Packing location<Select aria-label="Packing location" value={packing} onChange={e => setPacking(e.target.value)}><option value="">Choose packing</option>{locationOptions('PACKING')}</Select></label><Button disabled={locked || !packing} onClick={() => void send('/release', { expectedVersion: order.version, packingLocationId: packing, assigneeUserId: assignee || null }, 'Release order')}>Release order</Button></div>}
  {order.lifecycle === 'RELEASED' && <div className="space-y-2"><Button disabled={locked} onClick={() => void send('/outbound-tasks', { type: 'PACK', destinationLocationId: null, assigneeUserId: assignee || null }, 'Create packing task')}>Create packing task</Button><label className="block">Staging location<Select aria-label="Staging location" value={staging} onChange={e => setStaging(e.target.value)}><option value="">Choose staging</option>{locationOptions('STAGING')}</Select></label><div className="flex flex-wrap gap-2"><Button disabled={locked || !staging} onClick={() => void send('/outbound-tasks', { type: 'STAGE', destinationLocationId: staging, assigneeUserId: assignee || null }, 'Create staging tasks')}>Create staging tasks</Button><Button disabled={locked} onClick={() => void send('/outbound-tasks', { type: 'DISPATCH', destinationLocationId: null, assigneeUserId: assignee || null }, 'Create dispatch task')}>Create dispatch task</Button><Button variant="outline" disabled={locked} onClick={() => void send('/reallocate', { expectedVersion: order.version }, 'Replace backing')}>Replace backing and regenerate picks</Button></div></div>}
  <label className="block">Operational reason<Input aria-label="Operational reason" value={reason} onChange={e => setReason(e.target.value)}/></label>
  {!['CANCELLED', 'CANCELLING', 'DISPATCHED'].includes(order.lifecycle) && <Button variant="outline" disabled={locked || !reason.trim()} onClick={() => void send('/cancel', { expectedVersion: order.version, reason }, 'Request order cancellation')}>Request cancellation</Button>}
  <div><h3 className="font-semibold">Task progress and assignments</h3>{data.data?.tasks.map(t => <p key={t.id}><Link className="underline" to="/manager/tasks">{taskType(t.type)} · {taskStatus(t.status)} · {t.remaining} remaining</Link>{' · '}<Link className="underline" to={`/manager/my-tasks/tasks/${t.id}`}>Execute if assigned to me</Link></p>)}</div>
  {data.data?.exceptions.map(e => <p key={e.id} role="status">{e.type.replaceAll('_', ' ')}: {typeof e.observed?.note === 'string' ? e.observed.note : typeof e.observed?.reason === 'string' ? e.observed.reason : 'Awaiting verified resolution.'}</p>)}
  {['CANCELLING', 'RELEASED'].includes(order.lifecycle) && <>
   <details className="rounded border p-3"><summary>Direct verified physical recovery</summary><form className="space-y-3 pt-3" onSubmit={e => { e.preventDefault(); void send('/recovery-tasks', { balanceId: balance, quantity: Number(quantity), destinationLocationId: destination, condition, purpose, assigneeUserId: assignee || null, reason }, 'Create recovery task'); }}>
    <label className="block">Custody to recover<Select aria-label="Custody to recover" value={balance} onChange={e => setBalance(e.target.value)} required><option value="">Choose custody</option>{data.data?.custody.map(b => <option key={b.balanceId} value={b.balanceId}>{b.skuCode} {b.batchCode} · {b.quantity} at {b.locationCode}</option>)}</Select></label>
    <label className="block">Recovery quantity<Input aria-label="Recovery quantity" type="number" min="1" value={quantity} onChange={e => setQuantity(e.target.value)} required/></label>
    <label className="block">Recovery destination<Select aria-label="Recovery destination" value={destination} onChange={e => setDestination(e.target.value)} required><option value="">Choose destination</option>{locationOptions()}</Select></label>
    <label className="block">Recovery purpose<Select aria-label="Recovery purpose" value={purpose} onChange={e => setPurpose(e.target.value)}><option value="CANCEL">Cancellation return</option><option value="REPLACE">Recover before replacement</option><option value="REPACK">Return custody to packing</option></Select></label>
    <label className="block">Directed condition<Select aria-label="Directed condition" value={condition} onChange={e => setCondition(e.target.value)}>{['ACCEPTED', 'RESTRICTED', 'DAMAGED', 'REJECTED'].map(c => <option key={c}>{c}</option>)}</Select></label>
    <Button disabled={locked || !reason.trim()}>Create recovery task</Button>
   </form></details>
   <details className="rounded border p-3"><summary>Verify stopped work or a found short-pick remainder</summary><div className="space-y-3 pt-3">
    <label className="block">Exception task<Select aria-label="Exception task" value={taskId} onChange={e => setTask(e.target.value)}><option value="">Choose exception task</option>{data.data?.tasks.filter(t => t.status === 'EXCEPTION').map(t => <option value={t.id} key={t.id}>{taskType(t.type)} · {t.remaining} remaining · {t.id.slice(0, 8)}</option>)}</Select></label>
    <label className="block">Scan verified source or package location<Input aria-label="Scan verified source or package location" value={sourceScan} onChange={e => setSource(e.target.value)}/></label>
    <label className="block">Scan verified item<Input aria-label="Scan verified item" value={skuScan} onChange={e => setSku(e.target.value)}/></label>
    <label className="block">Scan verified batch<Input aria-label="Scan verified batch" value={batchScan} onChange={e => setBatch(e.target.value)}/></label>
    <label className="block">Verified source count<Input aria-label="Verified source count" type="number" min="0" value={observed} onChange={e => setObserved(e.target.value)}/></label>
    <label className="flex gap-2"><input type="checkbox" checked={noMovement} onChange={e => setNoMovement(e.target.checked)}/>I verified that no unrecorded movement occurred</label>
    <p>For package work, also enter the package and complete content scans below. Record any physical loss through Adjustments first.</p>
    <Button disabled={locked || !taskId || !noMovement || !reason.trim()} onClick={() => void send('/reconcile-task', { taskId, noMovement: true, sourceLocationScan: sourceScan || null, skuScan: skuScan || null, batchScan: batchScan || null, observedQuantity: observed === '' ? null : Number(observed), packageScan: packageScan || null, ...(['PACK', 'DISPATCH'].includes(data.data?.tasks.find(t => t.id === taskId)?.type ?? '') ? { contents: contents() } : {}), reason }, 'Reconcile verified task remainder')}>Reconcile task remainder</Button>
   </div></details>
   <details className="rounded border p-3"><summary>Package verification and actual departure reconciliation</summary><div className="space-y-3 pt-3">
    <label className="block">Scan verified package<Input aria-label="Scan verified package" value={packageScan} onChange={e => setPackage(e.target.value)}/></label>
    <p>Use the verified location above. Enter observed item, batch and count for every custody row.</p>
    {data.data?.custody.map((b, i) => { const v = scans[b.balanceId] ?? { sku: '', batch: '', quantity: '' }; const set = (k: keyof typeof v, value: string) => setScans(s => ({ ...s, [b.balanceId]: { ...v, [k]: value } })); return <fieldset key={b.balanceId} className="space-y-2 border p-2"><legend>{b.skuCode} {b.batchCode} · {b.quantity} at {b.locationCode}</legend><Input aria-label={`Verified package item ${i + 1}`} placeholder="Scan item" value={v.sku} onChange={e => set('sku', e.target.value)}/>{b.batchCode && <Input aria-label={`Verified package batch ${i + 1}`} placeholder="Scan batch" value={v.batch} onChange={e => set('batch', e.target.value)}/>}<Input aria-label={`Verified package count ${i + 1}`} type="number" min="1" value={v.quantity} onChange={e => set('quantity', e.target.value)}/></fieldset>; })}
    {order.lifecycle === 'CANCELLING' && <><label className="flex gap-2"><input type="checkbox" checked={complete} onChange={e => setComplete(e.target.checked)}/>Complete actual departure and identity were verified</label><Button variant="outline" disabled={locked || !packageScan || !sourceScan || !reason.trim()} onClick={() => void send('/actual-departure', { complete, packageScan, locationScan: sourceScan, contents: contents(), reason }, complete ? 'Record verified actual departure' : 'Record unresolved physical departure')}>Record actual departure observation</Button></>}
   </div></details>
  </>}
 </section>;
}
/** A committed hold is not success: the requested tasks or release were not created. */
function Settled({ settled, holdReason }: { settled: { label: string; outcome: OperationOutcome; result: unknown }; holdReason: string | null }) {
    if (settled.outcome === 'APPLIED') return <p role="status" className="rounded-md bg-emerald-50 px-3 py-2 text-sm text-emerald-900">{settled.label}: recorded.</p>;
    const exception = typeof settled.result === 'object' && settled.result !== null && 'exceptionId' in settled.result;
    return <p role="alert" className="rounded-md border border-amber-400 bg-amber-50 px-3 py-2 text-sm text-amber-950">{exception ? `${settled.label}: recorded as an open exception. The order stays blocked.` : `${settled.label}: not done. The order is on hold${holdReason ? `: ${holdReason}` : '.'}`}</p>;
}
