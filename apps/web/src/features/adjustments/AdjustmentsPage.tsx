import { adjustmentHistorySchema, adjustmentResolvedSchema, balanceListSchema, locationListSchema, type Balance } from '@wms/contracts';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { PageHeader, ErrorMessage } from '@/components/page';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { Button } from '@/components/ui/button';
import { apiRequest } from '@/lib/api';
import { useCommand } from '@/lib/command';
import { useAdjustmentCommand } from './useAdjustmentCommand';
import { warehousePath, warehouseKey, useSkus } from '@/features/setup/data';
export function AdjustmentsPage({ warehouseId }: {
    warehouseId: string;
}) {
    const base = warehousePath(warehouseId), key = warehouseKey(warehouseId);
    const [direction, setDirection] = useState('LOSS');
    const [balanceId, setBalanceId] = useState('');
    const [quantity, setQuantity] = useState(1);
    const [reason, setReason] = useState('');
    const [skuId, setSkuId] = useState('');
    const [locationId, setLocationId] = useState('');
    const [batch, setBatch] = useState('');
    const [expiry, setExpiry] = useState('');
    const [received, setReceived] = useState('');
    const [discovered, setDiscovered] = useState('');
    const [baseline, setBaseline] = useState<{
        id: string;
        version: number;
    } | null>(null);
    const balances = useQuery({ queryKey: [...key, 'adjustment-balances'], queryFn: () => apiRequest(base + '/inventory/balances?limit=200', { schema: balanceListSchema }) });
    const locations = useQuery({ queryKey: [...key, 'adjustment-locations'], queryFn: () => apiRequest(base + '/locations?limit=200', { schema: locationListSchema }) });
    const skus = useSkus(warehouseId, { active: true, limit: 200, offset: 0 });
    const history = useQuery({ queryKey: [...key, 'adjustments'], queryFn: () => apiRequest(base + '/inventory/adjustments', { schema: adjustmentHistorySchema }) });
    const change = useAdjustmentCommand(warehouseId);
    const [notice, setNotice] = useState('');
    return <div className="space-y-6"><PageHeader title="Adjustments" description="Record verified physical gains and losses with a reason. Losses preserve custody and expose commitment deficits."/>
    {change.pending && <div className="rounded border p-3 space-y-2"><p role="status">A physical confirmation is pending. Retry its recorded submission; do not repeat the physical action.</p><Button type="button" disabled={change.isPending} onClick={() => void change.retry().then(() => setNotice('Pending confirmation resolved.')).catch(() => undefined)}>Retry pending confirmation</Button></div>}
    <form className="rounded border p-4 space-y-3" onSubmit={e => { e.preventDefault(); setNotice(''); let body: unknown; if (direction === 'LOSS') {
        if (!baseline)
            return;
        body = { balanceId: baseline.id, expectedVersion: baseline.version, quantity, reason };
    }
    else {
        body = { skuId, locationId, quantity, reason, batchCode: batch || null, expiryDate: expiry || null, receivedAt: received ? new Date(received).toISOString() : null, discoveredAt: new Date(discovered).toISOString() };
    } void change.mutateAsync({ method: 'POST', path: base + '/inventory/adjustments/' + direction.toLowerCase(), body }).then(r => { setNotice(r.frozen ? 'Recorded; physical reconciliation is required.' : 'Adjustment recorded.'); setBaseline(null); setBalanceId(''); }).catch(() => undefined); }}>
      <label className="block">Adjustment type<Select aria-label="Adjustment type" value={direction} onChange={e => setDirection(e.target.value)}><option value="LOSS">Physical loss</option><option value="GAIN">Physical gain</option></Select></label>
      {direction === 'LOSS' ? <><label className="block">Verified balance<Select aria-label="Verified balance" value={balanceId} required onChange={e => { setBalanceId(e.target.value); const b = balances.data?.items.find(b => b.id === e.target.value); setBaseline(b ? { id: b.id, version: b.version } : null); }}><option value="">Choose verified balance</option>{balances.data?.items.map(b => <option key={b.id} value={b.id}>{b.skuCode} / {b.locationCode} / {b.batchCode ?? 'no batch'} / {b.condition}: {b.quantity} units (v{b.version})</option>)}</Select></label><p className="text-sm">The selected version is retained until submission. After a stale rejection, reload balances, verify stock and select the balance again.</p><Button type="button" variant="outline" onClick={() => {setBalanceId('');setBaseline(null);void balances.refetch();}}>Reload balances</Button></> : <>
        <label className="block">SKU<Select aria-label="Adjustment SKU" required value={skuId} onChange={e => setSkuId(e.target.value)}><option value="">Choose SKU</option>{skus.data?.items.map(s => <option key={s.id} value={s.id}>{s.code}</option>)}</Select></label>
        <label className="block">Actual location<Select aria-label="Actual location" required value={locationId} onChange={e => setLocationId(e.target.value)}><option value="">Choose location</option>{locations.data?.items.map(l => <option key={l.id} value={l.id}>{l.code}</option>)}</Select></label>
        <label className="block">Batch<Input aria-label="Adjustment batch" value={batch} onChange={e => setBatch(e.target.value)}/></label><label className="block">Verified expiry<Input aria-label="Verified expiry" type="date" value={expiry} onChange={e => setExpiry(e.target.value)}/></label>
        <label className="block">Verified receipt time (leave blank when unknown)<Input aria-label="Verified receipt time" type="datetime-local" value={received} onChange={e => setReceived(e.target.value)}/></label><label className="block">Actual discovery time<Input aria-label="Actual discovery time" required type="datetime-local" value={discovered} onChange={e => setDiscovered(e.target.value)}/></label>
      </>}
      <label className="block">Quantity<Input aria-label="Adjustment quantity" type="number" min="1" step="1" required value={quantity} onChange={e => setQuantity(Number(e.target.value))}/></label><label className="block">Reason<Input aria-label="Adjustment reason" value={reason} required onChange={e => setReason(e.target.value)}/></label><Button disabled={change.isPending}>Record adjustment</Button>
    </form>
    {change.error && <ErrorMessage error={change.error}/>} {balances.error && <ErrorMessage error={balances.error}/>} {locations.error && <ErrorMessage error={locations.error}/>} {skus.error && <ErrorMessage error={skus.error}/>} {history.error && <ErrorMessage error={history.error}/>} {notice && <p role="status">{notice}</p>}
    <section className="space-y-2"><h2 className="font-semibold">Physical reconciliation</h2><p>Verify source stock and resolve unsupported started work in the task workflow before unfreezing. This action never reverses physical movement.</p>{history.data?.exceptions.map(ex => {return <ReconciliationForm key={ex.id} warehouseId={warehouseId} exceptionId={ex.id} balance={ex.balance}/>;})}</section>
    <section><h2 className="font-semibold">Adjustment history</h2>{history.data?.items.map(a => <p key={a.id}>{a.type} {a.quantity}: {a.reason} {a.unit_cost_snapshot !== null ? `(unit cost snapshot ${a.unit_cost_snapshot})` : '(cost unknown)'}</p>)}</section>
  </div>;
}

function ReconciliationForm({warehouseId,exceptionId,balance}:{warehouseId:string;exceptionId:string;balance:Pick<Balance,'id'|'version'|'quantity'|'skuCode'|'locationCode'|'condition'>}){
  const command=useCommand(adjustmentResolvedSchema,warehouseKey(warehouseId));
  const [observation,setObservation]=useState({version:balance.version,quantity:balance.quantity});
  const [reason,setReason]=useState('');
  return <form className="rounded border p-3 space-y-2" onSubmit={event=>{event.preventDefault();void command.mutateAsync({method:'POST',path:warehousePath(warehouseId)+'/inventory/adjustments/reconcile',body:{exceptionId,balanceId:balance.id,expectedVersion:observation.version,observedQuantity:observation.quantity,reason}}).catch(()=>undefined);}}>
    <p>{balance.skuCode} / {balance.locationCode} / {balance.condition}: recorded {balance.quantity} units</p>
    <label className="block">Verified source count<Input aria-label="Verified source count" type="number" min="0" step="1" required value={observation.quantity} onChange={event=>setObservation({...observation,quantity:Number(event.target.value)})}/></label>
    <label className="block">Reconciliation reason<Input aria-label="Reconciliation reason" required value={reason} onChange={event=>setReason(event.target.value)}/></label>
    <p className="text-sm">Verifying version {observation.version}. Record count differences as physical adjustments before closing.</p>
    <Button type="button" variant="outline" onClick={()=>setObservation({version:balance.version,quantity:balance.quantity})}>Use latest recorded balance</Button>
    <Button disabled={command.isPending}>Confirm verified source quantity</Button>
    {command.error&&<ErrorMessage error={command.error}/>}
  </form>;
}
