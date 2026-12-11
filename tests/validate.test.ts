import { describe, expect, it } from 'vitest';
import { sanitizeDoc, sanitizeSettings } from '../src/model/validate';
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
