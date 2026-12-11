import { describe, expect, it } from 'vitest';
import { FORMAT_VERSION, newerVersion, sanitizeDoc, sanitizeSettings, upgrade } from '../src/model/validate';
import { parseDoc } from '../src/io/storage';
import { loadKernel } from '../src/geom/kernel';
import { evaluate } from '../src/geom/evaluate';
import type { GroupObj, ShapeObj } from '../src/model/types';

const doc = (objects: unknown[], settings?: unknown) => ({ format: 'simplecad', version: 1, units: 'mm', objects, settings });

describe('sanitizeDoc', () => {
  it('rejects things that are not documents', () => {
    for (const d of [null, 42, 'x', [], {}, { format: 'simplecad', version: 2, objects: [] }, { format: 'simplecad', version: 1 }]) {
      expect(sanitizeDoc(d)).toBeNull();
    }
  });

  it('leaves out unknown kinds and empty groups, counting them', () => {
    const r = sanitizeDoc(doc([{ kind: 'nope' }, 7, { kind: 'group', children: [] }, { kind: 'box' }]))!;
    expect(r.skipped).toBe(3);
    expect(r.doc.objects.map((o) => o.kind)).toEqual(['box']);
  });

  it('repairs missing and invalid fields', () => {
    const r = sanitizeDoc(
      doc([
        { kind: 'cylinder', pos: [1, 'a', null], rot: 'x', mode: 'weird', color: 'red', params: { dia: -5, h: 'tall' }, hidden: 'yes' },
      ]),
    )!;
    const o = r.doc.objects[0] as ShapeObj;
    expect(r.skipped).toBe(0);
    expect(o.id).toMatch(/.+/);
    expect(o.pos).toEqual([1, 0, 0]);
    expect(o.rot).toEqual([0, 0, 0]);
    expect(o.mode).toBe('solid');
    expect(o.color).toMatch(/^#[0-9a-f]{6}$/i);
    expect(o.params).toEqual({ dia: 0.1, h: 20 });
    expect(o.hidden).toBeUndefined();
  });

  it('makes ids unique, also inside groups', () => {
    const r = sanitizeDoc(
      doc([
        { id: 'a', kind: 'box' },
        {
          id: 'a',
          kind: 'group',
          children: [
            { id: 'a', kind: 'sphere' },
            { id: 'b', kind: 'cone', mode: 'hole' },
          ],
        },
      ]),
    )!;
    const g = r.doc.objects[1] as GroupObj;
    const ids = [r.doc.objects[0].id, g.id, ...g.children.map((c) => c.id)];
    expect(new Set(ids).size).toBe(4);
    expect(ids[0]).toBe('a');
    expect(g.children[1].mode).toBe('hole');
  });

  it('keeps settings from older documents apart, cleaned', () => {
    const old = sanitizeDoc(doc([], { grid: -1, showHoles: 'no' }))!;
    expect(old.settings).toEqual({ grid: 5, showHoles: true });
    expect(old.doc).not.toHaveProperty('settings');
    expect(sanitizeDoc(doc([], { grid: 10, showHoles: false }))!.settings).toEqual({ grid: 10, showHoles: false });
    expect(sanitizeDoc(doc([]))!.settings).toBeUndefined();
    expect(sanitizeSettings('junk')).toEqual({ grid: 5, showHoles: true });
  });

  it('a repaired document can always be built', async () => {
    const k = await loadKernel();
    const r = parseDoc(
      doc([
        { kind: 'torus', params: { dia: 1e9, t: NaN } },
        {
          kind: 'group',
          pos: [0, 0, 'x'],
          children: [{ kind: 'prism', params: { n: 2.6 } }, { kind: 'bogus' }, { kind: 'wedge', mode: 'hole' }],
        },
      ]),
    )!;
    expect(r.skipped).toBe(1);
    for (const o of r.doc.objects) expect(evaluate(k, o).indices.length).toBeGreaterThan(0);
  });
});

describe('file versions', () => {
  it('reads the current version and reports newer ones', () => {
    expect(FORMAT_VERSION).toBe(1);
    expect(sanitizeDoc(doc([{ kind: 'box' }]))).not.toBeNull();
    const future = { format: 'simplecad', version: FORMAT_VERSION + 1, objects: [] };
    expect(sanitizeDoc(future)).toBeNull();
    expect(newerVersion(future)).toBe(FORMAT_VERSION + 1);
    expect(newerVersion(doc([]))).toBeNull();
    expect(newerVersion({ format: 'other', version: 99 })).toBeNull();
  });

  it('upgrades older documents step by step', () => {
    // Pretend we are at version 3: v1 called boxes "cube", v2 kept a "parts" list.
    const migrations = {
      1: (d: Record<string, unknown>) => ({
        ...d,
        parts: (d.objects as { kind: string }[]).map((o) => (o.kind === 'cube' ? { ...o, kind: 'box' } : o)),
      }),
      2: ({ parts, ...d }: Record<string, unknown>) => ({ ...d, objects: parts }),
    };
    const r = sanitizeDoc({ format: 'simplecad', version: 1, objects: [{ kind: 'cube' }, { kind: 'sphere' }] }, migrations, 3)!;
    expect(r.doc.objects.map((o) => o.kind)).toEqual(['box', 'sphere']);
    expect(upgrade({ format: 'simplecad', version: 2, parts: [] }, migrations, 3)).toMatchObject({ version: 3, objects: [] });
    // A missing step means the file can't be read, rather than read wrongly.
    expect(upgrade({ format: 'simplecad', version: 1, objects: [] }, { 2: migrations[2] }, 3)).toBeNull();
    expect(upgrade({ format: 'simplecad', version: 0.5, objects: [] }, migrations, 3)).toBeNull();
  });
});
