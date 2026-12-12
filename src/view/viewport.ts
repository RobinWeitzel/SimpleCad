import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { createGrid } from './grid';
import { type ViewName, clipPlanes, fitDistance, viewPosition } from '../geom/views';
import type { Vec3 } from '../geom/vec';
import { isKept } from '../geom/section';

THREE.Object3D.DEFAULT_UP.set(0, 0, 1);

const FOV = 40;
const ANIM_MS = 350;
/** Area framed at start and by Fit on an empty scene: the middle of the grid. */
export const HOME_RADIUS = 110;

/**
 * Renderer, camera and orbit controls. World units are mm, Z up.
 *
 * Camera input: mouse right = orbit, middle = pan, wheel = zoom;
 * touch 1 finger = orbit, 2 fingers = pan/zoom. The left mouse button and the
 * pen are left free for editing.
 */
export class Viewport {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  /** The orbit camera (always perspective; the controls drive it). */
  readonly camera: THREE.PerspectiveCamera;
  /** Orthographic stand-in that copies the orbit camera every frame. */
  private ortho = new THREE.OrthographicCamera(-1, 1, 1, -1, -1e5, 1e5);
  orthographic = false;
  readonly controls: OrbitControls;
  private anim: { t0: number; fromPos: THREE.Vector3; toPos: THREE.Vector3; fromT: THREE.Vector3; toT: THREE.Vector3 } | null = null;
  private ro: ResizeObserver;
  readonly grid: THREE.Group;
  private raycaster = new THREE.Raycaster();
  /** Section plane (world): what is cut away is neither drawn nor picked. */
  clipPlane: THREE.Plane | null = null;
  private frameCbs: (() => void)[] = [];

  constructor(readonly container: HTMLElement) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.setClearColor(0xf4f5f7);
    this.renderer.localClippingEnabled = true;
    const canvas = this.renderer.domElement;
    canvas.style.touchAction = 'none';
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    container.appendChild(canvas);

    this.camera = new THREE.PerspectiveCamera(FOV, 1, 1, 1e5);
    this.camera.up.set(0, 0, 1);
    this.ortho.up.set(0, 0, 1);

    this.controls = new OrbitControls(this.camera, canvas);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.12;
    this.controls.zoomToCursor = true;
    this.controls.minDistance = 10;
    this.controls.maxDistance = 5000;
    this.controls.mouseButtons = { LEFT: null, MIDDLE: THREE.MOUSE.PAN, RIGHT: THREE.MOUSE.ROTATE };
    this.controls.touches = { ONE: THREE.TOUCH.ROTATE, TWO: THREE.TOUCH.DOLLY_PAN };

    this.grid = createGrid();
    this.scene.add(this.grid);
    this.scene.add(new THREE.HemisphereLight(0xffffff, 0xb0b4bc, 1.6));
    const sun = new THREE.DirectionalLight(0xffffff, 1.4);
    sun.position.set(200, -300, 500);
    this.scene.add(sun);

    this.ro = new ResizeObserver(() => this.resize());
    this.ro.observe(container);
    this.resize();
    this.setView('iso', false);
    this.renderer.setAnimationLoop((t) => this.tick(t));
  }

  get canvas(): HTMLCanvasElement {
    return this.renderer.domElement;
  }

  /**
   * PNG of the current view at `scale` × the screen size, without the grid,
   * on a white background.
   */
  snapshot(scale = 2): Promise<Blob> {
    const r = this.renderer;
    const ratio = r.getPixelRatio();
    const w = this.container.clientWidth,
      h = this.container.clientHeight;
    this.grid.visible = false;
    r.setClearColor(0xffffff);
    r.setPixelRatio(scale);
    r.setSize(w, h, false);
    r.render(this.scene, this.view);
    // toBlob must run before the next frame clears the drawing buffer.
    const done = new Promise<Blob>((resolve, reject) =>
      this.canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('snapshot failed'))), 'image/png'),
    );
    this.grid.visible = true;
    r.setClearColor(0xf4f5f7);
    r.setPixelRatio(ratio);
    r.setSize(w, h, false);
    return done;
  }

  /** Run a callback every frame, after the camera has moved. Returns a function that stops it. */
  onFrame(cb: () => void): () => void {
    this.frameCbs.push(cb);
    return () => {
      const i = this.frameCbs.indexOf(cb);
      if (i >= 0) this.frameCbs.splice(i, 1);
    };
  }

  /** Where the camera is now, to put it back later. */
  cameraState(): { pos: THREE.Vector3; target: THREE.Vector3 } {
    return { pos: this.camera.position.clone(), target: this.controls.target.clone() };
  }

  /** Put the camera back, dropping any animation or orbit inertia. */
  restoreCamera(s: { pos: THREE.Vector3; target: THREE.Vector3 }): void {
    this.anim = null;
    const damping = this.controls.enableDamping;
    // An update without damping uses up the remaining inertia...
    this.controls.enableDamping = false;
    this.controls.update();
    // ...so the camera stays where it is put.
    this.camera.position.copy(s.pos);
    this.controls.target.copy(s.target);
    this.controls.update();
    this.controls.enableDamping = damping;
  }

  /** World point → canvas-local CSS pixels; null if behind the camera. */
  project(p: THREE.Vector3): [number, number] | null {
    const v = p.clone().project(this.view);
    if (v.z > 1) return null;
    const w = this.canvas.clientWidth;
    const h = this.canvas.clientHeight;
    return [((v.x + 1) / 2) * w, ((1 - v.y) / 2) * h];
  }

  /** World size of one CSS pixel at a point. */
  pixelSize(p: THREE.Vector3): number {
    const h = Math.max(1, this.canvas.clientHeight);
    if (this.orthographic) return (this.ortho.top - this.ortho.bottom) / h;
    const d = p.distanceTo(this.camera.position);
    return (2 * d * Math.tan((this.camera.fov * Math.PI) / 360)) / h;
  }

  /** The camera used for rendering and picking. */
  get view(): THREE.Camera {
    return this.orthographic ? this.ortho : this.camera;
  }

  setOrthographic(on: boolean): void {
    this.orthographic = on;
    if (on) this.syncOrtho();
  }

  /** Match the ortho camera to the orbit camera: same scale at the target. */
  private syncOrtho() {
    const o = this.ortho;
    o.position.copy(this.camera.position);
    o.quaternion.copy(this.camera.quaternion);
    const d = this.camera.position.distanceTo(this.controls.target);
    const half = d * Math.tan((this.camera.fov * Math.PI) / 360);
    const aspect = this.camera.aspect;
    o.left = -half * aspect;
    o.right = half * aspect;
    o.top = half;
    o.bottom = -half;
    o.updateProjectionMatrix();
    o.updateMatrixWorld();
  }

  /** Client (page) coordinates → canvas-local CSS pixels. */
  local(clientX: number, clientY: number): [number, number] {
    const r = this.canvas.getBoundingClientRect();
    return [clientX - r.left, clientY - r.top];
  }

  /** Is a client point over the canvas? */
  contains(clientX: number, clientY: number): boolean {
    const r = this.canvas.getBoundingClientRect();
    return clientX >= r.left && clientX <= r.right && clientY >= r.top && clientY <= r.bottom;
  }

  /** World ray through a canvas-local pixel. */
  ray(px: [number, number]): THREE.Ray {
    const r = this.canvas.getBoundingClientRect();
    const ndc = new THREE.Vector2((px[0] / r.width) * 2 - 1, -(px[1] / r.height) * 2 + 1);
    this.raycaster.setFromCamera(ndc, this.view);
    return this.raycaster.ray.clone();
  }

  /** Objects hit by the ray through a pixel, nearest first. */
  raycast(px: [number, number], objects: THREE.Object3D[]): THREE.Intersection[] {
    this.ray(px);
    return this.raycaster.intersectObjects(objects, false).filter((h) => isKept(this.clipPlane, h.point));
  }

  /** Move the camera to a named view around the current target. */
  setView(name: ViewName, animate = true): void {
    const t = this.controls.target;
    const dist = animate ? this.camera.position.distanceTo(t) : fitDistance(HOME_RADIUS, FOV, this.aspect());
    this.moveTo(viewPosition(name, [t.x, t.y, t.z], dist), [t.x, t.y, t.z], animate);
  }

  /** Frame a sphere (centre, radius) keeping the current view direction. */
  fit(center: Vec3, radius: number, animate = true): void {
    const dir = this.camera.position.clone().sub(this.controls.target).normalize();
    const d = fitDistance(Math.max(radius, 5), FOV, this.aspect()) * 1.1;
    const pos = new THREE.Vector3(...center).addScaledVector(dir, d);
    this.moveTo([pos.x, pos.y, pos.z], center, animate);
  }

  dispose(): void {
    this.renderer.setAnimationLoop(null);
    this.ro.disconnect();
    this.controls.dispose();
    this.renderer.dispose();
    this.canvas.remove();
  }

  private aspect() {
    return this.container.clientWidth / Math.max(1, this.container.clientHeight);
  }

  private moveTo(pos: Vec3, target: Vec3, animate: boolean) {
    const toPos = new THREE.Vector3(...pos);
    const toT = new THREE.Vector3(...target);
    if (!animate) {
      this.anim = null;
      this.camera.position.copy(toPos);
      this.controls.target.copy(toT);
      this.controls.update();
      return;
    }
    this.anim = { t0: performance.now(), fromPos: this.camera.position.clone(), toPos, fromT: this.controls.target.clone(), toT };
  }

  private resize() {
    const w = this.container.clientWidth;
    const h = Math.max(1, this.container.clientHeight);
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  /** Keep near/far in proportion to the zoom (see clipPlanes). */
  private updateClipping() {
    const c = this.camera;
    const { near, far } = clipPlanes(c.position.distanceTo(this.controls.target));
    // Only when it changes noticeably: updating the projection is cheap, but not free.
    if (Math.abs(near - c.near) > c.near * 0.02 || far !== c.far) {
      c.near = near;
      c.far = far;
      c.updateProjectionMatrix();
    }
  }

  private tick(now: number) {
    if (this.anim) {
      const a = this.anim;
      const k = Math.min(1, (now - a.t0) / ANIM_MS);
      const e = k * k * (3 - 2 * k);
      this.camera.position.lerpVectors(a.fromPos, a.toPos, e);
      this.controls.target.lerpVectors(a.fromT, a.toT, e);
      if (k >= 1) this.anim = null;
    }
    this.controls.update();
    this.updateClipping();
    if (this.orthographic) this.syncOrtho();
    for (const cb of this.frameCbs) cb();
    this.renderer.render(this.scene, this.view);
  }
}
