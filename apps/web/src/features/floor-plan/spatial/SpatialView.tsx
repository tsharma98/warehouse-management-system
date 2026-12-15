import { Component, lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { Icon } from '@/components/icons';
import { Notice } from '@/components/page';
import { Button } from '@/components/ui/button';
import type { SpatialLayout } from './layout3d';
import type { LabelAnchor, SceneApi, SlotLook } from './WarehouseScene';
import { webglAvailable } from './webgl';

// three.js and the renderer load only when the 3D view is opened.
const WarehouseScene = lazy(() => import('./WarehouseScene'));

/** Pixels per schematic metre from which aisle names and location codes are written on the scene. */
const AISLE_LABELS_FROM = 16;
const LOCATION_LABELS_FROM = 44;

/** The zoom at which a zone's full label fits its width (about 7 px per character, plus the code). */
const fullName = (zone: SpatialLayout['zones'][number]): number => ((zone.zone.name.length + zone.zone.code.length + zone.area.length) * 6.6 + 56) / (zone.w * 0.95);

const ARROWS: Record<string, readonly [x: number, y: number]> = { ArrowRight: [1, 0], ArrowLeft: [-1, 0], ArrowDown: [0, 1], ArrowUp: [0, -1] };

type Failure = 'unsupported' | 'crashed' | 'lost';

export interface SpatialViewProps {
  layout: SpatialLayout;
  looks: SlotLook[];
  /** What each slot says, as one sentence: announced when the keyboard reaches it. */
  sentences: string[];
  selected: number | null;
  onSelect: (index: number | null) => void;
  /** Beside the scene: the selected location, or what to do without one. */
  aside: ReactNode;
  legend: ReactNode;
  onFallback: (view: 'plan' | 'table') => void;
}

/**
 * The 3D schematic with its controls, labels and keyboard use, and a fallback when the browser
 * cannot draw it. Selection is the page's (the `location` in the address), so it is the same in
 * the 2D plan and the table.
 */
export function SpatialView(props: SpatialViewProps) {
  const supported = useMemo(() => webglAvailable(), []);
  const [failure, setFailure] = useState<Failure | null>(supported ? null : 'unsupported');
  const [attempt, setAttempt] = useState(0);
  if (failure) return <Fallback failure={failure} onFallback={props.onFallback} onRetry={failure === 'unsupported' ? undefined : () => (setFailure(null), setAttempt(attempt + 1))} />;
  return (
    <Boundary key={attempt} onError={() => setFailure('crashed')}>
      <Viewport {...props} onLost={() => setFailure('lost')} />
    </Boundary>
  );
}

function Viewport({ layout, looks, sentences, selected, onSelect, aside, legend, onLost }: SpatialViewProps & { onLost: () => void }) {
  const api = useRef<SceneApi | null>(null);
  const labels = useRef<(HTMLElement | null)[]>([]);
  const tags = useRef<{ hover: HTMLElement | null; selected: HTMLElement | null }>({ hover: null, selected: null });
  const [ready, setReady] = useState(false);
  const [pointer, setPointer] = useState<number | null>(null);
  /** The keyboard's place: outlined like the pointer's, and announced. */
  const [cursor, setCursor] = useState<number | null>(null);
  const hovered = pointer ?? cursor;

  const zoneLabels = layout.zones;
  const aisleLabels = layout.walkways.filter((walkway) => !walkway.continued);
  const anchors = useMemo<LabelAnchor[]>(
    () => [
      // A zone is named in full once the name fits its width; before that, by its code.
      ...zoneLabels.map((zone) => ({ x: zone.x - zone.w / 2, y: 0.12, z: zone.z - zone.d / 2, minZoom: 0, maxZoom: fullName(zone) })),
      ...zoneLabels.map((zone) => ({ x: zone.x - zone.w / 2, y: 0.12, z: zone.z - zone.d / 2, minZoom: fullName(zone) })),
      ...aisleLabels.map((walkway) => ({ x: walkway.x - walkway.w / 2 + 0.2, y: 0.08, z: walkway.z, minZoom: AISLE_LABELS_FROM })),
      ...layout.slots.map((slot) => ({ x: slot.x, y: slot.y + (looks[slot.index]?.flat ? 0.07 : slot.h), z: slot.z + slot.d / 2, minZoom: LOCATION_LABELS_FROM })),
    ],
    [zoneLabels, aisleLabels, layout.slots, looks],
  );

  const onHover = useCallback((index: number | null) => setPointer(index), []);
  // A selection made elsewhere (a link, the table, the 2D plan) is brought into the picture.
  useEffect(() => {
    if (!ready || selected === null) return;
    // The scene's controls are set up in its first frames: wait for one.
    const frame = requestAnimationFrame(() => api.current?.reveal(selected));
    return () => cancelAnimationFrame(frame);
  }, [ready, selected]);
  const select = useCallback((index: number) => onSelect(index), [onSelect]);

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.target !== event.currentTarget) return;
    const direction = ARROWS[event.key];
    const count = layout.slots.length;
    if (direction && count > 0) {
      event.preventDefault();
      const from = cursor ?? selected;
      const next = from === null ? 0 : (api.current?.nearest(from, direction[0], direction[1]) ?? from);
      setCursor(next);
      api.current?.reveal(next);
    } else if ((event.key === 'Enter' || event.key === ' ') && (cursor ?? selected) !== null) {
      event.preventDefault();
      onSelect(cursor ?? selected);
    } else if (event.key === 'Escape' && selected !== null) {
      event.preventDefault();
      onSelect(null);
    } else if (event.key === '+' || event.key === '=') {
      api.current?.zoom(1.25);
    } else if (event.key === '-') {
      api.current?.zoom(0.8);
    } else if (event.key === '0') {
      api.current?.reset();
    }
  }

  const announced = cursor === null ? '' : (sentences[cursor] ?? '');
  const selectedSlot = selected === null ? undefined : layout.slots[selected];
  const hoveredSlot = hovered === null ? undefined : layout.slots[hovered];
  return (
    <div className="grid items-start gap-3 lg:grid-cols-[minmax(0,1fr)_22rem]">
      <div className="min-w-0 space-y-2">
        <div
          tabIndex={0}
          role="application"
          aria-roledescription="3D floor plan"
          aria-label={`3D floor plan, ${layout.slots.length} ${layout.slots.length === 1 ? 'location' : 'locations'}. Arrow keys move between locations, Enter selects, Escape clears the selection, plus and minus zoom, 0 resets the view.`}
          data-testid="warehouse-3d"
          data-ready={ready ? 'true' : undefined}
          data-slots={layout.slots.length}
          data-cursor={cursor === null ? undefined : layout.slots[cursor]?.location.code}
          onKeyDown={onKeyDown}
          onBlur={() => setCursor(null)}
          className="relative h-80 overflow-hidden sm:h-[min(68vh,40rem)] sm:min-h-96 rounded-lg border bg-[#f3f5f9] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
          style={{ cursor: pointer === null ? undefined : 'pointer' }}
        >
          <Suspense fallback={<SceneLoading />}>
            <WarehouseScene layout={layout} looks={looks} selected={selected} hovered={hovered} onSelect={select} onHover={onHover} apiRef={api} anchors={anchors} labelsRef={labels} tagsRef={tags} onReady={() => setReady(true)} onContextLost={onLost} />
          </Suspense>

          <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
            {zoneLabels.map((zone, index) => (
              <span key={`code-${zone.zone.id}`} ref={(element) => void (labels.current[index] = element)} className="invisible absolute left-0 top-0">
                <span className="absolute bottom-1 left-0 -translate-x-1 whitespace-nowrap rounded border border-control-border bg-card/95 px-1 font-mono text-[0.625rem] font-semibold leading-4 text-foreground shadow-xs">{zone.zone.code}</span>
              </span>
            ))}
            {zoneLabels.map((zone, index) => (
              <span key={zone.zone.id} ref={(element) => void (labels.current[zoneLabels.length + index] = element)} className="invisible absolute left-0 top-0" data-zone-label={zone.zone.code}>
                <span className="absolute bottom-1.5 left-0 flex -translate-x-1 items-center gap-1.5 whitespace-nowrap rounded-md border border-control-border bg-card/95 px-2 py-0.5 text-xs font-semibold text-foreground shadow-xs">
                  {zone.zone.name}
                  <span className="font-mono text-[0.625rem] font-medium text-muted-foreground">{zone.zone.code}</span>
                  <span className="text-[0.625rem] font-medium text-muted-foreground">· {zone.empty ? 'no locations shown' : zone.area}</span>
                </span>
              </span>
            ))}
            {aisleLabels.map((walkway, index) => (
              <span key={`${walkway.x}:${walkway.z}`} ref={(element) => void (labels.current[2 * zoneLabels.length + index] = element)} className="invisible absolute left-0 top-0">
                <span className="absolute -translate-y-1/2 whitespace-nowrap text-[0.6875rem] font-medium text-secondary-foreground">{walkway.label === null ? 'No aisle recorded' : `Aisle ${walkway.label}`}</span>
              </span>
            ))}
            {layout.slots.map((slot) => (
              <span key={slot.location.id} ref={(element) => void (labels.current[2 * zoneLabels.length + aisleLabels.length + slot.index] = element)} className="invisible absolute left-0 top-0" data-location-label={slot.location.code} data-state={sentences[slot.index]}>
                {/* The tag of the selected or hovered place stands here instead. */}
                <span className={`absolute bottom-0.5 left-0 -translate-x-1/2 whitespace-nowrap rounded-sm bg-card/85 px-1 font-mono text-[0.625rem] font-medium leading-4 text-foreground ${slot.index === selected || slot.index === hovered ? 'opacity-0' : ''}`}>{slot.location.code}</span>
              </span>
            ))}
            <span ref={(element) => void (tags.current.hover = element)} className="invisible absolute left-0 top-0">
              {hoveredSlot && hoveredSlot !== selectedSlot ? <span className="absolute bottom-2 left-0 -translate-x-1/2 whitespace-nowrap rounded-md bg-foreground px-1.5 py-0.5 font-mono text-xs font-semibold text-background shadow-md">{hoveredSlot.location.code}</span> : null}
            </span>
            <span ref={(element) => void (tags.current.selected = element)} className="invisible absolute left-0 top-0" data-selected-tag={selectedSlot?.location.code}>
              {selectedSlot ? <span className="absolute bottom-2 left-0 -translate-x-1/2 whitespace-nowrap rounded-md bg-primary px-1.5 py-0.5 font-mono text-xs font-semibold text-primary-foreground shadow-md">{selectedSlot.location.code}</span> : null}
            </span>
          </div>

          <div className="absolute right-2 top-2 flex flex-col overflow-hidden rounded-md border border-control-border bg-card shadow-xs">
            <ViewButton label="Zoom in" icon="plus" onClick={() => api.current?.zoom(1.25)} />
            <ViewButton label="Zoom out" icon="minus" onClick={() => api.current?.zoom(0.8)} />
            <ViewButton label="Reset view" icon="refresh" onClick={() => api.current?.reset()} />
          </div>
          <p className="pointer-events-none absolute bottom-2 left-2 rounded-md bg-card/85 px-2 py-1 text-[0.6875rem] text-muted-foreground max-sm:hidden">Drag to move · right-drag to turn · scroll to zoom · Tab here, then arrow keys</p>
          <p role="status" aria-live="polite" className="sr-only">
            {announced}
          </p>
        </div>
        {legend}
      </div>
      <aside aria-label={selectedSlot ? `Location ${selectedSlot.location.code}` : 'Selection'} className="min-w-0 rounded-lg border bg-card lg:max-h-[min(68vh,40rem)] lg:overflow-y-auto">
        {aside}
      </aside>
    </div>
  );
}

function ViewButton({ label, icon, onClick }: { label: string; icon: 'plus' | 'minus' | 'refresh'; onClick: () => void }) {
  return (
    <button type="button" aria-label={label} title={label} onClick={onClick} className="flex size-8 items-center justify-center border-b last:border-b-0 text-secondary-foreground hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring">
      <Icon name={icon} />
    </button>
  );
}

function SceneLoading() {
  return (
    <div role="status" className="flex h-full items-center justify-center gap-2 text-sm text-muted-foreground">
      <span aria-hidden="true" className="size-4 animate-spin rounded-full border-2 border-border border-t-primary" />
      Loading the 3D view…
    </div>
  );
}

const FAILURES: Record<Failure, string> = {
  unsupported: 'This browser cannot draw the 3D view: WebGL is not available.',
  crashed: 'The 3D view could not start in this browser.',
  lost: 'The 3D view stopped because the graphics device was reset.',
};

function Fallback({ failure, onFallback, onRetry }: { failure: Failure; onFallback: (view: 'plan' | 'table') => void; onRetry?: () => void }) {
  return (
    <Notice
      tone="warn"
      role="status"
      title={FAILURES[failure]}
      actions={
        <>
          <Button type="button" size="sm" onClick={() => onFallback('plan')}>
            Show the 2D plan
          </Button>
          <Button type="button" size="sm" variant="outline" onClick={() => onFallback('table')}>
            Show the table
          </Button>
          {onRetry ? (
            <Button type="button" size="sm" variant="ghost" onClick={onRetry}>
              Try again
            </Button>
          ) : null}
        </>
      }
    >
      <p>The 2D plan and the table show the same locations, figures and selection.</p>
    </Notice>
  );
}

/** Catches a renderer that fails while starting or drawing, so the page stays usable. */
class Boundary extends Component<{ onError: () => void; children: ReactNode }, { failed: boolean }> {
  override state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  override componentDidCatch() {
    this.props.onError();
  }
  override render() {
    return this.state.failed ? null : this.props.children;
  }
}

