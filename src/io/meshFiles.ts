// Mesh file writers: binary STL and 3MF. Units are millimetres.
import { strToU8, zipSync } from 'fflate';
import type { Mesh } from '../geom/evaluate';

/** Binary STL of one or more meshes (all triangles in one solid). */
export function toSTL(meshes: Mesh[]): ArrayBuffer {
  const tris = meshes.reduce((n, m) => n + m.indices.length / 3, 0);
  const buf = new ArrayBuffer(84 + tris * 50);
  const dv = new DataView(buf);
  const header = 'SimpleCad export, units: mm';
  for (let i = 0; i < header.length; i++) dv.setUint8(i, header.charCodeAt(i));
  dv.setUint32(80, tris, true);
  let off = 84;
  for (const m of meshes) {
    const p = m.positions;
    for (let t = 0; t < m.indices.length; t += 3) {
      const a = m.indices[t] * 3,
        b = m.indices[t + 1] * 3,
        c = m.indices[t + 2] * 3;
      const ux = p[b] - p[a],
        uy = p[b + 1] - p[a + 1],
        uz = p[b + 2] - p[a + 2];
      const vx = p[c] - p[a],
        vy = p[c + 1] - p[a + 1],
        vz = p[c + 2] - p[a + 2];
      let nx = uy * vz - uz * vy,
        ny = uz * vx - ux * vz,
        nz = ux * vy - uy * vx;
      const l = Math.hypot(nx, ny, nz) || 1;
      nx /= l;
      ny /= l;
      nz /= l;
      for (const v of [nx, ny, nz]) {
        dv.setFloat32(off, v, true);
        off += 4;
      }
      for (const i of [a, b, c]) {
        dv.setFloat32(off, p[i], true);
        dv.setFloat32(off + 4, p[i + 1], true);
        dv.setFloat32(off + 8, p[i + 2], true);
        off += 12;
      }
      off += 2; // attribute byte count
    }
  }
  return buf;
}

export interface Part {
  name: string;
  color: string;
  mesh: Mesh;
}

const esc = (s: string) => s.replace(/[<>&"']/g, (c) => `&#${c.charCodeAt(0)};`);
const num = (v: number) => String(Math.round(v * 1e5) / 1e5);

/** 3MF package: one object per part, each with its display colour. */
export function to3MF(parts: Part[]): Uint8Array {
  const colors = [...new Set(parts.map((p) => p.color.toUpperCase()))];
  const out: string[] = [];
  out.push('<?xml version="1.0" encoding="UTF-8"?>');
  out.push('<model unit="millimeter" xml:lang="en-US" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02">');
  out.push('<metadata name="Application">SimpleCad</metadata>');
  out.push('<resources>');
  out.push('<basematerials id="1">');
  for (const c of colors) out.push(`<base name="${c}" displaycolor="${c}FF"/>`);
  out.push('</basematerials>');
  parts.forEach((part, i) => {
    const id = i + 2;
    out.push(`<object id="${id}" name="${esc(part.name)}" type="model" pid="1" pindex="${colors.indexOf(part.color.toUpperCase())}">`);
    out.push('<mesh><vertices>');
    const p = part.mesh.positions;
    for (let v = 0; v < p.length; v += 3) out.push(`<vertex x="${num(p[v])}" y="${num(p[v + 1])}" z="${num(p[v + 2])}"/>`);
    out.push('</vertices><triangles>');
    const ix = part.mesh.indices;
    for (let t = 0; t < ix.length; t += 3) out.push(`<triangle v1="${ix[t]}" v2="${ix[t + 1]}" v3="${ix[t + 2]}"/>`);
    out.push('</triangles></mesh></object>');
  });
  out.push('</resources><build>');
  for (let i = 0; i < parts.length; i++) out.push(`<item objectid="${i + 2}"/>`);
  out.push('</build></model>');

  return zipSync(
    {
      '[Content_Types].xml': strToU8(
        '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
          '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
          '<Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/></Types>',
      ),
      '_rels/.rels': strToU8(
        '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
          '<Relationship Target="/3D/3dmodel.model" Id="rel0" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/></Relationships>',
      ),
      '3D/3dmodel.model': strToU8(out.join('\n')),
    },
    { level: 6 },
  );
}
