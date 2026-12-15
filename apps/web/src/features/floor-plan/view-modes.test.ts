import { EMPTY_SPATIAL, type Location, type LocationLoad, type Task } from '@wms/contracts';
import { describe, expect, it } from 'vitest';
import { loadStep, loadText } from './load';
import { FILL_HEX, FLAT } from './spatial/palette';
import { webglAvailable } from './spatial/webgl';
import { FILL_CLASS } from './steps';
import { appearance, locationSentence, MODE_LEGEND, MODES, type Fill, type ModeInput } from './view-modes';

const place = (over: Partial<Location> = {}, load: Partial<LocationLoad> = {}): Location => ({
  id: 'p1',
  zoneId: 'z1',
  zoneCode: 'Z',
  code: 'A-1',
  type: 'STORAGE',
  active: true,
  blocked: false,
  capabilities: [],
  unitCapacity: 100,
  maxWeightG: null,
  spatial: EMPTY_SPATIAL,
  version: 1,
  ...over,
  load: { physicalUnits: 0, unidentifiedUnits: 0, pendingIncomingUnits: 0, effectiveUnits: 0, physicalWeightG: 0, pendingIncomingWeightG: 0, effectiveWeightG: 0, skuCount: 0, ...load },
});
const none = { ready: true, failed: false, units: new Map<string, number>() };
const input = (over: Partial<ModeInput>): ModeInput => ({ mode: 'load', held: none, work: new Map(), tasksFailed: false, skuId: '', product: none, ...over });

describe('the state of a place in each view', () => {
  it('uses the load step and text of load.ts for utilization, unchanged', () => {
    for (const location of [place(), place({}, { effectiveUnits: 30, physicalUnits: 30 }), place({}, { effectiveUnits: 90 }), place({ unitCapacity: null }, { effectiveUnits: 4 })]) {
      const seen = appearance(location, input({ mode: 'load' }));
      expect(seen.text).toBe(loadText(location));
      expect(seen.fill).toBe(loadStep(location));
    }
  });

  it('marks held goods and unidentified goods; says when held stock is not read yet or failed', () => {
    const location = place({}, { unidentifiedUnits: 2 });
    expect(appearance(location, input({ mode: 'held', held: { ready: true, failed: false, units: new Map([['p1', 5]]) } }))).toEqual({ fill: 'held', text: '5 held, 2 unidentified' });
    expect(appearance(place(), input({ mode: 'held' }))).toEqual({ fill: 'none', text: 'None held' });
    expect(appearance(place(), input({ mode: 'held', held: { ready: false, failed: false, units: new Map() } }))).toEqual({ fill: 'none', text: '…' });
    expect(appearance(place(), input({ mode: 'held', held: { ready: false, failed: true, units: new Map() } }))).toEqual({ fill: 'none', text: 'Unavailable' });
  });

  it('counts active tasks, and never calls an unread task list "no task"', () => {
    const work = new Map([['p1', [{ id: 't1' }, { id: 't2' }] as Task[]]]);
    expect(appearance(place(), input({ mode: 'work', work }))).toEqual({ fill: 'marked', text: '2 active tasks' });
    expect(appearance(place(), input({ mode: 'work' }))).toEqual({ fill: 'none', text: 'No active task' });
    expect(appearance(place(), input({ mode: 'work', tasksFailed: true })).text).toBe('Unavailable');
  });

  it('shows one product where it is, and asks for one first', () => {
    expect(appearance(place(), input({ mode: 'product' })).text).toBe('Choose a product');
    const product = { ready: true, failed: false, units: new Map([['p1', 7]]) };
    expect(appearance(place(), input({ mode: 'product', skuId: 's', product }))).toEqual({ fill: 'marked', text: '7 units' });
    expect(appearance(place({ id: 'p2' }), input({ mode: 'product', skuId: 's', product }))).toEqual({ fill: 'none', text: 'Not here' });
  });

  it('says everything about a place in one sentence, blocked and inactive included', () => {
    const location = place({ blocked: true, active: false, type: 'RECEIVING' }, { physicalUnits: 4, pendingIncomingUnits: 10, unidentifiedUnits: 3 });
    expect(locationSentence(location, { text: 'None held' }, [{ id: 't' } as Task], [])).toBe('A-1, receiving, inactive, blocked, None held, 4 units stored, 10 on the way, 3 unidentified, 1 active task');
  });

  it('has a colour in both renderers for every fill of every legend, and draws empty places flat', () => {
    const fills = new Set<Fill>(MODES.flatMap((mode) => MODE_LEGEND[mode.id].map(([fill]) => fill)));
    for (const fill of fills) {
      expect(FILL_CLASS[fill]).toBeTruthy();
      expect(FILL_HEX[fill]).toMatch(/^#[0-9a-f]{6}$/);
    }
    expect([...FLAT]).toEqual(['empty', 'none']);
  });
});

describe('WebGL check', () => {
  it('is false without a context, or when the browser refuses', () => {
    expect(webglAvailable(() => ({ getContext: () => null }))).toBe(false);
    expect(
      webglAvailable(() => ({
        getContext: () => {
          throw new Error('blocked');
        },
      })),
    ).toBe(false);
  });

  it('is true with a context, and gives the probe context back at once', () => {
    let lost = false;
    const context = { getExtension: (name: string) => (name === 'WEBGL_lose_context' ? { loseContext: () => (lost = true) } : null) };
    expect(webglAvailable(() => ({ getContext: (kind: string) => (kind === 'webgl2' ? context : null) }))).toBe(true);
    expect(lost).toBe(true);
  });
});
