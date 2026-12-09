import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { createGrid } from './grid';
import { ViewName, fitDistance, viewPosition } from '../geom/views';
import type { Vec3 } from '../geom/vec';

THREE.Object3D.DEFAULT_UP.set(0, 0, 1);

const FOV = 40;
const ANIM_MS = 350;
/** Half-diagonal of the 300 mm floor grid: frames all of it. */
export const GRID_RADIUS = 215;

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
  readonly camera: THREE.PerspectiveCamera;
  readonly controls: OrbitControls;
  private anim: { t0: number; fromPos: THREE.Vector3; toPos: THREE.Vector3; fromT: THREE.Vector3; toT: THREE.Vector3 } | null = null;
  private ro: ResizeObserver;

  constructor(readonly container: HTMLElement) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.setClearColor(0xf4f5f7);
    const canvas = this.renderer.domElement;
    canvas.style.touchAction = 'none';
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    container.appendChild(canvas);

    this.camera = new THREE.PerspectiveCamera(FOV, 1, 1, 1e5);
    this.camera.up.set(0, 0, 1);

    this.controls = new OrbitControls(this.camera, canvas);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.12;
    this.controls.zoomToCursor = true;
    this.controls.minDistance = 10;
    this.controls.maxDistance = 5000;
    this.controls.mouseButtons = { LEFT: null, MIDDLE: THREE.MOUSE.PAN, RIGHT: THREE.MOUSE.ROTATE };
    this.controls.touches = { ONE: THREE.TOUCH.ROTATE, TWO: THREE.TOUCH.DOLLY_PAN };

    this.scene.add(createGrid());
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

  /** Move the camera to a named view around the current target. */
  setView(name: ViewName, animate = true): void {
    const t = this.controls.target;
    const dist = animate ? this.camera.position.distanceTo(t) : fitDistance(GRID_RADIUS, FOV, this.aspect());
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
    this.renderer.render(this.scene, this.camera);
  }
}
