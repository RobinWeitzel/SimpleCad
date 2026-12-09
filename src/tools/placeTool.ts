import type { App } from '../app';
import type { PenEvent, Tool } from './tool';
import type { ShapeKind } from '../model/types';
import { makeShape, nextColor } from '../model/doc';
import { snap } from '../geom/snap';
import { clean, rotForNormal } from '../geom/transform';
import { SHAPES, SINK_OVERSHOOT, defaultParams, shapeSize } from '../model/shapes';
import type { Vec3 } from '../geom/vec';

/** Snap the in-plane coordinates of a point on an axis-aligned face. */
export function snapOnFace(p: Vec3, n: Vec3, grid: number): Vec3 {
  const out = [...p] as Vec3;
  const axis = n.findIndex((c) => Math.abs(c) > 0.999);
  for (let i = 0; i < 3; i++) {
    if (axis === -1) out[i] = clean(p[i], 3);
    else if (i !== axis) out[i] = snap(p[i], grid);
    else out[i] = clean(p[i], 3);
  }
  return out;
}

/**
 * Places a new shape. A ghost follows the pointer and stands on the surface
 * under it — the floor or any face of another object, turned to face out.
 * Releasing or tapping on the canvas drops it there.
 *
 * Started either by tapping a library button (then tap the canvas) or by
 * dragging from the button straight onto the canvas.
 */
export class PlaceTool implements Tool {
  readonly id = 'place';
  private id_ = '';
  private color: string;
  private base;

  constructor(private app: App, readonly kind: ShapeKind) {
    this.base = app.doc.value;
    this.color = nextColor(this.base);
    app.beginGesture();
  }

  /** Where the shape would land for a canvas pixel, or null. */
  private spot(px: [number, number]): { pos: Vec3; rot: Vec3 } | null {
    const s = this.app.surfaceAt(px, new Set([this.id_])); // not the ghost itself
    if (!s) return null;
    const n = s.normal.toArray() as Vec3;
    const upright = s.normal.z > 0.999;
    let pos = snapOnFace(s.point.toArray() as Vec3, n, this.app.grid());
    // Hole shapes go into the face, their top just above it.
    if (SHAPES[this.kind].sink) {
      const depth = shapeSize(this.kind, defaultParams(this.kind))[2] - SINK_OVERSHOOT;
      pos = pos.map((v, i) => clean(v - n[i] * depth, 4)) as Vec3;
    }
    return { pos, rot: upright ? [0, 0, 0] : rotForNormal(n) };
  }

  /** Move the ghost; null removes it. */
  showAt(px: [number, number] | null): void {
    const at = px && this.spot(px);
    if (!at) {
      this.app.preview(this.base);
      return;
    }
    const shape = makeShape(this.kind, at.pos, this.color);
    shape.rot = at.rot;
    if (this.id_) shape.id = this.id_;
    this.id_ = shape.id;
    this.app.preview(this.app.levelEdit(this.base, (objs) => [...objs, shape]));
  }

  /** Drop the ghost if it is on a surface. Returns whether it was placed. */
  commit(px: [number, number]): boolean {
    this.showAt(px);
    if (this.app.doc.value === this.base) return false;
    this.app.endGesture();
    this.app.finishPlace(this.id_);
    return true;
  }

  down(e: PenEvent): void { this.showAt(e.px); }
  move(e: PenEvent): void { this.showAt(e.px); }
  up(e: PenEvent): void { this.commit(e.px); }
  hover(e: PenEvent): void { this.showAt(e.px); }

  cancel(): void {
    this.app.cancelGesture();
  }
}
