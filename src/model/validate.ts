// Checks and repairs documents read from files or browser storage, so a
// damaged or hand-edited file can never stop the app from drawing.
import type { Vec3 } from '../geom/vec';
import { DEFAULT_SETTINGS, emptyDoc, type Doc, type Obj, type Settings, type ShapeKind } from './types';
import { SHAPES, SHAPE_KINDS, normalizeParams } from './shapes';
import { newId, pruneAssets } from './doc';
import { validAsset, type StoredAsset } from '../geom/assets';

const HEX = /^#[0-9a-f]{6}$/i;
const FALLBACK_COLOR = '#9ca3af';

export interface ParseResult {
  doc: Doc;
  /** Objects that could not be read and were left out. */
  skipped: number;
  /** Settings stored in the document by older versions, if any. */
  settings?: Settings;
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

function vec3(v: unknown): Vec3 {
  const a = Array.isArray(v) ? v : [];
  const n = (i: number) => (typeof a[i] === 'number' && Number.isFinite(a[i]) ? a[i] : 0);
  return [n(0), n(1), n(2)];
}

/** Settings from untrusted data, with defaults for anything missing or invalid. */
export function sanitizeSettings(v: unknown): Settings {
  const s = isRecord(v) ? v : {};
  return {
    grid: typeof s.grid === 'number' && Number.isFinite(s.grid) && s.grid >= 0 ? s.grid : DEFAULT_SETTINGS.grid,
    showHoles: typeof s.showHoles === 'boolean' ? s.showHoles : DEFAULT_SETTINGS.showHoles,
  };
}

// ── File versions ──────────────────────────────────────────
//
// To change the file format: bump FORMAT_VERSION (and Doc.version), and
// add MIGRATIONS[old] turning a version-`old` document into the next
// version. Older files are upgraded step by step when opened.

export const FORMAT_VERSION = 1;

/** Turns a document of one version into the next version's shape. */
export type Migration = (doc: Record<string, unknown>) => Record<string, unknown>;

export const MIGRATIONS: Record<number, Migration> = {};

/**
 * A SimpleCad document upgraded to `current`, still unchecked; null if it
 * isn't one, is newer than `current`, or can't be upgraded.
 */
export function upgrade(data: unknown, migrations = MIGRATIONS, current = FORMAT_VERSION): Record<string, unknown> | null {
  if (!isRecord(data) || data.format !== 'simplecad') return null;
  let v = data.version;
  if (typeof v !== 'number' || !Number.isInteger(v) || v < 1 || v > current) return null;
  let doc = data;
  for (; v < current; v++) {
    const step = migrations[v];
    if (!step) return null;
    doc = { ...step(doc), format: 'simplecad', version: v + 1 };
  }
  return doc;
}

/** The version of a SimpleCad document made by a newer app, else null. */
export function newerVersion(data: unknown, current = FORMAT_VERSION): number | null {
  if (!isRecord(data) || data.format !== 'simplecad') return null;
  const v = data.version;
  return typeof v === 'number' && Number.isInteger(v) && v > current ? v : null;
}

/**
 * A document from untrusted data, or null if it isn't a SimpleCad document
 * this version can read. Older versions are upgraded first. Objects of
 * unknown kinds (and empty groups) are left out; missing or invalid fields
 * get defaults; ids are made unique.
 */
export function sanitizeDoc(input: unknown, migrations = MIGRATIONS, current = FORMAT_VERSION): ParseResult | null {
  const data = upgrade(input, migrations, current);
  if (!data || !Array.isArray(data.objects)) return null;
  const ids = new Set<string>();
  let skipped = 0;
  // Imported meshes first: objects refer to them.
  const assets: Record<string, StoredAsset> = {};
  if (isRecord(data.assets)) {
    for (const [id, a] of Object.entries(data.assets)) {
      if (isRecord(a) && typeof a.positions === 'string' && typeof a.indices === 'string') {
        const asset = { name: typeof a.name === 'string' ? a.name : 'Imported', positions: a.positions, indices: a.indices };
        if (validAsset(asset)) assets[id] = asset;
      }
    }
  }

  const obj = (v: unknown): Obj | null => {
    if (!isRecord(v)) {
      skipped++;
      return null;
    }
    let id = typeof v.id === 'string' && v.id ? v.id : newId();
    if (ids.has(id)) id = newId();
    ids.add(id);
    const base = {
      id,
      pos: vec3(v.pos),
      rot: vec3(v.rot),
      mode: v.mode === 'hole' ? ('hole' as const) : ('solid' as const),
      color: typeof v.color === 'string' && HEX.test(v.color) ? v.color : FALLBACK_COLOR,
      ...(typeof v.name === 'string' ? { name: v.name } : {}),
      ...(v.hidden === true ? { hidden: true } : {}),
      ...(v.locked === true ? { locked: true } : {}),
    };
    if (v.kind === 'group') {
      const children = list(v.children);
      if (!children.length) {
        skipped++;
        return null;
      }
      return { ...base, kind: 'group', children };
    }
    if (v.kind === 'mesh') {
      if (typeof v.asset !== 'string' || !assets[v.asset]) {
        skipped++;
        return null;
      }
      const params = normalizeParams('mesh', (isRecord(v.params) ? v.params : {}) as Record<string, number>);
      return { ...base, kind: 'mesh', params, asset: v.asset, ...(v.flip === true ? { flip: true } : {}) };
    }
    if (typeof v.kind !== 'string' || !SHAPE_KINDS.includes(v.kind as ShapeKind)) {
      skipped++;
      return null;
    }
    const kind = v.kind as ShapeKind;
    const raw = isRecord(v.params) ? v.params : {};
    const params = normalizeParams(kind, raw as Record<string, number>);
    const sh = v.shell;
    const shell =
      SHAPES[kind].shell && isRecord(sh) && typeof sh.wall === 'number' && Number.isFinite(sh.wall) && sh.wall > 0
        ? { shell: { wall: sh.wall, open: sh.open === true } }
        : {};
    return { ...base, kind, params, ...shell };
  };

  const list = (v: unknown): Obj[] => (Array.isArray(v) ? v.map(obj).filter((o): o is Obj => o !== null) : []);

  const objects = list(data.objects);
  return {
    doc: { ...emptyDoc(), objects, ...(Object.keys(assets).length ? { assets: pruneAssets(objects, assets) } : {}) },
    skipped,
    ...(isRecord(data.settings) ? { settings: sanitizeSettings(data.settings) } : {}),
  };
}
