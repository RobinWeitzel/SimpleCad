import * as THREE from 'three';
import type { App } from '../app';
import type { PenEvent, Tool } from './tool';
import { snap } from '../geom/snap';
import { mapIds } from '../model/doc';
import type { Doc, Obj } from '../model/types';
import { worldBox, clean } from '../geom/transform';

const DRAG_START_PX = 6;
/** Two taps on the same group this close together open it for editing. */
const DOUBLE_TAP_MS = 450;
/** Faces this close to horizontal count as something to stand on. */
const UPWARD = 0.7;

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
    ids: string[];
    exclude: Set<string>;
    base: Doc;
    lead: Obj;
    tapId: string;
    /** Lead's bottom height and its lift above its support at the start. */
    bottom: number;
    lift: number;
    /** Pointer surface point minus lead position, in X/Y. */
    offset: [number, number];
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
    const ids = this.app.selection.value.filter((id) => !this.app.isLocked(id));
    const doc = this.app.doc.value;
    const lead = this.app.levelObjs.value.find((o) => o.id === (ids.includes(hit.id) ? hit.id : ids[0]));
    if (!lead) return;
    const exclude = new Set(ids);
    const s = this.support(e.px, exclude);
    if (!s) return;
    const wb = worldBox(lead);
    const below = this.app.supportBelow(wb.getCenter(new THREE.Vector3()).setZ(wb.min.z), exclude);
    this.press = {
      px: e.px, ids, exclude, base: doc, lead, tapId: hit.id,
      bottom: wb.min.z, lift: Math.max(0, wb.min.z - below),
      offset: [s.x - lead.pos[0], s.y - lead.pos[1]],
      dragging: false,
    };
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
    if (!p) return;
    if (!p.dragging) {
      if (Math.hypot(e.px[0] - p.px[0], e.px[1] - p.px[1]) < DRAG_START_PX) return;
      p.dragging = true;
      this.app.beginGesture();
    }
    const s = this.support(e.px, p.exclude);
    if (!s) return; // over a wall: stay put until a top face or the floor
    const grid = this.app.grid();
    const lead = p.lead;
    const dx = snap(s.x - p.offset[0], grid) - lead.pos[0];
    const dy = snap(s.y - p.offset[1], grid) - lead.pos[1];
    const dz = s.z + p.lift - p.bottom;
    this.app.preview(this.app.levelEdit(p.base, (objs) => mapIds(objs, p.ids, (o) => ({
      ...o, pos: [clean(o.pos[0] + dx), clean(o.pos[1] + dy), clean(o.pos[2] + dz, 4)],
    }))));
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
