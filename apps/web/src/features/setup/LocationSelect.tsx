import type { Location, LocationType } from '@wms/contracts';
import { Field } from '@/components/field';
import { ErrorMessage } from '@/components/page';
import { Select } from '@/components/ui/select';
import { LOCATION_TYPE_LABELS, useAllLocations } from './data';

/**
 * Chooses among every active location of one type, or of all types. An empty list is never left
 * unexplained: still reading, failed, none exist, and "more than can be listed" each say so.
 */
export function LocationSelect({ id, label, warehouseId, type, placeholder, required, value, onChange }: { id: string; label: string; warehouseId: string; type?: LocationType; placeholder: string; required?: boolean; value: string; onChange: (value: string) => void }) {
  const locations = useAllLocations(warehouseId, { type, active: true });
  const kind = type ? `${LOCATION_TYPE_LABELS[type].toLowerCase()} location` : 'location';
  const items = locations.data?.items ?? [];
  const hint = !locations.data ? undefined : items.length === 0 ? `This warehouse has no active ${kind}. Add one under Locations.` : locations.data.complete ? undefined : `Only ${items.length} of ${locations.data.total} are listed.`;
  return (
    <div className="space-y-2">
      <Field id={id} label={label} hint={hint}>
        <Select id={id} required={required} value={value} onChange={(event) => onChange(event.target.value)}>
          <option value="">{locations.isPending ? 'Loading locations…' : placeholder}</option>
          {items.map((location) => (
            <option key={location.id} value={location.id}>
              {optionText(location, type)}
            </option>
          ))}
        </Select>
      </Field>
      {locations.isError ? <ErrorMessage error={locations.error} onRetry={() => void locations.refetch()} /> : null}
    </div>
  );
}

const optionText = (location: Location, type: LocationType | undefined) => (type ? location.code : `${location.code} · ${LOCATION_TYPE_LABELS[location.type]}`);
