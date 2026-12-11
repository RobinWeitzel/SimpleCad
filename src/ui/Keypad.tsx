import { useEffect, useReducer, useRef } from 'preact/hooks';
import { Delete } from 'lucide-preact';
import type { App } from '../app';
import { evaluate, fmt, rangeError } from './expr';

const KEYS = ['7', '8', '9', '+', '4', '5', '6', '−', '1', '2', '3', '×', '0', '.', '±', '÷'];

/**
 * Number entry for pen and touch (no on-screen OS keyboard), which also
 * takes keyboard input. Accepts simple arithmetic like "20+5".
 */
export function Keypad({ app }: { app: App }) {
  const req = app.keypad.value;
  // Kept in a ref so fast keyboard input never sees stale state.
  const st = useRef({ req: null as typeof req, text: '', fresh: true });
  const [, rerender] = useReducer((n: number) => n + 1, 0);
  if (st.current.req !== req) st.current = { req, text: req ? fmt(req.value) : '', fresh: true };
  const set = (text: string) => {
    st.current.text = text;
    st.current.fresh = false;
    rerender(0);
  };

  const { text, fresh } = st.current;
  const value = evaluate(text);
  const error = req && value !== null ? rangeError(req, value) : null;
  const close = () => {
    app.keypad.value = null;
  };
  const ok = () => {
    const v = evaluate(st.current.text);
    if (!req || v === null || rangeError(req, v)) return;
    if (req.onOk(v) !== false) close();
  };
  const press = (k: string) => {
    const t = st.current.text;
    if (k === '±') return set(t.startsWith('-') ? t.slice(1) : '-' + t);
    // The first digit (or a minus) replaces the shown value; other
    // operators continue it, so "+5" adds to the current value.
    if (st.current.fresh) return set(k === '−' ? '-' : '+×÷'.includes(k) ? t + k : k);
    set(t + k);
  };
  const back = () => set(st.current.text.slice(0, -1));

  useEffect(() => {
    if (!req) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const map: Record<string, string> = { '-': '−', '*': '×', '/': '÷', ',': '.' };
      const k = map[e.key] ?? e.key;
      if (/^[0-9.+−×÷]$/.test(k)) press(k);
      else if (e.key === 'Backspace') back();
      else if (e.key === 'Enter') ok();
      else if (e.key === 'Escape') close();
      else return;
      e.preventDefault();
      e.stopImmediatePropagation();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  });

  if (!req) return null;
  return (
    <div
      class="modal-backdrop"
      onPointerDown={(e) => {
        if (e.target === e.currentTarget) close();
      }}
    >
      <div class="keypad" role="dialog" aria-label={req.title}>
        <h3>{req.title}</h3>
        <div class={'display' + (value === null || error ? ' invalid' : '') + (fresh ? ' fresh' : '')}>
          <span class="text">{text || '0'}</span>
          <small>{req.unit}</small>
          {value !== null && /[+−×÷]/.test(text.slice(1)) && <span class="result">= {fmt(value)}</span>}
        </div>
        {error && (
          <div class="keypad-error" role="alert">
            {error}
          </div>
        )}
        <div class="keys">
          {KEYS.map((k) => (
            <button key={k} class={'+−×÷'.includes(k) ? 'op' : ''} onClick={() => press(k)}>
              {k}
            </button>
          ))}
          <button class="cancel" onClick={close}>
            Cancel
          </button>
          <button aria-label="Backspace" onClick={back}>
            <Delete size={20} />
          </button>
          <button class="ok" disabled={value === null || !!error} onClick={ok}>
            OK
          </button>
        </div>
      </div>
    </div>
  );
}
