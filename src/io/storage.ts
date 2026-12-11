import { get, set } from 'idb-keyval';
import type { Doc, Settings } from '../model/types';
import { sanitizeDoc, sanitizeSettings, type ParseResult } from '../model/validate';

const KEY = 'simplecad.doc';
const SETTINGS_KEY = 'simplecad.settings';

/** Parse and repair a stored/opened document; null if it isn't one. */
export function parseDoc(data: unknown): ParseResult | null {
  return sanitizeDoc(data);
}

/** The autosaved document (and settings it carried, from older versions). */
export async function loadAutosave(): Promise<ParseResult | null> {
  try {
    return parseDoc(await get(KEY));
  } catch {
    return null;
  }
}

/** Stored settings, or null if none were ever saved. */
export async function loadSettings(): Promise<Settings | null> {
  try {
    const s = await get(SETTINGS_KEY);
    return s === undefined ? null : sanitizeSettings(s);
  } catch {
    return null;
  }
}

export function saveSettings(s: Settings): void {
  set(SETTINGS_KEY, s).catch((err) => console.warn('saving settings failed', err));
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
