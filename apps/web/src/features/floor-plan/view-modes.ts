import type { Balance, Location, Task, WarehouseException } from '@wms/contracts';
import { LOCATION_TYPE_LABELS } from '../setup/data';
import { loadStep, loadText, units, utilization, type LoadStep } from './load';

/**
 * Business state of a place in each view of the floor plan, apart from how it is drawn. The 2D plan
 * and the 3D schematic both read it, so a place means the same in both. No figure is computed here
 * that `load.ts` or the API does not already give.
 */
export const MODES = [
  { id: 'load', label: 'Utilization' },
  { id: 'held', label: 'Held stock' },
  { id: 'work', label: 'Active work' },
  { id: 'product', label: 'One product' },
] as const;
export type Mode = (typeof MODES)[number]['id'];

/** What a place is filled with: a load step, or the mark of another view. `none`: nothing to show. */
export type Fill = LoadStep | 'held' | 'marked' | 'none';

export interface Appearance {
  fill: Fill;
  /** What the place says in this view. Never colour alone. */
  text: string;
}

/** A read that a view depends on: not yet there, failed, or its figures by place. */
export interface ByPlace {
  ready: boolean;
  failed: boolean;
  units: Map<string, number>;
}

export interface ModeInput {
  mode: Mode;
  held: ByPlace;
  /** Active tasks by place. */
  work: Map<string, Task[]>;
  tasksFailed: boolean;
  skuId: string;
  product: ByPlace;
}

export const sumByPlace = (balances: Balance[]): Map<string, number> => {
  const sums = new Map<string, number>();
  for (const balance of balances) sums.set(balance.locationId, (sums.get(balance.locationId) ?? 0) + balance.quantity);
  return sums;
};

export function appearance(location: Location, input: ModeInput): Appearance {
  if (input.mode === 'held') {
    if (!input.held.ready) return { fill: 'none', text: input.held.failed ? 'Unavailable' : '…' };
    const restricted = input.held.units.get(location.id) ?? 0;
    const unidentified = location.load.unidentifiedUnits;
    return { fill: restricted + unidentified > 0 ? 'held' : 'none', text: [restricted ? `${restricted} held` : null, unidentified ? `${unidentified} unidentified` : null].filter(Boolean).join(', ') || 'None held' };
  }
  if (input.mode === 'work') {
    const count = input.work.get(location.id)?.length ?? 0;
    return { fill: count ? 'marked' : 'none', text: input.tasksFailed ? 'Unavailable' : count ? `${count} active ${count === 1 ? 'task' : 'tasks'}` : 'No active task' };
  }
  if (input.mode === 'product') {
    if (!input.skuId) return { fill: 'none', text: 'Choose a product' };
    if (!input.product.ready) return { fill: 'none', text: input.product.failed ? 'Unavailable' : '…' };
    const count = input.product.units.get(location.id) ?? 0;
    return { fill: count ? 'marked' : 'none', text: count ? units(count) : 'Not here' };
  }
  const step = loadStep(location);
  return { fill: step === 'empty' ? 'empty' : step, text: loadText(location) };
}

/** Everything a place says, as one sentence: the accessible name of a tile or a 3D selection. */
export function locationSentence(location: Location, look: Pick<Appearance, 'text'>, tasks?: Task[], exceptions?: WarehouseException[]): string {
  const used = utilization(location);
  const state = [location.active ? null : 'inactive', location.blocked ? 'blocked' : null].filter(Boolean).join(', ');
  return [
    `${location.code}, ${LOCATION_TYPE_LABELS[location.type].toLowerCase()}`,
    state || null,
    look.text,
    `${units(location.load.physicalUnits)} stored`,
    location.load.pendingIncomingUnits ? `${location.load.pendingIncomingUnits} on the way` : null,
    location.load.unidentifiedUnits ? `${location.load.unidentifiedUnits} unidentified` : null,
    used?.weightUnknown ? 'weight unknown' : null,
    tasks?.length ? `${tasks.length} active ${tasks.length === 1 ? 'task' : 'tasks'}` : null,
    exceptions?.length ? `${exceptions.length} open ${exceptions.length === 1 ? 'exception' : 'exceptions'}` : null,
  ]
    .filter(Boolean)
    .join(', ');
}

/** The legend of each view, by fill. `empty` and `none` are separate only in utilization. */
export const MODE_LEGEND: Record<Mode, readonly (readonly [Fill, string])[]> = {
  load: [
    ['empty', 'Empty'],
    ['low', 'Below 25%'],
    ['medium', '25 to 49%'],
    ['high', '50 to 84%'],
    ['near', '85 to 100%'],
    ['over', 'Above the limit'],
    ['unknown', 'No limit, or load unknown'],
  ],
  held: [
    ['none', 'None'],
    ['held', 'Held, rejected, damaged, restricted or unidentified goods'],
  ],
  work: [
    ['none', 'No active task'],
    ['marked', 'Active tasks'],
  ],
  product: [
    ['none', 'Not here'],
    ['marked', 'Units of the chosen product, in any condition'],
  ],
};
