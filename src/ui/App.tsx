import { useEffect, useRef, useState } from 'preact/hooks';
import type { ComponentChildren } from 'preact';
import { Ruler, Axis3d, ListChecks, ListTree, Box, Copy, Grid3x3, MoreHorizontal, Eye, EyeOff, Group, Magnet, Maximize, PanelRight, PanelTop, Redo2, Square, SquareDashed, Trash2, Undo2, Ungroup, X } from 'lucide-preact';
import { App as Controller } from '../app';
import type { ShapeKind } from '../model/types';
import { MORE_KINDS, SHAPES, SHAPE_KINDS } from '../model/shapes';
import { SHAPE_ICONS } from './shapeIcons';
import { Keypad } from './Keypad';
import { Properties } from './Properties';
import { FileMenu } from './FileMenu';
import { ArrayPanel } from './ArrayPanel';
import { PartsPanel } from './PartsPanel';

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

function OrthoButton({ app }: { app: Controller }) {
  const [ortho, setOrtho] = useState(false);
  return (
    <Button label={ortho ? 'Ortho' : 'Perspective'} active={ortho} onClick={() => { app.vp.setOrthographic(!ortho); setOrtho(!ortho); }}>
      <Axis3d size={20} />
    </Button>
  );
}

function SnapButton({ app }: { app: Controller }) {
  const g = app.doc.value.settings.grid;
  const held = app.snapOff.value.size > 0;
  const next = SNAP_STEPS[(SNAP_STEPS.indexOf(g) + 1) % SNAP_STEPS.length] ?? 5;
  return (
    <Button label={held && g ? 'Snap paused' : g ? `Snap ${g} mm` : 'Snap off'} active={g > 0 && !held} onClick={() => app.setGrid(next)}>
      <Magnet size={20} />
    </Button>
  );
}

function ShapeButton({ app, kind, onStart }: { app: Controller; kind: ShapeKind; onStart?: () => void }) {
  const Icon = SHAPE_ICONS[kind];
  return (
    <Button
      label={SHAPES[kind].label}
      disabled={app.status.value !== 'ready'}
      active={app.placing.value === kind}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        e.preventDefault(); // keep the pointer free to drag onto the canvas
        (e.currentTarget as HTMLElement).releasePointerCapture?.(e.pointerId);
        onStart?.();
        app.startPlace(kind, e);
      }}
    >
      <Icon size={26} />
    </Button>
  );
}

function Library({ app }: { app: Controller }) {
  const [more, setMore] = useState(false);
  const moreActive = more || MORE_KINDS.includes(app.placing.value as ShapeKind);
  useEffect(() => {
    if (!more) return;
    const close = (e: PointerEvent) => {
      if (!(e.target as HTMLElement).closest?.('.library')) setMore(false);
    };
    window.addEventListener('pointerdown', close, true);
    return () => window.removeEventListener('pointerdown', close, true);
  }, [more]);
  return (
    <aside class="library" aria-label="Shapes">
      {SHAPE_KINDS.map((kind) => <ShapeButton key={kind} app={app} kind={kind} />)}
      <Button label="More" active={moreActive} onClick={() => setMore(!more)}><MoreHorizontal size={26} /></Button>
      {more && (
        <div class="flyout" role="menu" aria-label="More shapes">
          {MORE_KINDS.map((kind) => <ShapeButton key={kind} app={app} kind={kind} onStart={() => setTimeout(() => setMore(false))} />)}
        </div>
      )}
    </aside>
  );
}

function ContextBar({ app }: { app: Controller }) {
  const n = app.selection.value.length;
  if (!n || app.arrayDraft.value) return null;
  const one = app.selectedObj.value;
  const objs = app.levelObjs.value.filter((o) => app.selection.value.includes(o.id));
  const holes = objs.every((o) => o.mode === 'hole');
  return (
    <div class="contextbar" role="toolbar" aria-label="Selection">
      <span class="count">{n === 1 ? '1 object' : `${n} objects`}</span>
      <Button label="Select more" active={app.addMode.value} onClick={() => { app.addMode.value = !app.addMode.value; }}><ListChecks size={20} /></Button>
      {n >= 2 && <Button label="Group" onClick={() => app.groupSelection()}><Group size={20} /></Button>}
      {one?.kind === 'group' && <Button label="Ungroup" onClick={() => app.ungroupSelection()}><Ungroup size={20} /></Button>}
      <Button label={holes ? 'Solid' : 'Hole'} active={holes} onClick={() => app.toggleHole()}><SquareDashed size={20} /></Button>
      <Button label="Duplicate" onClick={() => app.duplicateSelection()}><Copy size={20} /></Button>
      <Button label="Array" onClick={() => app.openArray()}><Grid3x3 size={20} /></Button>
      <Button label="Delete" onClick={() => app.deleteSelection()}><Trash2 size={20} /></Button>
      <Button label="Done" onClick={() => { app.select([]); app.addMode.value = false; }}><X size={20} /></Button>
    </div>
  );
}

export function App() {
  const host = useRef<HTMLDivElement>(null);
  const [app, setApp] = useState<Controller | null>(null);
  const [parts, setParts] = useState(false);

  useEffect(() => {
    const a = new Controller(host.current!);
    setApp(a);
    (window as unknown as { simplecad: unknown }).simplecad = a; // debug / e2e hook
    // Drop a saved file anywhere to open it.
    const over = (e: DragEvent) => { if (e.dataTransfer?.types.includes('Files')) e.preventDefault(); };
    const drop = (e: DragEvent) => {
      const f = e.dataTransfer?.files[0];
      if (!f) return;
      e.preventDefault();
      void a.openFile(f);
    };
    window.addEventListener('dragover', over);
    window.addEventListener('drop', drop);
  }, []);

  return (
    <div class="app">
      <header class="topbar">
        <div class="brand">SimpleCad</div>
        {app && (
          <>
            <FileMenu app={app} />
            <div class="group">
              <Button label="Undo" disabled={!app.canUndo.value} onClick={() => app.undo()}><Undo2 size={20} /></Button>
              <Button label="Redo" disabled={!app.canRedo.value} onClick={() => app.redo()}><Redo2 size={20} /></Button>
            </div>
            <div class="group">
              <Button label="Parts" active={parts} onClick={() => setParts(!parts)}><ListTree size={20} /></Button>
              <Button label="Measure" active={app.toolId.value === 'measure'} onClick={() => app.toggleMeasure()}><Ruler size={20} /></Button>
              <SnapButton app={app} />
              <Button label={app.doc.value.settings.showHoles ? 'Holes shown' : 'Holes hidden'} active={app.doc.value.settings.showHoles}
                onClick={() => app.setShowHoles(!app.doc.value.settings.showHoles)}>
                {app.doc.value.settings.showHoles ? <Eye size={20} /> : <EyeOff size={20} />}
              </Button>
            </div>
            <nav class="group views" aria-label="Views">
              <Button label="Top" onClick={() => app.vp.setView('top')}><PanelTop size={20} /></Button>
              <Button label="Front" onClick={() => app.vp.setView('front')}><Square size={20} /></Button>
              <Button label="Right" onClick={() => app.vp.setView('right')}><PanelRight size={20} /></Button>
              <Button label="3D" onClick={() => app.vp.setView('iso')}><Box size={20} /></Button>
              <OrthoButton app={app} />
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
          {app && app.path.value.length > 0 && (
            <div class="breadcrumb">
              <span>Editing</span>
              {app.pathNames.value.map((name, i) => <span key={i} class="crumb">› {name}</span>)}
              <button class="chip" onClick={() => app.exitGroup()}>Done</button>
            </div>
          )}
          {app?.marquee.value && (() => {
            const m = app.marquee.value;
            return <div class="marquee" style={{ left: Math.min(m.x0, m.x1), top: Math.min(m.y0, m.y1), width: Math.abs(m.x1 - m.x0), height: Math.abs(m.y1 - m.y0) }} />;
          })()}
          {app && <ContextBar app={app} />}
          {app && !app.arrayDraft.value && <Properties app={app} />}
          {app && <ArrayPanel app={app} />}
          {app && parts && <PartsPanel app={app} onClose={() => setParts(false)} />}
        </main>
      </div>
      {app && <Keypad app={app} />}
    </div>
  );
}
