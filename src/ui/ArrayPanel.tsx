import type { App } from '../app';
import { AXES, type Axis } from '../geom/transform';
import { MAX_ARRAY_COUNT, type ArraySpec, type CircleArray, type LineArray } from '../model/arrays';
import { Field } from './Properties';

const AXIS_LABEL: Record<Axis, string> = { x: 'X', y: 'Y', z: 'Z' };

/**
 * Set up an array of the selection: in a line or round a circle, with the
 * copies previewed live. Done keeps them (one undo step), Cancel drops them.
 */
export function ArrayPanel({ app }: { app: App }) {
  const spec = app.arrayDraft.value;
  if (!spec) return null;
  const set = (patch: Partial<LineArray> | Partial<CircleArray>) => app.setArray({ ...spec, ...patch } as ArraySpec);
  const number = (
    label: string,
    value: number,
    unit: string,
    onOk: (v: number) => void,
    range: { min?: number; max?: number; integer?: boolean } = {},
  ) => (
    <Field
      label={label}
      value={value}
      unit={unit}
      onTap={() => app.openKeypad({ title: `Array ${label.toLowerCase()}`, value, unit, ...range, onOk: (v) => onOk(v) })}
    />
  );
  const toLine = () => app.setArray({ kind: 'line', count: spec.count, axis: 'x', spacing: app.arraySpacing('x') });
  const toCircle = () => {
    const count = Math.max(spec.count, 6);
    app.setArray({ kind: 'circle', count, angle: 360, center: app.arrayCenter(count), turn: true });
  };
  // A new direction gets the gap that fits it, unless a spacing was typed.
  const setAxis = (axis: Axis) => {
    if (spec.kind !== 'line') return;
    const auto = spec.spacing === app.arraySpacing(spec.axis);
    set({ axis, spacing: auto ? app.arraySpacing(axis) : spec.spacing });
  };

  return (
    <div class="array-panel" role="dialog" aria-label="Array">
      <header>
        <strong>Array</strong>
        <small>{spec.count} in total</small>
      </header>
      {/* biome-ignore lint/a11y/useSemanticElements: a two-button switch, not a form fieldset */}
      <div class="segmented" role="group" aria-label="Line or circle">
        <button class={spec.kind === 'line' ? 'on' : ''} onClick={() => spec.kind !== 'line' && toLine()}>
          Line
        </button>
        <button class={spec.kind === 'circle' ? 'on' : ''} onClick={() => spec.kind !== 'circle' && toCircle()}>
          Circle
        </button>
      </div>
      {number('Count', spec.count, '', (v) => set({ count: v }), { min: 2, max: MAX_ARRAY_COUNT, integer: true })}
      {spec.kind === 'line' ? (
        <>
          {number('Spacing', spec.spacing, 'mm', (v) => set({ spacing: v }))}
          {/* biome-ignore lint/a11y/useSemanticElements: a three-button switch, not a form fieldset */}
          <div class="segmented" role="group" aria-label="Direction">
            {AXES.map((a) => (
              <button key={a} class={spec.axis === a ? 'on' : ''} onClick={() => setAxis(a)}>
                {AXIS_LABEL[a]}
              </button>
            ))}
          </div>
        </>
      ) : (
        <>
          {number('Angle', spec.angle, '°', (v) => set({ angle: v }), { min: -360, max: 360 })}
          {number('Centre X', spec.center[0], 'mm', (v) => set({ center: [v, spec.center[1]] }))}
          {number('Centre Y', spec.center[1], 'mm', (v) => set({ center: [spec.center[0], v] }))}
          <label class="check">
            <input type="checkbox" checked={spec.turn} onChange={(e) => set({ turn: (e.currentTarget as HTMLInputElement).checked })} />
            Turn copies with the circle
          </label>
        </>
      )}
      <div class="row actions">
        <button class="chip" onClick={() => app.cancelArray()}>
          Cancel
        </button>
        <button class="chip primary" onClick={() => app.finishArray()}>
          Done
        </button>
      </div>
    </div>
  );
}
