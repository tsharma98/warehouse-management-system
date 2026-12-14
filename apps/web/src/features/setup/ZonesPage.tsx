import { createZoneSchema, updateZoneSchema, zoneSchema, type Zone } from '@wms/contracts';
import { useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { clearSettled, CommandDialog } from '@/components/command-dialog';
import { Field } from '@/components/field';
import { Icon } from '@/components/icons';
import { ErrorMessage, isStale, Loading, PageHeader } from '@/components/page';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { EmptyRow, QtyTD, Table, TBody, TD, TH, THead, TR } from '@/components/ui/table';
import { useCommand } from '@/lib/command';
import { fieldErrors } from '@/lib/form-values';
import { useZones, warehouseKey, warehousePath } from './data';

export function ZonesPage({ warehouseId }: { warehouseId: string }) {
  const zones = useZones(warehouseId);
  const [editing, setEditing] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  // Outside the dialog, so reopening it after a lost answer reuses the same request key.
  const create = useCommand(zoneSchema, warehouseKey(warehouseId));

  return (
    <div className="space-y-4">
      <PageHeader
        title="Zones"
        description="Areas of the warehouse that group locations."
        actions={
          <Button
            type="button"
            onClick={() => {
              clearSettled(create);
              setCreating(true);
            }}
          >
            <Icon name="plus" />
            New zone
          </Button>
        }
      />
      {creating ? <CreateZoneDialog warehouseId={warehouseId} command={create} onClose={() => setCreating(false)} /> : null}
      {zones.isPending ? <Loading /> : null}
      {zones.isError ? <ErrorMessage error={zones.error} onRetry={() => void zones.refetch()} /> : null}
      {zones.data ? (
        <Table aria-label="Zones">
          <THead>
            <TR>
              <TH>Code</TH>
              <TH>Name</TH>
              <TH className="text-right">Locations</TH>
              <TH className="w-48">
                <span className="sr-only">Actions</span>
              </TH>
            </TR>
          </THead>
          <TBody>
            {zones.data.items.length === 0 ? <EmptyRow colSpan={4}>No zones yet.</EmptyRow> : null}
            {zones.data.items.map((zone) =>
              editing === zone.id ? (
                <RenameZoneRow key={zone.id} warehouseId={warehouseId} zone={zone} onDone={() => setEditing(null)} />
              ) : (
                <TR key={zone.id}>
                  <TD className="font-mono font-medium">{zone.code}</TD>
                  <TD>{zone.name}</TD>
                  <QtyTD value={zone.locationCount} />
                  <TD className="text-right">
                    <Button type="button" size="sm" variant="outline" onClick={() => setEditing(zone.id)} aria-label={`Rename zone ${zone.code}`}>
                      Rename
                    </Button>
                  </TD>
                </TR>
              ),
            )}
          </TBody>
        </Table>
      ) : null}
    </div>
  );
}

function CreateZoneDialog({ warehouseId, command, onClose }: { warehouseId: string; command: ReturnType<typeof useCommand<Zone>>; onClose: () => void }) {
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  return (
    <CommandDialog
      title="New zone"
      submitLabel={command.isPending ? 'Creating…' : 'Create zone'}
      command={command}
      onClose={onClose}
      onSubmit={() => {
        const parsed = createZoneSchema.safeParse({ code, name });
        if (!parsed.success) return setErrors(fieldErrors(parsed.error.issues));
        setErrors({});
        command.mutate({ method: 'POST', path: `${warehousePath(warehouseId)}/zones`, body: parsed.data }, { onSuccess: onClose });
      }}
    >
      <Field id="zone-code" label="Code" hint="Short and unique, e.g. COLD. Cannot be changed later." error={errors.code}>
        <Input id="zone-code" value={code} onChange={(event) => setCode(event.target.value)} autoComplete="off" className="font-mono uppercase" />
      </Field>
      <Field id="zone-name" label="Name" error={errors.name}>
        <Input id="zone-name" value={name} onChange={(event) => setName(event.target.value)} autoComplete="off" />
      </Field>
    </CommandDialog>
  );
}

function RenameZoneRow({ warehouseId, zone, onDone }: { warehouseId: string; zone: Zone; onDone: () => void }) {
  const [name, setName] = useState(zone.name);
  // The version the rename started from: a background refresh must not turn it into an overwrite.
  const [baseVersion] = useState(zone.version);
  const [error, setError] = useState<string>();
  const rename = useCommand(zoneSchema, warehouseKey(warehouseId));
  const queryClient = useQueryClient();

  function submit(event: FormEvent) {
    event.preventDefault();
    const parsed = updateZoneSchema.safeParse({ name, expectedVersion: baseVersion });
    if (!parsed.success) return setError(fieldErrors(parsed.error.issues).name);
    rename.mutate({ method: 'PUT', path: `${warehousePath(warehouseId)}/zones/${zone.id}`, body: parsed.data }, { onSuccess: onDone });
  }

  return (
    <TR>
      <TD className="font-mono font-medium">{zone.code}</TD>
      <TD colSpan={3}>
        <form onSubmit={submit} className="flex flex-wrap items-start gap-2" noValidate>
          <div className="min-w-56 flex-1 space-y-1">
            <Input aria-label={`New name for zone ${zone.code}`} value={name} onChange={(e) => setName(e.target.value)} autoFocus />
            {error ? <p className="text-xs text-destructive">{error}</p> : null}
          </div>
          <Button type="submit" size="sm" disabled={rename.isPending}>
            Save
          </Button>
          <Button type="button" size="sm" variant="ghost" onClick={onDone}>
            Cancel
          </Button>
        </form>
        {rename.isError ? (
          <div className="mt-2">
            <ErrorMessage
              error={rename.error}
              onRetry={
                isStale(rename.error)
                  ? () => {
                      void queryClient.invalidateQueries({ queryKey: warehouseKey(warehouseId) });
                      onDone();
                    }
                  : undefined
              }
            />
          </div>
        ) : null}
      </TD>
    </TR>
  );
}
