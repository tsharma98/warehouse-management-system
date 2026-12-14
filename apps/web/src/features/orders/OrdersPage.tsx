import { OutboundPanel } from '../outbound/OutboundPanel';
import { useSearchParams } from 'react-router';
import { orderListSchema, orderSchema, type Order } from '@wms/contracts';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { Table, TBody, TD, TH, THead, TR } from '@/components/ui/table';
import { ErrorMessage, PageHeader } from '@/components/page';
import { apiRequest } from '@/lib/api';
import { useCommand } from '@/lib/command';
import { useSkus, warehouseKey, warehousePath } from '@/features/setup/data';
type Line = {
    skuId: string;
    quantity: number;
};
export function OrdersPage({ warehouseId, userId }: {
    warehouseId: string; userId: string;
}) {
    const base = warehousePath(warehouseId);
    const key = warehouseKey(warehouseId);
    const query = useQuery({ queryKey: [...key, 'orders'], queryFn: () => apiRequest(base + '/orders', { schema: orderListSchema }) });
    const skus = useSkus(warehouseId, { active: true, limit: 200, offset: 0 });
    const mutation = useCommand(orderSchema, key);
    const [code, setCode] = useState('');
    const [lines, setLines] = useState<Line[]>([{ skuId: '', quantity: 1 }]);
    const [editing, setEditing] = useState<Order | null>(null);
    const [params] = useSearchParams();
    const [selected, setSelected] = useState<string | null>(params.get('order'));
    const [notice, setNotice] = useState('');
    const selectedOrder = useQuery({ queryKey: [...key, 'order', selected], queryFn: () => apiRequest(`${base}/orders/${selected!}`, { schema: orderSchema }), enabled: selected !== null });
    const current = selectedOrder.data ?? query.data?.items.find(o => o.id === selected);
    const send = async (method: 'POST' | 'PUT', path: string, body: unknown) => { const result = await mutation.mutateAsync({ method, path: base + path, body }); setSelected(result.id); setNotice(result.holdReason ?? 'Saved.'); return result; };
    return <div className="space-y-6"><PageHeader title="Orders" description="Reserve the complete order from eligible stock. Incomplete allocations are held without new partial reservations."/>
    <form className="space-y-3 rounded border p-4" onSubmit={e => { e.preventDefault(); void send(editing ? 'PUT' : 'POST', editing ? `/orders/${editing.id}/lines` : '/orders', editing ? { expectedVersion: editing.version, lines } : { code, lines }).then(() => { setEditing(null); setCode(''); setLines([{ skuId: '', quantity: 1 }]); }).catch(() => undefined); }}>
      <h2 className="font-semibold">{editing ? `Edit ${editing.code}` : 'Create order'}</h2>
      {!editing && <label className="block">Order code<Input aria-label="Order code" value={code} onChange={e => setCode(e.target.value)} required/></label>}
      {lines.map((line, i) => <div key={i} className="flex gap-3 items-end"><label className="grow">SKU {i + 1}<Select aria-label={`SKU ${i + 1}`} value={line.skuId} required onChange={e => setLines(ls => ls.map((l, j) => j === i ? { ...l, skuId: e.target.value } : l))}><option value="">Choose SKU</option>{skus.data?.items.map(s => <option key={s.id} value={s.id}>{s.code} — {s.name}</option>)}</Select></label><label>Quantity {i + 1}<Input aria-label={`Quantity ${i + 1}`} type="number" min="1" step="1" value={line.quantity} onChange={e => setLines(ls => ls.map((l, j) => j === i ? { ...l, quantity: Number(e.target.value) } : l))}/></label><Button type="button" variant="outline" disabled={lines.length === 1} onClick={() => setLines(ls => ls.filter((_, j) => j !== i))}>Remove</Button></div>)}
      <div className="flex gap-3"><Button type="button" variant="outline" onClick={() => setLines(ls => [...ls, { skuId: '', quantity: 1 }])}>Add line</Button><Button disabled={mutation.isPending}>Save order</Button>{editing && <Button type="button" variant="outline" onClick={() => { setEditing(null); setLines([{ skuId: '', quantity: 1 }]); }}>Cancel edit</Button>}</div>
      {editing && <p className="text-sm">Editing version {editing.version}. A stale save is refused; select Edit again to reload.</p>}
    </form>
    {mutation.error && <ErrorMessage error={mutation.error}/>} {query.error && <ErrorMessage error={query.error}/>}{notice && <p role="status">{notice}</p>}
    <Table aria-label="Orders"><THead><TR><TH>Order</TH><TH>State</TH><TH>Hold</TH><TH>Actions</TH></TR></THead><TBody>{query.data?.items.map(o => <TR key={o.id}><TD><button className="whitespace-nowrap underline" onClick={() => setSelected(o.id)}>{o.code}</button></TD><TD>{o.lifecycle}</TD><TD>{o.holdReason ?? '—'}</TD><TD><div className="flex gap-2">{o.lifecycle === 'OPEN' && <><Button size="sm" variant="outline" onClick={() => void apiRequest(`${base}/orders/${o.id}`, { schema: orderSchema }).then(fresh => { setEditing(fresh); setLines(fresh.lines.map(l => ({ skuId: l.skuId, quantity: l.quantity }))); }).catch(e => setNotice(e instanceof Error ? e.message : 'Unable to reload order.'))}>Edit</Button><Button size="sm" disabled={mutation.isPending} onClick={() => void send('POST', `/orders/${o.id}/reserve`, { expectedVersion: o.version }).catch(() => undefined)}>Allocate</Button></>}{o.lifecycle === 'RESERVED' && <Button size="sm" disabled={mutation.isPending} onClick={() => void send('POST', `/orders/${o.id}/reallocate`, { expectedVersion: o.version }).catch(() => undefined)}>Reallocate</Button>}{['OPEN', 'RESERVED', 'RELEASED'].includes(o.lifecycle) && <Button size="sm" variant="outline" disabled={mutation.isPending} onClick={() => void send('POST', `/orders/${o.id}/revalidate`, { expectedVersion: o.version }).catch(() => undefined)}>Revalidate</Button>}</div></TD></TR>)}</TBody></Table>
    {current && <OutboundPanel key={current.id} warehouseId={warehouseId} userId={userId} order={current}/>}
    {current && <section className="space-y-3 rounded border p-4"><h2 className="font-semibold">{current.code} allocation and reconciliation</h2>{current.lines.map(l => <p key={l.id}>{l.skuCode}: requested {l.quantity}, storage {l.storage}, fulfilment {l.custody}, deficit {l.deficit}, invalid backing {l.invalidBacking}</p>)}<h3 className="font-semibold">Commitment lineage</h3>{current.commitments.map(c => <p key={c.id} className="break-all text-xs">{c.id} — S {c.s}, F {c.f}, D {c.d}, H {c.h}, R {c.r}; source {c.sourceBalanceId}; replaces {c.replacesCommitmentId ?? 'none'}</p>)}</section>}
  </div>;
}
