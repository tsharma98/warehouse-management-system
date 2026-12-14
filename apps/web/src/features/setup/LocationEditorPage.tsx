import {
  createLocationSchema,
  locationSchema,
  locationTypeSchema,
  updateLocationSchema,
  type Location,
  type LocationType,
  type Spatial,
  type Zone,
} from '@wms/contracts';
import { useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { Checkbox, Field } from '@/components/field';
import { Meter, utilizationTone } from '@/components/meter';
import { ErrorMessage, Facts, isStale, Loading, NewerVersionNotice, PageHeader } from '@/components/page';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { useCommand } from '@/lib/command';
import { fieldErrors, formatKg, gramsToKg, joinList, kgToGrams, optionalText, splitList, wholeNumber } from '@/lib/form-values';
import { LOCATION_TYPE_LABELS, useEditBaseline, useLocationDetail, useZones, warehouseKey, warehousePath } from './data';

const LIST_PATH = '/manager/setup/locations';
const SPATIAL_FIELDS = ['x', 'y', 'z', 'width', 'height', 'depth', 'aisle', 'rack', 'level'] as const satisfies readonly (keyof Spatial)[];
const SPATIAL_LABELS: Record<keyof Spatial, string> = {
  x: 'X (m)',
  y: 'Y (m)',
  z: 'Z (m)',
  width: 'Width (m)',
  height: 'Height (m)',
  depth: 'Depth (m)',
  aisle: 'Aisle',
  rack: 'Rack',
  level: 'Level',
};

/** Create (`/new`) or edit (`/:locationId`) one location. */
export function LocationEditorPage({ warehouseId }: { warehouseId: string }) {
  const { locationId } = useParams();
  const location = useLocationDetail(warehouseId, locationId);
  const zones = useZones(warehouseId);
  const edit = useEditBaseline(location.data);

  if ((locationId && location.isPending) || zones.isPending) return <Loading />;
  if (location.isError) return <ErrorMessage error={location.error} onRetry={() => void location.refetch()} />;
  if (zones.isError) return <ErrorMessage error={zones.error} onRetry={() => void zones.refetch()} />;
  // The form edits the version it started from; only Reload (after a conflict) moves to the latest.
  return (
    <LocationForm
      key={edit.baseline ? `${edit.baseline.id}:${edit.baseline.version}` : 'new'}
      warehouseId={warehouseId}
      zones={zones.data.items}
      initial={edit.baseline}
      latest={location.data}
      onReload={() => void location.refetch().then(({ data }) => data && edit.reset(data))}
    />
  );
}

interface FormState {
  zoneId: string;
  code: string;
  type: LocationType;
  active: boolean;
  blocked: boolean;
  capabilities: string;
  unitCapacity: string;
  maxWeightKg: string;
  spatial: Record<keyof Spatial, string>;
}

function initialState(location: Location | undefined, zones: Zone[]): FormState {
  return {
    zoneId: location?.zoneId ?? zones[0]?.id ?? '',
    code: location?.code ?? '',
    type: location?.type ?? 'STORAGE',
    active: location?.active ?? true,
    blocked: location?.blocked ?? false,
    capabilities: joinList(location?.capabilities ?? []),
    unitCapacity: location?.unitCapacity?.toString() ?? '',
    maxWeightKg: gramsToKg(location?.maxWeightG ?? null),
    spatial: Object.fromEntries(SPATIAL_FIELDS.map((field) => [field, location?.spatial[field] ?? ''])) as Record<keyof Spatial, string>,
  };
}

function LocationForm({
  warehouseId,
  zones,
  initial,
  latest,
  onReload,
}: {
  warehouseId: string;
  zones: Zone[];
  initial?: Location;
  latest?: Location;
  onReload: () => void;
}) {
  const navigate = useNavigate();
  const [state, setState] = useState(() => initialState(initial, zones));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const save = useCommand(locationSchema, warehouseKey(warehouseId));
  const set = <K extends keyof FormState>(key: K, value: FormState[K]) => setState((current) => ({ ...current, [key]: value }));

  function submit(event: FormEvent) {
    event.preventDefault();
    const unitCapacity = wholeNumber(state.unitCapacity);
    const maxWeightG = kgToGrams(state.maxWeightKg);
    const local: Record<string, string> = {};
    if (unitCapacity === undefined) local.unitCapacity = 'Enter a whole number of units, or leave blank for no limit.';
    if (maxWeightG === undefined) local.maxWeightG = 'Enter kilograms with at most 3 decimals, or leave blank for no limit.';
    const config = {
      type: state.type,
      blocked: state.blocked,
      capabilities: splitList(state.capabilities),
      unitCapacity: unitCapacity ?? null,
      maxWeightG: maxWeightG ?? null,
      spatial: Object.fromEntries(SPATIAL_FIELDS.map((field) => [field, optionalText(state.spatial[field])])),
    };
    const parsed = initial
      ? updateLocationSchema.safeParse({ ...config, active: state.active, expectedVersion: initial.version })
      : createLocationSchema.safeParse({ ...config, zoneId: state.zoneId, code: state.code });
    const all = { ...(parsed.success ? {} : fieldErrors(parsed.error.issues)), ...local };
    setErrors(all);
    if (!parsed.success || Object.keys(all).length > 0) return;
    save.mutate(
      initial
        ? { method: 'PUT', path: `${warehousePath(warehouseId)}/locations/${initial.id}`, body: parsed.data }
        : { method: 'POST', path: `${warehousePath(warehouseId)}/locations`, body: parsed.data },
      { onSuccess: () => void navigate(LIST_PATH) },
    );
  }

  if (!initial && zones.length === 0) {
    return (
      <div className="space-y-4">
        <PageHeader title="New location" />
        <p className="text-sm">
          Create a zone first.{' '}
          <Link className="text-primary underline" to="/manager/setup/zones">
            Go to zones
          </Link>
        </p>
      </div>
    );
  }

  return (
    <div className="max-w-5xl space-y-5">
      <PageHeader
        title={initial ? `Location ${initial.code}` : 'New location'}
        description={initial ? `Zone ${initial.zoneCode}. Code and zone cannot change.` : 'The code and zone cannot be changed after creation.'}
        back={{ to: LIST_PATH, label: 'Locations' }}
      />
      {initial && latest && latest.version !== initial.version ? <NewerVersionNotice what="location" onReload={onReload} /> : null}
      {latest ? <LoadCard location={latest} /> : null}
      <form onSubmit={submit} noValidate className="space-y-5">
        <Card>
          <CardHeader>
            <CardTitle>Configuration</CardTitle>
            <CardDescription>
              Changes that would make stored or incoming stock invalid (capacity, weight, capabilities, deactivation) are refused.
            </CardDescription>
          </CardHeader>
          <CardContent className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {initial ? null : (
              <>
                <Field id="location-zone" label="Zone" error={errors.zoneId}>
                  <Select id="location-zone" value={state.zoneId} onChange={(e) => set('zoneId', e.target.value)}>
                    {zones.map((zone) => (
                      <option key={zone.id} value={zone.id}>
                        {zone.code} · {zone.name}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field id="location-code" label="Code" error={errors.code}>
                  <Input id="location-code" value={state.code} onChange={(e) => set('code', e.target.value)} className="font-mono uppercase" autoComplete="off" />
                </Field>
              </>
            )}
            <Field id="location-type" label="Type" error={errors.type}>
              <Select id="location-type" value={state.type} onChange={(e) => set('type', e.target.value as LocationType)}>
                {locationTypeSchema.options.map((option) => (
                  <option key={option} value={option}>
                    {LOCATION_TYPE_LABELS[option]}
                  </option>
                ))}
              </Select>
            </Field>
            <Field id="location-capabilities" label="Capabilities" hint="Comma-separated, e.g. CHILLED, FROZEN." error={errors.capabilities}>
              <Input id="location-capabilities" value={state.capabilities} onChange={(e) => set('capabilities', e.target.value)} className="uppercase" autoComplete="off" />
            </Field>
            <Field id="location-capacity" label="Unit capacity" hint="Blank means no unit limit." error={errors.unitCapacity}>
              <Input id="location-capacity" inputMode="numeric" value={state.unitCapacity} onChange={(e) => set('unitCapacity', e.target.value)} />
            </Field>
            <Field id="location-weight" label="Maximum weight (kg)" hint="Blank means no weight limit. Illustrative, not a certified safety limit." error={errors.maxWeightG}>
              <Input id="location-weight" inputMode="decimal" value={state.maxWeightKg} onChange={(e) => set('maxWeightKg', e.target.value)} />
            </Field>
            <div className="space-y-3 sm:col-span-2 lg:col-span-3">
              <Checkbox id="location-blocked" label="Blocked" hint="Blocked locations accept no new placements." checked={state.blocked} onChange={(value) => set('blocked', value)} />
              {initial ? (
                <Checkbox id="location-active" label="Active" hint="Only an empty location with no pending work can be deactivated." checked={state.active} onChange={(value) => set('active', value)} />
              ) : null}
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Spatial metadata</CardTitle>
            <CardDescription>Optional position and size for a future floor viewer. It never changes inventory or capacity rules.</CardDescription>
          </CardHeader>
          <CardContent className="grid gap-4 sm:grid-cols-3">
            {SPATIAL_FIELDS.map((field) => (
              <Field key={field} id={`spatial-${field}`} label={SPATIAL_LABELS[field]} error={errors[`spatial.${field}`]}>
                <Input
                  id={`spatial-${field}`}
                  value={state.spatial[field]}
                  inputMode={['aisle', 'rack', 'level'].includes(field) ? 'text' : 'decimal'}
                  onChange={(e) => set('spatial', { ...state.spatial, [field]: e.target.value })}
                />
              </Field>
            ))}
          </CardContent>
        </Card>
        {save.isError ? <ErrorMessage error={save.error} onRetry={isStale(save.error) ? onReload : undefined} /> : null}
        {errors.form ? <p className="text-sm text-destructive">{errors.form}</p> : null}
        <div className="flex gap-2">
          <Button type="submit" disabled={save.isPending}>
            {save.isPending ? 'Saving…' : initial ? 'Save changes' : 'Create location'}
          </Button>
          <Button asChild variant="ghost">
            <Link to={LIST_PATH}>Cancel</Link>
          </Button>
        </div>
      </form>
    </div>
  );
}

/** How full the location is against both of its limits, and what makes up that load. */
function LoadCard({ location }: { location: Location }) {
  const { load } = location;
  const weightKnown = load.effectiveWeightG !== null || load.effectiveUnits === 0;
  const weight = load.effectiveWeightG ?? 0;
  return (
    <Card>
      <CardHeader>
        <CardTitle>Current load</CardTitle>
        <CardDescription>Stored stock, unidentified goods and pending incoming work count toward the limits.</CardDescription>
      </CardHeader>
      <CardContent className="grid gap-x-8 gap-y-5 sm:grid-cols-3">
        <Limit label="Units" used={load.effectiveUnits} limit={location.unitCapacity} text={`${load.effectiveUnits} / ${location.unitCapacity ?? 'no limit'}`} />
        <Limit label="Weight" used={weightKnown ? weight : null} limit={location.maxWeightG} text={`${weightKnown ? formatKg(weight) : 'Unknown'} / ${location.maxWeightG === null ? 'no limit' : formatKg(location.maxWeightG)}`} />
        <Facts
          items={[
            ['Stored', load.physicalUnits],
            ['Incoming', load.pendingIncomingUnits],
            ['Unidentified', load.unidentifiedUnits],
            ['SKUs', load.skuCount],
          ]}
        />
      </CardContent>
    </Card>
  );
}

function Limit({ label, used, limit, text }: { label: string; used: number | null; limit: number | null; text: string }) {
  return (
    <div className="space-y-1.5 text-sm">
      <p className="text-muted-foreground">{label}</p>
      <p className="text-lg font-semibold tabular-nums">{text}</p>
      {used !== null && limit !== null ? (
        <>
          <Meter value={used} total={limit} tone={utilizationTone(used, limit)} label={`${label}: ${text}`} />
          {used > limit ? <p className="text-xs font-medium text-red-700">Over the limit</p> : null}
        </>
      ) : null}
    </div>
  );
}
