import { get, set } from 'idb-keyval';
import type { Doc, Settings } from '../model/types';
import { newerVersion, sanitizeDoc, sanitizeSettings, type ParseResult } from '../model/validate';

const KEY = 'simplecad.doc';
const SETTINGS_KEY = 'simplecad.settings';

/** Parse and repair a stored/opened document; null if it isn't one. */
export function parseDoc(data: unknown): ParseResult | null {
  return sanitizeDoc(data);
}

/**
 * The autosaved document (and settings it carried, from older versions),
 * or `{ newer }` if a newer version of the app saved it.
 */
export async function loadAutosave(): Promise<ParseResult | { newer: number } | null> {
  try {
    const data = await get(KEY);
    const newer = newerVersion(data);
    return newer !== null ? { newer } : parseDoc(data);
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

  private off = false;

  /** Stop saving for this session (e.g. not to overwrite a newer version's work). */
  disable(): void {
    this.off = true;
    this.latest = null;
    clearTimeout(this.timer);
  }

  schedule(doc: Doc): void {
    if (this.off) return;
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
