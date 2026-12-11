// Checks and repairs documents read from files or browser storage, so a
// damaged or hand-edited file can never stop the app from drawing.
import type { Vec3 } from '../geom/vec';
import { DEFAULT_SETTINGS, emptyDoc, type Doc, type Obj, type Settings, type ShapeKind } from './types';
import { SHAPE_KINDS, normalizeParams } from './shapes';
import { newId } from './doc';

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

/**
 * A document from untrusted data, or null if it isn't a SimpleCad document
 * at all. Objects of unknown kinds (and empty groups) are left out; missing
 * or invalid fields get defaults; ids are made unique.
 */
export function sanitizeDoc(data: unknown): ParseResult | null {
  if (!isRecord(data) || data.format !== 'simplecad' || data.version !== 1 || !Array.isArray(data.objects)) return null;
  const ids = new Set<string>();
  let skipped = 0;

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
    if (typeof v.kind !== 'string' || !SHAPE_KINDS.includes(v.kind as ShapeKind)) {
      skipped++;
      return null;
    }
    const kind = v.kind as ShapeKind;
    const raw = isRecord(v.params) ? v.params : {};
    return { ...base, kind, params: normalizeParams(kind, raw as Record<string, number>) };
  };

  const list = (v: unknown): Obj[] => (Array.isArray(v) ? v.map(obj).filter((o): o is Obj => o !== null) : []);

  const objects = list(data.objects);
  return {
    doc: { ...emptyDoc(), objects },
    skipped,
    ...(isRecord(data.settings) ? { settings: sanitizeSettings(data.settings) } : {}),
  };
}
