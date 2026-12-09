import type { App } from '../app';
import { clean } from '../geom/transform';
import type { ArraySpec } from '../model/doc';
import { fmt } from './expr';

function Field(props: { label: string; value: number; unit: string; onTap: () => void }) {
  return (
    <button class="field" onClick={props.onTap}>
      <span class="label">{props.label}</span>
      <span class="value">{fmt(props.value)}</span>
      <span class="unit">{props.unit}</span>
    </button>
  );
}

/** Sheet for setting up a linear or circular array, previewed live. */
export function ArrayPanel({ app }: { app: App }) {
  const spec = app.arrayDraft.value;
  if (!spec) return null;
  const set = (next: ArraySpec) => app.setArray(next);
  const ask = (title: string, value: number, unit: string, apply: (v: number) => ArraySpec | null) =>
    app.openKeypad({ title, value, unit, onOk: (v) => { const n = apply(v); if (!n) return false; set(n); } });
  const toLinear = (): ArraySpec => ({ kind: 'linear', count: spec.count, step: spec.kind === 'linear' ? spec.step : [20, 0, 0] });
  const toCircular = (): ArraySpec => ({ kind: 'circular', count: spec.kind === 'circular' ? spec.count : Math.max(spec.count, 6), angle: 360, center: [0, 0] });

  return (
    <div class="sheet" role="dialog" aria-label="Array">
      <header><strong>Array</strong></header>
      <div class="segmented">
        <button class={spec.kind === 'linear' ? 'on' : ''} onClick={() => spec.kind !== 'linear' && set(toLinear())}>In a row</button>
        <button class={spec.kind === 'circular' ? 'on' : ''} onClick={() => spec.kind !== 'circular' && set(toCircular())}>In a circle</button>
      </div>
      <Field label="Count (incl. original)" value={spec.count} unit="" onTap={() =>
        ask('Number of copies, including the original', spec.count, '', (v) => (Number.isInteger(v) && v >= 1 && v <= 200 ? { ...spec, count: v } : null))} />
      {spec.kind === 'linear' && (['X', 'Y', 'Z'] as const).map((a, i) => (
        <Field key={a} label={`Spacing ${a}`} value={spec.step[i]} unit="mm" onTap={() =>
          ask(`Spacing along ${a}`, spec.step[i], 'mm', (v) => {
            const step = [...spec.step] as [number, number, number];
            step[i] = clean(v);
            return { ...spec, step };
          })} />
      ))}
      {spec.kind === 'circular' && (
        <>
          <Field label="Angle" value={spec.angle} unit="°" onTap={() =>
            ask('Total angle (360 = full circle)', spec.angle, '°', (v) => (v !== 0 && Math.abs(v) <= 360 ? { ...spec, angle: v } : null))} />
          {(['X', 'Y'] as const).map((a, i) => (
            <Field key={a} label={`Centre ${a}`} value={spec.center[i]} unit="mm" onTap={() =>
              ask(`Centre of the circle, ${a}`, spec.center[i], 'mm', (v) => {
                const center = [...spec.center] as [number, number];
                center[i] = clean(v);
                return { ...spec, center };
              })} />
          ))}
        </>
      )}
      <div class="row actions">
        <button class="chip" onClick={() => app.cancelArray()}>Cancel</button>
        <button class="chip primary" onClick={() => app.applyArray()}>Apply</button>
      </div>
    </div>
  );
}
