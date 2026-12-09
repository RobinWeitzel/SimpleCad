import * as THREE from 'three';
import { batch, computed, effect, signal } from '@preact/signals';
import { HOME_RADIUS, Viewport } from './view/viewport';
import { SceneView } from './view/sceneView';
import { HandlesOverlay } from './view/handles';
import { loadKernel, type Kernel } from './geom/kernel';
import type { Vec3 } from './geom/vec';
import { History } from './model/history';
import { emptyDoc, type Doc, type ShapeKind, type ShapeObj } from './model/types';
import { duplicate, findObj, removeObjects, updateObjects } from './model/doc';
import { rotateWorld, type Axis } from './geom/transform';
import { InputRouter } from './input/router';
import { SelectTool } from './tools/selectTool';
import { PlaceTool } from './tools/placeTool';
import type { Tool } from './tools/tool';
import { Autosave, loadAutosave } from './io/storage';

export interface KeypadRequest {
  title: string;
  value: number;
  unit: string;
  /** Called with the typed value; return false to keep the keypad open. */
  onOk(v: number): boolean | void;
}

const FLOOR = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0);
/** Beyond this the floor is too close to the horizon to place on. */
const MAX_FLOOR_DIST = 3000;

/** Application controller: owns the document, history, tools and view. */
export class App {
  readonly doc = signal<Doc>(emptyDoc());
  readonly selection = signal<string[]>([]);
  readonly status = signal<'loading' | 'ready' | 'error'>('loading');
  readonly hint = signal<string>('');
  readonly toolId = signal<string>('select');
  /** Shape being placed, for highlighting its library button. */
  readonly placing = signal<ShapeKind | null>(null);
  /** Open keypad, if any. */
  readonly keypad = signal<KeypadRequest | null>(null);
  /** The selected shape when exactly one shape is selected. */
  readonly selectedShape = computed<ShapeObj | null>(() => {
    const ids = this.selection.value;
    if (ids.length !== 1) return null;
    const o = findObj(this.doc.value, ids[0]);
    return o && o.kind !== 'group' ? o : null;
  });
  private historyVersion = signal(0);
  readonly canUndo = computed(() => (this.historyVersion.value, this.history.canUndo));
  readonly canRedo = computed(() => (this.historyVersion.value, this.history.canRedo));

  readonly vp: Viewport;
  scene: SceneView | null = null;
  tool: Tool;
  private history = new History<Doc>();
  private gestureBase: Doc | null = null;
  private autosave = new Autosave();
  private selectTool: SelectTool;

  constructor(container: HTMLElement) {
    this.vp = new Viewport(container);
    this.selectTool = new SelectTool(this);
    this.tool = this.selectTool;
    new InputRouter(this);
    void this.init();
  }

  private async init() {
    let kernel: Kernel;
    try {
      kernel = await loadKernel();
    } catch (err) {
      console.error(err);
      this.status.value = 'error';
      return;
    }
    const saved = await loadAutosave();
    if (saved) this.doc.value = saved;
    this.scene = new SceneView(kernel);
    this.vp.scene.add(this.scene.root);
    effect(() => this.scene!.sync(this.doc.value));
    effect(() => this.scene!.setSelection(this.selection.value));
    let first = true;
    effect(() => {
      const d = this.doc.value;
      if (first) { first = false; return; }
      if (!this.gestureBase) this.autosave.schedule(d);
    });
    new HandlesOverlay(this);
    this.status.value = 'ready';
    if (saved?.objects.length) this.fitAll(false);
  }

  // ── Document changes ─────────────────────────────────────

  /** One undoable change. */
  commit(next: Doc): void {
    if (next === this.doc.value) return;
    this.history.push(this.doc.value);
    this.doc.value = next;
    this.historyVersion.value++;
  }

  /** Start a multi-step change (a drag) that becomes one undo step. */
  beginGesture(): void {
    this.gestureBase = this.doc.value;
  }

  /** Show an in-progress state of the current gesture. */
  preview(next: Doc): void {
    this.doc.value = next;
  }

  endGesture(): void {
    const base = this.gestureBase;
    this.gestureBase = null;
    if (base && base !== this.doc.value) {
      this.history.push(base);
      this.historyVersion.value++;
      this.autosave.schedule(this.doc.value);
    }
  }

  cancelGesture(): void {
    if (this.gestureBase) this.doc.value = this.gestureBase;
    this.gestureBase = null;
  }

  undo(): void {
    this.tool.cancel();
    this.setTool(this.selectTool);
    const prev = this.history.undo(this.doc.value);
    if (prev) this.restore(prev);
  }

  redo(): void {
    this.tool.cancel();
    this.setTool(this.selectTool);
    const next = this.history.redo(this.doc.value);
    if (next) this.restore(next);
  }

  private restore(d: Doc) {
    batch(() => {
      this.doc.value = d;
      this.selection.value = this.selection.value.filter((id) => findObj(d, id));
      this.historyVersion.value++;
    });
  }

  // ── Selection and actions ────────────────────────────────

  select(ids: string[]): void {
    this.selection.value = ids;
  }

  selectAll(): void {
    this.select(this.doc.value.objects.filter((o) => !o.hidden).map((o) => o.id));
  }

  isLocked(id: string): boolean {
    return !!findObj(this.doc.value, id)?.locked;
  }

  deleteSelection(): void {
    if (!this.selection.value.length) return;
    this.commit(removeObjects(this.doc.value, this.selection.value));
    this.select([]);
  }

  duplicateSelection(): void {
    if (!this.selection.value.length) return;
    // Place the copy beside the original, one grid step apart.
    const width = this.scene?.bounds(this.selection.value).getSize(new THREE.Vector3()).x ?? 20;
    const grid = this.doc.value.settings.grid || 1;
    const step = Math.ceil((width + grid) / grid) * grid;
    const r = duplicate(this.doc.value, this.selection.value, [step, 0, 0]);
    this.commit(r.doc);
    this.select(r.ids);
  }

  /** Apply a change to every selected shape as one undo step. */
  editSelection(fn: (o: ShapeObj) => ShapeObj): void {
    if (!this.selection.value.length) return;
    this.commit(updateObjects(this.doc.value, this.selection.value, (o) => (o.kind === 'group' || o.locked ? o : fn(o))));
  }

  rotateSelection(axis: Axis, deg: number): void {
    this.editSelection((o) => rotateWorld(o, axis, deg));
  }

  /** Grid snap step in mm; 0 turns snapping off. Not an undo step. */
  setGrid(step: number): void {
    const d = this.doc.value;
    this.doc.value = { ...d, settings: { ...d.settings, grid: step } };
  }

  openKeypad(req: KeypadRequest): void {
    this.keypad.value = req;
  }

  escape(): void {
    if (this.keypad.value) {
      this.keypad.value = null;
      return;
    }
    if (this.tool !== this.selectTool) {
      this.tool.cancel();
      this.setTool(this.selectTool);
    } else this.select([]);
  }

  // ── Placing ──────────────────────────────────────────────

  /**
   * Start placing a shape. With a pointer event from a library button, a
   * drag onto the canvas drops it where released; a plain tap waits for a
   * tap on the canvas instead.
   */
  startPlace(kind: ShapeKind, e?: PointerEvent): void {
    if (this.status.value !== 'ready') return;
    if (this.tool instanceof PlaceTool) {
      const same = this.tool.kind === kind;
      this.tool.cancel();
      this.setTool(this.selectTool);
      if (same && !e) return;
    }
    const tool = new PlaceTool(this, kind);
    this.setTool(tool);
    this.select([]);
    this.hint.value = 'Tap where to place it, or drag it from the button';
    if (!e) return;
    const pid = e.pointerId;
    let entered = false;
    const move = (ev: PointerEvent) => {
      if (ev.pointerId !== pid || this.tool !== tool) return;
      const over = this.vp.contains(ev.clientX, ev.clientY);
      entered ||= over;
      tool.showAt(over ? this.vp.local(ev.clientX, ev.clientY) : null);
    };
    const up = (ev: PointerEvent) => {
      if (ev.pointerId !== pid) return;
      window.removeEventListener('pointermove', move, true);
      window.removeEventListener('pointerup', up, true);
      window.removeEventListener('pointercancel', up, true);
      if (this.tool !== tool || !entered) return; // a tap: wait for a canvas tap
      if (ev.type === 'pointercancel' || !this.vp.contains(ev.clientX, ev.clientY) || !tool.commit(this.vp.local(ev.clientX, ev.clientY))) {
        tool.cancel();
        this.setTool(this.selectTool);
      }
    };
    window.addEventListener('pointermove', move, true);
    window.addEventListener('pointerup', up, true);
    window.addEventListener('pointercancel', up, true);
  }

  /** Called by the place tool after it committed a new object. */
  finishPlace(id: string): void {
    this.setTool(this.selectTool);
    this.select([id]);
  }

  private setTool(t: Tool) {
    this.tool = t;
    this.toolId.value = t.id;
    this.placing.value = t instanceof PlaceTool ? t.kind : null;
    if (!(t instanceof PlaceTool)) this.hint.value = '';
    this.scene?.setHover(null);
  }

  // ── Picking ──────────────────────────────────────────────

  /** Nearest object under a canvas pixel. */
  pick(px: [number, number]): { id: string; point: THREE.Vector3 } | null {
    if (!this.scene) return null;
    const hit = this.vp.raycast(px, this.scene.pickables())[0];
    return hit ? { id: hit.object.userData.id as string, point: hit.point } : null;
  }

  /**
   * The surface under a pixel: the first face of an object (ignoring
   * `exclude`), or else the floor. Normal is in world space.
   */
  surfaceAt(px: [number, number], exclude?: ReadonlySet<string>): { point: THREE.Vector3; normal: THREE.Vector3; id: string | null } | null {
    if (this.scene) {
      const objs = this.scene.pickables().filter((m) => !exclude?.has(m.userData.id));
      const hit = this.vp.raycast(px, objs)[0];
      if (hit?.face) {
        const normal = hit.face.normal.clone().transformDirection(hit.object.matrixWorld);
        return { point: hit.point.clone(), normal, id: hit.object.userData.id as string };
      }
    }
    const f = this.floorPoint(px);
    return f ? { point: new THREE.Vector3(...f), normal: new THREE.Vector3(0, 0, 1), id: null } : null;
  }

  /** Height of whatever is directly below a world point (floor = 0). */
  supportBelow(p: THREE.Vector3, exclude?: ReadonlySet<string>): number {
    if (!this.scene) return 0;
    const objs = this.scene.pickables().filter((m) => !exclude?.has(m.userData.id));
    const rc = new THREE.Raycaster(new THREE.Vector3(p.x, p.y, p.z + 0.01), new THREE.Vector3(0, 0, -1));
    const hit = rc.intersectObjects(objs, false)[0];
    return hit ? Math.max(0, hit.point.z) : 0;
  }

  /** Point on the floor (z = 0) under a canvas pixel. */
  floorPoint(px: [number, number]): Vec3 | null {
    const p = this.vp.ray(px).intersectPlane(FLOOR, new THREE.Vector3());
    if (!p || p.distanceTo(this.vp.camera.position) > MAX_FLOOR_DIST) return null;
    return [p.x, p.y, p.z];
  }

  // ── View ─────────────────────────────────────────────────

  /** Frame all objects (or the grid when empty). */
  fitAll(animate = true): void {
    const box = new THREE.Box3();
    if (this.scene) box.setFromObject(this.scene.root);
    if (box.isEmpty()) {
      this.vp.fit([0, 0, 0], HOME_RADIUS, animate);
      return;
    }
    const s = box.getBoundingSphere(new THREE.Sphere());
    this.vp.fit([s.center.x, s.center.y, s.center.z], s.radius, animate);
  }
}
