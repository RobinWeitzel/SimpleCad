import type { Vec3 } from '../geom/vec';

export type ShapeKind =
  | 'box'
  | 'cylinder'
  | 'sphere'
  | 'tube'
  | 'cone'
  | 'wedge'
  | 'prism'
  | 'torus'
  | 'slot'
  | 'lprofile'
  | 'uprofile'
  | 'tprofile'
  | 'screw';

interface ObjBase {
  id: string;
  name?: string;
  /** Position of the object's base centre, mm. */
  pos: Vec3;
  /** Rotation in degrees, XYZ order. */
  rot: Vec3;
  mode: 'solid' | 'hole';
  /** CSS hex colour, e.g. "#4f86f7". Ignored for holes. */
  color: string;
  hidden?: boolean;
  locked?: boolean;
}

export interface ShapeObj extends ObjBase {
  kind: ShapeKind;
  params: Record<string, number>;
  /** Hollowed out to this wall thickness (mm), optionally open at the top. Only shapes that support it. */
  shell?: Shell;
}

export interface Shell {
  wall: number;
  open: boolean;
}

export interface GroupObj extends ObjBase {
  kind: 'group';
  /** Positions relative to the group. */
  children: Obj[];
}

export type Obj = ShapeObj | GroupObj;

/**
 * The user's preferences. Not part of the document: not saved in files and
 * not undone. (Documents before this change carried them as `settings`.)
 */
export interface Settings {
  /** Grid snap step in mm (0 = off). */
  grid: number;
  showHoles: boolean;
}

export interface Doc {
  format: 'simplecad';
  version: 1;
  units: 'mm';
  objects: Obj[];
}

export const DEFAULT_SETTINGS: Settings = { grid: 5, showHoles: true };

export function emptyDoc(): Doc {
  return { format: 'simplecad', version: 1, units: 'mm', objects: [] };
}
