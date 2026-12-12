import { useState } from 'preact/hooks';
import type { ComponentChildren } from 'preact';
import {
  AlignCenterHorizontal,
  ArrowDownToLine,
  ChevronDown,
  ChevronUp,
  AlignEndHorizontal,
  AlignStartHorizontal,
  ChevronLeft,
  ChevronRight,
  FlipHorizontal2,
  PencilRuler,
  RotateCw,
} from 'lucide-preact';
import type { App } from '../app';
import { SHAPES } from '../model/shapes';
import { PALETTE, type AlignAt } from '../model/doc';
import { AXES, clean, type Axis } from '../geom/transform';
import type { Obj, ShapeObj } from '../model/types';
import type { Vec3 } from '../geom/vec';
import { fmt } from './expr';

export function Field(props: { label: string; value: number; unit: string; onTap: () => void }) {
  return (
    <button class="field" onClick={props.onTap} aria-label={`${props.label}: ${fmt(props.value)} ${props.unit}`}>
      <span class="label">{props.label}</span>
      <span class="value">{fmt(props.value)}</span>
      <span class="unit">{props.unit}</span>
    </button>
  );
}

function Section(props: { title: ComponentChildren; children: ComponentChildren }) {
  return (
    <section>
      <h4>{props.title}</h4>
      {props.children}
    </section>
  );
}

const AXIS_LABEL: Record<Axis, string> = { x: 'X', y: 'Y', z: 'Z' };

function SizeFields({ app, o }: { app: App; o: ShapeObj }) {
  const def = SHAPES[o.kind];
  return (
    <Section title="Size">
      {def.params.map((p) => (
        <Field
          key={p.key}
          label={p.label}
          value={o.params[p.key] ?? p.default}
          unit={p.unit ?? 'mm'}
          onTap={() =>
            app.openKeypad({
              title: `${def.label} ${p.label.toLowerCase()}`,
              value: o.params[p.key] ?? p.default,
              unit: p.unit ?? 'mm',
              min: p.min,
              max: p.max,
              integer: p.integer,
              onOk: (v) => app.editShapes((x) => (x.kind === o.kind ? { ...x, params: { ...x.params, [p.key]: clean(v) } } : x)),
            })
          }
        />
      ))}
    </Section>
  );
}

/** Hollow out a shape: wall thickness (0 = solid) and, where it can be, an open top. */
function ShellFields({ app, o }: { app: App; o: ShapeObj }) {
  const def = SHAPES[o.kind].shell;
  if (!def) return null;
  const wall = o.shell?.wall ?? 0;
  const setShell = (shell: ShapeObj['shell']) =>
    app.editShapes((x) => {
      if (x.kind !== o.kind) return x;
      const { shell: _, ...rest } = x;
      return shell ? { ...rest, shell } : rest;
    });
  return (
    <Section
      title={
        <>
          Shell <small>hollow inside</small>
        </>
      }
    >
      <Field
        label="Wall"
        value={wall}
        unit="mm"
        onTap={() =>
          app.openKeypad({
            title: 'Shell wall (0 = solid)',
            value: wall,
            unit: 'mm',
            min: 0,
            max: 1000,
            onOk: (v) => setShell(v > 0 ? { wall: clean(v), open: o.shell?.open ?? def.open } : undefined),
          })
        }
      />
      {def.open && wall > 0 && (
        <label class="check">
          <input
            type="checkbox"
            checked={!!o.shell?.open}
            onChange={(e) => setShell({ wall, open: (e.currentTarget as HTMLInputElement).checked })}
          />
          Open top
        </label>
      )}
    </Section>
  );
}

function PlacementFields({ app, o }: { app: App; o: Obj }) {
  const [open, setOpen] = useState(false);
  const setVec = (key: 'pos' | 'rot', i: number, v: number) =>
    app.editSelection((x) => {
      const a = [...x[key]] as Vec3;
      a[i] = clean(v);
      return { ...x, [key]: a };
    });
  if (!open) {
    return (
      <button class="disclosure" onClick={() => setOpen(true)}>
        Position &amp; rotation <ChevronDown size={16} />
      </button>
    );
  }
  return (
    <>
      <button class="disclosure" onClick={() => setOpen(false)}>
        Position &amp; rotation <ChevronUp size={16} />
      </button>
      <Section
        title={
          <>
            Position <small>base centre</small>
          </>
        }
      >
        {AXES.map((a, i) => (
          <Field
            key={a}
            label={AXIS_LABEL[a]}
            value={o.pos[i]}
            unit="mm"
            onTap={() =>
              app.openKeypad({
                title: `Position ${AXIS_LABEL[a]}`,
                value: o.pos[i],
                unit: 'mm',
                onOk: (v) => setVec('pos', i, v),
              })
            }
          />
        ))}
      </Section>
      <Section title="Rotation">
        {AXES.map((a, i) => (
          <Field
            key={a}
            label={AXIS_LABEL[a]}
            value={o.rot[i]}
            unit="°"
            onTap={() =>
              app.openKeypad({
                title: `Rotation about ${AXIS_LABEL[a]}`,
                value: o.rot[i],
                unit: '°',
                onOk: (v) => setVec('rot', i, v),
              })
            }
          />
        ))}
      </Section>
    </>
  );
}

const ALIGN: { at: AlignAt; label: string; Icon: typeof RotateCw }[] = [
  { at: 'min', label: 'start', Icon: AlignStartHorizontal },
  { at: 'mid', label: 'centre', Icon: AlignCenterHorizontal },
  { at: 'max', label: 'end', Icon: AlignEndHorizontal },
];

function AlignFields({ app }: { app: App }) {
  return (
    <Section
      title={
        <>
          Align <small>to the first selected</small>
        </>
      }
    >
      {AXES.map((a) => (
        <div class="row align" key={a}>
          <span class="axis">{AXIS_LABEL[a]}</span>
          {ALIGN.map(({ at, label, Icon }) => (
            <button
              key={at}
              class="chip"
              aria-label={`Align ${AXIS_LABEL[a]} ${label}`}
              title={`${AXIS_LABEL[a]} ${label}`}
              onClick={() => app.alignSelection(a, at)}
            >
              <Icon
                size={16}
                style={a === 'z' ? { transform: 'rotate(-90deg)' } : a === 'y' ? { transform: 'rotate(90deg) scaleX(-1)' } : undefined}
              />
            </button>
          ))}
        </div>
      ))}
    </Section>
  );
}

export function Properties({ app }: { app: App }) {
  const [open, setOpen] = useState(true);
  const sel = app.selection.value;
  if (!sel.length) return null;
  if (!open) {
    return (
      <button class="props-tab" aria-label="Show properties" onClick={() => setOpen(true)}>
        <ChevronLeft size={20} />
      </button>
    );
  }
  const o = app.selectedObj.value;
  const objs = app.levelObjs.value.filter((x) => sel.includes(x.id));
  const allHoles = objs.length > 0 && objs.every((x) => x.mode === 'hole');
  const title = o ? (o.kind === 'group' ? (o.name ?? 'Group') : SHAPES[o.kind].label) : `${sel.length} objects`;
  return (
    <aside class="props" aria-label="Properties">
      <header>
        <strong>{title}</strong>
        <button class="icon" aria-label="Hide properties" onClick={() => setOpen(false)}>
          <ChevronRight size={18} />
        </button>
      </header>
      {objs.some((x) => x.locked) && (
        <p class="locked-note">
          {objs.every((x) => x.locked) ? 'Locked' : 'Some are locked'}: changes leave {objs.length > 1 ? 'those' : 'it'} as{' '}
          {objs.length > 1 ? 'they are' : 'it is'}.{' '}
          <button
            class="link"
            onClick={() =>
              app.setLocked(
                objs.filter((x) => x.locked).map((x) => x.id),
                false,
              )
            }
          >
            Unlock
          </button>
        </p>
      )}
      {/* biome-ignore lint/a11y/useSemanticElements: a two-button switch, not a form fieldset */}
      <div class="segmented" role="group" aria-label="Solid or hole">
        <button class={!allHoles ? 'on' : ''} onClick={() => allHoles && app.toggleHole()}>
          Solid
        </button>
        <button class={allHoles ? 'on' : ''} onClick={() => !allHoles && app.toggleHole()}>
          Hole
        </button>
      </div>
      {o?.kind === 'group' && (
        <button class="chip wide" onClick={() => app.enterGroup(o.id)}>
          <PencilRuler size={16} /> Edit parts
        </button>
      )}
      {o && o.kind !== 'group' && <SizeFields app={app} o={o} />}
      {o && o.kind !== 'group' && o.mode === 'solid' && <ShellFields app={app} o={o} />}
      {o && <PlacementFields app={app} o={o} />}
      {!o && <AlignFields app={app} />}
      <button class="chip wide" onClick={() => app.dropToFloor()}>
        <ArrowDownToLine size={16} /> Drop to floor
      </button>
      <Section title="Turn 90°">
        <div class="row">
          {AXES.map((a) => (
            <button key={a} class="chip" onClick={() => app.rotateSelection(a, 90)}>
              <RotateCw size={14} /> {AXIS_LABEL[a]}
            </button>
          ))}
        </div>
      </Section>
      <Section title="Mirror">
        <div class="row">
          {AXES.map((a) => (
            <button key={a} class="chip" onClick={() => app.mirrorSelection(a)}>
              <FlipHorizontal2 size={14} /> {AXIS_LABEL[a]}
            </button>
          ))}
        </div>
      </Section>
      {!allHoles && (
        <Section title="Colour">
          <div class="swatches">
            {PALETTE.concat(['#9ca3af', '#374151', '#f5f5f4']).map((c) => (
              <button
                key={c}
                class={`swatch${o?.color === c ? ' on' : ''}`}
                style={{ background: c }}
                aria-label={`Colour ${c}`}
                onClick={() => app.setColor(c)}
              />
            ))}
          </div>
        </Section>
      )}
    </aside>
  );
}
