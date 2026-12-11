import { get, set } from 'idb-keyval';
import type { Doc } from '../model/types';
import { sanitizeDoc, type ParseResult } from '../model/validate';

const KEY = 'simplecad.doc';

/** Parse and repair a stored/opened document; null if it isn't one. */
export function parseDoc(data: unknown): ParseResult | null {
  return sanitizeDoc(data);
}

export async function loadAutosave(): Promise<Doc | null> {
  try {
    return parseDoc(await get(KEY))?.doc ?? null;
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
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) flush();
    });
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
