import { describe, expect, test } from 'vitest';
import { reduce } from '../../src/engine/game';
import { berths, doorsOf, enterable } from '../../src/engine/buildings';
import { chargePath, enterPath, pathTo, reach } from '../../src/engine/movement';
import { baseRadius } from '../../src/engine/rules';
import { dist, visiblePoints } from '../../src/engine/geometry';
import { inCover, targetsFrom } from '../../src/engine/combat';
import { MAPS } from '../../src/engine/maps';
import { tactical } from '../../src/ai/tactical';
import { official } from '../../src/ai/official';
import type { GameState, Terrain } from '../../src/engine/types';
import { rig, rule, scene, slab, weapon, type Spec } from '../helpers';

/** A tower at (24, 24), its door facing +x. */
const hab = (turn = 0): Terrain => ({ ...slab('high', 24, 24, ...(turn % 2 ? [3.28, 2.25] : [2.25, 3.28]) as [number, number]), h: 4, art: 'hab', turn });
const door = (turn = 0) => doorsOf(hab(turn), [hab(turn)])[0];
const at = (terrain: Terrain[], ...specs: Spec[]): GameState => Object.assign(scene(...specs), { terrain });
const go = (s: GameState, unit = 'u0', by: 0 | 1 = 0, action: 'advance' | 'rush' = 'rush') => reduce(s, { t: 'activate', unit, action, to: { x: 0, y: 0 }, into: 0 }, by);
/** The state after u0 has gone in, with u1 to act. */
const occupied = (...foes: Spec[]) => { const s = go(at([hab()], { p: 0, at: { x: 30, y: 26 }, n: 3 }, ...foes)); expect(s.units[0].inside).toBe(0); return s; };

describe('buildings', () => {
  test('a tower has its door where the model has it, whichever way it is turned', () => {
    expect([0, 1, 2, 3].map(t => { const d = door(t); return [d.nx, d.ny].map(n => n + 0); })).toEqual([[1, 0], [0, -1], [-1, 0], [0, 1]]);
    for (const t of [0, 1, 2, 3]) { const d = door(t), h = hab(t); expect(Math.abs(d.nx ? d.x - h.x : d.y - h.y)).toBeCloseTo(d.nx ? h.hw : h.hh); }
  });
  test('every building on every map has a door, and room for five', () => {
    for (const m of MAPS) for (let seed = 1; seed < 8; seed++) {
      const terrain = m.build({ rng: seed });
      for (const t of terrain.filter(enterable)) {
        expect(doorsOf(t, terrain).length).toBeGreaterThan(0);
        const spots = berths(t, 5, 0.5)!;
        spots.forEach((p, i) => {
          expect(Math.abs(p.x - t.x) + 0.5).toBeLessThan(t.hw);
          expect(Math.abs(p.y - t.y) + 0.5).toBeLessThan(t.hh);
          for (const q of spots.slice(i + 1)) expect(dist(p, q)).toBeGreaterThan(1);
        });
      }
    }
  });
  test('every building on every map can be entered from the open', () => {
    const shut: string[] = [];
    for (const m of MAPS) for (let seed = 1; seed < (m.id === 'random' ? 150 : 3); seed++) {
      const terrain = m.build({ rng: seed });
      terrain.forEach((t, i) => {
        if (!enterable(t)) return;
        const free = doorsOf(t, terrain).some(d => [0.6, 1, 2].some(out => { const s = at(terrain, { p: 0, at: { x: d.x + d.nx * (0.5 + out), y: d.y + d.ny * (0.5 + out) } }); return !!enterPath(s, s.units[0], i, 12); }));
        if (!free) shut.push(`${m.id} ${seed}: ${t.x},${t.y} turn ${t.turn}`);
      });
    }
    expect(shut).toEqual([]);
  });
  rule('house.building', 'every model walks in through the door, and the longest way counts', () => {
    const s = at([hab()], { p: 0, at: { x: 30, y: 26 }, n: 5 }), u = s.units[0], path = enterPath(s, u, 0, 12)!, d = door();
    path.lanes!.forEach((l, i) => {
      expect(l[0]).toEqual({ x: u.models[i].x, y: u.models[i].y });
      expect(l.some(p => p.x === d.x && p.y === d.y)).toBe(true);
      expect(l.slice(1).reduce((a, p, k) => a + dist(p, l[k]), 0)).toBeLessThan(path.len + 0.01);
    });
    expect(enterPath(s, u, 0, path.len - 0.05)).toBeNull();
    const t = go(s);
    expect(t.units[0].inside).toBe(0);
    expect(t.units[0].models.map(({ x, y }) => ({ x, y }))).toEqual(berths(hab(), 5, baseRadius(u.def)));
    expect(t.log.some(l => l.text.endsWith(', into the building'))).toBe(true);
  });
  rule('house.building', 'from behind, the way goes round to the door', () => {
    const s = at([hab()], { p: 0, at: { x: 20, y: 25.9 } });
    expect(enterPath(s, s.units[0], 0, 9)).toBeNull();
    expect(enterPath(s, s.units[0], 0, 16)!.len).toBeGreaterThan(9);
  });
  rule('house.building', 'one unit at a time, no big models, no other terrain, and an enemy can bar the door', v => {
    const s = occupied({ p: 1, at: { x: 34, y: 26 } }), foe = s.units[1];
    expect(enterPath(s, foe, 0, 12)).toBeNull();
    for (const [tough, ok] of [[v.tooBig - 1, true], [v.tooBig, false]] as const) {
      const b = at([hab()], { p: 0, at: { x: 30, y: 26 }, tough });
      expect(!!enterPath(b, b.units[0], 0, 12)).toBe(ok);
    }
    const plain = at([{ ...slab('high', 24, 24, 2, 2), h: 2 }], { p: 0, at: { x: 30, y: 24 } });
    expect(() => go(plain)).toThrow();
    for (const into of [-1, 1, 0.5, '0', null]) expect(() => reduce(at([hab()], { p: 0, at: { x: 30, y: 26 } }), { t: 'activate', unit: 'u0', action: 'rush', to: { x: 0, y: 0 }, into: into as number }, 0)).toThrow();
    const barred = at([hab()], { p: 0, at: { x: 32, y: 26 } }, { p: 1, at: { x: 27.2, y: 25.9 } });
    expect(enterPath(barred, barred.units[0], 0, 12)).toBeNull();
  });
  rule('house.building', 'whoever is inside sees out on every side and is in cover', () => {
    for (const [x, y] of [[24, 34], [24, 14], [36, 24], [12, 24]]) {
      const s = occupied({ p: 1, at: { x, y } }), [u, t] = s.units, w = u.def.weapons[0];
      expect(targetsFrom(s, u, u.models[0], 'hold')).toEqual(['u1']);
      expect(inCover(s, t, u, w, false)).toBe(true);
      expect(inCover(s, u, t, w, false)).toBe(false);
    }
  });
  rule('house.building', 'nobody sees through the roof, or through the building', () => {
    const s = occupied({ p: 1, at: { x: 24, y: 22 } }), [u, roof] = s.units;
    expect(targetsFrom(s, u, u.models[0], 'hold')).toEqual([]);
    expect(targetsFrom(s, roof, roof.models[0], 'hold')).toEqual([]);
    expect(visiblePoints({ x: 24, y: 34 }, { x: 24, y: 14 }, 0.5, s.terrain)).toBe(0);
  });
  rule('house.building', 'other terrain still blocks the view from inside', () => {
    const s = occupied({ p: 1, at: { x: 24, y: 36 } });
    s.terrain.push({ ...slab('high', 24, 31, 6, 1), h: 2 });
    expect(targetsFrom(s, s.units[0], s.units[0].models[0], 'hold')).toEqual([]);
  });
  rule('house.building', 'units on the roof and beside the wall are not in the way of those inside', () => {
    const s = occupied({ p: 1, at: { x: 40, y: 40 } }, { p: 1, at: { x: 24, y: 28 } });
    expect(pathTo(s, s.units[2], { x: 22, y: 28 }, 6)).not.toBeNull();
    expect(pathTo(s, s.units[2], { x: 24, y: 25 }, 12)).not.toBeNull();
  });
  rule('house.building', 'a unit leaves through the door and lines up again', () => {
    const s = occupied({ p: 1, at: { x: 40, y: 40 } }), u = s.units[0], list = reach(s, u, 6);
    s.turn = 0; u.activated = false;
    expect(list.length).toBeGreaterThan(5);
    for (const n of list.filter((_, i) => i % 3 === 0)) {
      const p = pathTo(s, u, n, 6)!;
      expect(p.len).toBeCloseTo(n.g);
      expect(p.lanes!.every(l => l[1].x === door().x)).toBe(true);
    }
    const to = list[0], t = reduce(s, { t: 'activate', unit: 'u0', action: 'advance', to }, 0);
    expect('inside' in t.units[0]).toBe(false);
    expect(t.units[0].models[0]).toMatchObject({ x: to.x, y: to.y });
    expect(t.log.some(l => l.text.endsWith(', out of the building'))).toBe(true);
    // Not through the wall at the back.
    expect(pathTo(s, u, { x: 20.5, y: 25 }, 6)).toBeNull();
  });
  rule('house.building', 'nobody inside is pushed, consolidates or slips away', () => {
    const s = at([hab()], { p: 0, at: { x: 30, y: 26 }, q: 6, d: 6, n: 2, rules: 'Hit & Run' }, { p: 1, at: { x: 24, y: 34 }, w: [weapon(24, 1)] }), inside = go(s);
    const shot = reduce(inside, { t: 'activate', unit: 'u1', action: 'hold' }, 1);
    // Hit, not blocked, morale failed. A push would need another die.
    rig(6, 1, 1);
    const t = reduce(shot, { t: 'shoot', weapon: 0, target: 'u0' }, 1);
    expect(t.units[0].shaken).toBe(true);
    expect(t.pending).toEqual([]);
  });
  rule('house.building-charge', 'a unit inside is charged at the door, and everybody fights', () => {
    const s = occupied({ p: 1, at: { x: 33, y: 26 }, n: 3, w: [weapon(0, 1)] }), [u, foe] = s.units, path = chargePath(s, foe, u, 12)!;
    expect(path).not.toBeNull();
    const end = path.pts.at(-1)!, near = Math.min(...foe.models.map(m => dist({ x: m.x - foe.models[0].x + end.x, y: m.y - foe.models[0].y + end.y }, door())));
    expect(near).toBeLessThan(1);
    // Three attacks miss, and then all three inside may strike back.
    rig(1, 1, 1);
    const t = reduce(s, { t: 'activate', unit: 'u1', action: 'charge', target: 'u0' }, 1);
    expect(t.log.find(l => l.dice?.length === 3)).toBeTruthy();
    rig(1, 1, 1);
    const back = reduce(t, { t: 'strikeBack', yes: true }, 0);
    expect(back.units[0].inside).toBe(0);
    expect(back.log.filter(l => l.dice?.length === 3)).toHaveLength(2);
  });
  rule('house.building-charge', 'a unit inside can charge out', () => {
    const s = occupied({ p: 1, at: { x: 33, y: 26 }, tough: 6 }), [u, foe] = s.units;
    s.turn = 0; u.activated = false;
    const path = chargePath(s, u, foe, 12)!;
    expect(path.len).toBeGreaterThan(5);
    expect(chargePath(s, u, foe, path.len - 0.1)).toBeNull();
    rig(1, 1, 1);
    const t = reduce(s, { t: 'activate', unit: 'u0', action: 'charge', target: 'u1' }, 0);
    expect('inside' in t.units[0]).toBe(false);
    expect(Math.min(...t.units[0].models.map(m => dist(m, t.units[1].models[0])))).toBeLessThan(0.5 + 0.98 + 0.1);
  });
  test('both AIs attack a unit in a building, and leave one themselves', () => {
    for (const ai of [official, tactical()]) {
      let s = occupied({ p: 1, at: { x: 34, y: 26 }, n: 3, w: [weapon(0, 3)] });
      s.objectives = [{ x: 24, y: 24, owner: 0 }];
      expect(ai.choose(s)).toMatchObject({ action: 'charge', target: 'u0' });
      s = occupied({ p: 1, at: { x: 5, y: 5 } });
      Object.assign(s, { turn: 0, objectives: [{ x: 40, y: 26, owner: null }] });
      s.units[0].activated = false;
      const a = ai.choose(s);
      expect(a).toMatchObject({ t: 'activate', action: 'rush' });
      expect(reduce(s, a, 0).units[0].inside).toBeUndefined();
    }
  });
});
