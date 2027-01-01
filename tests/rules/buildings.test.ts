import { describe, expect, test } from 'vitest';
import { reduce } from '../../src/engine/game';
import { STAIR, doorsOf, enterable, floorsOf, openingsOf } from '../../src/engine/buildings';
import { bays, berths, chargePath, enterPath, pathTo, reach } from '../../src/engine/movement';
import { dist, levelAt, visiblePoints } from '../../src/engine/geometry';
import { inCover, strikers, targetsFrom } from '../../src/engine/combat';
import { container } from '../../src/engine/terrain';
import { MAPS } from '../../src/engine/maps';
import { tactical } from '../../src/ai/tactical';
import { official } from '../../src/ai/official';
import type { GameState, Pt, Terrain } from '../../src/engine/types';
import { V, rig, rule, scene, slab, weapon, type Spec } from '../helpers';

/** A tower at (24, 24), its door facing +x. */
const hab = (turn = 0): Terrain => ({ ...slab('high', 24, 24, ...(turn % 2 ? [3.28, 2.25] : [2.25, 3.28]) as [number, number]), h: 4, art: 'hab', turn });
const door = (turn = 0) => doorsOf(hab(turn), [hab(turn)])[0];
const at = (terrain: Terrain[], ...specs: Spec[]): GameState => Object.assign(scene(...specs), { terrain });
const go = (s: GameState, unit = 'u0', by: 0 | 1 = 0, action: 'advance' | 'rush' = 'rush', floor = 0) => { const to = enterPath(s, s.units.find(u => u.id === unit)!, 0, action === 'rush' ? 12 : 6, floor)?.pts.at(-1) ?? { x: 24, y: 25.38 }; return reduce(s, { t: 'activate', unit, action, to: { x: to.x, y: to.y }, into: 0, floor }, by); };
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
        { const s = at(terrain, { p: 0, at: { x: 1, y: 1 }, n: 5 }); for (let f = 0; f < floorsOf(t); f++) expect(berths(s, s.units[0], terrain.indexOf(t), f).length, `${m.id} ${t.x},${t.y} floor ${f}`).toBeGreaterThan(0); }
        const s = at(terrain, { p: 0, at: { x: 1, y: 1 }, n: 5 });
        for (let f = 0; f < floorsOf(t); f++) for (const spots of berths(s, s.units[0], terrain.indexOf(t), f)) spots.forEach((p, i) => {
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
  rule('house.building', 'every model walks in by itself, and the longest way counts', () => {
    const s = at([hab()], { p: 0, at: { x: 30, y: 26 }, n: 5 }), u = s.units[0], path = enterPath(s, u, 0, 12)!;
    path.lanes!.forEach((l, i) => {
      expect(l[0]).toEqual({ x: u.models[i].x, y: u.models[i].y });
      expect(openingsOf(hab(), [hab()]).some(o => l.some(p => p.x === o.x && p.y === o.y))).toBe(true);
      expect(l.slice(1).reduce((a, p, k) => a + dist(p, l[k]), 0)).toBeLessThan(path.len + 0.01);
    });
    expect(enterPath(s, u, 0, path.len - 0.05, 0, path.pts.at(-1)!)).toBeNull();
    const t = go(s);
    expect(t.units[0].inside).toBe(0);
    expect(t.units[0].models.map(({ x, y }) => ({ x, y }))).toEqual(path.lanes!.map(l => ({ x: l.at(-1)!.x, y: l.at(-1)!.y })));
    expect(t.log.some(l => l.text.endsWith(', into the building'))).toBe(true);
  });
  rule('house.window', 'the windows are ways in and out too, at no extra cost', v => {
    expect(v.sill).toBe(1);
    const s = at([hab()], { p: 0, at: { x: 20, y: 25.02 } }), path = enterPath(s, s.units[0], 0, 6, 0, { x: 23, y: 25.02 })!;
    expect(path.len).toBeCloseTo(3);
    // A window upstairs leads nowhere without something as high behind it.
    expect(openingsOf(hab(), [hab()]).every(o => o.floor === 0)).toBe(true);
  });
  rule('house.window', 'upstairs they lead to the roof or the room next door', () => {
    const low = { ...slab('high', 24, 24, 2.25, 2.25), h: 2, art: 'storey' }, tall = { ...slab('high', 28.5, 24, 2.25, 2.25), h: 4, art: 'storey' }, next = { ...slab('high', 33, 24, 2.25, 2.25), h: 4, art: 'storey' };
    const s = at([tall, low, next], { p: 0, at: { x: 25, y: 24 } }), u = s.units[0];
    // From one roof through the window onto the floor beside it, without climbing.
    const path = enterPath(s, u, 0, 6, 1)!;
    expect(path.len).toBeLessThan(4.5);
    const t = reduce(s, { t: 'activate', unit: 'u0', action: 'advance', to: { x: path.pts.at(-1)!.x, y: path.pts.at(-1)!.y }, into: 0, floor: 1 }, 0);
    expect(t.units[0]).toMatchObject({ inside: 0, floor: 1 });
    expect(pathTo(t, t.units[0], { x: 25, y: 24 }, 6)!.len).toBeLessThan(4.5);
    expect(enterPath(t, t.units[0], 2, 6, 1)!.len).toBeLessThan(6);
  });
  rule('house.stairs', 'floors are 2.8" apart along the stairs, and the ladder to the roof costs its height', v => {
    expect(STAIR).toBeCloseTo(Math.hypot(v.storey, v.storey));
    const s = occupied({ p: 1, at: { x: 40, y: 40 } }), u = s.units[0], here = { x: u.models[0].x, y: u.models[0].y };
    s.turn = 0; u.activated = false;
    const up = enterPath(s, u, 0, 6, 1, here)!;
    expect(up.len).toBeCloseTo(STAIR);
    expect(enterPath(s, u, 0, STAIR - 0.1, 1, here)).toBeNull();
    for (const floor of [2, -1, 0.5]) expect(enterPath(s, u, 0, 12, floor, here)).toBeNull();
    const t = reduce(s, { t: 'activate', unit: 'u0', action: 'advance', to: here, into: 0, floor: 1 }, 0);
    expect(t.units[0]).toMatchObject({ inside: 0, floor: 1 });
    expect(t.log.some(l => l.text.endsWith(', up the stairs'))).toBe(true);
    const roof = pathTo(t, t.units[0], { x: 24, y: 25.38 }, 6)!;
    expect(roof.into).toBeUndefined();
    expect(roof.len).toBeLessThan(v.storey + 2);
    expect(pathTo(s, u, { x: 24, y: 25.38 }, 12)!.len).toBeCloseTo(roof.len + STAIR, 0);
    Object.assign(t, { turn: 0, active: null }); t.units[0].activated = false;
    const above = reduce(t, { t: 'activate', unit: 'u0', action: 'advance', to: { x: 24, y: 25.38 } }, 0);
    expect(above.units[0].inside).toBeUndefined();
    expect(above.units[0].floor).toBeUndefined();
    expect(enterPath(above, above.units[0], 0, 6, 1)!.len).toBeLessThan(v.storey + 2);
  });
  rule('house.building', 'units share a floor if they fit 1" apart, but no big models and no other terrain', v => {
    const s = at([hab()], { p: 0, at: { x: 30, y: 26 } }, { p: 1, at: { x: 30, y: 23 } }), first = reduce(s, { t: 'activate', unit: 'u0', action: 'rush', to: { x: 22.75, y: 25.5 }, into: 0 }, 0), foe = first.units[1];
    expect(first.units[0].inside).toBe(0);
    expect(enterPath(first, foe, 0, 12, 0, { x: 22.75 + v.gap + 0.9, y: 25.5 })).toBeNull();
    expect(enterPath(first, foe, 0, 12, 0, { x: 22.75 + v.gap + 1.1, y: 25.5 })).not.toBeNull();
    expect(enterPath(first, foe, 0, 12, 1, { x: 22.75, y: 25.5 })).not.toBeNull();
    for (const [tough, ok] of [[v.tooBig - 1, true], [v.tooBig, false]] as const) {
      const b = at([hab()], { p: 0, at: { x: 30, y: 26 }, tough });
      expect(!!enterPath(b, b.units[0], 0, 12)).toBe(ok);
    }
    const plain = at([{ ...slab('high', 24, 24, 2, 2), h: 2 }], { p: 0, at: { x: 30, y: 24 } });
    expect(() => go(plain)).toThrow();
    for (const into of [-1, 1, 0.5, '0', null]) expect(() => reduce(at([hab()], { p: 0, at: { x: 30, y: 26 } }), { t: 'activate', unit: 'u0', action: 'rush', to: { x: 0, y: 0 }, into: into as number }, 0)).toThrow();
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
  rule('house.building', 'a unit leaves and lines up again', () => {
    const s = occupied({ p: 1, at: { x: 40, y: 40 } }), u = s.units[0], list = reach(s, u, 6);
    s.turn = 0; u.activated = false;
    expect(list.length).toBeGreaterThan(5);
    for (const n of list.filter((_, i) => i % 3 === 0)) {
      const p = pathTo(s, u, n, 6)!;
      expect(p.len).toBeCloseTo(n.g);
      expect(p.lanes!.every(l => l[0].h === 0 && l.at(-1)!.h === undefined)).toBe(true);
    }
    const to = list.find(n => Math.abs(n.x - 24) > 3)!, t = reduce(s, { t: 'activate', unit: 'u0', action: 'advance', to }, 0);
    expect('inside' in t.units[0]).toBe(false);
    expect(t.units[0].models[0]).toMatchObject({ x: to.x, y: to.y });
    expect(t.log.some(l => l.text.endsWith(', out of the building'))).toBe(true);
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
  describe('deploying', () => {
    /** A tower in the zone of player 0, who has u0 to put down. */
    const setUp = (y = 42, spec: Partial<Spec> = {}, phase: 'deploy' | 'scout' | 'ambush' = 'deploy') => {
      const s = at([{ ...hab(), y }], { p: 0, at: { x: 5, y: 5 }, n: 3, ...spec }, { p: 0, at: { x: 5, y: 5 } }, { p: 1, at: { x: 44, y: 4 } });
      s.phase = phase; s.round = phase === 'ambush' ? 2 : 0;
      for (const u of s.units.slice(0, 2)) { u.status = phase === 'deploy' ? 'waiting' : 'reserve'; u.models = []; }
      return s;
    };
    rule('house.building-deploy', 'a unit starts on any floor, or on the roof', () => {
      const s = setUp();
      for (const floor of [0, 1]) {
        const spots = bays(s, s.units[0], 0, floor);
        expect(spots.length).toBeGreaterThan(0);
        for (const spot of spots) {
          const u = reduce(s, { t: 'deploy', unit: 'u0', to: spot[0], into: 0, floor }, 0).units[0];
          expect(u).toMatchObject({ status: 'board', inside: 0 });
          expect(u.floor ?? 0).toBe(floor);
          expect(u.models.map(m => ({ x: m.x, y: m.y }))).toEqual(spot);
        }
      }
      expect('inside' in reduce(s, { t: 'deploy', unit: 'u0', to: { x: 24, y: 42 } }, 0).units[0]).toBe(false);
    });
    rule('house.building-deploy', 'every base is within the zone, and more is open to Scouts', () => {
      const zone = V('setup.deployment').depth, beyond = V('special.Scout').beyond;
      // This one reaches over the line, so only its back part will do.
      const s = setUp(48 - zone), spots = bays(s, s.units[0], 0, 1);
      expect(spots.length).toBeGreaterThan(0);
      expect(spots.flat().every(p => p.y - 0.5 >= 48 - zone - 1e-6)).toBe(true);
      const far = setUp(48 - zone - 5);
      expect(bays(far, far.units[0], 0, 0)).toEqual([]);
      expect(() => reduce(far, { t: 'deploy', unit: 'u0', to: { x: 24, y: 48 - zone - 5 + 1.4 }, into: 0 }, 0)).toThrow('Cannot deploy there');
      const scout = setUp(48 - zone - beyond + 4, { rules: 'Scout' }, 'scout');
      expect(bays(scout, scout.units[0], 0, 1).length).toBeGreaterThan(0);
      // An enemy close by keeps them away, also from another floor.
      Object.assign(scout.units[2], { inside: 0, models: [{ x: 24, y: 48 - zone - beyond + 4, w: 0 }] });
      expect(bays(scout, scout.units[0], 0, 1)).toEqual([]);
    });
    rule('house.building-deploy', 'size and room count, Ambushers stay outside, and nonsense is refused', () => {
      const big = setUp(42, { n: 1, tough: V('house.building').tooBig });
      expect(bays(big, big.units[0], 0, 0)).toEqual([]);
      const s = setUp(), [[to]] = bays(s, s.units[0], 0, 0);
      const full = structuredClone(s); Object.assign(full.units[1], { status: 'board', inside: 0, models: [{ ...to, w: 0 }] });
      expect(() => reduce(full, { t: 'deploy', unit: 'u0', to, into: 0 }, 0)).toThrow();
      expect(reduce(full, { t: 'deploy', unit: 'u0', to, into: 0, floor: 1 }, 0).units[0].floor).toBe(1);
      const late = setUp(42, { rules: 'Ambush' }, 'ambush');
      expect(() => reduce(late, { t: 'deploy', unit: 'u0', to, into: 0 }, 0)).toThrow();
      for (const bad of [{ into: 7 }, { into: -1 }, { into: '0' }, { into: null }, { into: 0, floor: 2 }, { into: 0, floor: 0.5 }, { into: 0, floor: '1' }, { into: 0, to: null }, { into: 0, to: { x: NaN, y: 42 } }])
        expect(() => reduce(s, { t: 'deploy', unit: 'u0', to, ...bad } as never, 0)).toThrow('Cannot deploy there');
    });
    rule('house.building-deploy', 'an army that is being arranged can move out again', () => {
      const s = setUp(); s.deployLast = 1;
      const [[to]] = bays(s, s.units[0], 0, 1), up = reduce(s, { t: 'deploy', unit: 'u0', to, into: 0, floor: 1 }, 0);
      const [[low]] = bays(up, up.units[0], 0, 0), down = reduce(up, { t: 'deploy', unit: 'u0', to: low, into: 0 }, 0);
      expect(down.units[0].inside).toBe(0);
      expect('floor' in down.units[0]).toBe(false);
      for (const next of [reduce(up, { t: 'deploy', unit: 'u0', to: { x: 10, y: 42 } }, 0), reduce(up, { t: 'recall', unit: 'u0' }, 0)])
        for (const k of ['inside', 'floor']) expect(k in next.units[0]).toBe(false);
    });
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
  /** u0 on a floor of a tower, or on its roof, and u1 where `foe` says, with u0 to act. */
  const inTower = (floor: number | 'roof', foe: { n: number; at: Pt; floor?: number }) => {
    const s = at([hab()], { p: 0, at: { x: 23, y: 25 }, w: [weapon(0, 1)] }, { p: 1, at: foe.at, n: foe.n, w: [weapon(0, 1)] });
    if (floor !== 'roof') Object.assign(s.units[0], { inside: 0, floor });
    if (foe.floor !== undefined) Object.assign(s.units[1], { inside: 0, floor: foe.floor });
    return s;
  };
  rule('house.building-charge', 'nobody fights through a floor or the roof', () => {
    // Nine models leave no room beside them.
    for (const [from, to] of [[0, 1], [1, 0], ['roof', 1]] as const) {
      const s = inTower(from, { n: 1, at: { x: 24, y: 25.4 }, floor: to }), [u, foe] = s.units;
      foe.def.models = 9;
      foe.models = [22.7, 23.95, 25.2].flatMap(x => [24.38, 25.38, 26.38].map(y => ({ x, y, w: 0 })));
      expect(chargePath(s, u, foe, 12), `from ${from} to ${to}`).toBeNull();
      expect(() => reduce(s, { t: 'activate', unit: 'u0', action: 'charge', target: 'u1' }, 0)).toThrow('Out of charge reach');
    }
  });
  rule('house.building-charge', 'up the ladder to an enemy on the roof, and down to one below it', () => {
    const up = inTower(1, { n: 1, at: { x: 24, y: 22 } }), path = chargePath(up, up.units[0], up.units[1], 12)!;
    expect(path.into).toBeUndefined();
    expect(path.len).toBeGreaterThan(V('house.stairs').storey + 1);
    expect(chargePath(up, up.units[0], up.units[1], path.len - 0.1)).toBeNull();
    rig(1);
    const t = reduce(up, { t: 'activate', unit: 'u0', action: 'charge', target: 'u1' }, 0);
    expect(t.units[0].inside).toBeUndefined();
    expect(levelAt(t.units[0].models[0], t.terrain)).toBe(4);
    const down = inTower('roof', { n: 1, at: { x: 23, y: 26.5 }, floor: 1 });
    expect(chargePath(down, down.units[0], down.units[1], 12)).toMatchObject({ into: 0, floor: 1 });
  });
  rule('house.building-charge', 'an enemy on a roof is fought on the roof, not from the street', () => {
    for (const rules of ['', 'Flying']) {
      const s = at([hab()], { p: 0, at: { x: 29, y: 24 }, rules }, { p: 1, at: { x: 25.7, y: 24 } }), [u, foe] = s.units;
      const path = chargePath(s, u, foe, 12)!, end = path.pts.at(-1)!;
      expect(levelAt(end, s.terrain)).toBe(4);
      expect(dist(end, foe.models[0])).toBeLessThan(1.05);
      expect(path.len).toBeGreaterThan(rules ? 3 : 3 + 4);
      // The other way round as well: down to the street.
      const back = at([hab()], { p: 0, at: { x: 25.7, y: 24 }, rules }, { p: 1, at: { x: 26.8, y: 24 } });
      expect(levelAt(chargePath(back, back.units[0], back.units[1], 12)!.pts.at(-1)!, back.terrain)).toBe(0);
    }
  });
  rule('house.building-charge', 'models on another level do not strike', () => {
    const s = at([hab()], { p: 0, at: { x: 25.7, y: 24 }, n: 2 }, { p: 1, at: { x: 24.7, y: 24 } }), [u, foe] = s.units;
    // One on the roof and one in the street, both close enough if only flat distance counted.
    u.models = [{ x: 25.7, y: 24, w: 0 }, { x: 26.8, y: 24, w: 0 }];
    expect(strikers(s, u, foe, false)).toBe(1);
    expect(strikers(s, foe, u, true)).toBe(1);
    foe.models = [{ x: 27.9, y: 24, w: 0 }];
    expect(strikers(s, u, foe, false)).toBe(1);
    // A container is no storey: they still fight over its edge.
    s.terrain = [container(24, 24, 2.25, 0.75)];
    expect(strikers(s, u, foe, false)).toBe(2);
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
