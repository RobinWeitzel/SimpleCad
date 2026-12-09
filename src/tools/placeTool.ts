import type { App } from '../app';
import type { PenEvent, Tool } from './tool';
import type { ShapeKind } from '../model/types';
import { addObjects, makeShape, nextColor } from '../model/doc';
import { snap } from '../geom/snap';
import type { Vec3 } from '../geom/vec';

/**
 * Places a new shape. A ghost follows the pointer over the floor (snapped to
 * the grid); releasing or tapping on the canvas drops it there.
 *
 * Started either by tapping a library button (then tap the canvas) or by
 * dragging from the button straight onto the canvas.
 */
export class PlaceTool implements Tool {
  readonly id = 'place';
  private id_: string;
  private color: string;
  private base;

  constructor(private app: App, readonly kind: ShapeKind) {
    this.base = app.doc.value;
    this.color = nextColor(this.base);
    this.id_ = '';
    app.beginGesture();
  }

  /** Where the shape would land for a canvas pixel, or null (off the floor). */
  private spot(px: [number, number]): Vec3 | null {
    const p = this.app.floorPoint(px);
    if (!p) return null;
    const g = this.app.doc.value.settings.grid;
    return [snap(p[0], g), snap(p[1], g), 0];
  }

  /** Move the ghost; null removes it. */
  showAt(px: [number, number] | null): void {
    const at = px && this.spot(px);
    if (!at) {
      this.app.preview(this.base);
      return;
    }
    const shape = makeShape(this.kind, at, this.color);
    if (this.id_) shape.id = this.id_;
    this.id_ = shape.id;
    this.app.preview(addObjects(this.base, [shape]));
  }

  /** Drop the ghost if it is on the floor. Returns whether it was placed. */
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
