/** Round to the nearest multiple of `step` (no snapping when step <= 0). */
export function snap(v: number, step: number): number {
  if (!(step > 0)) return v;
  const r = Math.round(v / step) * step;
  return Math.abs(r) < 1e-9 ? 0 : Number(r.toFixed(6));
}
