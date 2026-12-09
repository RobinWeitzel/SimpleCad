import { Box, Circle, CircleDot, Cone, Cylinder, Donut, Hexagon, TriangleRight } from 'lucide-preact';
import type { FunctionComponent } from 'preact';
import type { ShapeKind } from '../model/types';

type IconProps = { size?: number };

/** A small outline icon in the same style as lucide's. */
const outline = (d: string) => ({ size = 24 }: IconProps) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
    <path d={d} />
  </svg>
);

const Slot = outline('M8 7h8a5 5 0 0 1 0 10H8A5 5 0 0 1 8 7z');
const Angle = outline('M5 4v16h14v-4H9V4z');
const Channel = outline('M4 5v14h16V5h-4v10H8V5z');
const Tee = outline('M4 4h16v4h-6v12h-4V8H4z');
const Screw = ({ size = 24 }: IconProps) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
    <path d="M5 4h14v5h-4.5v11h-5V9H5z" stroke-dasharray="3 2" />
  </svg>
);

export const SHAPE_ICONS: Record<ShapeKind, FunctionComponent<IconProps>> = {
  box: Box, cylinder: Cylinder, sphere: Circle, tube: CircleDot, cone: Cone, wedge: TriangleRight, prism: Hexagon, torus: Donut,
  slot: Slot, angle: Angle, channel: Channel, tee: Tee, screw: Screw,
};
