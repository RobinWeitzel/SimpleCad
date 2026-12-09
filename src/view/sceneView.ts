import * as THREE from 'three';
import { toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js';
import type { Kernel } from '../geom/kernel';
import { buildShapeMesh, shapeKey } from '../geom/meshes';
import type { Doc, Obj, ShapeObj } from '../model/types';

const CREASE = (30 * Math.PI) / 180;
const EDGE_COLOR = 0x2b3442;
const SELECT_COLOR = 0x2563eb;
const DEG = Math.PI / 180;

interface ShapeGeo { mesh: THREE.BufferGeometry; edges: THREE.BufferGeometry }

interface Node {
  obj: Obj;
  root: THREE.Group;
  mesh: THREE.Mesh;
  edges: THREE.LineSegments;
  geoKey: string;
}

/**
 * Keeps three.js objects in step with the document. Geometry is cached by
 * shape parameters; transforms are applied on the object, so moving never
 * rebuilds geometry.
 */
export class SceneView {
  readonly root = new THREE.Group();
  private nodes = new Map<string, Node>();
  private geos = new Map<string, ShapeGeo>();
  private edgeMat = new THREE.LineBasicMaterial({ color: EDGE_COLOR });
  private edgeSelMat = new THREE.LineBasicMaterial({ color: SELECT_COLOR });
  private selection = new Set<string>();
  private hover: string | null = null;

  constructor(private kernel: Kernel) {
    this.root.name = 'objects';
  }

  sync(doc: Doc): void {
    const seen = new Set<string>();
    for (const o of doc.objects) {
      seen.add(o.id);
      if (o.kind === 'group') continue; // groups arrive in M3
      const n = this.nodes.get(o.id);
      if (!n) this.create(o);
      else if (n.obj !== o) this.update(n, o);
    }
    for (const [id, n] of this.nodes) {
      if (!seen.has(id)) {
        this.root.remove(n.root);
        (n.mesh.material as THREE.Material).dispose();
        this.nodes.delete(id);
      }
    }
    this.restyle();
  }

  setSelection(ids: Iterable<string>): void {
    this.selection = new Set(ids);
    this.restyle();
  }

  setHover(id: string | null): void {
    if (id === this.hover) return;
    this.hover = id;
    this.restyle();
  }

  /** World bounding box of the given objects. */
  bounds(ids: Iterable<string>): THREE.Box3 {
    const box = new THREE.Box3();
    for (const id of ids) {
      const n = this.nodes.get(id);
      if (n) box.expandByObject(n.mesh);
    }
    return box;
  }

  /** Meshes to raycast against, each with userData.id. */
  pickables(): THREE.Object3D[] {
    return [...this.nodes.values()].filter((n) => n.root.visible).map((n) => n.mesh);
  }

  private create(o: ShapeObj) {
    const root = new THREE.Group();
    const mat = new THREE.MeshStandardMaterial({
      color: o.color, roughness: 0.65, metalness: 0.05,
      polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1,
    });
    const key = shapeKey(o.kind, o.params);
    const g = this.geometry(o, key);
    const mesh = new THREE.Mesh(g.mesh, mat);
    mesh.userData.id = o.id;
    const edges = new THREE.LineSegments(g.edges, this.edgeMat);
    edges.raycast = () => {}; // never pick edges
    root.add(mesh, edges);
    this.root.add(root);
    const n: Node = { obj: o, root, mesh, edges, geoKey: key };
    this.nodes.set(o.id, n);
    this.applyTransform(n, o);
  }

  private update(n: Node, o: ShapeObj) {
    const key = shapeKey(o.kind, o.params);
    if (key !== n.geoKey) {
      const g = this.geometry(o, key);
      n.mesh.geometry = g.mesh;
      n.edges.geometry = g.edges;
      n.geoKey = key;
    }
    (n.mesh.material as THREE.MeshStandardMaterial).color.set(o.color);
    n.obj = o;
    this.applyTransform(n, o);
  }

  private applyTransform(n: Node, o: Obj) {
    n.root.position.set(o.pos[0], o.pos[1], o.pos[2]);
    n.root.rotation.set(o.rot[0] * DEG, o.rot[1] * DEG, o.rot[2] * DEG, 'XYZ');
    n.root.visible = !o.hidden;
  }

  private geometry(o: ShapeObj, key: string): ShapeGeo {
    let g = this.geos.get(key);
    if (!g) {
      const raw = buildShapeMesh(this.kernel, o.kind, o.params);
      const indexed = new THREE.BufferGeometry();
      indexed.setAttribute('position', new THREE.BufferAttribute(raw.positions, 3));
      indexed.setIndex(new THREE.BufferAttribute(raw.indices, 1));
      const mesh = toCreasedNormals(indexed, CREASE);
      mesh.computeBoundingBox();
      mesh.computeBoundingSphere();
      g = { mesh, edges: new THREE.EdgesGeometry(indexed, 30) };
      indexed.dispose();
      this.geos.set(key, g);
    }
    return g;
  }

  private restyle() {
    for (const [id, n] of this.nodes) {
      const sel = this.selection.has(id);
      n.edges.material = sel ? this.edgeSelMat : this.edgeMat;
      const m = n.mesh.material as THREE.MeshStandardMaterial;
      m.emissive.set(sel ? 0x1d4ed8 : 0xffffff);
      m.emissiveIntensity = sel ? 0.25 : id === this.hover ? 0.12 : 0;
    }
  }
}
