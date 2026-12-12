import * as THREE from 'three';
import { batch, computed, effect, signal } from '@preact/signals';
import { HOME_RADIUS, Viewport } from './view/viewport';
import { SceneView } from './view/sceneView';
import { HandlesOverlay } from './view/handles';
import { loadKernel, type Kernel } from './geom/kernel';
import type { Vec3 } from './geom/vec';
import { History } from './model/history';
import { DEFAULT_SETTINGS, emptyDoc, type Doc, type Obj, type Settings, type ShapeKind, type ShapeObj } from './model/types';
import {
  alignObjs,
  newId,
  duplicateObjs,
  editLevel,
  groupObjs,
  levelMatrix,
  levelObjects,
  mapIds,
  paint,
  ungroupObjs,
  type AlignAt,
  makeShape,
  nextColor,
  withoutUnusedAssets,
} from './model/doc';
import { boxOf, clean, floorBelowRay, mirrorObj, rotateWorld, worldBox, type Axis } from './geom/transform';
import { InputRouter } from './input/router';
import { screenAxes } from './geom/views';
import { encodeAsset, meshManifold, registerAssets } from './geom/assets';
import { parseSTL, weld, type IndexedMesh } from './io/stl';
import { snap } from './geom/snap';
import { isKept, sectionPlane, type Section } from './geom/section';
import { SelectTool } from './tools/selectTool';
import { PlaceTool } from './tools/placeTool';
import { MeasureTool } from './tools/measureTool';
import { ArrayTool } from './tools/arrayTool';
import { arrayCopies, type ArraySpec } from './model/arrays';
import type { Tool } from './tools/tool';
import {
  Autosave,
  deleteSceneDoc,
  loadSceneDoc,
  loadScenes,
  loadSettings,
  parseDoc,
  saveSceneDoc,
  saveScenes,
  saveSettings,
  type SceneMeta,
} from './io/storage';
import { newerVersion } from './model/validate';
import { download, fileStem, pickFile } from './io/files';
import { levelMeshes } from './geom/evaluate';
import { to3MF, toSTL } from './io/meshFiles';

export interface KeypadRequest {
  title: string;
  value: number;
  unit: string;
  /** Allowed range (inclusive) and whole numbers only; the keypad says so and won't accept other values. */
  min?: number;
  max?: number;
  integer?: boolean;
  /** Called with the typed value; return false to keep the keypad open. */
  // biome-ignore lint/suspicious/noConfusingVoidType: callers are plain edits that return nothing
  onOk(v: number): boolean | void;
}

const FLOOR = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0);
/** Larger imports would make cutting and saving slow on a tablet. */
const MAX_IMPORT_TRIANGLES = 200_000;

/** Set or clear an optional flag, leaving no `false` behind in saved files. */
function setFlag(o: Obj, key: 'hidden' | 'locked', on: boolean): Obj {
  if (!!o[key] === on) return o;
  if (on) return { ...o, [key]: true };
  const { [key]: _, ...rest } = o;
  return rest as Obj;
}
/** Beyond this the floor is too close to the horizon to place on. */
const MAX_FLOOR_DIST = 3000;

/** Application controller: owns the document, history, tools and view. */
export class App {
  readonly doc = signal<Doc>(emptyDoc());
  /** Snap step and hole visibility: preferences, not part of the document or of undo. */
  readonly settings = signal<Settings>({ ...DEFAULT_SETTINGS });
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
    return ids.length === 1 ? (this.levelObjs.value.find((o) => o.id === ids[0]) ?? null) : null;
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
      if (g?.kind !== 'group') break;
      names.push(g.name ?? 'Group');
      objs = g.children;
    }
    return names;
  });
  /** Why snapping is suspended right now (Alt key, pen button, resting finger). */
  readonly snapOff = signal<ReadonlySet<string>>(new Set());
  /** The array being set up (its copies are previewed), or null. */
  readonly arrayDraft = signal<ArraySpec | null>(null);
  private arrayIds: string[] = [];
  private arrayBase: Doc | null = null;
  /** Section view: the plane cutting the scene, or null. View only (not exports). */
  readonly section = signal<Section | null>(null);
  /** Scenes kept in the browser, most recently made first. */
  readonly scenes = signal<SceneMeta[]>([]);
  /** Id of the open scene. */
  readonly currentScene = signal('');
  readonly currentSceneName = computed(() => this.scenes.value.find((s) => s.id === this.currentScene.value)?.name ?? '');
  /** The scenes panel is open. */
  readonly showScenes = signal(false);
  /** Set while a scene is being loaded, so loading it isn't saved back as an edit. */
  private loadingScene = false;
  /** The object list panel is open. */
  readonly showList = signal(false);
  /** Taps add to / remove from the selection (tablet stand-in for Shift). */
  readonly addMode = signal(false);
  /** Box-selection rectangle in canvas pixels while dragging. */
  readonly marquee = signal<{ x0: number; y0: number; x1: number; y1: number } | null>(null);
  private historyVersion = signal(0);
  // History isn't reactive: reading historyVersion makes these recompute.
  readonly canUndo = computed(() => this.historyVersion.value >= 0 && this.history.canUndo);
  readonly canRedo = computed(() => this.historyVersion.value >= 0 && this.history.canRedo);

  readonly vp: Viewport;
  scene: SceneView | null = null;
  private kernel: Kernel | null = null;
  private toastTimer = 0;
  tool: Tool;
  private history = new History<Doc>();
  private gestureBase: Doc | null = null;
  /** A drag (or placement) is in progress: the view may defer slow re-cuts. */
  private gesturing = signal(false);
  private autosave = new Autosave();
  private selectTool: SelectTool;

  constructor(container: HTMLElement) {
    this.vp = new Viewport(container);
    this.selectTool = new SelectTool(this);
    this.tool = this.selectTool;
    new InputRouter(this);
    // "Select more" ends with the selection, so it can't stay on unseen
    // once the context bar (its only switch) disappears.
    effect(() => {
      if (!this.selection.value.length) this.addMode.value = false;
    });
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
    const [{ scenes, current }, prefs] = await Promise.all([loadScenes(), loadSettings()]);
    const stored = await loadSceneDoc(current);
    this.scenes.value = scenes;
    this.currentScene.value = current;
    this.autosave.target = current;
    this.autosave.onSaved = (id) => this.touchScene(id);
    this.autosave.onFailed = () =>
      this.toast("Couldn't save in this browser (its storage may be full). Use Menu › Save file to keep your work.", 8000);
    const saved = this.readStored(current, stored);
    if (saved) this.doc.value = saved.doc;
    // Older versions kept settings in the document: adopt those once.
    const initial = prefs ?? saved?.settings;
    if (initial) this.settings.value = initial;
    this.scene = new SceneView(kernel);
    this.vp.scene.add(this.scene.root);
    effect(() => this.scene!.setShowHoles(this.settings.value.showHoles));
    effect(() => {
      const s = this.section.value;
      const plane = s ? sectionPlane(s) : null;
      this.vp.clipPlane = plane;
      this.scene!.setSection(plane);
    });
    effect(() => this.scene!.sync(this.doc.value, this.path.value, this.gesturing.value));
    let firstSettings = !prefs; // save adopted settings right away
    effect(() => {
      const s = this.settings.value;
      if (!firstSettings) saveSettings(s);
      firstSettings = false;
    });
    effect(() => this.scene!.setSelection(this.selection.value));
    let first = true;
    effect(() => {
      const d = this.doc.value;
      if (first) {
        first = false;
        return;
      }
      if (!this.gestureBase && !this.loadingScene) this.autosave.schedule(d);
    });
    new HandlesOverlay(this);
    this.status.value = 'ready';
    if (saved?.doc.objects.length) this.fitAll(false);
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
    this.gesturing.value = true;
  }

  /** Show an in-progress state of the current gesture. */
  preview(next: Doc): void {
    this.doc.value = next;
  }

  endGesture(): void {
    const base = this.gestureBase;
    this.gestureBase = null;
    batch(() => {
      this.gesturing.value = false;
      if (base && base !== this.doc.value) {
        this.history.push(base);
        this.historyVersion.value++;
        this.autosave.schedule(this.doc.value);
      }
    });
  }

  cancelGesture(): void {
    batch(() => {
      if (this.gestureBase) this.doc.value = this.gestureBase;
      this.gestureBase = null;
      this.gesturing.value = false;
    });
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

  /** Delete the selection, except locked objects. */
  deleteSelection(): void {
    if (!this.selection.value.length) return;
    const set = new Set(this.selection.value);
    const locked = this.selected.filter((o) => o.locked).length;
    this.commitLevel((objs) => objs.filter((o) => !set.has(o.id) || o.locked));
    this.select([]);
    if (locked) this.toast(locked === 1 ? 'A locked object was kept' : `${locked} locked objects were kept`);
  }

  /** Select from the object list: replace, or toggle with `add` (or "Select more"). */
  listSelect(id: string, add: boolean): void {
    const sel = this.selection.value;
    if (add || this.addMode.value) this.select(sel.includes(id) ? sel.filter((s) => s !== id) : [...sel, id]);
    else this.select([id]);
  }

  /** Hide or show objects of the current level (one undo step). Hidden objects leave the selection. */
  setHidden(ids: string[], hidden: boolean): void {
    this.commitLevel((objs) => mapIds(objs, ids, (o) => setFlag(o, 'hidden', hidden)));
    if (hidden) this.select(this.selection.value.filter((id) => !ids.includes(id)));
  }

  /** Lock objects against moving, resizing, editing and deleting, or unlock them (one undo step). */
  setLocked(ids: string[], locked: boolean): void {
    this.commitLevel((objs) => mapIds(objs, ids, (o) => setFlag(o, 'locked', locked)));
  }

  duplicateSelection(): void {
    if (!this.selection.value.length) return;
    // Place the copy beside the original, one grid step apart.
    const width = boxOf(this.selected).getSize(new THREE.Vector3()).x || 20;
    const grid = this.settings.value.grid || 1;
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
    if (g?.kind !== 'group') return;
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

  /** Edit the parts of a group. */
  enterGroup(id: string): void {
    const g = this.levelObjs.value.find((o) => o.id === id);
    if (g?.kind !== 'group') return;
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
    return this.snapOff.value.size ? 0 : this.settings.value.grid;
  }

  /** Suspend snapping for a reason (or resume it). */
  holdSnap(reason: string, off: boolean): void {
    const cur = this.snapOff.value;
    if (cur.has(reason) === off) return;
    const next = new Set(cur);
    if (off) next.add(reason);
    else next.delete(reason);
    this.snapOff.value = next;
  }

  /** Move the selection by a step (grid, or 1 mm with snapping off). */
  nudge(dx: number, dy: number, dz: number, big = false): void {
    const step = (this.settings.value.grid || 1) * (big ? 10 : 1);
    this.editSelection((o) => ({
      ...o,
      pos: [clean(o.pos[0] + dx * step), clean(o.pos[1] + dy * step), clean(o.pos[2] + dz * step)],
    }));
  }

  /**
   * Nudge by screen direction: `right`/`away` steps go along the floor axes
   * closest to screen-right and to straight ahead for the current view.
   */
  nudgeOnScreen(right: number, away: number, up: number, big = false): void {
    const f = this.vp.camera.getWorldDirection(new THREE.Vector3()).transformDirection(this.levelInv.value);
    const ax = screenAxes([f.x, f.y, f.z]);
    const d = [0, 1, 2].map((i) => right * ax.right[i] + away * ax.away[i]);
    this.nudge(d[0], d[1], up, big);
  }

  /** Put the selection down so its lowest point is on the floor. */
  dropToFloor(): void {
    this.setBottom(0);
  }

  /** Move the selection up or down so each object's lowest point is at height z. */
  setBottom(z: number): void {
    this.editSelection((o) => ({ ...o, pos: [o.pos[0], o.pos[1], clean(o.pos[2] + z - worldBox(o).min.z)] }));
  }

  /** Select the objects whose centre lies in a canvas rectangle. */
  selectInRect(x0: number, y0: number, x1: number, y1: number, add: boolean): void {
    const [l, r] = [Math.min(x0, x1), Math.max(x0, x1)];
    const [t, b] = [Math.min(y0, y1), Math.max(y0, y1)];
    const hits = this.levelObjs.value
      .filter((o) => {
        if (o.hidden || (o.mode === 'hole' && !this.settings.value.showHoles)) return false;
        const px = this.project(worldBox(o).getCenter(new THREE.Vector3()));
        return !!px && px[0] >= l && px[0] <= r && px[1] >= t && px[1] <= b;
      })
      .map((o) => o.id);
    this.select(add ? [...new Set([...this.selection.value, ...hits])] : hits);
  }

  /** Grid snap step in mm; 0 turns snapping off. Not an undo step. */
  setGrid(step: number): void {
    this.settings.value = { ...this.settings.value, grid: step };
  }

  setShowHoles(show: boolean): void {
    this.settings.value = { ...this.settings.value, showHoles: show };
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

  // ── Section view ─────────────────────────────────────────

  /** Turn the section view on (across Y, through the middle of the scene) or off. */
  toggleSection(): void {
    if (this.section.value) {
      this.section.value = null;
      return;
    }
    const [min, max] = this.sectionRange('y');
    this.section.value = { axis: 'y', at: clean((min + max) / 2, 1), flip: false };
  }

  /** Change the section; a new axis starts through the middle of the scene. */
  setSection(patch: Partial<Section>): void {
    const s = this.section.value;
    if (!s) return;
    const next = { ...s, ...patch };
    if (patch.axis && patch.axis !== s.axis && patch.at === undefined) {
      const [min, max] = this.sectionRange(patch.axis);
      next.at = clean((min + max) / 2, 1);
    }
    this.section.value = next;
  }

  /** Extent of everything along a world axis, for the section slider. */
  sectionRange(axis: Axis): [number, number] {
    const box = this.scene ? this.scene.allBounds() : new THREE.Box3();
    if (box.isEmpty()) return [-50, 50];
    const i = 'xyz'.indexOf(axis);
    return [Math.floor(box.min.getComponent(i)) - 1, Math.ceil(box.max.getComponent(i)) + 1];
  }

  // ── Arrays ───────────────────────────────────────────────

  /** Start an array of the selection: opens the panel with a live preview. */
  startArray(): void {
    if (this.status.value !== 'ready' || !this.selection.value.length) return;
    this.stopInteraction();
    this.arrayIds = [...this.selection.value];
    this.arrayBase = this.doc.value;
    this.setTool(new ArrayTool(this));
    this.beginGesture();
    this.setArray({ kind: 'line', count: 3, axis: 'x', spacing: this.arraySpacing('x') });
  }

  /** A gap that puts copies side by side along an axis, on the grid. */
  arraySpacing(axis: Axis): number {
    const size = boxOf(this.levelObjs.value.filter((o) => this.arrayIds.includes(o.id)))
      .getSize(new THREE.Vector3())
      .getComponent('xyz'.indexOf(axis));
    const grid = this.settings.value.grid || 1;
    return Math.ceil(((size || 20) + grid) / grid) * grid;
  }

  /**
   * Centre for a circle array: the level's origin (e.g. holes round a plate
   * there), unless the selection stands on it; then beside the selection,
   * far enough out that `count` copies don't overlap.
   */
  arrayCenter(count: number): [number, number] {
    const box = boxOf(this.levelObjs.value.filter((o) => this.arrayIds.includes(o.id)));
    const c = box.getCenter(new THREE.Vector3());
    const gap = Math.max(this.arraySpacing('x'), this.arraySpacing('y'));
    if (Math.hypot(c.x, c.y) >= gap / 2) return [0, 0];
    const grid = this.settings.value.grid || 1;
    const r = Math.ceil(Math.max(gap, (gap * count) / (2 * Math.PI)) / grid) * grid;
    return [clean(c.x - r), clean(c.y)];
  }

  /** Change the array being set up and update the preview. */
  setArray(spec: ArraySpec): void {
    const base = this.arrayBase;
    if (!base) return;
    this.arrayDraft.value = spec;
    this.preview(this.levelEdit(base, (objs) => [...objs, ...arrayCopies(objs, this.arrayIds, spec)]));
  }

  /** Keep the copies (one undo step) and select originals and copies. */
  finishArray(): void {
    const base = this.arrayBase;
    if (!base || !(this.tool instanceof ArrayTool)) return;
    const before = new Set((levelObjects(base, this.path.value) ?? []).map((o) => o.id));
    const copies = this.levelObjs.value.filter((o) => !before.has(o.id)).map((o) => o.id);
    this.endGesture();
    this.arrayDraft.value = null;
    this.arrayBase = null;
    this.setTool(this.selectTool);
    this.select([...this.arrayIds, ...copies]);
  }

  /** Close the array panel without making copies. */
  cancelArray(): void {
    if (!(this.tool instanceof ArrayTool)) return;
    this.tool.cancel();
    this.setTool(this.selectTool);
  }

  /** Drop the array preview (the array tool's cancel). */
  dropArrayPreview(): void {
    if (!this.arrayBase) return;
    this.cancelGesture();
    this.arrayDraft.value = null;
    this.arrayBase = null;
  }

  /** Called by the place tool after it committed a new object. */
  finishPlace(id: string): void {
    this.setTool(this.selectTool);
    this.select([id]);
  }

  /** Close the keypad and stop any tool in progress (before replacing the document). */
  private stopInteraction(): void {
    this.keypad.value = null;
    this.tool.cancel();
    this.setTool(this.selectTool);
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
  surfaceAt(
    px: [number, number],
    exclude?: ReadonlySet<string>,
  ): { point: THREE.Vector3; normal: THREE.Vector3; id: string | null } | null {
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

  /**
   * Height (level z) of whatever is directly below a level point; floor if
   * nothing. With `fromTop`, the highest surface anywhere above or below
   * the point's x/y.
   */
  supportBelow(p: THREE.Vector3, exclude?: ReadonlySet<string>, fromTop = false): number {
    const w = this.toWorld(p);
    let z = 0;
    if (this.scene) {
      const objs = this.scene.pickables().filter((m) => !exclude?.has(m.userData.id));
      const rc = new THREE.Raycaster(new THREE.Vector3(w.x, w.y, fromTop ? 1e5 : w.z + 0.01), new THREE.Vector3(0, 0, -1));
      const hit = rc.intersectObjects(objs, false).find((h) => isKept(this.vp.clipPlane, h.point));
      if (hit) z = Math.max(0, hit.point.z);
    }
    return this.toLevel(new THREE.Vector3(w.x, w.y, z)).z;
  }

  /**
   * Point on the world floor (z = 0) under a canvas pixel, in the level
   * frame. Where the ray misses the floor or meets it too far away (side
   * views), the point below the pointer at the depth of the view's centre.
   */
  floorPoint(px: [number, number]): Vec3 | null {
    const ray = this.vp.ray(px);
    const cam = this.vp.camera.position;
    const maxDist = Math.max(MAX_FLOOR_DIST, 4 * cam.distanceTo(this.vp.controls.target));
    let p = ray.intersectPlane(FLOOR, new THREE.Vector3());
    if (!p || p.distanceTo(cam) > maxDist) {
      const forward = this.vp.camera.getWorldDirection(new THREE.Vector3());
      p = floorBelowRay(ray, forward, this.vp.controls.target);
    }
    return p ? (this.toLevel(p).toArray() as Vec3) : null;
  }

  // ── Files ────────────────────────────────────────────────

  /** Show a short message. */
  toast(msg: string, ms = 2500): void {
    this.hint.value = msg;
    clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => {
      if (this.hint.value === msg) this.hint.value = '';
    }, ms);
  }

  // ── Scenes ───────────────────────────────────────────────

  /**
   * A stored scene as loaded: the parse result, or null. A scene saved by
   * a newer version is left alone (never saved over), with a message.
   */
  private readStored(id: string, stored: Awaited<ReturnType<typeof loadSceneDoc>>) {
    if (stored && 'newer' in stored) {
      this.autosave.block(id);
      queueMicrotask(() =>
        this.toast('This scene was saved by a newer version of SimpleCad. Reload to update; changes here are not saved.', 15000),
      );
      return null;
    }
    if (stored?.skipped) {
      const n = stored.skipped;
      queueMicrotask(() => this.toast(`${n} object${n > 1 ? 's' : ''} could not be read and ${n > 1 ? 'were' : 'was'} left out`, 5000));
    }
    return stored;
  }

  /** Mark a scene as just saved. */
  private touchScene(id: string) {
    this.scenes.value = this.scenes.value.map((s) => (s.id === id ? { ...s, updated: Date.now() } : s));
    void saveScenes(this.scenes.value, this.currentScene.value);
  }

  /** Save the open scene (and its picture) before another one opens. */
  private async leaveScene() {
    this.stopInteraction();
    // The picture is taken now; encoding it may finish after the switch.
    void this.updateThumb();
    await this.autosave.flush();
  }

  /** Show a scene: fresh undo history, top level, nothing selected. */
  private enterScene(id: string, doc: Doc) {
    this.stopInteraction();
    this.autosave.target = id;
    this.loadingScene = true;
    batch(() => {
      this.path.value = [];
      this.selection.value = [];
      this.section.value = null;
      this.doc.value = doc;
      this.currentScene.value = id;
    });
    this.loadingScene = false;
    this.history.clear();
    this.historyVersion.value++;
    void saveScenes(this.scenes.value, id);
    this.fitAll(false);
  }

  private nextSceneName(base = 'Scene'): string {
    const taken = new Set(this.scenes.value.map((s) => s.name));
    if (base !== 'Scene' && !taken.has(base)) return base;
    for (let n = base === 'Scene' ? this.scenes.value.length + 1 : 2; ; n++) {
      const name = `${base} ${n}`;
      if (!taken.has(name)) return name;
    }
  }

  /** Add a scene with a document and open it. */
  private async addScene(name: string, doc: Doc): Promise<void> {
    await this.leaveScene();
    const meta: SceneMeta = { id: newId(), name: this.nextSceneName(name), updated: Date.now() };
    await saveSceneDoc(meta.id, doc);
    this.scenes.value = [meta, ...this.scenes.value];
    this.enterScene(meta.id, doc);
  }

  /** A new, empty scene; the open one stays in the list. */
  async newScene(): Promise<void> {
    await this.addScene('Scene', emptyDoc());
  }

  /** Open a stored scene. */
  async openScene(id: string): Promise<void> {
    if (id === this.currentScene.value || !this.scenes.value.some((s) => s.id === id)) return;
    await this.leaveScene();
    const saved = this.readStored(id, await loadSceneDoc(id));
    this.enterScene(id, saved?.doc ?? emptyDoc());
  }

  renameScene(id: string, name: string): void {
    const n = name.trim();
    if (!n) return;
    this.scenes.value = this.scenes.value.map((s) => (s.id === id ? { ...s, name: n } : s));
    void saveScenes(this.scenes.value, this.currentScene.value);
  }

  /** Copy a scene (it stays closed), right after the original in the list. */
  async duplicateScene(id: string): Promise<void> {
    const src = this.scenes.value.find((s) => s.id === id);
    if (!src) return;
    if (id === this.currentScene.value) await this.autosave.flush();
    const stored = await loadSceneDoc(id);
    if (stored && 'newer' in stored) {
      this.toast('That scene is from a newer version of SimpleCad and cannot be copied here');
      return;
    }
    const copy: SceneMeta = { id: newId(), name: this.nextSceneName(`${src.name} copy`), updated: Date.now(), thumb: src.thumb };
    await saveSceneDoc(copy.id, stored?.doc ?? emptyDoc());
    // By id: entries are replaced (not changed) when a scene is saved meanwhile.
    const list = [...this.scenes.value];
    list.splice(list.findIndex((s) => s.id === id) + 1, 0, copy);
    this.scenes.value = list;
    await saveScenes(list, this.currentScene.value);
  }

  /** Delete a scene for good (the panel asks first). The open one gives way to the next. */
  async deleteScene(id: string): Promise<void> {
    if (!this.scenes.value.some((s) => s.id === id)) return;
    const wasOpen = id === this.currentScene.value;
    if (wasOpen) this.autosave.cancel();
    await deleteSceneDoc(id);
    const rest = this.scenes.value.filter((s) => s.id !== id);
    if (!wasOpen) {
      this.scenes.value = rest;
      await saveScenes(rest, this.currentScene.value);
      return;
    }
    // Open the next scene (or a fresh one), updating the list together with
    // the view so they always match.
    let next = rest[0];
    let doc = emptyDoc();
    if (next) doc = this.readStored(next.id, await loadSceneDoc(next.id))?.doc ?? doc;
    else {
      next = { id: newId(), name: 'Scene 1', updated: Date.now() };
      rest.push(next);
      await saveSceneDoc(next.id, doc);
    }
    // Re-read the list: entries may have been replaced while loading.
    const list = this.scenes.value.filter((s) => s.id !== id);
    if (!list.some((s) => s.id === next.id)) list.push(next);
    this.scenes.value = list;
    this.enterScene(next.id, doc);
  }

  /** Open the scenes panel, with a fresh picture of the open scene. */
  openScenesPanel(): void {
    this.showScenes.value = true;
    void this.updateThumb();
  }

  /**
   * Take a small picture of the open scene for the list. The view is drawn
   * and copied before this returns its promise; encoding finishes later.
   */
  private async updateThumb(): Promise<void> {
    if (this.status.value !== 'ready') return;
    const id = this.currentScene.value;
    try {
      const thumb = await this.picture(0.3);
      this.scenes.value = this.scenes.value.map((s) => (s.id === id ? { ...s, thumb } : s));
      await saveScenes(this.scenes.value, this.currentScene.value);
    } catch {
      /* no picture: fine */
    }
  }

  /** File name for saving and exports: the scene's name, made safe. */
  private fileBase(): string {
    const safe = this.currentSceneName.value.replace(/[\\/:*?"<>|]+/g, '-').trim();
    return safe || fileStem();
  }

  saveFile(): void {
    const json = JSON.stringify(withoutUnusedAssets(this.doc.value), null, 1);
    download(new Blob([json], { type: 'application/json' }), `${this.fileBase()}.simplecad.json`);
  }

  async openFile(file?: File): Promise<void> {
    const f = file ?? (await pickFile('.json,application/json'));
    if (!f) return;
    let data: unknown = null;
    try {
      data = JSON.parse(await f.text());
    } catch {
      /* not JSON */
    }
    const parsed = parseDoc(data);
    if (!parsed) {
      const newer = newerVersion(data);
      this.toast(
        newer !== null ? 'That file is from a newer version of SimpleCad. Reload to update, then open it.' : 'That is not a SimpleCad file',
        5000,
      );
      return;
    }
    // Opened as a new scene named after the file; the open one stays in the list.
    await this.addScene(f.name.replace(/(\.simplecad)?\.json$/i, '') || 'Opened', parsed.doc);
    if (parsed.skipped)
      this.toast(
        `${parsed.skipped} object${parsed.skipped > 1 ? 's' : ''} could not be read and ${parsed.skipped > 1 ? 'were' : 'was'} left out`,
        5000,
      );
  }

  /**
   * Import an STL file as an object, standing on the floor in the middle of
   * the view. It must be a closed, watertight solid (so holes can cut it).
   */
  async importSTL(file?: File): Promise<void> {
    if (!this.kernel) return;
    const f = file ?? (await pickFile('.stl,model/stl'));
    if (!f) return;
    let mesh: IndexedMesh;
    try {
      mesh = weld(parseSTL(await f.arrayBuffer()));
    } catch {
      this.toast('That is not an STL file', 4000);
      return;
    }
    const tris = mesh.indices.length / 3;
    if (!tris) {
      this.toast('That STL file has no triangles', 4000);
      return;
    }
    if (tris > MAX_IMPORT_TRIANGLES) {
      this.toast(`That model has ${tris.toLocaleString()} triangles; up to ${MAX_IMPORT_TRIANGLES.toLocaleString()} can be imported`, 6000);
      return;
    }
    const check = meshManifold(this.kernel, mesh);
    if (!check) {
      this.toast('That model is not a closed solid (it has gaps or loose faces), so it cannot be imported', 6000);
      return;
    }
    check.delete();
    const { id, asset } = encodeAsset(f.name.replace(/\.stl$/i, ''), mesh);
    const r = this.vp.canvas.getBoundingClientRect();
    const at = this.floorPoint([r.width / 2, r.height / 2]) ?? [0, 0, 0];
    const g = this.settings.value.grid;
    const obj: ShapeObj = {
      ...makeShape('mesh', [snap(at[0], g), snap(at[1], g), 0], nextColor(this.levelObjs.value)),
      name: asset.name,
      asset: id,
      params: { w: clean(mesh.size[0], 3), d: clean(mesh.size[1], 3), h: clean(mesh.size[2], 3) },
    };
    this.stopInteraction();
    const base = this.doc.value;
    const next = this.levelEdit(base, (objs) => [...objs, obj]);
    this.commit({ ...next, assets: { ...base.assets, [id]: asset } });
    this.select([obj.id]);
    this.toast(`Imported ${asset.name} (${mesh.size.map((v) => clean(v, 1)).join(' × ')} mm)`);
  }

  /**
   * What an export contains: the selected objects at the top level, or
   * else every visible solid in the scene.
   */
  get exportsSelection(): boolean {
    return this.path.value.length === 0 && this.selection.value.length > 0;
  }

  /** The meshes to export, or null (with a message) if there are none or one can't be built. */
  private exportParts(merge: boolean) {
    if (!this.kernel) return null;
    registerAssets(this.doc.value.assets);
    const only = this.exportsSelection ? this.selection.value : undefined;
    let parts: ReturnType<typeof levelMeshes>;
    try {
      parts = levelMeshes(this.kernel, this.doc.value.objects, only, merge);
    } catch (err) {
      console.error(err);
      this.toast('Could not export: an object could not be built', 5000);
      return null;
    }
    if (!parts.length) {
      this.toast('Nothing to export');
      return null;
    }
    return parts;
  }

  exportSTL(): void {
    const parts = this.exportParts(true);
    if (!parts) return;
    download(new Blob([toSTL(parts.map((p) => p.mesh))], { type: 'model/stl' }), `${this.fileBase()}.stl`);
  }

  export3MF(): void {
    const parts = this.exportParts(false);
    if (!parts) return;
    const data = to3MF(parts.map((p, i) => ({ name: p.obj.name ?? `Part ${i + 1}`, color: p.obj.color, mesh: p.mesh })));
    download(new Blob([data as BlobPart], { type: 'model/3mf' }), `${this.fileBase()}.3mf`);
  }

  /** PNG of the current view, without grid, handles or highlights. */
  async saveImage(): Promise<void> {
    download(await this.picture(2), `${this.fileBase()}.png`);
  }

  /** The current view as a PNG at `scale` × the screen, without grid, handles or highlights. */
  private async picture(scale: number): Promise<Blob> {
    const sel = this.selection.value;
    this.scene?.setSelection([]);
    this.scene?.setHover(null);
    this.scene?.setCleanView(true);
    try {
      return await this.vp.snapshot(scale);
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
