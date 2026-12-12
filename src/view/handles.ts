import * as THREE from 'three';
import { effect } from '@preact/signals';
import type { App } from '../app';
import { SHAPES, normalizeParams } from '../model/shapes';
import { mapIds } from '../model/doc';
import type { Obj, ShapeObj } from '../model/types';
import { snap } from '../geom/snap';
import {
  closestOnLine,
  extents,
  localBox,
  objMatrix,
  quatFromRot,
  resize,
  rotateWorld,
  worldBox,
  clean,
  type Axis,
} from '../geom/transform';
import { fmt } from '../ui/expr';

const DRAG_PX = 4;
const ROT_SNAP = 15;
const LIFT_OFFSET_PX = 56;
const ROT_OFFSET_PX = 34;
const LABEL_PUSH_PX = 22;
/** Handles whose direction is within ~14° of the line of sight are hidden. */
const END_ON = 0.97;

type HandleKind = 'size' | 'lift' | 'spin';

interface HandleDef {
  id: string;
  kind: HandleKind;
  axis?: Axis;
  side?: 1 | -1;
}

const SIZE_HANDLES: HandleDef[] = [
  { id: 'x+', kind: 'size', axis: 'x', side: 1 },
  { id: 'x-', kind: 'size', axis: 'x', side: -1 },
  { id: 'y+', kind: 'size', axis: 'y', side: 1 },
  { id: 'y-', kind: 'size', axis: 'y', side: -1 },
  { id: 'z+', kind: 'size', axis: 'z', side: 1 },
];
const ALL_HANDLES: HandleDef[] = [...SIZE_HANDLES, { id: 'lift', kind: 'lift' }, { id: 'spin', kind: 'spin' }];

const ICON_LIFT =
  '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M12 19V5M5 12l7-7 7 7"/></svg>';
const ICON_SPIN =
  '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12a9 9 0 1 1-3-6.7L21 8"/><path d="M21 3v5h-5"/></svg>';

interface Drag {
  def: HandleDef;
  pointerId: number;
  start: [number, number];
  base: ReturnType<App['doc']['peek']>;
  obj: Obj;
  moved: boolean;
  /** size / lift: the line being dragged along and the start parameter */
  line?: { p: THREE.Vector3; d: THREE.Vector3; t0: number };
  /** spin: pivot and start angle on the horizontal plane */
  spin?: { pivot: THREE.Vector3; plane: THREE.Plane; a0: number };
}

/** A dimension label: which parameter it edits and which box edge it sits on. */
interface LabelDef {
  key: string;
  text: (o: ShapeObj) => string;
  edge: 'x' | 'y' | 'z';
}

/** Does the object hang down from its origin (its height handle is at the bottom)? */
const hangs = (o: Obj) => o.kind !== 'group' && !!SHAPES[o.kind].hangs;

function labelsFor(o: ShapeObj): LabelDef[] {
  const def = SHAPES[o.kind];
  const a = def.axes;
  const text =
    (key: string, prefix = '') =>
    (x: ShapeObj) => {
      const v = normalizeParams(x.kind, x.params)[key];
      return def.dimText ? def.dimText(key, Number(fmt(v))) : prefix + fmt(v);
    };
  const out: LabelDef[] = [];
  if (a.x === a.y) {
    out.push({ key: a.x, text: text(a.x, o.kind === 'prism' ? '' : 'Ø '), edge: 'x' });
  } else {
    out.push({ key: a.x, text: text(a.x), edge: 'x' });
    out.push({ key: a.y, text: text(a.y), edge: 'y' });
  }
  if (a.z !== a.x) out.push({ key: a.z, text: text(a.z), edge: 'z' });
  return out;
}

const LABEL_W = 52;
const LABEL_H = 28;

/**
 * On-canvas handles for the selected shape: a dot on each side to resize
 * from that side, one on top for height, an arrow to lift and a turn handle
 * to spin about the vertical. Dimension labels sit on the edges. Tapping a
 * handle or label opens the keypad for its value.
 */
export class HandlesOverlay {
  private layer: HTMLDivElement;
  private els = new Map<string, HTMLDivElement>();
  private labels: HTMLButtonElement[] = [];
  private readout: HTMLDivElement;
  private drag: Drag | null = null;

  constructor(private app: App) {
    this.layer = document.createElement('div');
    this.layer.className = 'handles';
    app.vp.container.appendChild(this.layer);
    for (const def of ALL_HANDLES) {
      const el = document.createElement('div');
      el.className = `handle handle-${def.kind}`;
      el.dataset.handle = def.id;
      if (def.kind === 'lift') el.innerHTML = ICON_LIFT;
      if (def.kind === 'spin') el.innerHTML = ICON_SPIN;
      el.addEventListener('pointerdown', (e) => this.onDown(e, def));
      el.addEventListener('pointermove', (e) => this.onMove(e));
      el.addEventListener('pointerup', (e) => this.onUp(e));
      el.addEventListener('pointercancel', (e) => this.onUp(e, true));
      this.layer.appendChild(el);
      this.els.set(def.id, el);
    }
    this.readout = document.createElement('div');
    this.readout.className = 'readout';
    this.layer.appendChild(this.readout);
    app.vp.onFrame(() => this.layout());
    // Labels are rebuilt when the selected shape changes kind.
    let kind = '';
    effect(() => {
      const o = app.selectedShape.value;
      const k = o ? o.kind : '';
      if (k !== kind) {
        kind = k;
        this.buildLabels(o);
      }
    });
  }

  private target(): Obj | null {
    const o = this.app.selectedObj.value;
    if (!o || o.locked || o.hidden || this.app.toolId.value !== 'select') return null;
    return o;
  }

  private buildLabels(o: ShapeObj | null) {
    for (const l of this.labels) l.remove();
    this.labels = [];
    if (!o) return;
    for (const def of labelsFor(o)) {
      const el = document.createElement('button');
      el.className = 'dim-label';
      el.dataset.param = def.key;
      el.addEventListener('click', () => this.editParam(def.key));
      this.layer.appendChild(el);
      this.labels.push(el);
    }
  }

  // ── Layout every frame ───────────────────────────────────

  private layout() {
    const o = this.target();
    this.layer.style.display = o ? '' : 'none';
    if (!o) return;
    const vp = this.app.vp;
    const app = this.app;
    const cam = app.toLevel(vp.camera.position);
    const project = (p: THREE.Vector3) => app.project(p);
    const m = objMatrix(o);
    const b = localBox(o);
    const w = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z).applyMatrix4(m);
    const center = b.getCenter(new THREE.Vector3()).applyMatrix4(m);
    const centerPx = project(center);
    const midZ = (b.min.z + b.max.z) / 2;
    const place = (el: HTMLElement, px: [number, number] | null) => {
      el.style.display = px ? '' : 'none';
      if (px) el.style.transform = `translate(${px[0]}px, ${px[1]}px) translate(-50%, -50%)`;
    };
    /** Screen point pushed away from the object's centre by `dist` px. */
    const outward = (px: [number, number] | null, dist: number): [number, number] | null => {
      if (!px || !centerPx) return null;
      const dx = px[0] - centerPx[0],
        dy = px[1] - centerPx[1];
      const l = Math.hypot(dx, dy) || 1;
      return [px[0] + (dx / l) * dist, px[1] + (dy / l) * dist];
    };
    /** Does the face through p with outward direction dir face the camera? */
    const facing = (p: THREE.Vector3) => p.clone().sub(center).dot(cam.clone().sub(p)) > 0;
    /**
     * Does a direction point (almost) at the camera? A handle dragged along
     * it can't move, and it would sit over the object's middle, where a
     * press should grab the object itself (e.g. height in the top view).
     */
    const viewDir = cam.clone().sub(center).normalize();
    const endOn = (dir: THREE.Vector3) => Math.abs(dir.clone().normalize().dot(viewDir)) > END_ON;

    const sizeAt: Record<string, THREE.Vector3> = {
      'x+': w(b.max.x, 0, midZ),
      'x-': w(b.min.x, 0, midZ),
      'y+': w(0, b.max.y, midZ),
      'y-': w(0, b.min.y, midZ),
      // Shapes that hang from their origin grow downward: handle at the bottom.
      'z+': w(0, 0, hangs(o) ? b.min.z : b.max.z),
    };
    const shape = o.kind === 'group' ? null : o;
    for (const [id, p] of Object.entries(sizeAt)) {
      const show = !!shape && ((facing(p) && !endOn(p.clone().sub(center))) || this.drag?.def.id === id);
      place(this.els.get(id)!, show ? project(p) : null);
    }

    // Lift arrow: a fixed screen distance above the top of the world box.
    const wb = worldBox(o);
    const top = new THREE.Vector3(center.x, center.y, wb.max.z);
    const lift = !endOn(new THREE.Vector3(0, 0, 1)) || this.drag?.def.id === 'lift';
    place(this.els.get('lift')!, lift ? project(top.clone().setZ(top.z + vp.pixelSize(app.toWorld(top)) * LIFT_OFFSET_PX)) : null);

    // Bottom corners and vertical edges on screen, to keep things apart.
    const corners = [
      [b.min.x, b.min.y],
      [b.max.x, b.min.y],
      [b.max.x, b.max.y],
      [b.min.x, b.max.y],
    ]
      .map(([x, y]) => ({ x, y, px: project(w(x, y, b.min.z)) }))
      .filter((c): c is { x: number; y: number; px: [number, number] } => !!c.px);
    // Spin handle: just outside the left-most bottom corner.
    const left = corners.reduce((a, c) => (c.px[0] < a.px[0] ? c : a), corners[0]);
    place(this.els.get('spin')!, left ? outward(left.px, ROT_OFFSET_PX) : null);

    // Labels: width/depth on the bottom edges nearest the camera, height on
    // the right-most vertical edge.
    const nearY = w(0, b.min.y, 0).distanceTo(cam) < w(0, b.max.y, 0).distanceTo(cam) ? b.min.y : b.max.y;
    const nearX = w(b.min.x, 0, 0).distanceTo(cam) < w(b.max.x, 0, 0).distanceTo(cam) ? b.min.x : b.max.x;
    const right = corners.reduce((a, c) => (c.px[0] > a.px[0] ? c : a), corners[0]);
    const placed: [number, number][] = [];
    (shape ? labelsFor(shape) : []).forEach((def, i) => {
      const el = this.labels[i];
      if (!el) return;
      let px: [number, number] | null;
      if (def.edge === 'x') px = outward(project(w(0, nearY, b.min.z)), LABEL_PUSH_PX);
      else if (def.edge === 'y') px = outward(project(w(nearX, 0, b.min.z)), LABEL_PUSH_PX);
      else {
        const e = right && project(w(right.x, right.y, midZ));
        px = e ? [e[0] + LABEL_W / 2 + 10, e[1]] : null;
      }
      // Nudge down past labels already placed.
      for (let k = 0; px && k < 4; k++) {
        const hit = placed.find((q) => Math.abs(q[0] - px![0]) < LABEL_W && Math.abs(q[1] - px![1]) < LABEL_H);
        if (!hit) break;
        px = [px[0], hit[1] + LABEL_H + 2];
      }
      if (px) placed.push(px);
      place(el, px);
      el.textContent = def.text(shape!);
      el.classList.toggle('active', this.drag?.def.axis !== undefined && SHAPES[shape!.kind].axes[this.drag.def.axis] === def.key);
    });

    // Live readout for lift and spin.
    const d = this.drag;
    if (d?.moved && (d.def.kind === 'lift' || d.def.kind === 'spin')) {
      const el = this.els.get(d.def.id)!;
      this.readout.style.display = '';
      this.readout.style.transform = el.style.transform;
      this.readout.textContent = d.def.kind === 'lift' ? `Bottom ${fmt(worldBox(o).min.z)} mm` : `${fmt(o.rot[2])}°`;
    } else this.readout.style.display = 'none';
  }

  // ── Dragging ─────────────────────────────────────────────

  private onDown(e: PointerEvent, def: HandleDef) {
    const o = this.target();
    if (!o || (e.pointerType === 'mouse' && e.button !== 0) || this.drag) return;
    e.preventDefault();
    e.stopPropagation();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    const vp = this.app.vp;
    const px = vp.local(e.clientX, e.clientY);
    const ray = this.app.ray(px);
    const drag: Drag = { def, pointerId: e.pointerId, start: px, base: this.app.doc.value, obj: o, moved: false };
    const m = objMatrix(o);
    if (def.kind === 'size' && o.kind !== 'group') {
      const side = def.axis === 'z' && hangs(o) ? -1 : def.side!;
      const dir = new THREE.Vector3().setComponent('xyz'.indexOf(def.axis!), side).applyQuaternion(quatFromRot(o.rot));
      const p = new THREE.Vector3(0, 0, 0).applyMatrix4(m);
      const t0 = closestOnLine(p, dir, ray);
      if (t0 !== null) drag.line = { p, d: dir, t0 };
    } else if (def.kind === 'lift') {
      const p = worldBox(o).getCenter(new THREE.Vector3());
      const d = new THREE.Vector3(0, 0, 1);
      const t0 = closestOnLine(p, d, ray);
      if (t0 !== null) drag.line = { p, d, t0 };
    } else {
      const wb = worldBox(o);
      const pivot = wb.getCenter(new THREE.Vector3());
      const plane = new THREE.Plane(new THREE.Vector3(0, 0, 1), -wb.min.z);
      const hit = ray.intersectPlane(plane, new THREE.Vector3());
      if (hit) drag.spin = { pivot, plane, a0: Math.atan2(hit.y - pivot.y, hit.x - pivot.x) };
    }
    this.drag = drag;
  }

  private onMove(e: PointerEvent) {
    const d = this.drag;
    if (!d || e.pointerId !== d.pointerId) return;
    e.stopPropagation();
    const vp = this.app.vp;
    const px = vp.local(e.clientX, e.clientY);
    if (!d.moved) {
      if (Math.hypot(px[0] - d.start[0], px[1] - d.start[1]) < DRAG_PX) return;
      d.moved = true;
      this.app.beginGesture();
    }
    const grid = this.app.grid();
    const ray = this.app.ray(px);
    const o = d.obj;
    let next: Obj | null = null;
    if (d.def.kind === 'size' && d.line && o.kind !== 'group') {
      const t = closestOnLine(d.line.p, d.line.d, ray);
      if (t === null) return;
      const axis = d.def.axis!;
      const size0 = extents(o)['xyz'.indexOf(axis)];
      const step = grid > 0 ? grid : 0.1;
      const size = Math.max(step, snap(size0 + t - d.line.t0, step));
      next = resize(o, axis, d.def.side!, size);
    } else if (d.def.kind === 'lift' && d.line) {
      const t = closestOnLine(d.line.p, d.line.d, ray);
      if (t === null) return;
      // Snap the bottom (what the readout shows), not the base centre,
      // which differs for tipped-over shapes.
      const bottom = worldBox(o).min.z;
      const z = grid > 0 ? snap(bottom + t - d.line.t0, grid) : clean(bottom + t - d.line.t0, 2);
      next = { ...o, pos: [o.pos[0], o.pos[1], clean(o.pos[2] + z - bottom)] };
    } else if (d.def.kind === 'spin' && d.spin) {
      const hit = ray.intersectPlane(d.spin.plane, new THREE.Vector3());
      if (!hit) return;
      const a = Math.atan2(hit.y - d.spin.pivot.y, hit.x - d.spin.pivot.x);
      let deg = ((a - d.spin.a0) * 180) / Math.PI;
      deg = Math.round(deg / ROT_SNAP) * ROT_SNAP;
      next = rotateWorld(o, 'z', deg);
    }
    if (next) {
      const n = next;
      this.app.preview(this.app.levelEdit(d.base, (objs) => mapIds(objs, [o.id], () => n)));
    }
  }

  private onUp(e: PointerEvent, cancelled = false) {
    const d = this.drag;
    if (!d || e.pointerId !== d.pointerId) return;
    e.stopPropagation();
    this.drag = null;
    if (d.moved) {
      if (cancelled) this.app.cancelGesture();
      else this.app.endGesture();
      return;
    }
    if (cancelled) return;
    // A tap: type the value instead.
    const o = d.obj;
    if (d.def.kind === 'size') {
      if (o.kind !== 'group') this.editParam(SHAPES[o.kind].axes[d.def.axis!]);
    } else if (d.def.kind === 'lift') {
      this.app.openKeypad({
        title: 'Bottom above floor',
        value: clean(worldBox(o).min.z, 4),
        unit: 'mm',
        onOk: (v) => this.app.setBottom(v),
      });
    } else {
      this.app.openKeypad({
        title: 'Turn by',
        value: 90,
        unit: '°',
        onOk: (v) => this.app.rotateSelection('z', v),
      });
    }
  }

  private editParam(key: string) {
    const o = this.app.selectedShape.value;
    if (!o) return;
    const def = SHAPES[o.kind].params.find((p) => p.key === key)!;
    this.app.openKeypad({
      title: `${SHAPES[o.kind].label} ${def.label.toLowerCase()}`,
      value: o.params[key],
      unit: def.unit ?? 'mm',
      min: def.min,
      max: def.max,
      integer: def.integer,
      onOk: (v) => this.app.editShapes((x) => ({ ...x, params: { ...x.params, [key]: clean(v) } })),
    });
  }
}
