import * as THREE from 'three';

/** Floor grid on the XY plane (Z up), minor/major lines and coloured axes. */
export function createGrid(size = 300, minor = 10, major = 50): THREE.Group {
  const g = new THREE.Group();
  g.name = 'grid';
  const half = size / 2;
  const minorPts: number[] = [];
  const majorPts: number[] = [];
  for (let v = -half; v <= half + 1e-9; v += minor) {
    if (Math.abs(v) < 1e-9) continue; // axes drawn separately
    const target = Math.abs(v % major) < 1e-9 ? majorPts : minorPts;
    target.push(v, -half, 0, v, half, 0, -half, v, 0, half, v, 0);
  }
  const lines = (pts: number[], color: number, opacity: number) => {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
    const mat = new THREE.LineBasicMaterial({ color, transparent: true, opacity, depthWrite: false });
    return new THREE.LineSegments(geo, mat);
  };
  g.add(lines(minorPts, 0x9aa3b0, 0.35));
  g.add(lines(majorPts, 0x7a8494, 0.7));
  g.add(lines([-half, 0, 0, half, 0, 0], 0xd9534f, 0.9)); // X
  g.add(lines([0, -half, 0, 0, half, 0], 0x4caf50, 0.9)); // Y

  // Subtle floor so the grid reads as a surface and catches picks later.
  const floor = new THREE.Mesh(
    new THREE.PlaneGeometry(size, size),
    new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.55, depthWrite: false }),
  );
  floor.name = 'floor';
  floor.position.z = -0.01;
  floor.renderOrder = -1;
  g.add(floor);
  return g;
}
