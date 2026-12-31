import { BoxGeometry } from 'three';
import { afterAll, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest';
import { MINIS } from '../../src/data/minis';
import { BUILTIN } from '../../src/data/teams';
import { newGame } from '../../src/engine/game';
import { MAPS } from '../../src/engine/maps';
import type { Terrain, UnitDef } from '../../src/engine/types';
import { look } from '../../src/ui/table/figure';
import { modelsFor } from '../../src/ui/table/needs';
import { Scenery } from '../../src/ui/table/terrain';

/** Every file that the drawing code asked for. */
const asked = vi.hoisted(() => new Set<string>());
vi.mock('../../src/ui/table/assets', async original => {
  const real = await original<typeof import('../../src/ui/table/assets')>(), box = new BoxGeometry(3, 2, 2);
  box.computeBoundingBox();
  return {
    ...real,
    sceneryGeometry: (f: string) => { asked.add(f); return box; }, boxOf: (f: string) => { asked.add(f); return box.boundingBox; },
    miniGeometry: (mini: string, _: string, pose: number) => { const { files } = MINIS[mini]; asked.add(files[pose % files.length]); return box; },
  };
});

const draw = (terrain: Terrain[]) => { asked.clear(); new Scenery(terrain).dispose(); return [...asked].sort(); };
const needs = (terrain: Terrain[], units: { def: UnitDef }[] = []) => modelsFor({ terrain, units } as Parameters<typeof modelsFor>[0]).sort();

describe('a match loads only the models it draws', () => {
  // The brick texture is painted on a canvas, which there is none of here.
  beforeAll(() => vi.stubGlobal('document', { createElement: () => ({ getContext: () => ({ fillRect() {} }) }) }));
  afterAll(() => vi.unstubAllGlobals());
  beforeEach(() => asked.clear());

  test('the scenery of every map', () => {
    for (const m of MAPS) for (let seed = 1; seed <= (m.id === 'random' ? 60 : 1); seed++) {
      const terrain = newGame([BUILTIN[0], BUILTIN[1]], ['a', 'b'], seed * 7919, null, m.id).terrain;
      expect(needs(terrain), `${m.id} ${seed}`).toEqual(draw(terrain));
    }
  });
  test('every pose of every built-in team, and nobody else\'s', () => {
    for (const [i, a] of BUILTIN.entries()) {
      const b = BUILTIN[(i + 1) % BUILTIN.length], s = newGame([a, b], ['a', 'b'], 1);
      asked.clear();
      for (const u of s.units) for (let k = 0; k < u.def.models; k++) look(u.def, u.owner, k);
      const files = needs([], s.units), theirs = new Set([...a.units, ...b.units].flatMap(u => MINIS[u.mini!].files));
      expect(files).toEqual(expect.arrayContaining([...asked]));
      expect(new Set(files)).toEqual(theirs);
    }
  });
  test('units without a miniature of their own, or with an unknown one', () => {
    for (const mini of [undefined, 'constructor', '../x']) for (const name of ['Bo', 'Someone else', 'Bo β', '']) {
      const def = { ...BUILTIN[0].units[0], name, mini };
      asked.clear();
      for (let k = 0; k < 3; k++) look(def, 0, k);
      expect(needs([], [{ def }]), name).toEqual([...asked].sort());
    }
  });
  test('scenery with names or sizes we don\'t know loads nothing', () => {
    const at = { x: 10, y: 10, hw: 2, hh: 1, h: 2 };
    for (const kind of ['high', 'ruin', 'block', 'constructor']) for (const art of [undefined, 'constructor', '../x', 'enforcer-1', 5]) expect(needs([{ ...at, kind, art } as unknown as Terrain]), `${kind} ${art}`).toEqual([]);
    expect(needs([{ ...at, kind: 'high', art: 'container', hw: 9.13 }, { ...at, kind: 'high', art: 'container', hw: '<b>' as unknown as number }])).toEqual([]);
  });
});
