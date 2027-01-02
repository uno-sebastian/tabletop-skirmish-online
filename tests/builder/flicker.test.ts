import { InstancedMesh, Matrix4, Vector3, type Color } from 'three';
import { expect, test, vi } from 'vitest';
import { MAPS } from '../../src/engine/maps';

// The stone texture is painted on a canvas, which there is none of here.
vi.stubGlobal('document', { createElement: () => ({ getContext: () => new Proxy({}, { get: () => () => {}, set: () => true }) }) });
const { Scenery } = await import('../../src/ui/table/terrain');
const { lookOf } = await import('../../src/ui/looks');

interface Slab { lo: number[]; hi: number[]; color: string }
/** Every box that scenery drawn in code is made of, unless it is tilted. */
function slabs(s: InstanceType<typeof Scenery>): Slab[] {
  const out: Slab[] = [], m = new Matrix4(), v = new Vector3();
  s.group.updateMatrixWorld(true);
  s.group.traverse(o => {
    if (!(o instanceof InstancedMesh) || o.geometry.type !== 'BoxGeometry') return;
    for (let i = 0; i < o.count; i++) {
      o.getMatrixAt(i, m);
      m.premultiply(o.matrixWorld);
      const e = m.elements, half = [0, 1, 2].map(k => (Math.abs(e[k]) + Math.abs(e[k + 4]) + Math.abs(e[k + 8])) / 2), at = v.setFromMatrixPosition(m).toArray();
      if ([0, 4, 8].some(k => [0, 1, 2].filter(a => Math.abs(e[k + a]) > 1e-6).length !== 1)) continue;
      const c = o.instanceColor ? [...o.instanceColor.array.slice(i * 3, i * 3 + 3)].map(x => x.toFixed(3)).join() : (o.material as { color: Color }).color.getHexString();
      out.push({ lo: at.map((a, k) => a - half[k]), hi: at.map((a, k) => a + half[k]), color: c });
    }
  });
  return out;
}

/** The table is seen from so far away that surfaces closer together than this, in inches, flicker. */
const CLOSE = 0.004;
/** Pairs of faces in the same plane that look the same way, have different colors and can both be seen. */
function clashes(all: Slab[]): string[] {
  const out = new Set<string>();
  for (const axis of [0, 1, 2]) for (const dir of [1, -1]) {
    const face = (s: Slab) => (dir > 0 ? s.hi : s.lo)[axis], list = [...all].sort((a, b) => face(a) - face(b)), [u, w] = [0, 1, 2].filter(k => k !== axis);
    for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length && face(list[j]) - face(list[i]) < CLOSE; j++) {
      const a = list[i], b = list[j], from = [u, w].map(k => Math.max(a.lo[k], b.lo[k])), to = [u, w].map(k => Math.min(a.hi[k], b.hi[k]));
      // Nobody looks at the underside of what lies on the ground.
      if (a.color === b.color || from.some((f, k) => to[k] - f < 0.01) || (axis === 1 && dir < 0 && face(a) < 0.01)) continue;
      const near = all.filter(s => s !== a && s !== b && s.lo[u] < to[0] && s.hi[u] > from[0] && s.lo[w] < to[1] && s.hi[w] > from[1]);
      const open = [0.1, 0.3, 0.5, 0.7, 0.9].some(p => [0.1, 0.3, 0.5, 0.7, 0.9].some(q => {
        const at = [0, 0, 0];
        at[axis] = face(a) + dir * 0.006; at[u] = from[0] + (to[0] - from[0]) * p; at[w] = from[1] + (to[1] - from[1]) * q;
        return !near.some(s => at.every((x, k) => x > s.lo[k] && x < s.hi[k]));
      }));
      if (open) out.add(`${'xyz'[axis]}${dir > 0 ? '+' : '-'} ${a.color} / ${b.color}, size ${to.map((t, k) => (t - from[k]).toFixed(2)).join(' by ')}, height ${((a.lo[1] + a.hi[1]) / 2).toFixed(2)} and ${((b.lo[1] + b.hi[1]) / 2).toFixed(2)}`);
    }
  }
  return [...out];
}

test.each(MAPS.map(m => [m.id, m] as const))('no surfaces of %s lie in the same plane, which would flicker', (_, m) => {
  for (const rng of [5, 11]) {
    const s = new Scenery(m.build({ rng }), lookOf(m.id)), all = slabs(s), bad = clashes(all);
    s.dispose();
    expect(bad.slice(0, 25), `${all.length} boxes, ${bad.length} clashes`).toEqual([]);
  }
});
