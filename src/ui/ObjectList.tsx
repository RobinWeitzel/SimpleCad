import { Eye, EyeOff, Lock, LockOpen, X } from 'lucide-preact';
import type { App } from '../app';
import { objIcon, objNames } from './icons';

/**
 * The objects of the level being edited, in order: tap to select
 * (Shift/Ctrl or "Select more" adds), double-tap a group to edit its
 * parts, and show/hide or lock/unlock each one.
 */
export function ObjectList({ app }: { app: App }) {
  if (!app.showList.value) return null;
  const objs = app.levelObjs.value;
  const names = objNames(objs);
  const sel = new Set(app.selection.value);
  return (
    <aside class={`outliner${app.path.value.length ? ' in-group' : ''}`} aria-label="Objects">
      <header>
        <strong>Objects</strong>
        <button
          class="icon"
          aria-label="Close object list"
          onClick={() => {
            app.showList.value = false;
          }}
        >
          <X size={18} />
        </button>
      </header>
      {objs.length === 0 && <p class="empty">Nothing here yet</p>}
      <ul>
        {objs.map((o, i) => {
          const Icon = objIcon(o);
          const name = names[i];
          const cls = [sel.has(o.id) && 'selected', o.hidden && 'hidden', o.mode === 'hole' && 'hole'].filter(Boolean).join(' ');
          return (
            <li key={o.id} class={cls}>
              <button
                class="row"
                aria-pressed={sel.has(o.id)}
                onClick={(e) => app.listSelect(o.id, e.shiftKey || e.ctrlKey || e.metaKey)}
                onDblClick={() => o.kind === 'group' && app.enterGroup(o.id)}
              >
                <Icon size={16} />
                <span class="name">{name}</span>
                {o.mode === 'hole' && <small>hole</small>}
              </button>
              <button
                class="icon"
                aria-label={`${o.hidden ? 'Show' : 'Hide'} ${name}`}
                title={o.hidden ? 'Show' : 'Hide'}
                onClick={() => app.setHidden([o.id], !o.hidden)}
              >
                {o.hidden ? <EyeOff size={16} /> : <Eye size={16} />}
              </button>
              <button
                class={`icon${o.locked ? ' on' : ''}`}
                aria-label={`${o.locked ? 'Unlock' : 'Lock'} ${name}`}
                title={o.locked ? 'Unlock' : 'Lock'}
                onClick={() => app.setLocked([o.id], !o.locked)}
              >
                {o.locked ? <Lock size={16} /> : <LockOpen size={16} />}
              </button>
            </li>
          );
        })}
      </ul>
    </aside>
  );
}
