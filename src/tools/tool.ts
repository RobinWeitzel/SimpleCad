export interface PenEvent {
  /** Canvas-local CSS pixels. */
  px: [number, number];
  shift: boolean;
  pointerType: string;
}

/** A tool receives pen / left-mouse input on the canvas. */
export interface Tool {
  readonly id: string;
  down(e: PenEvent): void;
  move(e: PenEvent): void;
  up(e: PenEvent): void;
  /** Pointer moving with no button pressed (mouse, hovering pen). */
  hover(e: PenEvent): void;
  cancel(): void;
}
