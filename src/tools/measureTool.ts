import * as THREE from 'three';
import type { App } from '../app';
import type { PenEvent, Tool } from './tool';
import { localBox, objMatrix } from '../geom/transform';
import { snap } from '../geom/snap';
import { fmt } from '../ui/expr';
import { isKept } from '../geom/section';

const SNAP_PX = 16;

/** Distinct vertices of a geometry, in its own frame (cached). */
const corners = new WeakMap<THREE.BufferGeometry, THREE.Vector3[]>();
function distinctPoints(g: THREE.BufferGeometry): THREE.Vector3[] {
  let pts = corners.get(g);
  if (pts) return pts;
  pts = [];
  const pos = g.getAttribute('position');
  const seen = new Set<string>();
  for (let i = 0; i < pos.count; i++) {
    const v = new THREE.Vector3().fromBufferAttribute(pos, i);
    const key = `${Math.round(v.x * 1e3)},${Math.round(v.y * 1e3)},${Math.round(v.z * 1e3)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    pts.push(v);
  }
  corners.set(g, pts);
  return pts;
}

/**
 * Tap two points to measure the distance between them. Points snap to
 * corners and vertices, to an object's base/top/middle centre, and to the
 * grid on the floor. A third tap starts a new measurement.
 */
export class MeasureTool implements Tool {
  readonly id = 'measure';
  private a: THREE.Vector3 | null = null;
  private b: THREE.Vector3 | null = null;
  private cursor: THREE.Vector3 | null = null;
  private layer: HTMLDivElement;
  private svgLine: SVGLineElement;
  private dots: HTMLDivElement[];
  private label: HTMLDivElement;
  private stopFrame: () => void;

  constructor(private app: App) {
    const layer = document.createElement('div');
    layer.className = 'measure';
    layer.innerHTML =
      '<svg><line/></svg><div class="mdot"></div><div class="mdot"></div><div class="mdot hover"></div><div class="mlabel"></div>';
    app.vp.container.appendChild(layer);
    this.layer = layer;
    this.svgLine = layer.querySelector('line')!;
    this.dots = [...layer.querySelectorAll<HTMLDivElement>('.mdot')];
    this.label = layer.querySelector('.mlabel')!;
    this.stopFrame = app.vp.onFrame(() => this.layout());
    app.hint.value = 'Tap the first point';
  }

  /**
   * Snap candidates of one object: the corners on its edges (not every
   * facet of a curved surface) and its centres.
   */
  private candidates(mesh: THREE.Object3D, out: THREE.Vector3[]) {
    const edges = mesh.userData.edges as THREE.LineSegments | undefined;
    const geo = edges?.geometry ?? (mesh as THREE.Mesh).geometry;
    const mw = mesh.matrixWorld;
    for (const v of distinctPoints(geo)) out.push(v.clone().applyMatrix4(mw));
    const o = this.app.levelObjs.value.find((x) => x.id === mesh.userData.id);
    if (o) {
      const b = localBox(o);
      const m = this.app.levelMat.value.clone().multiply(objMatrix(o));
      const c = b.getCenter(new THREE.Vector3());
      for (const z of [b.min.z, c.z, b.max.z]) out.push(new THREE.Vector3(c.x, c.y, z).applyMatrix4(m));
    }
  }

  /** Could any of an object's snap points be within the snap radius of a pixel? */
  private near(mesh: THREE.Object3D, px: [number, number]): boolean {
    const s = (mesh as THREE.Mesh).geometry.boundingSphere;
    if (!s) return true;
    const c = s.center.clone().applyMatrix4(mesh.matrixWorld);
    const p = this.app.vp.project(c);
    if (!p) return false;
    // A little extra: box centres can lie just outside the bounding sphere.
    return Math.hypot(p[0] - px[0], p[1] - px[1]) <= (s.radius * 1.2) / this.app.vp.pixelSize(c) + SNAP_PX;
  }

  /** Nearest candidate on screen within the snap radius. */
  private nearest(cands: THREE.Vector3[], px: [number, number]): THREE.Vector3 | null {
    let best: THREE.Vector3 | null = null;
    let bestD = SNAP_PX;
    for (const c of cands) {
      if (!isKept(this.app.vp.clipPlane, c)) continue; // cut away by the section
      const s = this.app.vp.project(c);
      if (!s) continue;
      const d = Math.hypot(s[0] - px[0], s[1] - px[1]);
      if (d < bestD) {
        bestD = d;
        best = c;
      }
    }
    return best;
  }

  /** World point under a pixel, snapped to something useful. */
  private point(px: [number, number]): THREE.Vector3 | null {
    const app = this.app;
    const vp = app.vp;
    const meshes = app.scene?.pickables() ?? [];
    const hit = vp.raycast(px, meshes)[0];
    const cands: THREE.Vector3[] = [];
    if (hit) {
      this.candidates(hit.object, cands);
      return this.nearest(cands, px) ?? hit.point.clone();
    }
    // Missed every object: still snap to a corner or centre close by
    // (e.g. a rounded-off corner), else use the floor.
    for (const m of meshes) if (this.near(m, px)) this.candidates(m, cands);
    const near = this.nearest(cands, px);
    if (near) return near;
    const f = vp.ray(px).intersectPlane(new THREE.Plane(new THREE.Vector3(0, 0, 1), 0), new THREE.Vector3());
    if (!f) return null;
    const g = app.grid();
    return new THREE.Vector3(snap(f.x, g), snap(f.y, g), 0);
  }

  down(): void {}
  move(e: PenEvent): void {
    this.cursor = this.point(e.px);
  }
  hover(e: PenEvent): void {
    this.cursor = this.point(e.px);
  }

  up(e: PenEvent): void {
    const p = this.point(e.px);
    if (!p) return;
    if (!this.a || this.b) {
      this.a = p;
      this.b = null;
      this.app.hint.value = 'Tap the second point';
    } else {
      this.b = p;
      this.app.hint.value = '';
    }
  }

  cancel(): void {
    this.stopFrame();
    this.layer.remove();
    this.app.hint.value = '';
  }

  private layout() {
    const vp = this.app.vp;
    const end = this.b ?? this.cursor;
    const pa = this.a && vp.project(this.a);
    const pb = end && vp.project(end);
    const place = (el: HTMLElement, p: [number, number] | null | undefined) => {
      el.style.display = p ? '' : 'none';
      if (p) el.style.transform = `translate(${p[0]}px, ${p[1]}px) translate(-50%, -50%)`;
    };
    place(this.dots[0], pa);
    place(this.dots[1], this.b ? pb : null);
    place(this.dots[2], this.cursor && !this.b ? vp.project(this.cursor) : null);
    const show = !!(pa && pb && this.a && end);
    this.svgLine.style.display = show ? '' : 'none';
    this.label.style.display = show ? '' : 'none';
    if (!show) return;
    this.svgLine.setAttribute('x1', String(pa![0]));
    this.svgLine.setAttribute('y1', String(pa![1]));
    this.svgLine.setAttribute('x2', String(pb![0]));
    this.svgLine.setAttribute('y2', String(pb![1]));
    const d = end!.clone().sub(this.a!);
    this.label.innerHTML = `<strong>${fmt(d.length())} mm</strong><small>ΔX ${fmt(Math.abs(d.x))} · ΔY ${fmt(Math.abs(d.y))} · ΔZ ${fmt(Math.abs(d.z))}</small>`;
    place(this.label, [(pa![0] + pb![0]) / 2, (pa![1] + pb![1]) / 2 - 30]);
  }
}
