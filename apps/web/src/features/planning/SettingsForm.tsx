import { planningSettingsSchema, updatePlanningSettingsSchema, type PlanningSettings } from '@wms/contracts';
import { useState, type FormEvent } from 'react';
import { Field, FieldGroup } from '@/components/field';
import { ErrorMessage, Notice } from '@/components/page';
import { PendingBanner } from '@/components/pending-banner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { usePendingCommand } from '@/lib/pending-command';
import { warehouseKey, warehousePath } from '../setup/data';

type SettingKey = keyof Omit<PlanningSettings, 'version'>;
interface SettingField {
  key: SettingKey;
  label: string;
  hint?: string;
}

const GROUPS: { title: string; fields: SettingField[] }[] = [
  {
    title: 'Demand',
    fields: [
      { key: 'horizonDays', label: 'Planning days' },
      { key: 'lookbackDays', label: 'Lookback days', hint: 'Completed days used as evidence' },
      { key: 'upliftPct', label: 'Seasonal / promotional uplift %' },
      { key: 'nearExpiryDays', label: 'Near-expiry days' },
      { key: 'historyStartDate', label: 'Real history coverage begins', hint: 'Set only if every day since then is recorded, including days without demand' },
    ],
  },
  {
    title: 'Workforce',
    fields: [
      { key: 'availableWorkers', label: 'Available workers every day' },
      { key: 'productiveHoursPerDay', label: 'Productive hours per worker per day' },
      { key: 'receivingRate', label: 'Receiving units/hour' },
      { key: 'putawayRate', label: 'Putaway units/hour' },
      { key: 'pickingRate', label: 'Picking units/hour' },
      { key: 'packingRate', label: 'Packing orders/hour' },
    ],
  },
  {
    title: 'Cost',
    fields: [
      { key: 'hourlyLabourCost', label: 'Labour cost/hour' },
      { key: 'currency', label: 'Reporting currency' },
    ],
  },
];
const NUMERIC: SettingKey[] = ['lookbackDays', 'horizonDays', 'nearExpiryDays', 'availableWorkers'];
const LABELS = new Map<string, string>(GROUPS.flatMap((group) => group.fields.map((field) => [field.key, field.label] as const)));

/** The manager's planning assumptions. The form keeps its input and version through background refreshes. */
export function SettingsForm({ initial, warehouseId, userId }: { initial: PlanningSettings; warehouseId: string; userId: string }) {
  const [draft, setDraft] = useState(initial);
  const [error, setError] = useState('');
  const save = usePendingCommand({ userId, scope: `planning-settings:${warehouseId}`, operationsPath: `${warehousePath(warehouseId)}/operations`, schema: planningSettingsSchema, invalidate: warehouseKey(warehouseId) });

  async function submit(event: FormEvent) {
    event.preventDefault();
    setError('');
    const { version, ...values } = draft;
    const parsed = updatePlanningSettingsSchema.safeParse({ ...values, expectedVersion: version });
    if (!parsed.success) return setError(parsed.error.issues.map((issue) => `${LABELS.get(issue.path.join('.')) ?? issue.path.join('.')}: ${issue.message}`).join('; '));
    const next = await save.run({ method: 'POST', path: `${warehousePath(warehouseId)}/planning/settings`, body: parsed.data }, 'Save planning settings');
    adopt(next);
  }

  const adopt = (saved: PlanningSettings | null) => {
    if (saved) setDraft(saved);
  };
  const change = (key: SettingKey, value: string) => setDraft({ ...draft, [key]: value === '' ? null : NUMERIC.includes(key) ? Number(value) : value });

  return (
    <form aria-label="Planning assumptions" className="space-y-6" onSubmit={(event) => void submit(event)}>
      <fieldset disabled={Boolean(save.pending)} className="space-y-6">
        {GROUPS.map((group) => (
          <FieldGroup key={group.title} title={group.title} columns="sm:grid-cols-2 lg:grid-cols-3">
            {group.fields.map((field) => (
              <Field key={field.key} id={`planning-${field.key}`} label={field.label} hint={field.hint}>
                <Input id={`planning-${field.key}`} type={field.key === 'historyStartDate' ? 'date' : 'text'} value={draft[field.key] ?? ''} onChange={(event) => change(field.key, event.target.value)} />
              </Field>
            ))}
          </FieldGroup>
        ))}
      </fieldset>
      {initial.version !== draft.version && !save.pending ? (
        <Notice tone="warn" role="status">
          <p>Settings changed since this form loaded. Reload before saving.</p>
        </Notice>
      ) : null}
      {error ? (
        <Notice tone="bad" role="alert">
          <p>{error}</p>
        </Notice>
      ) : null}
      {save.error && !save.pending ? <ErrorMessage error={save.error} /> : null}
      {save.pending ? (
        <PendingBanner
          label={save.pending.label}
          state={save.state}
          busy={save.busy}
          error={save.error}
          retryLabel="Retry pending settings"
          onRetry={() => void save.retry().then(adopt)}
          onCheck={() => void save.check().then(adopt)}
          onDiscard={save.discard}
        />
      ) : null}
      {save.settled ? (
        <Notice tone="good" role="status">
          <p>Planning settings saved.</p>
        </Notice>
      ) : null}
      <div className="flex flex-wrap gap-2">
        <Button disabled={save.busy || Boolean(save.pending)}>Save planning settings</Button>
        <Button
          type="button"
          variant="outline"
          disabled={Boolean(save.pending)}
          onClick={() => {
            setDraft(initial);
            setError('');
          }}
        >
          Reload settings
        </Button>
      </div>
    </form>
  );
}
