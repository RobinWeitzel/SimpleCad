import * as THREE from 'three';
import type { App } from '../app';
import type { PenEvent, Tool } from './tool';
import { snap } from '../geom/snap';
import { mapIds } from '../model/doc';
import type { Doc, Obj } from '../model/types';
import { worldBox, clean, facingPlane } from '../geom/transform';

const DRAG_START_PX = 6;
/** Two taps on the same group this close together open it for editing. */
const DOUBLE_TAP_MS = 450;
/** Faces this close to horizontal count as something to stand on. */
const UPWARD = 0.7;
/**
 * Looking this close to level (|view z|), surfaces behind an object are
 * too far away or missing: drag in a plane facing the camera instead.
 */
const GRAZING = 0.25;

interface Move {
  ids: string[];
  /** Only holes are moved: they keep their height instead of resting on what is below. */
  keepHeight: boolean;
  exclude: Set<string>;
  base: Doc;
  lead: Obj;
  /** Lead's bottom height and its lift above its support at the start. */
  bottom: number;
  lift: number;
  /**
   * How the pointer moves the objects: over the surfaces behind them
   * (offset = pointer surface point minus lead position, in X/Y), or in a
   * vertical plane facing the camera through the grabbed point.
   */
  via: { kind: 'surface'; offset: [number, number] } | { kind: 'plane'; plane: THREE.Plane; grab: THREE.Vector3 };
}

/**
 * Tap an object to select it (Shift/Ctrl adds or removes), tap empty space
 * to clear. Drag a selected object to slide the selection over the floor and
 * the tops of other objects: it rests on whatever top face is under the
 * pointer, keeping any height it was lifted by. X/Y snap to the grid.
 */
export class SelectTool implements Tool {
  readonly id = 'select';
  private press: {
    px: [number, number];
    tapId: string;
    /** Null when nothing under the pointer can be moved (locked). */
    move: Move | null;
    dragging: boolean;
  } | null = null;

  private lastTap: { id: string; t: number } | null = null;
  /** Box selection started on empty space. */
  private box: { px: [number, number]; add: boolean; active: boolean } | null = null;

  constructor(private app: App) {}

  /** Upward-facing surface under the pointer (ignoring the dragged objects). */
  private support(px: [number, number], exclude: Set<string>): THREE.Vector3 | null {
    const s = this.app.surfaceAt(px, exclude);
    if (!s || s.normal.z < UPWARD) return null;
    return s.point;
  }

  down(e: PenEvent): void {
    const hit = this.app.pick(e.px);
    const add = e.shift || this.app.addMode.value;
    if (!hit) {
      // Empty space: a tap clears the selection, a drag selects a box.
      this.box = { px: e.px, add, active: false };
      return;
    }
    const sel = this.app.selection.value;
    if (add) {
      this.app.select(sel.includes(hit.id) ? sel.filter((s) => s !== hit.id) : [...sel, hit.id]);
      return;
    }
    if (!sel.includes(hit.id)) this.app.select([hit.id]);
    // Always record the press, so a tap (and double tap) works even where
    // nothing can be dragged.
    this.press = { px: e.px, tapId: hit.id, move: this.startMove(e.px, hit.id, hit.point), dragging: false };
  }

  private startMove(px: [number, number], hitId: string, hitPoint: THREE.Vector3): Move | null {
    const ids = this.app.selection.value.filter((id) => !this.app.isLocked(id));
    const lead = this.app.levelObjs.value.find((o) => o.id === (ids.includes(hitId) ? hitId : ids[0]));
    if (!lead) return null;
    const exclude = new Set(ids);
    const wb = worldBox(lead);
    const below = this.app.supportBelow(wb.getCenter(new THREE.Vector3()).setZ(wb.min.z), exclude);
    const dir = this.app.ray(px).direction;
    const s = Math.abs(dir.z) < GRAZING ? null : this.support(px, exclude);
    let via: Move['via'];
    if (s) via = { kind: 'surface', offset: [s.x - lead.pos[0], s.y - lead.pos[1]] };
    else {
      const plane = facingPlane(dir, hitPoint);
      if (!plane) return null;
      via = { kind: 'plane', plane, grab: hitPoint.clone() };
    }
    // Holes usually reach into what they cut: setting them down on top
    // would stop the cut, so they slide at their height.
    const keepHeight = this.app.levelObjs.value.filter((o) => exclude.has(o.id)).every((o) => o.mode === 'hole');
    return { ids, exclude, base: this.app.doc.value, lead, bottom: wb.min.z, lift: Math.max(0, wb.min.z - below), via, keepHeight };
  }

  move(e: PenEvent): void {
    const bx = this.box;
    if (bx) {
      if (!bx.active && Math.hypot(e.px[0] - bx.px[0], e.px[1] - bx.px[1]) < DRAG_START_PX) return;
      bx.active = true;
      this.app.marquee.value = { x0: bx.px[0], y0: bx.px[1], x1: e.px[0], y1: e.px[1] };
      return;
    }
    const p = this.press;
    const m = p?.move;
    if (!p || !m) return;
    if (!p.dragging) {
      if (Math.hypot(e.px[0] - p.px[0], e.px[1] - p.px[1]) < DRAG_START_PX) return;
      p.dragging = true;
      this.app.beginGesture();
    }
    const grid = this.app.grid();
    const lead = m.lead;
    let dx: number, dy: number, dz: number;
    if (m.via.kind === 'surface') {
      const s = this.support(e.px, m.exclude);
      if (!s) return; // over a wall: stay put until a top face or the floor
      dx = snap(s.x - m.via.offset[0], grid) - lead.pos[0];
      dy = snap(s.y - m.via.offset[1], grid) - lead.pos[1];
      dz = m.keepHeight ? 0 : s.z + m.lift - m.bottom;
    } else {
      // Slide sideways with the pointer; rest on the highest top below.
      const q = this.app.ray(e.px).intersectPlane(m.via.plane, new THREE.Vector3());
      if (!q) return;
      dx = snap(lead.pos[0] + q.x - m.via.grab.x, grid) - lead.pos[0];
      dy = snap(lead.pos[1] + q.y - m.via.grab.y, grid) - lead.pos[1];
      const c = worldBox(lead).getCenter(new THREE.Vector3());
      c.x += dx;
      c.y += dy;
      dz = m.keepHeight ? 0 : this.app.supportBelow(c, m.exclude, true) + m.lift - m.bottom;
    }
    const ids = m.ids;
    this.app.preview(
      this.app.levelEdit(m.base, (objs) =>
        mapIds(objs, ids, (o) => ({
          ...o,
          pos: [clean(o.pos[0] + dx), clean(o.pos[1] + dy), clean(o.pos[2] + dz, 4)],
        })),
      ),
    );
  }

  up(e: PenEvent): void {
    const bx = this.box;
    if (bx) {
      this.box = null;
      this.app.marquee.value = null;
      if (bx.active) this.app.selectInRect(bx.px[0], bx.px[1], e.px[0], e.px[1], bx.add);
      else if (!bx.add) this.app.select([]);
      return;
    }
    const p = this.press;
    this.press = null;
    if (!p) return;
    if (p.dragging) {
      this.app.endGesture();
      this.lastTap = null;
      return;
    }
    // Double tap on a group: edit its parts.
    const now = performance.now();
    const last = this.lastTap;
    this.lastTap = { id: p.tapId, t: now };
    const obj = this.app.levelObjs.value.find((o) => o.id === p.tapId);
    if (last && last.id === p.tapId && now - last.t < DOUBLE_TAP_MS && obj?.kind === 'group') {
      this.lastTap = null;
      this.app.enterGroup(obj.id);
    }
  }

  hover(e: PenEvent): void {
    this.app.scene?.setHover(this.app.pick(e.px)?.id ?? null);
  }

  cancel(): void {
    if (this.press?.dragging) this.app.cancelGesture();
    this.press = null;
    this.box = null;
    this.app.marquee.value = null;
  }
}
