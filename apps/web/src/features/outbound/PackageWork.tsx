import { taskPackageSchema, confirmTaskSchema, type Task } from '@wms/contracts';
import { useQuery } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { ErrorMessage } from '@/components/page';
import { apiRequest } from '@/lib/api';
import type { usePendingCommand } from '@/lib/pending-command';
export function PackageWork({ task, base, command, locked }: {
    task: Task;
    base: string;
    command: ReturnType<typeof usePendingCommand<unknown>>;
    locked: boolean;
}) {
    const data = useQuery({ queryKey: ['task-package', task.id, task.version], queryFn: () => apiRequest(`${base}/package`, { schema: taskPackageSchema }) });
    const [packageScan, setPackage] = useState(''), [location, setLocation] = useState('');
    const [scans, setScans] = useState<Record<string, {
        sku: string;
        batch: string;
        quantity: string;
    }>>({});
    const [error, setError] = useState('');
    const submit = async (e: FormEvent) => {
        e.preventDefault();
        if (!data.data)
            return;
        const body = { type: task.type, packageScan, locationScan: location, destinationLocationScan: null, contents: data.data.custody.map(b => ({ balanceId: b.balanceId, skuScan: scans[b.balanceId]?.sku ?? '', batchScan: b.batchCode ? scans[b.balanceId]?.batch ?? '' : null, quantity: Number(scans[b.balanceId]?.quantity) })) };
        const p = confirmTaskSchema.safeParse(body);
        if (!p.success) {
            setError('Enter the actual package, location, item, batch and counted quantity for every row.');
            return;
        }
        setError('');
        await command.run({ method: 'POST', path: `${base}/confirm`, body: p.data }, task.type === 'PACK' ? 'Verify and pack complete contents' : 'Confirm actual handover');
    };
    return <form aria-label="Verify package" className="space-y-4 rounded border p-4" onSubmit={e => void submit(e)}>
  <h3 className="font-semibold">{task.type === 'PACK' ? 'Verify complete package' : 'Confirm actual complete handover'}</h3>
  <p>Package: <span className="font-mono">{data.data?.packageCode}</span></p>
  <label className="block">Scan package<Input aria-label="Scan package" value={packageScan} onChange={e => setPackage(e.target.value)} required/></label>
  <label className="block">Scan package location<Input aria-label="Scan package location" value={location} onChange={e => setLocation(e.target.value)} required/></label>
  {data.data?.custody.map((b, i) => {
            const v = scans[b.balanceId] ?? { sku: '', batch: '', quantity: '' };
            const set = (k: keyof typeof v, value: string) => setScans(s => ({ ...s, [b.balanceId]: { ...v, [k]: value } }));
            return <fieldset key={b.balanceId} className="space-y-2 rounded border p-3"><legend>{b.skuCode} · {b.batchCode ?? 'untracked'} · {b.quantity} at {b.locationCode}</legend>
   <label className="block">Scan item {i + 1}<Input aria-label={`Scan package item ${i + 1}`} value={v.sku} onChange={e => set('sku', e.target.value)} required/></label>
   {b.batchCode && <label className="block">Scan batch {i + 1}<Input aria-label={`Scan package batch ${i + 1}`} value={v.batch} onChange={e => set('batch', e.target.value)} required/></label>}
   <label className="block">Counted quantity {i + 1}<Input aria-label={`Counted quantity ${i + 1}`} type="number" min="1" value={v.quantity} onChange={e => set('quantity', e.target.value)} required/></label>
  </fieldset>;
        })}
  {data.error && <ErrorMessage error={data.error}/>} {error && <p role="alert">{error}</p>}
  <Button disabled={locked || !data.data}>{task.type === 'PACK' ? 'Confirm pack' : 'Confirm dispatch'}</Button>
 </form>;
}
