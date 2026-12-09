import { useEffect, useRef, useState } from 'preact/hooks';
import type { ComponentChildren } from 'preact';
import { Box, Circle, Copy, Cylinder, Magnet, Maximize, PanelRight, PanelTop, Redo2, Square, Trash2, Undo2, X } from 'lucide-preact';
import { App as Controller } from '../app';
import type { ShapeKind } from '../model/types';
import { SHAPES } from '../model/shapes';
import { Keypad } from './Keypad';
import { Properties } from './Properties';

function Button(props: {
  label: string; onClick?: () => void; onPointerDown?: (e: PointerEvent) => void;
  disabled?: boolean; active?: boolean; children: ComponentChildren; hideLabel?: boolean;
}) {
  return (
    <button
      class={'tool' + (props.active ? ' active' : '')}
      title={props.label}
      aria-label={props.label}
      aria-pressed={props.active}
      disabled={props.disabled}
      onClick={props.onClick}
      onPointerDown={props.onPointerDown}
    >
      {props.children}
      {!props.hideLabel && <span>{props.label}</span>}
    </button>
  );
}

const SNAP_STEPS = [1, 5, 10, 0];

function SnapButton({ app }: { app: Controller }) {
  const g = app.doc.value.settings.grid;
  const next = SNAP_STEPS[(SNAP_STEPS.indexOf(g) + 1) % SNAP_STEPS.length] ?? 5;
  return (
    <Button label={g ? `Snap ${g} mm` : 'Snap off'} active={g > 0} onClick={() => app.setGrid(next)}>
      <Magnet size={20} />
    </Button>
  );
}

const SHAPE_ICONS: Record<ShapeKind, typeof Box> = { box: Box, cylinder: Cylinder, sphere: Circle };

function Library({ app }: { app: Controller }) {
  const ready = app.status.value === 'ready';
  return (
    <aside class="library" aria-label="Shapes">
      {(Object.keys(SHAPE_ICONS) as ShapeKind[]).map((kind) => {
        const Icon = SHAPE_ICONS[kind];
        return (
          <Button
            key={kind}
            label={SHAPES[kind].label}
            disabled={!ready}
            active={app.placing.value === kind}
            onPointerDown={(e) => {
              if (e.button !== 0) return;
              e.preventDefault(); // keep the pointer free to drag onto the canvas
              (e.currentTarget as HTMLElement).releasePointerCapture?.(e.pointerId);
              app.startPlace(kind, e);
            }}
          >
            <Icon size={26} />
          </Button>
        );
      })}
    </aside>
  );
}

function ContextBar({ app }: { app: Controller }) {
  const n = app.selection.value.length;
  if (!n) return null;
  return (
    <div class="contextbar" role="toolbar" aria-label="Selection">
      <span class="count">{n === 1 ? '1 object' : `${n} objects`}</span>
      <Button label="Duplicate" onClick={() => app.duplicateSelection()}><Copy size={20} /></Button>
      <Button label="Delete" onClick={() => app.deleteSelection()}><Trash2 size={20} /></Button>
      <Button label="Done" onClick={() => app.select([])}><X size={20} /></Button>
    </div>
  );
}

export function App() {
  const host = useRef<HTMLDivElement>(null);
  const [app, setApp] = useState<Controller | null>(null);

  useEffect(() => {
    const a = new Controller(host.current!);
    setApp(a);
    (window as unknown as { simplecad: unknown }).simplecad = a; // debug / e2e hook
  }, []);

  return (
    <div class="app">
      <header class="topbar">
        <div class="brand">SimpleCad</div>
        {app && (
          <>
            <div class="group">
              <Button label="Undo" disabled={!app.canUndo.value} onClick={() => app.undo()}><Undo2 size={20} /></Button>
              <Button label="Redo" disabled={!app.canRedo.value} onClick={() => app.redo()}><Redo2 size={20} /></Button>
            </div>
            <div class="group"><SnapButton app={app} /></div>
            <nav class="group views" aria-label="Views">
              <Button label="Top" onClick={() => app.vp.setView('top')}><PanelTop size={20} /></Button>
              <Button label="Front" onClick={() => app.vp.setView('front')}><Square size={20} /></Button>
              <Button label="Right" onClick={() => app.vp.setView('right')}><PanelRight size={20} /></Button>
              <Button label="3D" onClick={() => app.vp.setView('iso')}><Box size={20} /></Button>
              <Button label="Fit" onClick={() => app.fitAll()}><Maximize size={20} /></Button>
            </nav>
          </>
        )}
      </header>
      <div class="body">
        {app && <Library app={app} />}
        <main class="stage" ref={host}>
          {app?.status.value === 'loading' && <div class="toast">Loading…</div>}
          {app?.status.value === 'error' && <div class="toast error">Could not load the geometry engine. Try reloading.</div>}
          {app?.hint.value && <div class="toast">{app.hint.value}</div>}
          {app && <ContextBar app={app} />}
          {app && <Properties app={app} />}
        </main>
      </div>
      {app && <Keypad app={app} />}
    </div>
  );
}
