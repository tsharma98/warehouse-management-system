import type { LoadStep } from './load';
import type { Fill } from './view-modes';

/** One colour per load step, the same on the floor plan and on the control tower. */
export const STEP_CLASS: Record<LoadStep, string> = {
  empty: 'bg-card',
  low: 'bg-load-low',
  medium: 'bg-load-medium',
  high: 'bg-load-high',
  near: 'border-amber-500 bg-amber-100',
  over: 'border-red-500 bg-red-100',
  unknown: 'load-unknown',
};

export const LOAD_LEGEND: readonly (readonly [className: string, label: string])[] = [
  [STEP_CLASS.empty, 'Empty'],
  [STEP_CLASS.low, 'Below 25%'],
  [STEP_CLASS.medium, '25 to 49%'],
  [STEP_CLASS.high, '50 to 84%'],
  [STEP_CLASS.near, '85 to 100%'],
  [STEP_CLASS.over, 'Above the limit'],
  [STEP_CLASS.unknown, 'No limit, or load unknown'],
];

/** The 2D class of every fill of the floor plan's views. */
export const FILL_CLASS: Record<Fill, string> = {
  ...STEP_CLASS,
  held: 'border-red-400 bg-red-100',
  marked: 'border-chart-available bg-load-medium',
  none: 'bg-card',
};
