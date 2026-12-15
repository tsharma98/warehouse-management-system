import type { Fill } from '../view-modes';

/**
 * Colours of the 3D schematic. Same meaning as the 2D plan (index.css and steps.ts): one blue hue,
 * light to dark, for the share of a limit; amber from 85%; red above a limit. The blues are a step
 * deeper than the 2D tokens because light and shade on a box would otherwise wash them out.
 */
export const FILL_HEX: Record<Fill, string> = {
  empty: '#f4f6f9',
  low: '#dbe9fd',
  medium: '#a9cbf6',
  high: '#6fa3e6',
  near: '#f2b544',
  over: '#e5534b',
  unknown: '#cfd4dc',
  held: '#e8807a',
  marked: '#3b7fd9',
  none: '#f4f6f9',
};

/** Fills drawn flat, as a plate on the shelf: nothing of this view is there. */
export const FLAT: ReadonlySet<Fill> = new Set(['empty', 'none']);

/** The building: neutral, so that only operational state carries colour. */
export const STRUCTURE = {
  background: '#f3f5f9',
  floor: '#e6eaf0',
  zone: '#fbfcfe',
  zoneEdge: '#b4bfce',
  zoneEdgeSelected: '#635bdf',
  walkway: '#eef1f6',
  walkwayLine: '#d9b45a',
  pad: '#eef0fb',
  padEdge: '#b9bde6',
  upright: '#5b6b82',
  beam: '#8c9ab0',
  deck: '#d5dbe4',
  blocked: '#5d6b7e',
  barrier: '#b42318',
  exception: '#c4320a',
  task: '#635bdf',
  selection: '#635bdf',
  hover: '#182230',
} as const;
