import { useEffect, useRef, useState } from 'preact/hooks';
import { Box, Maximize, Square, PanelTop, PanelRight } from 'lucide-preact';
import type { ComponentChildren } from 'preact';
import { GRID_RADIUS, Viewport } from '../view/viewport';
import type { ViewName } from '../geom/views';

function ToolButton(props: { label: string; onClick: () => void; children: ComponentChildren }) {
  return (
    <button class="tool" title={props.label} aria-label={props.label} onClick={props.onClick}>
      {props.children}
      <span>{props.label}</span>
    </button>
  );
}

export function App() {
  const host = useRef<HTMLDivElement>(null);
  const [vp, setVp] = useState<Viewport | null>(null);

  useEffect(() => {
    const v = new Viewport(host.current!);
    setVp(v);
    // Debug/test hook. The kernel stays a separate lazy chunk.
    (window as unknown as { simplecad: unknown }).simplecad = { vp: v, kernel: () => import('../geom/kernel').then((m) => m.loadKernel()) };
    return () => v.dispose();
  }, []);

  const view = (n: ViewName) => () => vp?.setView(n);

  return (
    <div class="app">
      <header class="topbar">
        <div class="brand">SimpleCad</div>
        <nav class="views" aria-label="Views">
          <ToolButton label="Top" onClick={view('top')}><PanelTop size={20} /></ToolButton>
          <ToolButton label="Front" onClick={view('front')}><Square size={20} /></ToolButton>
          <ToolButton label="Right" onClick={view('right')}><PanelRight size={20} /></ToolButton>
          <ToolButton label="3D" onClick={view('iso')}><Box size={20} /></ToolButton>
          <ToolButton label="Fit" onClick={() => vp?.fit([0, 0, 0], GRID_RADIUS)}><Maximize size={20} /></ToolButton>
        </nav>
      </header>
      <main class="stage" ref={host} />
    </div>
  );
}
