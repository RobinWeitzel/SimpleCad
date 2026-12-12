import type { App } from '../app';
import type { Tool } from './tool';

/**
 * Active while the array panel is open: the copies are a live preview (one
 * gesture), so pen and mouse do nothing on the canvas meanwhile; the camera
 * still moves. Cancelling drops the preview.
 */
export class ArrayTool implements Tool {
  readonly id = 'array';
  constructor(private app: App) {}
  down(): void {}
  move(): void {}
  up(): void {}
  hover(): void {}
  cancel(): void {
    this.app.dropArrayPreview();
  }
}
