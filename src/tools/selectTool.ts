import * as THREE from 'three';
import type { App } from '../app';
import type { PenEvent, Tool } from './tool';
import { snap } from '../geom/snap';
import { updateObjects } from '../model/doc';
import type { Doc } from '../model/types';
import type { Vec3 } from '../geom/vec';

const DRAG_START_PX = 6;

/**
 * Tap an object to select it (Shift/Ctrl adds or removes), tap empty space
 * to clear. Drag a selected object to slide the selection horizontally;
 * the first object's position snaps to the grid and the rest follow.
 */
export class SelectTool implements Tool {
  readonly id = 'select';
  private press: {
    px: [number, number];
    plane: THREE.Plane;
    start: THREE.Vector3;
    ids: string[];
    base: Doc;
    dragging: boolean;
  } | null = null;

  constructor(private app: App) {}

  down(e: PenEvent): void {
    const hit = this.app.pick(e.px);
    if (!hit) {
      if (!e.shift) this.app.select([]);
      return;
    }
    const sel = this.app.selection.value;
    if (e.shift) {
      this.app.select(sel.includes(hit.id) ? sel.filter((s) => s !== hit.id) : [...sel, hit.id]);
      return;
    }
    if (!sel.includes(hit.id)) this.app.select([hit.id]);
    const ids = this.app.selection.value.filter((id) => !this.app.isLocked(id));
    if (!ids.length) return;
    const plane = new THREE.Plane(new THREE.Vector3(0, 0, 1), -hit.point.z);
    this.press = { px: e.px, plane, start: hit.point.clone(), ids, base: this.app.doc.value, dragging: false };
  }

  move(e: PenEvent): void {
    const p = this.press;
    if (!p) return;
    if (!p.dragging) {
      if (Math.hypot(e.px[0] - p.px[0], e.px[1] - p.px[1]) < DRAG_START_PX) return;
      p.dragging = true;
      this.app.beginGesture();
    }
    const at = this.app.vp.ray(e.px).intersectPlane(p.plane, new THREE.Vector3());
    if (!at) return;
    const lead = p.base.objects.find((o) => o.id === p.ids[0])!;
    const grid = this.app.doc.value.settings.grid;
    const target: Vec3 = [
      snap(lead.pos[0] + at.x - p.start.x, grid),
      snap(lead.pos[1] + at.y - p.start.y, grid),
      lead.pos[2],
    ];
    const dx = target[0] - lead.pos[0];
    const dy = target[1] - lead.pos[1];
    this.app.preview(updateObjects(p.base, p.ids, (o) => ({ ...o, pos: [o.pos[0] + dx, o.pos[1] + dy, o.pos[2]] })));
  }

  up(): void {
    if (this.press?.dragging) this.app.endGesture();
    this.press = null;
  }

  hover(e: PenEvent): void {
    this.app.scene?.setHover(this.app.pick(e.px)?.id ?? null);
  }

  cancel(): void {
    if (this.press?.dragging) this.app.cancelGesture();
    this.press = null;
  }
}
