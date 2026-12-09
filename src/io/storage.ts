import { get, set } from 'idb-keyval';
import { emptyDoc, DEFAULT_SETTINGS, type Doc } from '../model/types';

const KEY = 'simplecad.doc';

/** Parse and validate a stored/opened document; null if it isn't one. */
export function parseDoc(data: unknown): Doc | null {
  const d = data as Partial<Doc> | null;
  if (!d || d.format !== 'simplecad' || d.version !== 1 || !Array.isArray(d.objects)) return null;
  return { ...emptyDoc(), objects: d.objects, settings: { ...DEFAULT_SETTINGS, ...d.settings } };
}

export async function loadAutosave(): Promise<Doc | null> {
  try {
    return parseDoc(await get(KEY));
  } catch {
    return null;
  }
}

/** Debounced autosave to IndexedDB. */
export class Autosave {
  private timer = 0;
  private latest: Doc | null = null;

  constructor() {
    const flush = () => this.flush();
    window.addEventListener('pagehide', flush);
    document.addEventListener('visibilitychange', () => { if (document.hidden) flush(); });
  }

  schedule(doc: Doc): void {
    this.latest = doc;
    clearTimeout(this.timer);
    this.timer = window.setTimeout(() => this.flush(), 400);
  }

  flush(): void {
    clearTimeout(this.timer);
    if (!this.latest) return;
    const d = this.latest;
    this.latest = null;
    set(KEY, d).catch((err) => console.warn('autosave failed', err));
  }
}
