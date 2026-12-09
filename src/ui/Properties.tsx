import { useState } from 'preact/hooks';
import { ChevronRight, ChevronLeft, RotateCw } from 'lucide-preact';
import type { App } from '../app';
import { SHAPES } from '../model/shapes';
import { PALETTE } from '../model/doc';
import { AXES, clean, type Axis } from '../geom/transform';
import type { ShapeObj } from '../model/types';
import type { Vec3 } from '../geom/vec';
import { fmt } from './expr';

function Field(props: { label: string; value: number; unit: string; onTap: () => void }) {
  return (
    <button class="field" onClick={props.onTap} aria-label={`${props.label}: ${fmt(props.value)} ${props.unit}`}>
      <span class="label">{props.label}</span>
      <span class="value">{fmt(props.value)}</span>
      <span class="unit">{props.unit}</span>
    </button>
  );
}

const AXIS_LABEL: Record<Axis, string> = { x: 'X', y: 'Y', z: 'Z' };

function ShapeFields({ app, o }: { app: App; o: ShapeObj }) {
  const def = SHAPES[o.kind];
  const edit = (fn: (o: ShapeObj) => ShapeObj) => app.editSelection(fn);
  const setVec = (key: 'pos' | 'rot', i: number, v: number) =>
    edit((x) => { const a = [...x[key]] as Vec3; a[i] = clean(v); return { ...x, [key]: a }; });

  return (
    <>
      <section>
        <h4>Size</h4>
        {def.params.map((p) => (
          <Field key={p.key} label={p.label} value={o.params[p.key]} unit="mm" onTap={() => app.openKeypad({
            title: `${def.label} ${p.label.toLowerCase()}`, value: o.params[p.key], unit: 'mm',
            onOk: (v) => {
              if (v < p.min || v > p.max) return false;
              edit((x) => ({ ...x, params: { ...x.params, [p.key]: clean(v) } }));
            },
          })} />
        ))}
      </section>
      <section>
        <h4>Position <small>base centre</small></h4>
        {AXES.map((a, i) => (
          <Field key={a} label={AXIS_LABEL[a]} value={o.pos[i]} unit="mm" onTap={() => app.openKeypad({
            title: `Position ${AXIS_LABEL[a]}`, value: o.pos[i], unit: 'mm', onOk: (v) => setVec('pos', i, v),
          })} />
        ))}
      </section>
      <section>
        <h4>Rotation</h4>
        {AXES.map((a, i) => (
          <Field key={a} label={AXIS_LABEL[a]} value={o.rot[i]} unit="°" onTap={() => app.openKeypad({
            title: `Rotation about ${AXIS_LABEL[a]}`, value: o.rot[i], unit: '°', onOk: (v) => setVec('rot', i, v),
          })} />
        ))}
      </section>
    </>
  );
}

export function Properties({ app }: { app: App }) {
  const [open, setOpen] = useState(true);
  const sel = app.selection.value;
  if (!sel.length) return null;
  if (!open) {
    return (
      <button class="props-tab" aria-label="Show properties" onClick={() => setOpen(true)}><ChevronLeft size={20} /></button>
    );
  }
  const o = app.selectedShape.value;
  return (
    <aside class="props" aria-label="Properties">
      <header>
        <strong>{o ? SHAPES[o.kind].label : `${sel.length} objects`}</strong>
        <button class="icon" aria-label="Hide properties" onClick={() => setOpen(false)}><ChevronRight size={18} /></button>
      </header>
      {o && <ShapeFields app={app} o={o} />}
      <section>
        <h4>Turn 90°</h4>
        <div class="row">
          {AXES.map((a) => (
            <button key={a} class="chip" onClick={() => app.rotateSelection(a, 90)}>
              <RotateCw size={14} /> {AXIS_LABEL[a]}
            </button>
          ))}
        </div>
      </section>
      <section>
        <h4>Colour</h4>
        <div class="swatches">
          {PALETTE.concat(['#9ca3af', '#374151', '#f5f5f4']).map((c) => (
            <button key={c} class={'swatch' + (o?.color === c ? ' on' : '')} style={{ background: c }} aria-label={`Colour ${c}`}
              onClick={() => app.editSelection((x) => ({ ...x, color: c }))} />
          ))}
        </div>
      </section>
    </aside>
  );
}
