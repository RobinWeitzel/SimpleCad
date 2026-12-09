import { useEffect, useRef, useState } from 'preact/hooks';
import { FilePlus2, FolderOpen, Image, Menu, Package, Printer, Save } from 'lucide-preact';
import type { App } from '../app';

/** Top-bar menu with file and export actions. */
export function FileMenu({ app }: { app: App }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const close = (e: PointerEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    window.addEventListener('pointerdown', close, true);
    return () => window.removeEventListener('pointerdown', close, true);
  }, [open]);

  const run = (fn: () => void) => () => { setOpen(false); fn(); };
  const scope = app.exportsSelection ? 'selection' : 'all';

  return (
    <div class="menu-wrap" ref={ref}>
      <button class={'tool' + (open ? ' active' : '')} aria-haspopup="menu" aria-expanded={open} title="Menu" onClick={() => setOpen(!open)}>
        <Menu size={20} /><span>Menu</span>
      </button>
      {open && (
        <div class="menu" role="menu">
          <button role="menuitem" onClick={run(() => app.newScene())}><FilePlus2 size={18} /> New scene</button>
          <button role="menuitem" onClick={run(() => void app.openFile())}><FolderOpen size={18} /> Open file…</button>
          <button role="menuitem" onClick={run(() => app.saveFile())}><Save size={18} /> Save file</button>
          <hr />
          <div class="menu-note">Export {scope === 'selection' ? 'the selected objects' : 'everything'}</div>
          <button role="menuitem" onClick={run(() => app.export3MF())}><Package size={18} /> 3MF <small>for slicers, keeps parts &amp; colours</small></button>
          <button role="menuitem" onClick={run(() => app.exportSTL())}><Printer size={18} /> STL <small>one merged mesh</small></button>
          <button role="menuitem" onClick={run(() => void app.saveImage())}><Image size={18} /> Image (PNG) <small>current view</small></button>
        </div>
      )}
    </div>
  );
}
