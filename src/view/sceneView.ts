import * as THREE from 'three';
import { toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js';
import type { Kernel } from '../geom/kernel';
import { MeshCache, geometryKey, overlappingHoles as overlapping, type ColoredMesh } from '../geom/evaluate';
import { levelMatrix, levelObjects } from '../model/doc';
import { registerAssets } from '../geom/assets';
import type { Doc, Obj } from '../model/types';

const CREASE = (30 * Math.PI) / 180;
/**
 * While a drag is in progress, holes are re-cut at most this often: a cut
 * can take tens of milliseconds, too slow for every frame on a tablet.
 */
export const LIVE_CUT_MS = 100;
const DEG = Math.PI / 180;

interface Geo {
  mesh: THREE.BufferGeometry;
  edges: THREE.BufferGeometry;
  users: number;
}

interface Node {
  obj: Obj;
  root: THREE.Group;
  mesh: THREE.Mesh;
  /** Back faces in flat colour, shown with a section so cut solids look filled. */
  cap: THREE.Mesh;
  edges: THREE.LineSegments;
  key: string;
}

/**
 * Keeps three.js objects in step with the document.
 *
 * Objects of the level being edited (the top level, or the inside of a
 * group) are separate, pickable nodes; holes among them cut the solids they
 * overlap and are drawn as translucent ghosts. While editing inside a group
 * everything else is drawn faded and can't be picked.
 */
export class SceneView {
  readonly root = new THREE.Group();
  private level = new THREE.Group();
  private context = new THREE.Group();
  private nodes = new Map<string, Node>();
  private geos = new Map<string, Geo>();
  private cache = new MeshCache();
  private selection = new Set<string>();
  private hover: string | null = null;
  private showHoles = true;
  private contextKey = '';
  private clean = false;

  private edgeMat = new THREE.LineBasicMaterial({ color: 0x2b3442 });
  private edgeSelMat = new THREE.LineBasicMaterial({ color: 0x2563eb });
  private holeEdgeMat = new THREE.LineBasicMaterial({ color: 0x6b7280, transparent: true, opacity: 0.7 });
  private ghostMat = new THREE.MeshStandardMaterial({ color: 0xc7ccd4, transparent: true, opacity: 0.35, depthWrite: false });
  private ghostEdgeMat = new THREE.LineBasicMaterial({ color: 0x9aa3b0, transparent: true, opacity: 0.4 });
  private capMat = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide, color: 0xc8c8c8 });
  private clip: THREE.Plane | null = null;

  constructor(private kernel: Kernel) {
    this.root.name = 'objects';
    this.level.matrixAutoUpdate = false;
    this.root.add(this.context, this.level);
  }

  /** Latest sync arguments, for the deferred re-cut. */
  private last: { doc: Doc; path: string[] } | null = null;
  private recutTimer: ReturnType<typeof setTimeout> | null = null;

  /**
   * Bring the view up to date. With `live` (during a drag), objects whose
   * holes moved keep showing their previous cut, and the cut is redone at
   * most every LIVE_CUT_MS, and right away by the next non-live sync.
   */
  sync(doc: Doc, path: string[], live = false): void {
    registerAssets(doc.assets);
    this.last = { doc, path };
    if (!live && this.recutTimer !== null) {
      clearTimeout(this.recutTimer);
      this.recutTimer = null;
    }
    let deferred = false;
    const objs = levelObjects(doc, path) ?? [];
    this.level.matrix.copy(levelMatrix(doc, path));
    this.level.matrixWorldNeedsUpdate = true;

    const seen = new Set<string>();
    const holes = objs.filter((o) => o.mode === 'hole' && !o.hidden);
    for (const o of objs) {
      const cutters = o.mode === 'solid' ? safe(() => overlapping(o, holes), []) : [];
      const shown = this.nodes.get(o.id);
      if (live && shown && cutters.length && shown.obj.mode === o.mode && !safe(() => this.cache.has(this.cache.key(o, cutters)), true)) {
        // Keep the old cut (moving with the object) until the re-cut.
        seen.add(o.id);
        shown.obj = o;
        this.applyTransform(shown, o);
        deferred = true;
        continue;
      }
      const built = safe(() => this.cache.get(this.kernel, o, cutters), null, o);
      if (!built) continue; // not drawn (and its old node removed below)
      seen.add(o.id);
      const { key, mesh } = built;
      const n = this.nodes.get(o.id);
      if (!n) this.create(o, key, mesh);
      else if (n.obj !== o || n.key !== key) this.update(n, o, key, mesh);
    }
    for (const [id, n] of this.nodes) {
      if (!seen.has(id)) {
        this.level.remove(n.root);
        (n.mesh.material as THREE.Material).dispose();
        this.release(n.key);
        this.nodes.delete(id);
      }
    }
    this.syncContext(doc, path);
    this.restyle();
    if (deferred && this.recutTimer === null) {
      this.recutTimer = setTimeout(() => {
        this.recutTimer = null;
        if (this.last) this.sync(this.last.doc, this.last.path, false);
      }, LIVE_CUT_MS);
    }
  }

  /** Whether a re-cut is waiting (for tests). */
  get recutPending(): boolean {
    return this.recutTimer !== null;
  }

  /** Show holes as ghosts even when not selected or hovered. */
  setShowHoles(show: boolean): void {
    if (show === this.showHoles) return;
    this.showHoles = show;
    this.restyle();
  }

  setSelection(ids: Iterable<string>): void {
    this.selection = new Set(ids);
    this.restyle();
  }

  /** Hide hole ghosts regardless of the setting (e.g. for images). */
  setCleanView(clean: boolean): void {
    this.clean = clean;
    this.restyle();
  }

  setHover(id: string | null): void {
    if (id === this.hover) return;
    this.hover = id;
    this.restyle();
  }

  /** World bounding box of the given objects of the current level. */
  bounds(ids: Iterable<string>): THREE.Box3 {
    const box = new THREE.Box3();
    for (const id of ids) {
      const n = this.nodes.get(id);
      if (n?.mesh.geometry.attributes.position?.count) box.expandByObject(n.mesh);
    }
    return box;
  }

  /** Bounds of everything shown (hidden objects and hidden hole ghosts don't count). */
  allBounds(): THREE.Box3 {
    const box = new THREE.Box3();
    this.root.updateWorldMatrix(false, true);
    this.root.traverseVisible((o) => {
      if ((o as THREE.Mesh).isMesh) box.expandByObject(o);
    });
    return box;
  }

  /** Meshes to raycast against, each with userData.id. */
  pickables(): THREE.Object3D[] {
    return [...this.nodes.values()].filter((n) => n.root.visible && n.mesh.visible).map((n) => n.mesh);
  }

  // ── Nodes ────────────────────────────────────────────────

  /** Cut the scene with a plane (null: no section). */
  setSection(plane: THREE.Plane | null): void {
    const changed = !!plane !== !!this.clip;
    this.clip = plane;
    if (changed) {
      const planes = plane ? [plane] : null;
      const mats: THREE.Material[] = [this.edgeMat, this.edgeSelMat, this.holeEdgeMat, this.ghostMat, this.ghostEdgeMat, this.capMat];
      for (const n of this.nodes.values()) mats.push(n.mesh.material as THREE.Material);
      for (const m of mats) {
        m.clippingPlanes = planes;
        m.needsUpdate = true;
      }
    }
    this.restyle();
  }

  private material(o: Obj): THREE.MeshStandardMaterial {
    const m = this.makeMaterial(o);
    m.clippingPlanes = this.clip ? [this.clip] : null;
    return m;
  }

  private makeMaterial(o: Obj): THREE.MeshStandardMaterial {
    if (o.mode === 'hole') {
      return new THREE.MeshStandardMaterial({
        color: 0x9ca3af,
        transparent: true,
        opacity: 0.28,
        depthWrite: false,
        roughness: 0.9,
      });
    }
    return new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.65,
      metalness: 0.05,
      polygonOffset: true,
      polygonOffsetFactor: 1,
      polygonOffsetUnits: 1,
    });
  }

  private create(o: Obj, key: string, mesh: ColoredMesh) {
    const root = new THREE.Group();
    const g = this.acquire(key, mesh);
    const m = new THREE.Mesh(g.mesh, this.material(o));
    m.userData.id = o.id;
    m.userData.mode = o.mode;
    const edges = new THREE.LineSegments(g.edges, this.edgeMat);
    edges.raycast = () => {};
    m.userData.edges = edges; // for snapping to corners
    const cap = new THREE.Mesh(g.mesh, this.capMat);
    cap.raycast = () => {};
    root.add(m, edges, cap);
    this.level.add(root);
    const n: Node = { obj: o, root, mesh: m, cap, edges, key };
    this.nodes.set(o.id, n);
    this.applyTransform(n, o);
  }

  private update(n: Node, o: Obj, key: string, mesh: ColoredMesh) {
    if (key !== n.key) {
      const g = this.acquire(key, mesh);
      this.release(n.key);
      n.mesh.geometry = g.mesh;
      n.cap.geometry = g.mesh;
      n.edges.geometry = g.edges;
      n.key = key;
    }
    if (n.mesh.userData.mode !== o.mode) {
      (n.mesh.material as THREE.Material).dispose();
      n.mesh.material = this.material(o);
      n.mesh.userData.mode = o.mode;
    }
    n.obj = o;
    this.applyTransform(n, o);
  }

  private applyTransform(n: Node, o: Obj) {
    n.root.position.set(o.pos[0], o.pos[1], o.pos[2]);
    n.root.rotation.set(o.rot[0] * DEG, o.rot[1] * DEG, o.rot[2] * DEG, 'XYZ');
    n.root.visible = !o.hidden;
  }

  // ── Faded context while editing inside a group ───────────

  private syncContext(doc: Doc, path: string[]) {
    // Rebuild only when the outside actually changed.
    const key = path.length ? `${path.join('/')}#${outsideKey(doc, path)}` : '';
    if (key === this.contextKey) return;
    this.contextKey = key;
    for (const c of [...this.context.children]) {
      this.context.remove(c);
      this.release(c.userData.key as string);
    }
    for (let d = 0; d < path.length; d++) {
      const objs = levelObjects(doc, path.slice(0, d)) ?? [];
      const m = levelMatrix(doc, path.slice(0, d));
      const holes = objs.filter((o) => o.mode === 'hole' && !o.hidden && o.id !== path[d]);
      for (const o of objs) {
        if (o.id === path[d] || o.hidden || o.mode === 'hole') continue;
        const built = safe(() => this.cache.get(this.kernel, o, overlapping(o, holes)), null, o);
        if (!built) continue;
        const { key: k, mesh } = built;
        const g = this.acquire(k, mesh);
        const root = new THREE.Group();
        root.userData.key = k;
        root.matrixAutoUpdate = false;
        const om = new THREE.Matrix4().compose(
          new THREE.Vector3(...o.pos),
          new THREE.Quaternion().setFromEuler(new THREE.Euler(o.rot[0] * DEG, o.rot[1] * DEG, o.rot[2] * DEG, 'XYZ')),
          new THREE.Vector3(1, 1, 1),
        );
        root.matrix.copy(m.clone().multiply(om));
        const gm = new THREE.Mesh(g.mesh, this.ghostMat);
        gm.raycast = () => {};
        const ge = new THREE.LineSegments(g.edges, this.ghostEdgeMat);
        ge.raycast = () => {};
        root.add(gm, ge);
        this.context.add(root);
      }
    }
  }

  // ── Geometry, shared by content key ──────────────────────

  private acquire(key: string, mesh: ColoredMesh): Geo {
    let g = this.geos.get(key);
    if (!g) {
      g = { ...toGeometry(mesh), users: 0 };
      this.geos.set(key, g);
    }
    g.users++;
    return g;
  }

  private release(key: string) {
    const g = this.geos.get(key);
    if (!g) return;
    if (--g.users <= 0) {
      g.mesh.dispose();
      g.edges.dispose();
      this.geos.delete(key);
    }
  }

  private restyle() {
    for (const [id, n] of this.nodes) {
      const sel = this.selection.has(id);
      const hole = n.obj.mode === 'hole';
      n.edges.material = sel ? this.edgeSelMat : hole ? this.holeEdgeMat : this.edgeMat;
      n.mesh.visible = !hole || (!this.clean && (this.showHoles || sel));
      n.edges.visible = n.mesh.visible;
      n.cap.visible = !!this.clip && !hole;
      const m = n.mesh.material as THREE.MeshStandardMaterial;
      if (hole) {
        m.opacity = sel ? 0.45 : id === this.hover ? 0.38 : 0.28;
        m.color.set(sel ? 0x7c93c9 : 0x9ca3af);
        continue;
      }
      // Lighten rather than tint, so colours stay true.
      m.emissive.set(0xffffff);
      m.emissiveIntensity = sel ? 0.14 : id === this.hover ? 0.08 : 0;
    }
  }
}

/**
 * Run `fn`, returning `fallback` if it throws: one object that can't be
 * built must never stop the rest of the scene from drawing.
 */
function safe<T>(fn: () => T, fallback: T, o?: Obj): T {
  try {
    return fn();
  } catch (err) {
    console.error('could not build object', o?.id, err);
    return fallback;
  }
}

/** Identity of everything outside the edited group, for change detection. */
function outsideKey(doc: Doc, path: string[]): string {
  const parts: string[] = [];
  for (let d = 0; d < path.length; d++) {
    const objs = levelObjects(doc, path.slice(0, d)) ?? [];
    for (const o of objs) parts.push(o.id === path[d] ? `[${o.pos}|${o.rot}]` : o.hidden ? '' : safe(() => geometryKey(o), `!${o.id}`));
  }
  return parts.join(';');
}

function toGeometry(m: ColoredMesh): { mesh: THREE.BufferGeometry; edges: THREE.BufferGeometry } {
  const indexed = new THREE.BufferGeometry();
  indexed.setAttribute('position', new THREE.BufferAttribute(m.positions, 3));
  indexed.setIndex(new THREE.BufferAttribute(m.indices, 1));

  // Non-indexed copy with a colour per triangle.
  const triCount = m.indices.length / 3;
  const pos = new Float32Array(triCount * 9);
  const col = new Float32Array(triCount * 9);
  // THREE.Color already converts the sRGB hex to linear.
  const palette = m.colors.map((c) => new THREE.Color(c));
  for (let t = 0; t < triCount; t++) {
    const c = palette[m.triColor[t]] ?? palette[0];
    for (let v = 0; v < 3; v++) {
      const i = m.indices[t * 3 + v];
      const o = t * 9 + v * 3;
      pos[o] = m.positions[i * 3];
      pos[o + 1] = m.positions[i * 3 + 1];
      pos[o + 2] = m.positions[i * 3 + 2];
      col[o] = c.r;
      col[o + 1] = c.g;
      col[o + 2] = c.b;
    }
  }
  const flat = new THREE.BufferGeometry();
  flat.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  flat.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const mesh = toCreasedNormals(flat, CREASE);
  mesh.computeBoundingBox();
  mesh.computeBoundingSphere();
  const edges = new THREE.EdgesGeometry(indexed, 30);
  indexed.dispose();
  return { mesh, edges };
}
