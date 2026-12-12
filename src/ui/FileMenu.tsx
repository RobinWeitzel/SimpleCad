import { useEffect, useRef, useState } from 'preact/hooks';
import { FilePlus2, FileUp, FolderOpen, Image, Layers, Menu, Package, Printer, Save } from 'lucide-preact';
import type { App } from '../app';

/** Top-bar menu with file and export actions. */
export function FileMenu({ app }: { app: App }) {
  const [open, setOpen] = useState(false);
  /** Where the dropdown goes: fixed to the window, since the top bar scrolls sideways and would clip it. */
  const [at, setAt] = useState<{ top: number; left: number }>({ top: 0, left: 0 });
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const close = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    window.addEventListener('pointerdown', close, true);
    return () => window.removeEventListener('pointerdown', close, true);
  }, [open]);

  const run = (fn: () => void) => () => {
    setOpen(false);
    fn();
  };
  const scope = app.exportsSelection ? 'selection' : 'all';

  return (
    <div class="menu-wrap" ref={ref}>
      <button
        class={`tool${open ? ' active' : ''}`}
        aria-haspopup="menu"
        aria-expanded={open}
        title="Menu"
        onClick={(e) => {
          const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
          setAt({ top: r.bottom + 6, left: Math.max(4, Math.min(r.left, window.innerWidth - 330)) });
          setOpen(!open);
        }}
      >
        <Menu size={20} />
        <span>Menu</span>
      </button>
      {open && (
        <div class="menu" role="menu" style={{ top: at.top, left: at.left }}>
          <button role="menuitem" onClick={run(() => void app.newScene())}>
            <FilePlus2 size={18} /> New scene
          </button>
          <button role="menuitem" onClick={run(() => app.openScenesPanel())}>
            <Layers size={18} /> Scenes… <small>kept in this browser</small>
          </button>
          <button role="menuitem" onClick={run(() => void app.openFile())}>
            <FolderOpen size={18} /> Open file…
          </button>
          <button role="menuitem" onClick={run(() => void app.importSTL())}>
            <FileUp size={18} /> Import STL… <small>as an object</small>
          </button>
          <button role="menuitem" onClick={run(() => app.saveFile())}>
            <Save size={18} /> Save file
          </button>
          <hr />
          <div class="menu-note">Export {scope === 'selection' ? 'the selected objects' : 'everything'}</div>
          <button role="menuitem" onClick={run(() => app.export3MF())}>
            <Package size={18} /> 3MF <small>for slicers, keeps parts &amp; colours</small>
          </button>
          <button role="menuitem" onClick={run(() => app.exportSTL())}>
            <Printer size={18} /> STL <small>one merged mesh</small>
          </button>
          <button role="menuitem" onClick={run(() => void app.saveImage())}>
            <Image size={18} /> Image (PNG) <small>current view</small>
          </button>
        </div>
      )}
    </div>
  );
}
