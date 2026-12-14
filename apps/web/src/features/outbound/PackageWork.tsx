import { confirmTaskSchema, taskPackageSchema, type Task } from '@wms/contracts';
import { useQuery } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { ErrorMessage, Loading, Notice } from '@/components/page';
import { advanceOnEnter, ScanField } from '@/components/scan-field';
import { Button } from '@/components/ui/button';
import { apiRequest } from '@/lib/api';
import type { usePendingCommand } from '@/lib/pending-command';
import { ContentsFields, contentsBody, type ContentScans } from './contents';

/** Packing or handing over a complete package: every row is scanned and counted, nothing is assumed. */
export function PackageWork({ task, base, command, locked }: { task: Task; base: string; command: ReturnType<typeof usePendingCommand<unknown>>; locked: boolean }) {
  const data = useQuery({ queryKey: ['task-package', task.id, task.version], queryFn: () => apiRequest(`${base}/package`, { schema: taskPackageSchema }) });
  const [packageScan, setPackage] = useState('');
  const [location, setLocation] = useState('');
  const [scans, setScans] = useState<ContentScans>({});
  const [error, setError] = useState('');
  const packing = task.type === 'PACK';

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!data.data) return;
    const parsed = confirmTaskSchema.safeParse({ type: task.type, packageScan, locationScan: location, destinationLocationScan: null, contents: contentsBody(data.data.custody, scans) });
    if (!parsed.success) return setError('Enter the actual package, location, item, batch and counted quantity for every row.');
    setError('');
    await command.run({ method: 'POST', path: `${base}/confirm`, body: parsed.data }, packing ? 'Verify and pack complete contents' : 'Confirm actual handover');
  }

  return (
    <form aria-label="Verify package" noValidate className="space-y-5 rounded-lg border bg-card p-4 shadow-xs" onSubmit={(event) => void submit(event)} onKeyDown={advanceOnEnter}>
      <div className="space-y-1">
        <h3 className="text-base font-semibold">{packing ? 'Verify complete package' : 'Confirm actual complete handover'}</h3>
        <p className="text-sm text-muted-foreground">{packing ? 'Count everything in the package before you confirm.' : 'Confirm only after the whole package has left with the carrier.'}</p>
      </div>
      {data.isPending ? <Loading /> : null}
      {data.data ? (
        <>
          <ScanField id="package-code" label="Scan package" hint={`Expected ${data.data.packageCode}`} value={packageScan} onChange={setPackage} autoFocus required />
          <ScanField id="package-location" label="Scan package location" hint={data.data.custody[0] ? `Go to ${data.data.custody[0].locationCode}` : undefined} value={location} onChange={setLocation} required />
          <ContentsFields custody={data.data.custody} scans={scans} onChange={setScans} idPrefix="package" labels={{ item: 'Scan package item', batch: 'Scan package batch', count: 'Counted quantity' }} />
        </>
      ) : null}
      {data.isError ? <ErrorMessage error={data.error} onRetry={() => void data.refetch()} /> : null}
      {error ? (
        <Notice tone="bad" role="alert">
          <p>{error}</p>
        </Notice>
      ) : null}
      <Button type="submit" size="lg" className="w-full" disabled={locked || !data.data}>
        {packing ? 'Confirm pack' : 'Confirm dispatch'}
      </Button>
    </form>
  );
}
