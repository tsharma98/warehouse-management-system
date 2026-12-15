import { Canvas, useFrame, useThree, type ThreeEvent } from '@react-three/fiber';
import { memo, useEffect, useLayoutEffect, useMemo, useRef, type RefObject } from 'react';
import { BoxGeometry, BufferGeometry, Color, CylinderGeometry, EdgesGeometry, Float32BufferAttribute, LineBasicMaterial, LineDashedMaterial, LineSegments, Matrix4, MeshStandardMaterial, OctahedronGeometry, Quaternion, Vector3, type Camera, type InstancedMesh, type Material, type OrthographicCamera } from 'three';
import { MapControls } from 'three/addons/controls/MapControls.js';
import { BASE, DIM, type Box, type Slot, type SpatialLayout } from './layout3d';
import { STRUCTURE } from './palette';

/** How one slot is drawn. Decided outside the renderer, from business state. */
export interface SlotLook {
  color: string;
  /** A thin plate instead of a box: nothing of the current view is there. */
  flat: boolean;
  blocked: boolean;
  inactive: boolean;
  exception: boolean;
  tasks: boolean;
}

export interface SceneApi {
  zoom: (factor: number) => void;
  reset: () => void;
  /** Brings a slot into view when it is outside the picture. */
  reveal: (index: number) => void;
  /** The slot nearest to `from` in a screen direction, as the 2D plan's arrow keys. */
  nearest: (from: number, dx: number, dy: number) => number | null;
}

export interface LabelAnchor {
  x: number;
  y: number;
  z: number;
  /** Pixels per schematic metre from which the label is shown. 0: always. */
  minZoom: number;
  /** And up to which: a short label gives way to a longer one. */
  maxZoom?: number;
}

export interface SceneProps {
  layout: SpatialLayout;
  looks: SlotLook[];
  selected: number | null;
  hovered: number | null;
  onSelect: (index: number) => void;
  onHover: (index: number | null) => void;
  apiRef: RefObject<SceneApi | null>;
  anchors: LabelAnchor[];
  labelsRef: RefObject<(HTMLElement | null)[]>;
  /** Tags that follow the hovered and the selected slot. */
  tagsRef: RefObject<{ hover: HTMLElement | null; selected: HTMLElement | null }>;
  onReady: () => void;
  onContextLost: () => void;
}

/** Above this many places, shadows are off: they cost more than they tell. */
const SHADOWS_UP_TO = 1_200;
/** Home direction of the camera: the flow In → Storage → Out runs left to right, seen from the front and above. */
const HOME = new Vector3(0.36, 1.08, 1).normalize();

/**
 * The 3D schematic. Every slot is one instance of one box mesh, so a large warehouse costs a few
 * draw calls. The frame is drawn on demand only: after a change of view, data or size.
 */
export default function WarehouseScene(props: SceneProps) {
  const shadows = props.layout.slots.length <= SHADOWS_UP_TO;
  return (
    <Canvas
      orthographic
      flat
      frameloop="demand"
      shadows={shadows ? 'soft' : false}
      dpr={[1, 2]}
      gl={{ antialias: true, powerPreference: 'high-performance' }}
      camera={{ position: [60, 63, 60], zoom: 10, near: 0.1, far: 2_000 }}
      onCreated={({ gl }) => {
        gl.domElement.addEventListener('webglcontextlost', (event) => {
          event.preventDefault();
          props.onContextLost();
        });
        props.onReady();
      }}
      style={{ background: STRUCTURE.background, touchAction: 'none' }}
    >
      <Lights layout={props.layout} shadows={shadows} />
      <Building layout={props.layout} />
      <Racks layout={props.layout} />
      <Cargo slots={props.layout.slots} looks={props.looks} onSelect={props.onSelect} onHover={props.onHover} />
      <Marks slots={props.layout.slots} looks={props.looks} />
      <Outline slot={props.hovered === null || props.hovered === props.selected ? undefined : props.layout.slots[props.hovered]} color={STRUCTURE.hover} />
      <Outline slot={props.selected === null ? undefined : props.layout.slots[props.selected]} color={STRUCTURE.selection} shell />
      <Rig {...props} />
    </Canvas>
  );
}

/** Frees what was built for the scene when it goes, or when it is built again. */
function useDispose<T extends { dispose: () => void }>(made: T): T {
  useEffect(() => () => made.dispose(), [made]);
  return made;
}

const Lights = memo(function Lights({ layout, shadows }: { layout: SpatialLayout; shadows: boolean }) {
  const { minX, maxX, minZ, maxZ } = layout.bounds;
  const reach = Math.max(maxX - minX, maxZ - minZ) / 2 + 6;
  return (
    <>
      <hemisphereLight args={['#ffffff', '#cfd6e0', 1.35]} />
      <directionalLight
        position={[-reach * 0.55, reach * 1.4, reach * 0.8]}
        intensity={1.55}
        castShadow={shadows}
        shadow-mapSize={[2048, 2048]}
        shadow-bias={-0.0004}
        shadow-normalBias={0.03}
        shadow-camera-left={-reach * 1.3}
        shadow-camera-right={reach * 1.3}
        shadow-camera-top={reach * 1.3}
        shadow-camera-bottom={-reach * 1.3}
        shadow-camera-near={0.1}
        shadow-camera-far={reach * 5}
      />
    </>
  );
});

const rectangle = (box: Box, y: number): number[] => {
  const [x0, x1, z0, z1] = [box.x - box.w / 2, box.x + box.w / 2, box.z - box.d / 2, box.z + box.d / 2];
  return [x0, y, z0, x1, y, z0, x1, y, z0, x1, y, z1, x1, y, z1, x0, y, z1, x0, y, z1, x0, y, z0];
};

function lines(points: number[]): BufferGeometry {
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(points, 3));
  return geometry;
}

/** Floor, zones, walkways and the pads of operational areas: one mesh or line set each. */
const Building = memo(function Building({ layout }: { layout: SpatialLayout }) {
  const { minX, maxX, minZ, maxZ } = layout.bounds;
  const filled = layout.zones.filter((zone) => !zone.empty);
  const box = useDispose(useMemo(() => new BoxGeometry(1, 1, 1).translate(0, 0.5, 0), []));
  const zoneMaterial = useDispose(useMemo(() => new MeshStandardMaterial({ color: STRUCTURE.zone, roughness: 0.95 }), []));
  const walkMaterial = useDispose(useMemo(() => new MeshStandardMaterial({ color: STRUCTURE.walkway, roughness: 1 }), []));
  const padMaterial = useDispose(useMemo(() => new MeshStandardMaterial({ color: STRUCTURE.pad, roughness: 1 }), []));
  const edges = useDispose(useMemo(() => lines(layout.zones.filter((zone) => !zone.empty).flatMap((zone) => rectangle(zone, 0.125))), [layout]));
  const padEdges = useDispose(useMemo(() => lines(layout.pads.flatMap((pad) => rectangle(pad, 0.145))), [layout]));
  const walkLines = useDispose(useMemo(
    () => lines(layout.walkways.flatMap((walk) => [walk.x - walk.w / 2, 0.135, walk.z - walk.d / 2 + 0.12, walk.x + walk.w / 2, 0.135, walk.z - walk.d / 2 + 0.12, walk.x - walk.w / 2, 0.135, walk.z + walk.d / 2 - 0.12, walk.x + walk.w / 2, 0.135, walk.z + walk.d / 2 - 0.12])),
    [layout],
  ));
  const dashed = useDispose(useMemo(() => {
    const geometry = new LineSegments(lines(layout.zones.filter((zone) => zone.empty).flatMap((zone) => rectangle(zone, 0.03))));
    geometry.computeLineDistances();
    return geometry.geometry;
  }, [layout]));
  const edgeMaterial = useDispose(useMemo(() => new LineBasicMaterial({ color: STRUCTURE.zoneEdge }), []));
  const padEdgeMaterial = useDispose(useMemo(() => new LineBasicMaterial({ color: STRUCTURE.padEdge }), []));
  const walkLineMaterial = useDispose(useMemo(() => new LineBasicMaterial({ color: STRUCTURE.walkwayLine }), []));
  const dashMaterial = useDispose(useMemo(() => new LineDashedMaterial({ color: STRUCTURE.zoneEdge, dashSize: 0.35, gapSize: 0.25 }), []));
  return (
    <group>
      <mesh position={[(minX + maxX) / 2, -0.3, (minZ + maxZ) / 2]} scale={[maxX - minX + 5, 0.3, maxZ - minZ + 5]} geometry={box} receiveShadow>
        <meshStandardMaterial color={STRUCTURE.floor} roughness={1} />
      </mesh>
      <Blocks boxes={filled} y={0} h={0.12} geometry={box} material={zoneMaterial} />
      <Blocks boxes={layout.walkways} y={0.12} h={0.01} geometry={box} material={walkMaterial} />
      <Blocks boxes={layout.pads} y={0.12} h={0.02} geometry={box} material={padMaterial} />
      <lineSegments geometry={edges} material={edgeMaterial} />
      <lineSegments geometry={padEdges} material={padEdgeMaterial} />
      <lineSegments geometry={walkLines} material={walkLineMaterial} />
      <lineSegments geometry={dashed} material={dashMaterial} />
    </group>
  );
});

const IDENTITY = new Quaternion();

/** Flat boxes of one kind, as one instanced mesh. */
function Blocks({ boxes, y, h, geometry, material }: { boxes: Box[]; y: number; h: number; geometry: BufferGeometry; material: Material }) {
  const ref = useRef<InstancedMesh>(null);
  const invalidate = useThree((state) => state.invalidate);
  useLayoutEffect(() => {
    const mesh = ref.current;
    if (!mesh) return;
    const matrix = new Matrix4();
    boxes.forEach((box, index) => mesh.setMatrixAt(index, matrix.compose(new Vector3(box.x, y, box.z), IDENTITY, new Vector3(box.w, h, box.d))));
    mesh.instanceMatrix.needsUpdate = true;
    mesh.computeBoundingSphere();
    invalidate();
  }, [boxes, y, h, invalidate]);
  if (boxes.length === 0) return null;
  return <instancedMesh key={boxes.length} ref={ref} args={[geometry, material, boxes.length]} receiveShadow />;
}

/** Uprights at every bay boundary, a beam pair and a deck at every level. */
const Racks = memo(function Racks({ layout }: { layout: SpatialLayout }) {
  const parts = useMemo(() => {
    const uprights: [number, number, number, number][] = [];
    const beams: [number, number, number, number][] = [];
    const decks: [number, number, number, number, number][] = [];
    for (const rack of layout.racks) {
      const height = rack.levels * DIM.level + 0.12;
      const bays = Math.round(rack.w / DIM.bay);
      for (let bay = 0; bay <= bays; bay += 1) {
        const x = rack.x - rack.w / 2 + bay * DIM.bay;
        uprights.push([x, rack.z - rack.d / 2 + 0.04, height, 0], [x, rack.z + rack.d / 2 - 0.04, height, 0]);
      }
      for (let level = 0; level <= rack.levels; level += 1) {
        const y = BASE + level * DIM.level + 0.04;
        beams.push([rack.x, rack.z - rack.d / 2 + 0.04, y, rack.w], [rack.x, rack.z + rack.d / 2 - 0.04, y, rack.w]);
        if (level < rack.levels) decks.push([rack.x, rack.z, y + 0.045, rack.w - 0.04, rack.d - 0.1]);
      }
    }
    return {
      uprights,
      beams,
      decks,
      placeUpright: (index: number, matrix: Matrix4) => {
        const [x, z, h] = uprights[index]!;
        return matrix.compose(new Vector3(x, BASE, z), IDENTITY, new Vector3(0.07, h, 0.07));
      },
      placeBeam: (index: number, matrix: Matrix4) => {
        const [x, z, y, w] = beams[index]!;
        return matrix.compose(new Vector3(x, y, z), IDENTITY, new Vector3(w, 0.05, 0.05));
      },
      placeDeck: (index: number, matrix: Matrix4) => {
        const [x, z, y, w, d] = decks[index]!;
        return matrix.compose(new Vector3(x, y, z), IDENTITY, new Vector3(w, 0.02, d));
      },
    };
  }, [layout]);
  const box = useDispose(useMemo(() => new BoxGeometry(1, 1, 1).translate(0, 0.5, 0), []));
  const upright = useDispose(useMemo(() => new MeshStandardMaterial({ color: STRUCTURE.upright, roughness: 0.55, metalness: 0.15 }), []));
  const beam = useDispose(useMemo(() => new MeshStandardMaterial({ color: STRUCTURE.beam, roughness: 0.6, metalness: 0.1 }), []));
  const deck = useDispose(useMemo(() => new MeshStandardMaterial({ color: STRUCTURE.deck, roughness: 0.9 }), []));
  return (
    <group>
      <Instances geometry={box} material={upright} count={parts.uprights.length} cast place={parts.placeUpright} />
      <Instances geometry={box} material={beam} count={parts.beams.length} cast place={parts.placeBeam} />
      <Instances geometry={box} material={deck} count={parts.decks.length} place={parts.placeDeck} />
    </group>
  );
});

function Instances({ geometry, material, count, place, cast = false }: { geometry: BufferGeometry; material: Material; count: number; place: (index: number, matrix: Matrix4) => Matrix4; cast?: boolean }) {
  const ref = useRef<InstancedMesh>(null);
  const invalidate = useThree((state) => state.invalidate);
  useLayoutEffect(() => {
    const mesh = ref.current;
    if (!mesh) return;
    const matrix = new Matrix4();
    for (let index = 0; index < count; index += 1) mesh.setMatrixAt(index, place(index, matrix));
    mesh.instanceMatrix.needsUpdate = true;
    mesh.computeBoundingSphere();
    invalidate();
  }, [count, place, invalidate]);
  if (count === 0) return null;
  return <instancedMesh key={count} ref={ref} args={[geometry, material, count]} castShadow={cast} receiveShadow />;
}

const WHITE = new Color('#ffffff');
/** Height of a flat plate: visible on a shelf, and still a target for the pointer. */
const PLATE = 0.07;

/** The goods: one box per location, coloured by the current view. */
const Cargo = memo(function Cargo({ slots, looks, onSelect, onHover }: { slots: Slot[]; looks: SlotLook[]; onSelect: (index: number) => void; onHover: (index: number | null) => void }) {
  const ref = useRef<InstancedMesh>(null);
  const invalidate = useThree((state) => state.invalidate);
  const geometry = useDispose(useMemo(() => new BoxGeometry(1, 1, 1).translate(0, 0.5, 0), []));
  const material = useDispose(useMemo(() => new MeshStandardMaterial({ roughness: 0.68, metalness: 0 }), []));
  useLayoutEffect(() => {
    const mesh = ref.current;
    if (!mesh) return;
    const matrix = new Matrix4();
    const colour = new Color();
    slots.forEach((slot, index) => {
      const look = looks[index]!;
      mesh.setMatrixAt(index, matrix.compose(new Vector3(slot.x, slot.y, slot.z), IDENTITY, new Vector3(slot.w, look.flat ? PLATE : slot.h, slot.d)));
      colour.set(look.blocked ? STRUCTURE.blocked : look.color);
      if (look.inactive) colour.lerp(WHITE, 0.6);
      mesh.setColorAt(index, colour);
    });
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.computeBoundingSphere();
    invalidate();
  }, [slots, looks, invalidate]);
  if (slots.length === 0) return null;
  const hit = (event: ThreeEvent<PointerEvent | MouseEvent>) => event.instanceId;
  return (
    <instancedMesh
      key={slots.length}
      ref={ref}
      args={[geometry, material, slots.length]}
      castShadow
      receiveShadow
      onPointerMove={(event) => {
        event.stopPropagation();
        onHover(hit(event) ?? null);
      }}
      onPointerOut={() => onHover(null)}
      onClick={(event) => {
        // A drag pans the view; only a click selects.
        if (event.delta > 4 || hit(event) === undefined) return;
        event.stopPropagation();
        onSelect(hit(event)!);
      }}
    />
  );
});

/** Shapes, not only colours: a diamond for an open exception, a disc for active work, a bar across a blocked place. */
const Marks = memo(function Marks({ slots, looks }: { slots: Slot[]; looks: SlotLook[] }) {
  const diamond = useDispose(useMemo(() => new OctahedronGeometry(0.27), []));
  const disc = useDispose(useMemo(() => new CylinderGeometry(0.17, 0.17, 0.07, 20).rotateX(Math.PI / 2), []));
  const bar = useDispose(useMemo(() => new BoxGeometry(1, 1, 1), []));
  const red = useDispose(useMemo(() => new MeshStandardMaterial({ color: STRUCTURE.exception, roughness: 0.4, emissive: STRUCTURE.exception, emissiveIntensity: 0.25 }), []));
  const violet = useDispose(useMemo(() => new MeshStandardMaterial({ color: STRUCTURE.task, roughness: 0.4, emissive: STRUCTURE.task, emissiveIntensity: 0.2 }), []));
  const barrier = useDispose(useMemo(() => new MeshStandardMaterial({ color: STRUCTURE.barrier, roughness: 0.5 }), []));
  const marked = useMemo(() => {
    const at = (kind: 'exception' | 'tasks' | 'blocked') => slots.filter((slot) => looks[slot.index]![kind]);
    return { exceptions: at('exception'), tasks: at('tasks'), blocked: at('blocked') };
  }, [slots, looks]);
  /** Rack bays carry marks on their front face; floor areas above their box. */
  const front = (slot: Slot, side: -1 | 1) =>
    slot.kind === 'rack' ? new Vector3(slot.x + side * (slot.w / 2 - 0.2), slot.y + slot.h - 0.2, slot.z + slot.d / 2 + 0.22) : new Vector3(slot.x + side * 0.28, slot.y + slot.h + 0.4, slot.z);
  const tilt = new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), -0.42);
  return (
    <group>
      <Instances geometry={diamond} material={red} count={marked.exceptions.length} place={(index, matrix) => matrix.compose(front(marked.exceptions[index]!, -1), IDENTITY, new Vector3(1, 1.3, 1))} />
      <Instances geometry={disc} material={violet} count={marked.tasks.length} place={(index, matrix) => matrix.compose(front(marked.tasks[index]!, 1), IDENTITY, new Vector3(1, 1, 1))} />
      <Instances
        geometry={bar}
        material={barrier}
        count={marked.blocked.length}
        place={(index, matrix) => {
          const slot = marked.blocked[index]!;
          const height = slot.kind === 'rack' ? slot.h : 0.75;
          return matrix.compose(new Vector3(slot.x, slot.y + height / 2, slot.z + slot.d / 2 + 0.08), tilt, new Vector3(Math.hypot(slot.w, height) * 0.9, 0.07, 0.05));
        }}
      />
    </group>
  );
});

/** The selected or hovered slot: its edges, and for the selection a light shell around it. */
function Outline({ slot, color, shell = false }: { slot: Slot | undefined; color: string; shell?: boolean }) {
  const edges = useDispose(useMemo(() => new EdgesGeometry(new BoxGeometry(1, 1, 1).translate(0, 0.5, 0)), []));
  const box = useDispose(useMemo(() => new BoxGeometry(1, 1, 1).translate(0, 0.5, 0), []));
  const invalidate = useThree((state) => state.invalidate);
  useEffect(() => invalidate(), [slot, invalidate]);
  if (!slot) return null;
  const pad = shell ? 0.16 : 0.08;
  const height = slot.kind === 'rack' ? slot.h : 0.75;
  return (
    <group position={[slot.x, slot.y - pad / 2, slot.z]} scale={[slot.w + pad, height + pad, slot.d + pad]}>
      {/* The selection shows through racks in front of it: it must be findable from any angle. */}
      <lineSegments geometry={edges} renderOrder={shell ? 3 : 2}>
        <lineBasicMaterial color={color} depthTest={!shell} transparent={shell} opacity={shell ? 0.95 : 1} />
      </lineSegments>
      {shell ? (
        <mesh geometry={box} renderOrder={2}>
          <meshBasicMaterial color={color} transparent opacity={0.22} depthWrite={false} depthTest={false} />
        </mesh>
      ) : null}
    </group>
  );
}

interface View {
  camera: Camera;
  size: { width: number; height: number };
}

const scratch = new Vector3();

/** Where a point of the scene is on the screen, in CSS pixels from the top left of the canvas. */
function onScreen({ camera, size }: View, x: number, y: number, z: number): [number, number] {
  scratch.set(x, y, z).project(camera);
  return [((scratch.x + 1) / 2) * size.width, ((1 - scratch.y) / 2) * size.height];
}

/** The home view: isometric, the whole layout in the picture. Also sets the zoom limits. */
function goHome(view: View, controls: MapControls, bounds: SpatialLayout['bounds']): void {
  const camera = view.camera as OrthographicCamera;
  const { minX, maxX, minZ, maxZ, maxY } = bounds;
  const centre = new Vector3((minX + maxX) / 2, 0, (minZ + maxZ) / 2);
  camera.position.copy(centre).addScaledVector(HOME, 400);
  camera.up.set(0, 1, 0);
  camera.lookAt(centre);
  camera.updateMatrixWorld();
  let [left, right, bottom, top] = [Infinity, -Infinity, Infinity, -Infinity];
  for (const x of [minX - 1, maxX + 1])
    for (const y of [0, maxY])
      for (const z of [minZ - 1, maxZ + 1]) {
        scratch.set(x, y, z).applyMatrix4(camera.matrixWorldInverse);
        [left, right, bottom, top] = [Math.min(left, scratch.x), Math.max(right, scratch.x), Math.min(bottom, scratch.y), Math.max(top, scratch.y)];
      }
  const fit = Math.max(2, Math.min(view.size.width / (right - left), view.size.height / (top - bottom)) * 0.86);
  camera.zoom = fit;
  camera.updateProjectionMatrix();
  controls.target.copy(centre);
  controls.minZoom = fit * 0.6;
  controls.maxZoom = Math.max(fit * 14, 150);
  controls.update();
}

function zoomBy(view: View, controls: MapControls, factor: number): void {
  const camera = view.camera as OrthographicCamera;
  camera.zoom = Math.min(controls.maxZoom, Math.max(controls.minZoom, camera.zoom * factor));
  camera.updateProjectionMatrix();
  controls.update();
}

/** Centres a slot when it is near or beyond the edge of the picture. */
function reveal(view: View, controls: MapControls, slot: Slot): void {
  const [x, y] = onScreen(view, slot.x, slot.y + slot.h / 2, slot.z);
  const { width, height } = view.size;
  if (x > width * 0.08 && x < width * 0.92 && y > height * 0.08 && y < height * 0.92) return;
  const shift = new Vector3(slot.x, 0, slot.z).sub(controls.target);
  controls.target.add(shift);
  view.camera.position.add(shift);
  controls.update();
}

function nearest(view: View, slots: Slot[], from: number, dx: number, dy: number): number | null {
  const origin = slots[from];
  if (!origin) return null;
  const [ox, oy] = onScreen(view, origin.x, origin.y + origin.h / 2, origin.z);
  let best: { index: number; distance: number } | null = null;
  for (const slot of slots) {
    if (slot.index === from) continue;
    const [x, y] = onScreen(view, slot.x, slot.y + slot.h / 2, slot.z);
    const along = (x - ox) * dx + (y - oy) * dy;
    if (along < 4) continue;
    const distance = along + 3 * Math.abs((x - ox) * dy - (y - oy) * dx);
    if (!best || distance < best.distance) best = { index: slot.index, distance };
  }
  return best?.index ?? null;
}

/** Moves the DOM labels to their points of the scene; hides those off screen or too small to read. */
function placeLabels(view: View, zoom: number, anchors: LabelAnchor[], elements: (HTMLElement | null)[]): void {
  anchors.forEach((anchor, index) => {
    const element = elements[index];
    if (!element) return;
    const [x, y] = onScreen(view, anchor.x, anchor.y, anchor.z);
    const inside = x > -80 && x < view.size.width + 80 && y > -40 && y < view.size.height + 40;
    element.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
    element.style.visibility = inside && zoom >= anchor.minZoom && zoom < (anchor.maxZoom ?? Infinity) ? 'visible' : 'hidden';
  });
}

function placeTag(view: View, element: HTMLElement | null, slot: Slot | undefined): void {
  if (!element) return;
  if (!slot) {
    element.style.visibility = 'hidden';
    return;
  }
  const [x, y] = onScreen(view, slot.x, slot.y + (slot.kind === 'rack' ? slot.h : 0.75), slot.z + slot.d / 2);
  element.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
  element.style.visibility = 'visible';
}

/**
 * Camera, controls and labels. The camera is orthographic and isometric; rotation stays within 60°
 * either side of the home view and between a high and a low angle, so the plan never turns over.
 */
function Rig({ layout, apiRef, anchors, labelsRef, tagsRef, hovered, selected }: SceneProps) {
  const get = useThree((state) => state.get);
  const controlsRef = useRef<MapControls | null>(null);

  useLayoutEffect(() => {
    const { camera, gl, invalidate } = get();
    const controls = new MapControls(camera, gl.domElement);
    controls.enableDamping = false;
    controls.screenSpacePanning = false;
    controls.zoomToCursor = true;
    controls.minPolarAngle = 0.32;
    controls.maxPolarAngle = 1.15;
    const home = Math.atan2(HOME.x, HOME.z);
    controls.minAzimuthAngle = home - Math.PI / 3;
    controls.maxAzimuthAngle = home + Math.PI / 3;
    const changed = () => invalidate();
    controls.addEventListener('change', changed);
    controlsRef.current = controls;
    return () => {
      controls.removeEventListener('change', changed);
      controls.dispose();
      controlsRef.current = null;
    };
  }, [get]);

  // A new layout (another zone, or other places) starts from the home view; a resize does not move it.
  useLayoutEffect(() => {
    const controls = controlsRef.current;
    if (!controls) return;
    goHome(get(), controls, layout.bounds);
    get().invalidate();
  }, [get, layout]);

  useEffect(() => {
    const act = (action: (view: View, controls: MapControls) => void) => {
      const controls = controlsRef.current;
      if (!controls) return;
      action(get(), controls);
      get().invalidate();
    };
    apiRef.current = {
      zoom: (factor) => act((view, controls) => zoomBy(view, controls, factor)),
      reset: () => act((view, controls) => goHome(view, controls, layout.bounds)),
      reveal: (index) => act((view, controls) => layout.slots[index] && reveal(view, controls, layout.slots[index])),
      nearest: (from, dx, dy) => nearest(get(), layout.slots, from, dx, dy),
    };
    return () => {
      apiRef.current = null;
    };
  }, [apiRef, get, layout]);

  // Labels follow the scene in the DOM: crisp text, and no font in the renderer.
  useEffect(() => get().invalidate(), [get, anchors, hovered, selected]);
  useFrame((state) => {
    const zoom = (state.camera as OrthographicCamera).zoom;
    placeLabels(state, zoom, anchors, labelsRef.current ?? []);
    placeTag(state, tagsRef.current?.hover ?? null, hovered === null ? undefined : layout.slots[hovered]);
    placeTag(state, tagsRef.current?.selected ?? null, selected === null ? undefined : layout.slots[selected]);
  });
  return null;
}
