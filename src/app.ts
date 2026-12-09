import * as THREE from 'three';
import { batch, computed, effect, signal } from '@preact/signals';
import { HOME_RADIUS, Viewport } from './view/viewport';
import { SceneView } from './view/sceneView';
import { HandlesOverlay } from './view/handles';
import { loadKernel, type Kernel } from './geom/kernel';
import type { Vec3 } from './geom/vec';
import { History } from './model/history';
import { emptyDoc, type Doc, type Obj, type ShapeKind, type ShapeObj } from './model/types';
import {
  alignObjs, arrayObjs, duplicateObjs, type ArraySpec, editLevel, groupObjs, levelMatrix, levelObjects, mapIds, paint, ungroupObjs, type AlignAt,
} from './model/doc';
import { boxOf, clean, mirrorObj, rotateWorld, worldBox, type Axis } from './geom/transform';
import { InputRouter } from './input/router';
import { SelectTool } from './tools/selectTool';
import { PlaceTool } from './tools/placeTool';
import { MeasureTool } from './tools/measureTool';
import type { Tool } from './tools/tool';
import { Autosave, loadAutosave, parseDoc } from './io/storage';
import { download, fileStem, pickFile } from './io/files';
import { levelMeshes } from './geom/evaluate';
import { to3MF, toSTL } from './io/meshFiles';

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
  /** Group ids from the top level down to the group being edited. */
  readonly path = signal<string[]>([]);
  /** Objects of the level being edited. */
  readonly levelObjs = computed<Obj[]>(() => levelObjects(this.doc.value, this.path.value) ?? []);
  /** Level frame → world, and back. */
  readonly levelMat = computed(() => levelMatrix(this.doc.value, this.path.value));
  readonly levelInv = computed(() => this.levelMat.value.clone().invert());
  /** The selected object when exactly one is selected. */
  readonly selectedObj = computed<Obj | null>(() => {
    const ids = this.selection.value;
    return ids.length === 1 ? this.levelObjs.value.find((o) => o.id === ids[0]) ?? null : null;
  });
  /** The selected shape when exactly one shape is selected. */
  readonly selectedShape = computed<ShapeObj | null>(() => {
    const o = this.selectedObj.value;
    return o && o.kind !== 'group' ? o : null;
  });
  /** Names of the groups being edited, for the breadcrumb. */
  readonly pathNames = computed(() => {
    const names: string[] = [];
    let objs = this.doc.value.objects;
    for (const id of this.path.value) {
      const g = objs.find((o) => o.id === id);
      if (!g || g.kind !== 'group') break;
      names.push(g.name ?? 'Group');
      objs = g.children;
    }
    return names;
  });
  /** Why snapping is suspended right now (Alt key, pen button, resting finger). */
  readonly snapOff = signal<ReadonlySet<string>>(new Set());
  /** Taps add to / remove from the selection (tablet stand-in for Shift). */
  readonly addMode = signal(false);
  /** Box-selection rectangle in canvas pixels while dragging. */
  readonly marquee = signal<{ x0: number; y0: number; x1: number; y1: number } | null>(null);
  /** Array being set up (previewed live), if any. */
  readonly arrayDraft = signal<ArraySpec | null>(null);
  private arraySel: string[] = [];
  private arrayCopies: string[] = [];
  private historyVersion = signal(0);
  readonly canUndo = computed(() => (this.historyVersion.value, this.history.canUndo));
  readonly canRedo = computed(() => (this.historyVersion.value, this.history.canRedo));

  readonly vp: Viewport;
  scene: SceneView | null = null;
  private kernel: Kernel | null = null;
  private toastTimer = 0;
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
    this.kernel = kernel;
    const saved = await loadAutosave();
    if (saved) this.doc.value = saved;
    this.scene = new SceneView(kernel);
    this.vp.scene.add(this.scene.root);
    effect(() => this.scene!.sync(this.doc.value, this.path.value));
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
    this.cancelArray();
    this.tool.cancel();
    this.setTool(this.selectTool);
    const prev = this.history.undo(this.doc.value);
    if (prev) this.restore(prev);
  }

  redo(): void {
    this.cancelArray();
    this.tool.cancel();
    this.setTool(this.selectTool);
    const next = this.history.redo(this.doc.value);
    if (next) this.restore(next);
  }

  private restore(d: Doc) {
    batch(() => {
      this.doc.value = d;
      // Leave groups that no longer exist.
      let path = this.path.value;
      while (path.length && !levelObjects(d, path)) path = path.slice(0, -1);
      if (path !== this.path.value) this.path.value = path;
      const objs = levelObjects(d, path) ?? [];
      this.selection.value = this.selection.value.filter((id) => objs.some((o) => o.id === id));
      this.historyVersion.value++;
    });
  }

  /** A document with one level's object list changed. */
  levelEdit(base: Doc, fn: (objs: Obj[]) => Obj[]): Doc {
    return editLevel(base, this.path.value, fn);
  }

  /** One undoable change to the current level. */
  private commitLevel(fn: (objs: Obj[]) => Obj[]): void {
    this.commit(this.levelEdit(this.doc.value, fn));
  }

  // ── Selection and actions ────────────────────────────────

  select(ids: string[]): void {
    this.selection.value = ids;
  }

  selectAll(): void {
    this.select(this.levelObjs.value.filter((o) => !o.hidden).map((o) => o.id));
  }

  isLocked(id: string): boolean {
    return !!this.levelObjs.value.find((o) => o.id === id)?.locked;
  }

  private get selected(): Obj[] {
    const set = new Set(this.selection.value);
    return this.levelObjs.value.filter((o) => set.has(o.id));
  }

  deleteSelection(): void {
    if (!this.selection.value.length) return;
    const set = new Set(this.selection.value);
    const locked = this.selected.filter((o) => o.locked).map((o) => o.id);
    this.commitLevel((objs) => objs.filter((o) => !set.has(o.id) || o.locked));
    this.select(locked);
    if (locked.length) this.toast('Locked objects were kept');
  }

  /** Change one object of the current level (undoable), even if locked. */
  editObj(id: string, fn: (o: Obj) => Obj): void {
    this.commitLevel((objs) => mapIds(objs, [id], fn));
  }

  rename(id: string, name: string): void {
    const n = name.trim();
    this.editObj(id, (o) => {
      const { name: _old, ...rest } = o;
      return (n ? { ...rest, name: n } : rest) as Obj;
    });
  }

  setHidden(id: string, hidden: boolean): void {
    this.editObj(id, (o) => ({ ...o, hidden }));
    if (hidden) this.select(this.selection.value.filter((s) => s !== id));
  }

  setLocked(id: string, locked: boolean): void {
    this.editObj(id, (o) => ({ ...o, locked }));
  }

  duplicateSelection(): void {
    if (!this.selection.value.length) return;
    // Place the copy beside the original, one grid step apart.
    const width = boxOf(this.selected).getSize(new THREE.Vector3()).x || 20;
    const grid = this.doc.value.settings.grid || 1;
    const step = Math.ceil((width + grid) / grid) * grid;
    let ids: string[] = [];
    this.commitLevel((objs) => {
      const r = duplicateObjs(objs, this.selection.value, [step, 0, 0]);
      ids = r.ids;
      return r.objs;
    });
    this.select(ids);
  }

  /** Apply a change to every selected (unlocked) object as one undo step. */
  editSelection(fn: (o: Obj) => Obj): void {
    if (!this.selection.value.length) return;
    this.commitLevel((objs) => mapIds(objs, this.selection.value, (o) => (o.locked ? o : fn(o))));
  }

  /** Like editSelection, for changes that only make sense on shapes. */
  editShapes(fn: (o: ShapeObj) => ShapeObj): void {
    this.editSelection((o) => (o.kind === 'group' ? o : fn(o)));
  }

  rotateSelection(axis: Axis, deg: number): void {
    this.editSelection((o) => rotateWorld(o, axis, deg));
  }

  /** Mirror each selected object across its own centre. */
  mirrorSelection(axis: Axis): void {
    this.editSelection((o) => mirrorObj(o, axis));
  }

  setColor(color: string): void {
    this.editSelection((o) => paint(o, color));
  }

  /** Make the selection holes, or solids if they all are holes already. */
  toggleHole(): void {
    const sel = this.selected;
    if (!sel.length) return;
    const mode = sel.every((o) => o.mode === 'hole') ? 'solid' : 'hole';
    this.editSelection((o) => ({ ...o, mode }));
  }

  groupSelection(): void {
    let id = '';
    this.commitLevel((objs) => {
      const r = groupObjs(objs, this.selection.value);
      if (!r) return objs;
      id = r.id;
      return r.objs;
    });
    if (id) this.select([id]);
  }

  ungroupSelection(): void {
    const g = this.selectedObj.value;
    if (!g || g.kind !== 'group') return;
    let ids: string[] = [];
    this.commitLevel((objs) => {
      const r = ungroupObjs(objs, g.id);
      if (!r) return objs;
      ids = r.ids;
      return r.objs;
    });
    this.select(ids);
  }

  alignSelection(axis: Axis, at: AlignAt): void {
    this.commitLevel((objs) => alignObjs(objs, this.selection.value, axis, at));
  }

  /** Start setting up an array of the selection (previewed live). */
  openArray(): void {
    const sel = this.selection.value;
    if (!sel.length || this.arrayDraft.value) return;
    const width = boxOf(this.selected).getSize(new THREE.Vector3()).x || 20;
    const grid = this.doc.value.settings.grid || 1;
    const step = Math.ceil((width + grid) / grid) * grid;
    this.arraySel = [...sel];
    this.beginGesture();
    this.setArray({ kind: 'linear', count: 3, step: [step, 0, 0] });
  }

  setArray(spec: ArraySpec): void {
    const base = this.gestureBase;
    if (!base) return;
    this.arrayDraft.value = spec;
    this.preview(this.levelEdit(base, (objs) => {
      const r = arrayObjs(objs, this.arraySel, spec);
      this.arrayCopies = r.ids;
      return r.objs;
    }));
  }

  applyArray(): void {
    if (!this.arrayDraft.value) return;
    this.endGesture();
    this.arrayDraft.value = null;
    this.select([...this.arraySel, ...this.arrayCopies]);
  }

  cancelArray(): void {
    if (!this.arrayDraft.value) return;
    this.cancelGesture();
    this.arrayDraft.value = null;
  }

  /** Edit the parts of a group. */
  enterGroup(id: string): void {
    const g = this.levelObjs.value.find((o) => o.id === id);
    if (!g || g.kind !== 'group') return;
    batch(() => {
      this.path.value = [...this.path.value, id];
      this.selection.value = [];
    });
  }

  /** Back out one level, selecting the group that was being edited. */
  exitGroup(): void {
    const path = this.path.value;
    if (!path.length) return;
    batch(() => {
      this.path.value = path.slice(0, -1);
      this.selection.value = [path[path.length - 1]];
    });
  }

  /** The snap step to use now: 0 while snapping is suspended. */
  grid(): number {
    return this.snapOff.value.size ? 0 : this.doc.value.settings.grid;
  }

  /** Suspend snapping for a reason (or resume it). */
  holdSnap(reason: string, off: boolean): void {
    const cur = this.snapOff.value;
    if (cur.has(reason) === off) return;
    const next = new Set(cur);
    if (off) next.add(reason); else next.delete(reason);
    this.snapOff.value = next;
  }

  /** Move the selection by a step (grid, or 1 mm with snapping off). */
  nudge(dx: number, dy: number, dz: number, big = false): void {
    const step = (this.doc.value.settings.grid || 1) * (big ? 10 : 1);
    this.editSelection((o) => ({
      ...o, pos: [clean(o.pos[0] + dx * step), clean(o.pos[1] + dy * step), clean(o.pos[2] + dz * step)],
    }));
  }

  /** Put the selection down so its lowest point is on the floor. */
  dropToFloor(): void {
    this.editSelection((o) => ({ ...o, pos: [o.pos[0], o.pos[1], clean(o.pos[2] - worldBox(o).min.z)] }));
  }

  /** Select the objects whose centre lies in a canvas rectangle. */
  selectInRect(x0: number, y0: number, x1: number, y1: number, add: boolean): void {
    const [l, r] = [Math.min(x0, x1), Math.max(x0, x1)];
    const [t, b] = [Math.min(y0, y1), Math.max(y0, y1)];
    const hits = this.levelObjs.value.filter((o) => {
      if (o.hidden || (o.mode === 'hole' && !this.doc.value.settings.showHoles)) return false;
      const px = this.project(worldBox(o).getCenter(new THREE.Vector3()));
      return !!px && px[0] >= l && px[0] <= r && px[1] >= t && px[1] <= b;
    }).map((o) => o.id);
    this.select(add ? [...new Set([...this.selection.value, ...hits])] : hits);
  }

  /** Grid snap step in mm; 0 turns snapping off. Not an undo step. */
  setGrid(step: number): void {
    const d = this.doc.value;
    this.doc.value = { ...d, settings: { ...d.settings, grid: step } };
  }

  setShowHoles(show: boolean): void {
    const d = this.doc.value;
    this.doc.value = { ...d, settings: { ...d.settings, showHoles: show } };
  }

  openKeypad(req: KeypadRequest): void {
    this.keypad.value = req;
  }

  escape(): void {
    if (this.keypad.value) {
      this.keypad.value = null;
      return;
    }
    if (this.arrayDraft.value) {
      this.cancelArray();
      return;
    }
    if (this.tool !== this.selectTool) {
      this.tool.cancel();
      this.setTool(this.selectTool);
    } else if (this.selection.value.length) this.select([]);
    else this.exitGroup();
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

  /** Toggle the measure tool. */
  toggleMeasure(): void {
    if (this.status.value !== 'ready') return;
    const on = this.tool instanceof MeasureTool;
    this.tool.cancel();
    this.setTool(on ? this.selectTool : new MeasureTool(this));
    if (!on) this.select([]);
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
    if (!(t instanceof PlaceTool) && !(t instanceof MeasureTool)) this.hint.value = '';
    this.scene?.setHover(null);
  }

  // ── Picking (results are in the current level's frame) ──

  /** World point → level frame. */
  toLevel(p: THREE.Vector3): THREE.Vector3 {
    return p.clone().applyMatrix4(this.levelInv.value);
  }

  /** Level frame point → world. */
  toWorld(p: THREE.Vector3): THREE.Vector3 {
    return p.clone().applyMatrix4(this.levelMat.value);
  }

  /** Screen position of a level-frame point. */
  project(p: THREE.Vector3): [number, number] | null {
    return this.vp.project(this.toWorld(p));
  }

  /** Ray through a pixel, in the level frame. */
  ray(px: [number, number]): THREE.Ray {
    return this.vp.ray(px).applyMatrix4(this.levelInv.value);
  }

  /** Nearest object of the current level under a canvas pixel. */
  pick(px: [number, number]): { id: string; point: THREE.Vector3 } | null {
    if (!this.scene) return null;
    const hit = this.vp.raycast(px, this.scene.pickables())[0];
    return hit ? { id: hit.object.userData.id as string, point: this.toLevel(hit.point) } : null;
  }

  /**
   * The surface under a pixel: the first face of an object (ignoring
   * `exclude`), or else the floor.
   */
  surfaceAt(px: [number, number], exclude?: ReadonlySet<string>): { point: THREE.Vector3; normal: THREE.Vector3; id: string | null } | null {
    if (this.scene) {
      const objs = this.scene.pickables().filter((m) => !exclude?.has(m.userData.id));
      const hit = this.vp.raycast(px, objs)[0];
      if (hit?.face) {
        const normal = hit.face.normal.clone().transformDirection(hit.object.matrixWorld).transformDirection(this.levelInv.value);
        return { point: this.toLevel(hit.point), normal, id: hit.object.userData.id as string };
      }
    }
    const f = this.floorPoint(px);
    if (!f) return null;
    return { point: new THREE.Vector3(...f), normal: new THREE.Vector3(0, 0, 1).transformDirection(this.levelInv.value), id: null };
  }

  /** Height (level z) of whatever is directly below a level point; floor if nothing. */
  supportBelow(p: THREE.Vector3, exclude?: ReadonlySet<string>): number {
    const w = this.toWorld(p);
    let z = 0;
    if (this.scene) {
      const objs = this.scene.pickables().filter((m) => !exclude?.has(m.userData.id));
      const rc = new THREE.Raycaster(new THREE.Vector3(w.x, w.y, w.z + 0.01), new THREE.Vector3(0, 0, -1));
      const hit = rc.intersectObjects(objs, false)[0];
      if (hit) z = Math.max(0, hit.point.z);
    }
    return this.toLevel(new THREE.Vector3(w.x, w.y, z)).z;
  }

  /** Point on the world floor (z = 0) under a canvas pixel, in the level frame. */
  floorPoint(px: [number, number]): Vec3 | null {
    const p = this.vp.ray(px).intersectPlane(FLOOR, new THREE.Vector3());
    if (!p || p.distanceTo(this.vp.camera.position) > MAX_FLOOR_DIST) return null;
    return this.toLevel(p).toArray() as Vec3;
  }

  // ── Files ────────────────────────────────────────────────

  /** Show a short message. */
  toast(msg: string, ms = 2500): void {
    this.hint.value = msg;
    clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => { if (this.hint.value === msg) this.hint.value = ''; }, ms);
  }

  /** Start over with an empty scene (undoable). */
  newScene(): void {
    this.escape();
    batch(() => {
      this.path.value = [];
      this.selection.value = [];
      this.commit({ ...emptyDoc(), settings: this.doc.value.settings });
    });
    this.fitAll();
  }

  saveFile(): void {
    const json = JSON.stringify(this.doc.value, null, 1);
    download(new Blob([json], { type: 'application/json' }), `${fileStem()}.simplecad.json`);
  }

  async openFile(file?: File): Promise<void> {
    const f = file ?? (await pickFile('.json,application/json'));
    if (!f) return;
    let doc: Doc | null = null;
    try {
      doc = parseDoc(JSON.parse(await f.text()));
    } catch { /* not JSON */ }
    if (!doc) {
      this.toast('That is not a SimpleCad file');
      return;
    }
    const d = doc;
    batch(() => {
      this.path.value = [];
      this.selection.value = [];
      this.commit(d);
    });
    this.fitAll();
  }

  /**
   * What an export contains: the selected objects at the top level, or
   * else every visible solid in the scene.
   */
  get exportsSelection(): boolean {
    return this.path.value.length === 0 && this.selection.value.length > 0;
  }

  private exportParts(merge: boolean) {
    if (!this.kernel) return [];
    const only = this.exportsSelection ? this.selection.value : undefined;
    return levelMeshes(this.kernel, this.doc.value.objects, only, merge);
  }

  exportSTL(): void {
    const parts = this.exportParts(true);
    if (!parts.length) return this.toast('Nothing to export');
    download(new Blob([toSTL(parts.map((p) => p.mesh))], { type: 'model/stl' }), `${fileStem()}.stl`);
  }

  export3MF(): void {
    const parts = this.exportParts(false);
    if (!parts.length) return this.toast('Nothing to export');
    const data = to3MF(parts.map((p, i) => ({ name: p.obj.name ?? `Part ${i + 1}`, color: p.obj.color, mesh: p.mesh })));
    download(new Blob([data as BlobPart], { type: 'model/3mf' }), `${fileStem()}.3mf`);
  }

  /** PNG of the current view, without grid, handles or highlights. */
  async saveImage(): Promise<void> {
    const sel = this.selection.value;
    this.scene?.setSelection([]);
    this.scene?.setHover(null);
    this.scene?.setCleanView(true);
    try {
      download(await this.vp.snapshot(2), `${fileStem()}.png`);
    } finally {
      this.scene?.setCleanView(false);
      this.scene?.setSelection(sel);
    }
  }

  // ── View ─────────────────────────────────────────────────

  /** Frame the selection, or everything (or the grid when empty). */
  fitAll(animate = true): void {
    const sel = this.selection.value;
    const box = !this.scene ? new THREE.Box3() : sel.length ? this.scene.bounds(sel) : this.scene.allBounds();
    if (box.isEmpty()) {
      this.vp.fit([0, 0, 0], HOME_RADIUS, animate);
      return;
    }
    const s = box.getBoundingSphere(new THREE.Sphere());
    this.vp.fit([s.center.x, s.center.y, s.center.z], s.radius, animate);
  }
}
