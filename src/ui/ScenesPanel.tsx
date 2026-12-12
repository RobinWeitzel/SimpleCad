import { useState } from 'preact/hooks';
import { Copy, FilePlus2, Pencil, Trash2, X } from 'lucide-preact';
import type { App } from '../app';
import type { SceneMeta } from '../io/storage';

/** Object URLs for thumbnails, made once per picture. */
const urls = new WeakMap<Blob, string>();
function thumbUrl(b: Blob): string {
  let u = urls.get(b);
  if (!u) {
    u = URL.createObjectURL(b);
    urls.set(b, u);
  }
  return u;
}

function when(ms: number): string {
  const d = new Date(ms);
  const today = new Date();
  const time = d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  return d.toDateString() === today.toDateString() ? `Today ${time}` : `${d.toLocaleDateString()} ${time}`;
}

/** The scenes kept in this browser: open, rename, copy, delete, or start a new one. */
export function ScenesPanel({ app }: { app: App }) {
  const [editing, setEditing] = useState<string | null>(null);
  if (!app.showScenes.value) return null;
  const close = () => {
    app.showScenes.value = false;
    setEditing(null);
  };
  const current = app.currentScene.value;
  const row = (s: SceneMeta) => (
    <li key={s.id} class={s.id === current ? 'current' : ''}>
      <button class="thumb" aria-label={`Open ${s.name}`} onClick={() => app.openScene(s.id).then(close)}>
        {s.thumb ? <img src={thumbUrl(s.thumb)} alt="" /> : <span class="blank" />}
      </button>
      <div class="info">
        {editing === s.id ? (
          <input
            class="rename"
            aria-label="Scene name"
            defaultValue={s.name}
            ref={(el) => el?.focus()}
            onKeyDown={(e) => {
              if (e.key === 'Enter') (e.currentTarget as HTMLInputElement).blur();
              if (e.key === 'Escape') setEditing(null);
            }}
            onBlur={(e) => {
              app.renameScene(s.id, (e.currentTarget as HTMLInputElement).value);
              setEditing(null);
            }}
          />
        ) : (
          <button class="name" onClick={() => app.openScene(s.id).then(close)}>
            {s.name}
          </button>
        )}
        <small>{s.id === current ? 'Open now' : when(s.updated)}</small>
      </div>
      <button class="icon" aria-label={`Rename ${s.name}`} title="Rename" onClick={() => setEditing(s.id)}>
        <Pencil size={16} />
      </button>
      <button class="icon" aria-label={`Copy ${s.name}`} title="Copy" onClick={() => app.duplicateScene(s.id)}>
        <Copy size={16} />
      </button>
      <button
        class="icon"
        aria-label={`Delete ${s.name}`}
        title="Delete"
        onClick={() => {
          if (confirm(`Delete "${s.name}"? This can't be undone.`)) void app.deleteScene(s.id);
        }}
      >
        <Trash2 size={16} />
      </button>
    </li>
  );
  return (
    <div
      class="modal-backdrop"
      onPointerDown={(e) => {
        if (e.target === e.currentTarget) close();
      }}
    >
      <div class="scenes" role="dialog" aria-label="Scenes">
        <header>
          <strong>Scenes</strong>
          <small>kept in this browser</small>
          <button class="icon" aria-label="Close scenes" onClick={close}>
            <X size={18} />
          </button>
        </header>
        <button class="chip wide new" onClick={() => app.newScene().then(close)}>
          <FilePlus2 size={16} /> New scene
        </button>
        <ul>{app.scenes.value.map(row)}</ul>
      </div>
    </div>
  );
}
