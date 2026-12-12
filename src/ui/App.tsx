import { useEffect, useRef, useState } from 'preact/hooks';
import type { ComponentChildren } from 'preact';
import {
  Ruler,
  Slice,
  ListTree,
  Axis3d,
  ListChecks,
  Box,
  Copy,
  LayoutGrid,
  Eye,
  EyeOff,
  Group,
  Magnet,
  Maximize,
  PanelRight,
  PanelTop,
  Redo2,
  Square,
  SquareDashed,
  Trash2,
  Undo2,
  Ungroup,
  X,
} from 'lucide-preact';
import { App as Controller } from '../app';
import { SHAPES, SHAPE_KINDS } from '../model/shapes';
import { Keypad } from './Keypad';
import { Properties } from './Properties';
import { ObjectList } from './ObjectList';
import { ArrayPanel } from './ArrayPanel';
import { SectionPanel } from './SectionPanel';
import { ScenesPanel } from './ScenesPanel';
import { SHAPE_ICONS } from './icons';
import { FileMenu } from './FileMenu';

function Button(props: {
  label: string;
  onClick?: () => void;
  onPointerDown?: (e: PointerEvent) => void;
  disabled?: boolean;
  active?: boolean;
  children: ComponentChildren;
  hideLabel?: boolean;
}) {
  return (
    <button
      class={`tool${props.active ? ' active' : ''}`}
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
    <Button
      label={ortho ? 'Ortho' : 'Perspective'}
      active={ortho}
      onClick={() => {
        app.vp.setOrthographic(!ortho);
        setOrtho(!ortho);
      }}
    >
      <Axis3d size={20} />
    </Button>
  );
}

function SnapButton({ app }: { app: Controller }) {
  const g = app.settings.value.grid;
  const held = app.snapOff.value.size > 0;
  const next = SNAP_STEPS[(SNAP_STEPS.indexOf(g) + 1) % SNAP_STEPS.length] ?? 5;
  return (
    <Button label={held && g ? 'Snap paused' : g ? `Snap ${g} mm` : 'Snap off'} active={g > 0 && !held} onClick={() => app.setGrid(next)}>
      <Magnet size={20} />
    </Button>
  );
}

function Library({ app }: { app: Controller }) {
  const ready = app.status.value === 'ready';
  return (
    <aside class="library" aria-label="Shapes">
      {SHAPE_KINDS.map((kind) => {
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
  const one = app.selectedObj.value;
  const objs = app.levelObjs.value.filter((o) => app.selection.value.includes(o.id));
  const holes = objs.every((o) => o.mode === 'hole');
  return (
    <div class="contextbar" role="toolbar" aria-label="Selection">
      <span class="count">{n === 1 ? '1 object' : `${n} objects`}</span>
      <Button
        label="Select more"
        active={app.addMode.value}
        onClick={() => {
          app.addMode.value = !app.addMode.value;
        }}
      >
        <ListChecks size={20} />
      </Button>
      {n >= 2 && (
        <Button label="Group" onClick={() => app.groupSelection()}>
          <Group size={20} />
        </Button>
      )}
      {one?.kind === 'group' && (
        <Button label="Ungroup" onClick={() => app.ungroupSelection()}>
          <Ungroup size={20} />
        </Button>
      )}
      <Button label={holes ? 'Solid' : 'Hole'} active={holes} onClick={() => app.toggleHole()}>
        <SquareDashed size={20} />
      </Button>
      <Button label="Duplicate" onClick={() => app.duplicateSelection()}>
        <Copy size={20} />
      </Button>
      <Button label="Array" onClick={() => app.startArray()}>
        <LayoutGrid size={20} />
      </Button>
      <Button label="Delete" onClick={() => app.deleteSelection()}>
        <Trash2 size={20} />
      </Button>
      <Button
        label="Done"
        onClick={() => {
          app.select([]);
          app.addMode.value = false;
        }}
      >
        <X size={20} />
      </Button>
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
    // Drop a saved file anywhere to open it.
    const over = (e: DragEvent) => {
      if (e.dataTransfer?.types.includes('Files')) e.preventDefault();
    };
    const drop = (e: DragEvent) => {
      const f = e.dataTransfer?.files[0];
      if (!f) return;
      e.preventDefault();
      if (/\.stl$/i.test(f.name)) void a.importSTL(f);
      else void a.openFile(f);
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
            <button class="scene-name" title="Scenes" onClick={() => app.openScenesPanel()}>
              {app.currentSceneName.value}
            </button>
            <div class="group">
              <Button label="Undo" disabled={!app.canUndo.value} onClick={() => app.undo()}>
                <Undo2 size={20} />
              </Button>
              <Button label="Redo" disabled={!app.canRedo.value} onClick={() => app.redo()}>
                <Redo2 size={20} />
              </Button>
            </div>
            <div class="group">
              <Button
                label="Objects"
                active={app.showList.value}
                onClick={() => {
                  app.showList.value = !app.showList.value;
                }}
              >
                <ListTree size={20} />
              </Button>
              <Button label="Section" active={!!app.section.value} onClick={() => app.toggleSection()}>
                <Slice size={20} />
              </Button>
              <Button label="Measure" active={app.toolId.value === 'measure'} onClick={() => app.toggleMeasure()}>
                <Ruler size={20} />
              </Button>
              <SnapButton app={app} />
              <Button
                label={app.settings.value.showHoles ? 'Holes shown' : 'Holes hidden'}
                active={app.settings.value.showHoles}
                onClick={() => app.setShowHoles(!app.settings.value.showHoles)}
              >
                {app.settings.value.showHoles ? <Eye size={20} /> : <EyeOff size={20} />}
              </Button>
            </div>
            <nav class="group views" aria-label="Views">
              <Button label="Top" onClick={() => app.vp.setView('top')}>
                <PanelTop size={20} />
              </Button>
              <Button label="Front" onClick={() => app.vp.setView('front')}>
                <Square size={20} />
              </Button>
              <Button label="Right" onClick={() => app.vp.setView('right')}>
                <PanelRight size={20} />
              </Button>
              <Button label="3D" onClick={() => app.vp.setView('iso')}>
                <Box size={20} />
              </Button>
              <OrthoButton app={app} />
              <Button label="Fit" onClick={() => app.fitAll()}>
                <Maximize size={20} />
              </Button>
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
              {app.pathNames.value.map((name, i) => (
                <span key={i} class="crumb">
                  › {name}
                </span>
              ))}
              <button class="chip" onClick={() => app.exitGroup()}>
                Done
              </button>
            </div>
          )}
          {app?.marquee.value &&
            (() => {
              const m = app.marquee.value;
              return (
                <div
                  class="marquee"
                  style={{
                    left: Math.min(m.x0, m.x1),
                    top: Math.min(m.y0, m.y1),
                    width: Math.abs(m.x1 - m.x0),
                    height: Math.abs(m.y1 - m.y0),
                  }}
                />
              );
            })()}
          {app && !app.arrayDraft.value && <ContextBar app={app} />}
          {app && <ArrayPanel app={app} />}
          {app && <ObjectList app={app} />}
          {app && <SectionPanel app={app} />}
          {app && !app.arrayDraft.value && <Properties app={app} />}
        </main>
      </div>
      {app && <ScenesPanel app={app} />}
      {app && <Keypad app={app} />}
    </div>
  );
}
