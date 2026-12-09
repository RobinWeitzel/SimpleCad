import { useEffect, useRef, useState } from 'preact/hooks';
import { ChevronRight, Eye, EyeOff, Group, Lock, LockOpen, X } from 'lucide-preact';
import type { App } from '../app';
import { SHAPES } from '../model/shapes';
import type { Obj } from '../model/types';
import { SHAPE_ICONS } from './shapeIcons';

/** Default display names: "Box 1", "Box 2", "Group 1", … */
export function displayNames(objs: Obj[]): Map<string, string> {
  const counts = new Map<string, number>();
  const out = new Map<string, string>();
  for (const o of objs) {
    const label = o.kind === 'group' ? 'Group' : SHAPES[o.kind].label;
    const n = (counts.get(label) ?? 0) + 1;
    counts.set(label, n);
    out.set(o.id, o.name ?? `${label} ${n}`);
  }
  return out;
}

function NameEditor({ value, onDone }: { value: string; onDone: (v: string | null) => void }) {
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => { ref.current?.focus(); ref.current?.select(); }, []);
  return (
    <input
      ref={ref}
      class="rename"
      value={value}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === 'Enter') onDone((e.currentTarget as HTMLInputElement).value);
        if (e.key === 'Escape') onDone(null);
      }}
      onBlur={(e) => onDone((e.currentTarget as HTMLInputElement).value)}
    />
  );
}

/** List of the objects at the current level. */
export function PartsPanel({ app, onClose }: { app: App; onClose: () => void }) {
  const objs = app.levelObjs.value;
  const sel = new Set(app.selection.value);
  const names = displayNames(objs);
  const [editing, setEditing] = useState<string | null>(null);
  const lastTap = useRef<{ id: string; t: number } | null>(null);

  const tapRow = (o: Obj, e: MouseEvent) => {
    const now = performance.now();
    const dbl = lastTap.current?.id === o.id && now - lastTap.current.t < 450;
    lastTap.current = { id: o.id, t: now };
    if (dbl) { setEditing(o.id); return; }
    const add = e.shiftKey || e.ctrlKey || e.metaKey || app.addMode.value;
    const cur = app.selection.value;
    app.select(add ? (cur.includes(o.id) ? cur.filter((x) => x !== o.id) : [...cur, o.id]) : [o.id]);
  };

  return (
    <aside class={'parts' + (app.path.value.length ? ' below-crumb' : '')} aria-label="Parts">
      <header>
        <strong>Parts</strong>
        <span class="muted">{objs.length}</span>
        <button class="icon" aria-label="Close parts list" onClick={onClose}><X size={18} /></button>
      </header>
      {!objs.length && <p class="muted empty">Nothing here yet.</p>}
      <ul>
        {objs.map((o) => {
          const Icon = o.kind === 'group' ? Group : SHAPE_ICONS[o.kind];
          return (
            <li key={o.id} class={(sel.has(o.id) ? 'on ' : '') + (o.hidden ? 'hidden ' : '') + (o.mode === 'hole' ? 'hole' : '')}>
              <button class="name" onClick={(e) => tapRow(o, e)} title="Tap to select, double-tap to rename">
                <span class="swatch-dot" style={{ background: o.mode === 'hole' ? 'transparent' : o.color }}><Icon size={16} /></span>
                {editing === o.id
                  ? <NameEditor value={names.get(o.id)!} onDone={(v) => { setEditing(null); if (v !== null && v !== names.get(o.id)) app.rename(o.id, v); }} />
                  : <span class="text">{names.get(o.id)}</span>}
              </button>
              <button class="icon" aria-label={o.hidden ? 'Show' : 'Hide'} onClick={() => app.setHidden(o.id, !o.hidden)}>
                {o.hidden ? <EyeOff size={16} /> : <Eye size={16} />}
              </button>
              <button class="icon" aria-label={o.locked ? 'Unlock' : 'Lock'} onClick={() => app.setLocked(o.id, !o.locked)}>
                {o.locked ? <Lock size={16} /> : <LockOpen size={16} class="faint" />}
              </button>
              {o.kind === 'group' && (
                <button class="icon" aria-label="Edit parts of this group" onClick={() => app.enterGroup(o.id)}><ChevronRight size={16} /></button>
              )}
            </li>
          );
        })}
      </ul>
    </aside>
  );
}
