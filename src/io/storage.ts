// Browser storage (IndexedDB): scenes, each saved under its own key, a list
// of them with names and thumbnails, and the user's settings.
import { del, get, set } from 'idb-keyval';
import type { Doc, Settings } from '../model/types';
import { newerVersion, sanitizeDoc, sanitizeSettings, type ParseResult } from '../model/validate';
import { newId, withoutUnusedAssets } from '../model/doc';

/** The single autosaved document of versions before scenes. */
const OLD_DOC_KEY = 'simplecad.doc';
const SETTINGS_KEY = 'simplecad.settings';
const LIST_KEY = 'simplecad.scenes';
const CURRENT_KEY = 'simplecad.current';
export const sceneKey = (id: string): string => `simplecad.scene.${id}`;

export interface SceneMeta {
  id: string;
  name: string;
  /** Last saved, ms since 1970. */
  updated: number;
  /** Small picture of the scene, if one was taken. */
  thumb?: Blob;
}

/** Parse and repair a stored/opened document; null if it isn't one. */
export function parseDoc(data: unknown): ParseResult | null {
  return sanitizeDoc(data);
}

/**
 * The stored scenes and which one was open. The first time, the single
 * autosave of older versions becomes "Scene 1" (it is left in place, so an
 * older cached copy of the app still finds it).
 */
export async function loadScenes(): Promise<{ scenes: SceneMeta[]; current: string }> {
  try {
    const list = await get(LIST_KEY);
    const scenes = Array.isArray(list) ? list.filter(isMeta) : [];
    if (scenes.length) {
      const cur = await get(CURRENT_KEY);
      return { scenes, current: scenes.some((s) => s.id === cur) ? cur : scenes[0].id };
    }
    const first: SceneMeta = { id: newId(), name: 'Scene 1', updated: Date.now() };
    const old = await get(OLD_DOC_KEY);
    if (old !== undefined) await set(sceneKey(first.id), old);
    await saveScenes([first], first.id);
    return { scenes: [first], current: first.id };
  } catch {
    const first: SceneMeta = { id: newId(), name: 'Scene 1', updated: Date.now() };
    return { scenes: [first], current: first.id };
  }
}

function isMeta(v: unknown): v is SceneMeta {
  const m = v as SceneMeta;
  return !!m && typeof m.id === 'string' && typeof m.name === 'string' && typeof m.updated === 'number';
}

export async function saveScenes(scenes: SceneMeta[], current: string): Promise<void> {
  try {
    await set(LIST_KEY, scenes);
    await set(CURRENT_KEY, current);
  } catch (err) {
    console.warn('saving the scene list failed', err);
  }
}

/**
 * A stored scene's document (and settings it carried, from older versions),
 * `{ newer }` if a newer version of the app saved it, or null if empty.
 */
export async function loadSceneDoc(id: string): Promise<ParseResult | { newer: number } | null> {
  try {
    const data = await get(sceneKey(id));
    const newer = newerVersion(data);
    return newer !== null ? { newer } : parseDoc(data);
  } catch {
    return null;
  }
}

/** Store a scene's document. Resolves with whether it was saved (it fails e.g. when the storage is full). */
export async function saveSceneDoc(id: string, doc: Doc): Promise<boolean> {
  try {
    await set(sceneKey(id), doc);
    return true;
  } catch (err) {
    console.warn('saving the scene failed', err);
    return false;
  }
}

export async function deleteSceneDoc(id: string): Promise<void> {
  try {
    await del(sceneKey(id));
  } catch (err) {
    console.warn('deleting the scene failed', err);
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

/**
 * Debounced autosave of the open scene. Scenes written by a newer version
 * of the app are never saved over.
 */
export class Autosave {
  private timer = 0;
  private latest: Doc | null = null;
  private blocked = new Set<string>();
  /** The scene being saved to. */
  target = '';
  /** Called after each save, with the scene id. */
  onSaved: (id: string) => void = () => {};
  /** Called when a save failed. */
  onFailed: () => void = () => {};

  constructor() {
    const flush = () => void this.flush();
    window.addEventListener('pagehide', flush);
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) flush();
    });
  }

  /** Never save over this scene in this session (a newer version's work). */
  block(id: string): void {
    this.blocked.add(id);
    if (id === this.target) {
      this.latest = null;
      clearTimeout(this.timer);
    }
  }

  /** Drop anything pending (e.g. the scene is being deleted). */
  cancel(): void {
    this.latest = null;
    clearTimeout(this.timer);
  }

  schedule(doc: Doc): void {
    if (this.blocked.has(this.target)) return;
    this.latest = doc;
    clearTimeout(this.timer);
    this.timer = window.setTimeout(() => void this.flush(), 400);
  }

  /** Save now if anything is pending (e.g. before switching scenes). */
  async flush(): Promise<void> {
    clearTimeout(this.timer);
    if (!this.latest) return;
    const d = this.latest;
    const id = this.target;
    this.latest = null;
    if (await saveSceneDoc(id, withoutUnusedAssets(d))) this.onSaved(id);
    else this.onFailed();
  }
}
