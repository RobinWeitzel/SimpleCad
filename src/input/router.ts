import type { App } from '../app';
import type { PenEvent } from '../tools/tool';

const TAP_MS = 320;
const TAP_MOVE_PX = 14;
/** Touches this soon after pen use are treated as a resting palm. */
const PEN_RECENT_MS = 350;
/**
 * A palm often lands just before the pen. If the pen comes down this soon
 * after a camera touch started, the touch was a palm: undo its camera move.
 */
const PALM_FIRST_MS = 400;

interface Touch {
  start: [number, number];
  moved: boolean;
  /** Kept from the camera (palm rejection). */
  blocked: boolean;
  /** Started before the pen came down: a palm, so not a resting finger. */
  palm?: boolean;
}

/**
 * Routes canvas input:
 *  - pen and left mouse → the active tool
 *  - touch → camera (OrbitControls), plus 1-finger tap = a pen tap
 *    (select / place), 2-finger tap = undo, 3-finger tap = redo
 *  - palm rejection: while the pen is down or was just used, touches never
 *    reach the camera
 * Listeners sit on window in the capture phase so they run before
 * OrbitControls' own canvas listeners and can veto them.
 */
export class InputRouter {
  private penId: number | null = null;
  private lastPenTime = -Infinity;
  private touches = new Map<number, Touch>();
  private gesture: { max: number; t0: number; moved: boolean; camera: ReturnType<App['vp']['cameraState']> } | null = null;
  /** Set while sending OrbitControls a synthetic event, which we ignore. */
  private synthetic = false;

  constructor(private app: App) {
    window.addEventListener('pointerdown', (e) => this.onDown(e), true);
    window.addEventListener('pointermove', (e) => this.onMove(e), true);
    window.addEventListener('pointerup', (e) => this.onUp(e), true);
    window.addEventListener('pointercancel', (e) => this.onUp(e, true), true);
    window.addEventListener('keydown', (e) => this.onKey(e));
    window.addEventListener('keyup', (e) => {
      if (e.key === 'Alt') this.app.holdSnap('alt', false);
    });
    window.addEventListener('blur', () => {
      this.app.holdSnap('alt', false);
      this.app.holdSnap('barrel', false);
      this.app.holdSnap('finger', false);
    });
  }

  private get canvas() {
    return this.app.vp.canvas;
  }

  private ev(e: PointerEvent): PenEvent {
    return { px: this.app.vp.local(e.clientX, e.clientY), shift: e.shiftKey || e.ctrlKey || e.metaKey, pointerType: e.pointerType };
  }

  private isPenLike(e: PointerEvent) {
    return e.pointerType === 'pen' || e.pointerType === 'mouse';
  }

  private onDown(e: PointerEvent) {
    if (this.synthetic || e.target !== this.canvas) return;
    if (e.pointerType === 'touch') {
      const blocked = this.penId !== null || e.timeStamp - this.lastPenTime < PEN_RECENT_MS;
      this.touches.set(e.pointerId, { start: [e.clientX, e.clientY], moved: false, blocked });
      if (!this.gesture) this.gesture = { max: 0, t0: e.timeStamp, moved: false, camera: this.app.vp.cameraState() };
      this.gesture.max = Math.max(this.gesture.max, this.touches.size);
      if (blocked) {
        e.stopImmediatePropagation();
        e.preventDefault();
        this.restingFinger();
      }
      return;
    }
    if (!this.isPenLike(e) || e.button !== 0) return; // right/middle mouse → camera
    e.stopImmediatePropagation();
    e.preventDefault();
    try {
      this.canvas.setPointerCapture(e.pointerId);
    } catch {
      /* synthetic event */
    }
    if (e.pointerType === 'pen') this.rejectPalm(e.timeStamp);
    this.penId = e.pointerId;
    this.lastPenTime = e.timeStamp;
    this.barrel(e);
    this.app.tool.down(this.ev(e));
  }

  private onMove(e: PointerEvent) {
    if (this.synthetic) return;
    if (e.pointerType === 'touch') {
      const t = this.touches.get(e.pointerId);
      if (!t) return;
      if (Math.hypot(e.clientX - t.start[0], e.clientY - t.start[1]) > TAP_MOVE_PX) {
        t.moved = true;
        if (this.gesture) this.gesture.moved = true;
      }
      if (t.blocked) {
        e.stopImmediatePropagation();
        this.restingFinger();
      }
      return;
    }
    if (!this.isPenLike(e)) return;
    if (this.penId === e.pointerId) {
      e.stopImmediatePropagation();
      this.lastPenTime = e.timeStamp;
      this.barrel(e);
      this.app.tool.move(this.ev(e));
    } else if (this.penId === null && e.target === this.canvas && e.buttons === 0) {
      if (e.pointerType === 'pen') this.lastPenTime = e.timeStamp;
      this.app.tool.hover(this.ev(e));
    }
  }

  private onUp(e: PointerEvent, cancelled = false) {
    if (this.synthetic) return;
    if (e.pointerType === 'touch') {
      const t = this.touches.get(e.pointerId);
      if (!t) return;
      this.touches.delete(e.pointerId);
      if (t.blocked) {
        e.stopImmediatePropagation();
        this.restingFinger();
      }
      if (this.touches.size === 0 && this.gesture) {
        const g = this.gesture;
        this.gesture = null;
        if (!cancelled && !g.moved && !t.blocked && e.timeStamp - g.t0 < TAP_MS && this.penId === null) {
          if (g.max === 1) {
            // A quick finger tap acts like a pen tap.
            const ev = this.ev(e);
            this.app.tool.down(ev);
            this.app.tool.up(ev);
          } else if (g.max === 2) this.app.undo();
          else if (g.max === 3) this.app.redo();
        }
      }
      return;
    }
    if (this.penId !== e.pointerId) return;
    e.stopImmediatePropagation();
    this.penId = null;
    this.lastPenTime = e.timeStamp;
    if (cancelled) this.app.tool.cancel();
    else this.app.tool.up(this.ev(e));
    this.app.holdSnap('barrel', false);
  }

  /** The pen's side button suspends snapping while held. */
  private barrel(e: PointerEvent) {
    if (e.pointerType === 'pen') this.app.holdSnap('barrel', (e.buttons & 2) === 2);
  }

  /**
   * The pen came down while touches were moving the camera: they are a
   * palm. Take them away from the camera and, if they only just started,
   * put the camera back where it was.
   */
  private rejectPalm(now: number) {
    let any = false;
    for (const [id, t] of this.touches) {
      if (t.blocked) continue;
      t.blocked = true;
      t.palm = true;
      any = true;
      // OrbitControls forgets a pointer on pointercancel.
      this.synthetic = true;
      try {
        this.canvas.dispatchEvent(new PointerEvent('pointercancel', { pointerId: id, pointerType: 'touch', bubbles: true }));
      } finally {
        this.synthetic = false;
      }
    }
    const g = this.gesture;
    if (any && g && now - g.t0 < PALM_FIRST_MS) this.app.vp.restoreCamera(g.camera);
  }

  /** A finger resting still while the pen is in use suspends snapping. */
  private restingFinger() {
    let held = false;
    for (const t of this.touches.values()) if (t.blocked && !t.moved && !t.palm) held = true;
    this.app.holdSnap('finger', held);
  }

  private onKey(e: KeyboardEvent) {
    if (this.app.keypad.value) return;
    // While an array is being set up, only Enter (keep) and Esc (cancel).
    if (this.app.arrayDraft.value) {
      if (e.key === 'Enter') this.app.finishArray();
      else if (e.key === 'Escape') this.app.cancelArray();
      else if (!(e.ctrlKey || e.metaKey) || e.key.toLowerCase() !== 'z') return;
      else this.app.cancelArray();
      e.preventDefault();
      return;
    }
    const t = e.target as HTMLElement | null;
    if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
    // Enter and Space press a focused button; don't take them over.
    if (t?.tagName === 'BUTTON' && (e.key === 'Enter' || e.key === ' ')) return;
    const mod = e.ctrlKey || e.metaKey;
    const key = e.key.toLowerCase();
    if (mod && key === 'z') {
      e.preventDefault();
      if (e.shiftKey) this.app.redo();
      else this.app.undo();
      return;
    }
    if (mod && key === 'y') {
      e.preventDefault();
      this.app.redo();
      return;
    }
    if (mod && key === 'd') {
      e.preventDefault();
      this.app.duplicateSelection();
      return;
    }
    if (mod && key === 'a') {
      e.preventDefault();
      this.app.selectAll();
      return;
    }
    if (mod && key === 's') {
      e.preventDefault();
      this.app.saveFile();
      return;
    }
    if (mod && key === 'o') {
      e.preventDefault();
      void this.app.openFile();
      return;
    }
    if (mod && key === 'g') {
      e.preventDefault();
      if (e.shiftKey) this.app.ungroupSelection();
      else this.app.groupSelection();
      return;
    }
    if (e.key === 'Alt') {
      e.preventDefault();
      this.app.holdSnap('alt', true);
      return;
    }
    // Left/right/up/down as seen on screen; PageUp/PageDown up and down.
    const arrows: Record<string, [number, number, number]> = {
      arrowleft: [-1, 0, 0],
      arrowright: [1, 0, 0],
      arrowup: [0, 1, 0],
      arrowdown: [0, -1, 0],
      pageup: [0, 0, 1],
      pagedown: [0, 0, -1],
    };
    if (arrows[key] && !mod && this.app.selection.value.length) {
      e.preventDefault();
      this.app.nudgeOnScreen(...arrows[key], e.shiftKey);
      return;
    }
    if (mod || e.altKey) return;
    // A held key repeats: that would toggle placing or measuring on and off.
    if (e.repeat) return;
    switch (key) {
      case 'g':
        if (e.shiftKey) this.app.ungroupSelection();
        else this.app.groupSelection();
        break;
      case 'h':
        this.app.toggleHole();
        break;
      case 'm':
        this.app.toggleMeasure();
        break;
      case 'enter': {
        const o = this.app.selectedObj.value;
        if (o?.kind !== 'group') return;
        this.app.enterGroup(o.id);
        break;
      }
      case 'delete':
      case 'backspace':
        this.app.deleteSelection();
        break;
      case 'escape':
        this.app.escape();
        break;
      case 'b':
        this.app.startPlace('box');
        break;
      case 'c':
        this.app.startPlace('cylinder');
        break;
      case 's':
        this.app.startPlace('sphere');
        break;
      case 'd':
        this.app.duplicateSelection();
        break;
      case 'f':
        this.app.fitAll();
        break;
      case '1':
        this.app.vp.setView('top');
        break;
      case '2':
        this.app.vp.setView('front');
        break;
      case '3':
        this.app.vp.setView('right');
        break;
      case '0':
        this.app.vp.setView('iso');
        break;
      default:
        return;
    }
    e.preventDefault();
  }
}
