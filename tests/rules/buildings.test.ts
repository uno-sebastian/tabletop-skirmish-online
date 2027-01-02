import { describe, expect, test } from 'vitest';
import { reduce } from '../../src/engine/game';
import { STAIR, doorsOf, enterable, floorsOf, openingsOf } from '../../src/engine/buildings';
import { bays, berths, chargePath, enterPath, pathTo, reach } from '../../src/engine/movement';
import { clearRay, dist, formation, levelAt, ptInside, visiblePoints } from '../../src/engine/geometry';
import { inCover, strikers, targetsFrom } from '../../src/engine/combat';
import { container, heightOf, isLoft, isLow, wallsOf } from '../../src/engine/terrain';
import { PANES } from '../../src/engine/sites';
import { MAPS, site } from '../../src/engine/maps';
import { tactical } from '../../src/ai/tactical';
import { official } from '../../src/ai/official';
import type { GameState, Pt, Terrain, Unit } from '../../src/engine/types';
import { moved } from '../../src/ui/rolls';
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
  test('every building on every map has a door, and room for five, or three in the tallest corner', () => {
    for (const m of MAPS) for (let seed = 1; seed < 8; seed++) {
      const terrain = m.build({ rng: seed });
      for (const t of terrain.filter(enterable)) {
        expect(doorsOf(t, terrain).length).toBeGreaterThan(0);
        { const s = at(terrain, { p: 0, at: { x: 1, y: 1 }, n: t.art === 'bastion-top' ? 3 : 5 }); for (let f = 0; f < floorsOf(t); f++) expect(berths(s, s.units[0], terrain.indexOf(t), f).length, `${m.id} ${t.x},${t.y} floor ${f}`).toBeGreaterThan(0); }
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
  rule('house.building', 'the official AI holds to shoot from where it stands inside', () => {
    const s = occupied({ p: 1, at: { x: 44, y: 24 } });
    s.units[0].activated = false;
    s.units[0].def.weapons = [weapon(24, 1)];
    Object.assign(s, { turn: 0, active: null, pending: [], objectives: [{ x: 24, y: 24, owner: null }] });
    const a = official.choose(s);
    expect(a).toMatchObject({ unit: 'u0', action: 'hold' });
    expect(reduce(s, a, 0).units[0].inside).toBe(0);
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
  /** Nine models that leave no room beside them on a floor of the tower. */
  const FULL = [22.7, 23.95, 25.2].flatMap(x => [24.38, 25.38, 26.38].map(y => ({ x, y, w: 0 })));
  const fill = (u: Unit, at: Pt[] = FULL) => { u.def.models = at.length; u.models = at.map(p => ({ ...p, w: 0 })); };
  rule('house.building-charge', 'a unit that fills a whole floor is still charged, on its own floor', () => {
    for (const [from, to] of [[0, 1], [1, 0], ['roof', 1]] as const) for (const n of [1, 5]) {
      const s = inTower(from, { n: 1, at: { x: 24, y: 25.4 }, floor: to }), [u, foe] = s.units, what = `${n} from ${from} to ${to}`;
      fill(foe);
      u.def.models = n;
      u.models = formation(u.models[0], n, 0.5).map(p => ({ ...p, w: 0 }));
      const path = chargePath(s, u, foe, 12)!;
      expect(path, what).toMatchObject({ into: 0 });
      expect(path.floor ?? 0, what).toBe(to);
      // It still has to get there.
      expect(path.len, what).toBeGreaterThan(from === 'roof' ? V('house.stairs').storey : STAIR);
      expect(chargePath(s, u, foe, 1.9), what).toBeNull();
      rig(...Array(n).fill(1));
      const t = reduce(s, { t: 'activate', unit: 'u0', action: 'charge', target: 'u1' }, 0), [a, b] = t.units;
      expect([a.inside, a.floor ?? 0], what).toEqual([0, to]);
      expect(Math.min(...a.models.map(m => Math.min(...b.models.map(k => dist(m, k))))), what).toBeLessThan(1.3);
      // Within the building, and nobody on top of anybody else.
      for (const m of a.models) expect(ptInside(m, s.terrain[0]), what).toBe(true);
      const all = [...a.models, ...b.models];
      all.forEach((m, i) => all.slice(i + 1).forEach(k => expect(dist(m, k), what).toBeGreaterThan(0.95)));
      // Everybody is in the fight, on both sides.
      expect(strikers(t, a, b, false), what).toBe(n);
      expect(strikers(t, b, a, true), what).toBe(9);
      // Nobody makes room for it, so it stays there after the fight.
      const end = reduce(t, { t: 'strikeBack', yes: false }, 1);
      expect(end.units[0].models.map(({ x, y }) => ({ x, y })), what).toEqual(a.models.map(({ x, y }) => ({ x, y })));
      // And can leave again later.
      Object.assign(end, { turn: 0, active: null, pending: [] });
      end.units[0].activated = false;
      expect(reach(end, end.units[0], 12).length, what).toBeGreaterThan(0);
    }
  });
  test('the board shows chargers that squeezed in where they are, also while losses stay hidden', () => {
    const s = inTower(0, { n: 1, at: { x: 24, y: 25.4 }, floor: 1 }), [u, foe] = s.units;
    fill(foe);
    fill(u, formation(u.models[0], 5, 0.5));
    foe.def.weapons = [weapon(0, 1, 'Counter')];
    const path = chargePath(s, u, foe, 12)!, ends = path.lanes!.map(l => ({ x: l.at(-1)!.x, y: l.at(-1)!.y }));
    // The defender goes first and kills some.
    rig(6, 6, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1);
    const t = reduce(s, { t: 'activate', unit: 'u0', action: 'charge', target: 'u1' }, 0), left = t.units[0].models.length;
    expect(left).toBeGreaterThan(0);
    expect(left).toBeLessThan(5);
    for (const put of [undefined, { unit: 'u0', to: ends[0], into: 0, floor: 1, lanes: path.lanes }]) {
      const shown = moved(s, t, put).units[0];
      expect([shown.inside, shown.floor, shown.models.length]).toEqual([0, 1, 5]);
      const sure = put ? 5 : left;
      expect(shown.models.slice(0, sure).map(({ x, y }) => ({ x, y }))).toEqual(ends.slice(0, sure));
    }
  });
  rule('house.building-charge', 'whoever squeezes onto a floor of a tower takes the hall by the stairs before standing in a wall', () => {
    for (let turn = 0; turn < 4; turn++) for (const floor of [0, 1]) {
      const spin = (p: Pt) => { let [x, y] = [p.x - 24, p.y - 24]; for (let k = 0; k < turn; k++) [x, y] = [y, -x]; return { x: 24 + x, y: 24 + y }; };
      const back = (p: Pt) => { let [x, y] = [p.x - 24, p.y - 24]; for (let k = 0; k < turn; k++) [x, y] = [-y, x]; return { x, y }; };
      const s = inTower(1 - floor, { n: 1, at: { x: 24, y: 25.4 }, floor }), [u, foe] = s.units;
      if (turn % 2) Object.assign(s.terrain[0], { hw: s.terrain[0].hh, hh: s.terrain[0].hw });
      s.terrain[0].turn = turn;
      fill(foe, FULL.map(spin));
      fill(u, formation({ x: 24, y: 25.4 }, 5, 0.5).map(spin));
      const ends = chargePath(s, u, foe, 12)!.lanes!.map(l => back(l.at(-1)!));
      for (const e of ends) {
        expect(Math.abs(e.x) + 0.5, `turn ${turn}, floor ${floor}`).toBeLessThan(2.1);
        expect(Math.abs(e.y) + 0.5, `turn ${turn}, floor ${floor}`).toBeLessThan(3.1);
        // One corner is cut off.
        expect((e.x - e.y) / Math.SQRT2 + 0.5, `turn ${turn}, floor ${floor}`).toBeLessThan(2.15);
      }
    }
  });
  rule('house.building-charge', 'with room beside the target nobody squeezes in', () => {
    const s = inTower(0, { n: 1, at: { x: 24, y: 25.4 }, floor: 1 }), [u, foe] = s.units, path = chargePath(s, u, foe, 12)!;
    const end = path.pts.at(-1)!;
    expect(dist(end, foe.models[0])).toBeCloseTo(1.02);
    expect(chargePath(s, u, foe, path.len - 0.1)).toBeNull();
  });
  rule('house.building-charge', 'a charger that squeezed in steps onto the floor once the fight has made room', () => {
    const s = inTower(0, { n: 1, at: { x: 24, y: 25.4 }, floor: 1 }), [u, foe] = s.units;
    fill(foe);
    u.def.weapons = [weapon(0, 12)];
    rig(...Array(12).fill(6), ...Array(12).fill(1));
    const t = reduce(s, { t: 'activate', unit: 'u0', action: 'charge', target: 'u1' }, 0), [a, b] = t.units;
    expect(b.status).toBe('dead');
    expect([a.inside, a.floor]).toEqual([0, 1]);
    expect(berths(t, a, 0, 1).some(([p]) => dist(p, a.models[0]) < 0.01)).toBe(true);
  });
  rule('house.building-charge', 'a unit that fills a roof is still charged, and the charger stays up there', () => {
    const roof = [22.2, 23.4, 24.6, 25.8].flatMap(x => [21.2, 22.3, 23.4, 24.5, 25.6, 26.8].map(y => ({ x, y })));
    for (const rules of ['', 'Flying']) for (const from of ['street', 'below', 'next door'] as const) for (const n of [1, 3]) {
      const s = at([hab(), { ...hab(), x: 32 }], { p: 0, at: from === 'street' ? { x: 29, y: 24 } : { x: 24, y: 25.4 }, n, rules, w: [weapon(0, 1)] }, { p: 1, at: { x: 24, y: 24 }, w: [weapon(0, 1)] });
      const [u, foe] = s.units, what = `${n} ${rules} from ${from}`;
      fill(foe, roof);
      if (from === 'below') Object.assign(u, { inside: 0, floor: 1 });
      if (from === 'next door') { Object.assign(u, { inside: 1, floor: 0 }); u.models.forEach(m => { m.x += 8; }); }
      const max = 20, path = chargePath(s, u, foe, max)!;
      expect(path, what).not.toBeNull();
      expect(path.into, what).toBeUndefined();
      // The ladder is part of the way, unless it flies.
      if (from === 'below') expect(path.len, what).toBeGreaterThan(2);
      else if (!rules) expect(path.len, what).toBeGreaterThan(4 + 2);
      expect(chargePath(s, u, foe, 1.5), what).toBeNull();
      const ends = path.lanes!.map(l => l.at(-1)!);
      for (const e of ends) expect(levelAt(e, s.terrain), what).toBe(4);
      const t = structuredClone(s);
      t.units[0].models.forEach((m, i) => { m.x = ends[i].x; m.y = ends[i].y; });
      delete t.units[0].inside; delete t.units[0].floor;
      expect(strikers(t, t.units[0], t.units[1], false), what).toBe(n);
      if (path.len > 12) continue;
      rig(...Array(n).fill(1));
      const after = reduce(reduce(s, { t: 'activate', unit: 'u0', action: 'charge', target: 'u1' }, 0), { t: 'strikeBack', yes: false }, 1);
      for (const m of after.units[0].models) expect(levelAt(m, s.terrain), what).toBe(4);
      // It isn't stuck either.
      Object.assign(after, { turn: 0, active: null, pending: [] });
      after.units[0].activated = false;
      expect(reach(after, after.units[0], 12).some(p => levelAt(p, s.terrain) === 0), what).toBe(true);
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
  rule('house.building-charge', 'after a fight on a roof the charger steps back on the roof, not off it', () => {
    const s = at([hab()], { p: 0, at: { x: 25.7, y: 27 }, w: [weapon(0, 1)] }, { p: 1, at: { x: 25, y: 24 }, w: [weapon(0, 1)] });
    s.units[0].models = [{ x: 26.05, y: 24, w: 0 }];
    rig(1);
    const t = reduce(reduce(s, { t: 'activate', unit: 'u0', action: 'charge', target: 'u1' }, 0), { t: 'strikeBack', yes: false }, 1);
    expect(levelAt(t.units[0].models[0], s.terrain)).toBe(4);
    expect(dist(t.units[0].models[0], t.units[1].models[0])).toBeGreaterThan(1.99);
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
  test('both AIs charge a unit that fills a whole floor or roof', () => {
    for (const ai of [official, tactical()]) for (const roof of [false, true]) {
      const s = at([hab()], { p: 0, at: { x: 24, y: 25.4 }, n: 3, q: 2, d: 2, w: [weapon(0, 6)] }, { p: 1, at: { x: 24, y: 25.4 }, q: 6, d: 6, w: [weapon(0, 1)] });
      Object.assign(s.units[0], { inside: 0, floor: roof ? 1 : 0 });
      if (roof) fill(s.units[1], [22.2, 23.4, 24.6, 25.8].flatMap(x => [21.2, 22.3, 23.4, 24.5, 25.6, 26.8].map(y => ({ x, y }))));
      else { fill(s.units[1]); Object.assign(s.units[1], { inside: 0, floor: 1 }); }
      s.objectives = [{ x: 24, y: 24, owner: 1 }];
      const a = ai.choose(s);
      expect(a, `${ai.name} ${roof}`).toMatchObject({ action: 'charge', target: 'u1' });
      expect(reduce(s, a, 0).units[0].moved).toBe(true);
    }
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

describe('ruined buildings', () => {
  const NAMES = ['bastion', 'works', 'hall', 'house'] as const;
  const all = NAMES.flatMap(k => [0, 1, 2, 3].map(turn => ({ k, turn, pieces: site(k, 24, 24, turn) })));
  const open = (k: typeof NAMES[number] | 'corner', turn = 0) => site(k, 24, 24, turn);
  rule('house.ruined-building', 'floors lie as high as they really do, with room for three on each', v => {
    for (const { k, turn, pieces } of all) pieces.forEach((t, i) => {
      if (!isLoft(t)) return;
      expect(t.h).toBe(t.art === 'bastion-top' ? v.second : v.first);
      if (t.art === 'bastion-top') expect(heightOf(t, 1)).toBe(v.first);
      const s = at(pieces, { p: 0, at: { x: 4, y: 4 }, n: 3 });
      for (let f = 0; f < floorsOf(t); f++) {
        const spots = berths(s, s.units[0], i, f);
        expect(spots.length, `${k} ${turn} ${t.art} ${f}`).toBeGreaterThan(0);
        for (const w of wallsOf(pieces[0])) for (const p of spots.flat()) expect(Math.hypot(Math.max(0, Math.abs(p.x - w.x) - w.hw), Math.max(0, Math.abs(p.y - w.y) - w.hh))).toBeGreaterThan(0.45);
      }
    });
  });
  rule('house.ruined-building', 'every floor and every top can be reached from the street', () => {
    for (const { k, turn, pieces } of all) {
      const ok = new Set<string>();
      for (const [x, y] of [[24, 31], [24, 17], [31, 24], [17, 24]]) {
        const s = at(pieces, { p: 0, at: { x, y }, n: 3 }), u = s.units[0], far = reach(s, u, 20);
        pieces.forEach((t, i) => { if (isLoft(t)) { for (let f = 0; f < floorsOf(t); f++) if (enterPath(s, u, i, 20, f)) ok.add(`${t.art} ${f}`); if (far.some(n => ptInside(n, t))) ok.add(`${t.art} top`); } });
      }
      for (const t of pieces) if (isLoft(t)) for (const f of [...Array(floorsOf(t)).keys(), 'top']) expect(ok, `${k} ${turn}`).toContain(`${t.art} ${f}`);
    }
  });
  rule('house.ruined-building', 'a ladder costs its height', v => {
    const t = open('house'), i = 1, s = at(t, { p: 0, at: { x: 23, y: 23 }, n: 1 }), u = s.units[0];
    u.inside = i;
    const path = pathTo(s, u, { x: 23, y: 23.5 }, 12)!;
    expect(path.len).toBeCloseTo(0.5 + v.first);
  });
  rule('house.ruined-building', 'you look under a floor, and a tall wall is in the way where it has no window', () => {
    // The long wall of a hall is at the front, the short one on the right.
    const see = (a: Pt, b: Pt) => visiblePoints(a, b, 0.5, open('hall'));
    expect(see({ x: 20, y: 24 }, { x: 24, y: 20 })).toBe(5);
    expect(see({ x: 22, y: 28 }, { x: 22, y: 20 })).toBe(0);
    expect(see({ x: 20, y: 24.6 }, { x: 29, y: 24.6 })).toBe(5);
  });
  rule('house.wall-window', 'units shoot through a window in a tall wall, both ways, and whoever is behind it is in cover', v => {
    for (const turn of [0, 1, 2, 3]) {
      const spin = (x: number, y: number): Pt => { for (let i = 0; i < turn; i++) [x, y] = [y, -x]; return { x: 24 + x, y: 24 + y }; };
      for (const [x, , half] of PANES.corner.slice(0, 4)) {
        expect(half * 2).toBeGreaterThan(v.width);
        // On both sides of the long wall, with the other wall out of the way.
        const s = at(open('corner', turn), { p: 0, at: spin(x, 6), n: 1 }, { p: 1, at: spin(x, -4), n: 1 }), [a, b] = s.units, w = a.def.weapons[0];
        expect(targetsFrom(s, a, a.models[0], 'hold')).toEqual(['u1']);
        expect(targetsFrom(s, b, b.models[0], 'hold')).toEqual(['u0']);
        expect(inCover(s, a, b, w, false)).toBe(true);
        expect(inCover(s, b, a, w, false)).toBe(true);
        expect(inCover({ ...s, terrain: [] }, a, b, w, false)).toBe(false);
        // Nobody walks through it.
        expect(pathTo(s, a, b.models[0], 10.5)).toBeNull();
      }
      // Between two windows there is only wall, and a slanted line has to fit through as well.
      const c = open('corner', turn);
      expect(clearRay(spin(0, 6), spin(0, -4), c)).toBe(false);
      expect(clearRay(spin(0.679 - 5, 1.105 + 2), spin(0.679 + 5, 1.105 - 2), c)).toBe(false);
    }
  });
  rule('house.wall-window', 'each floor has its own windows', () => {
    // The back wall of the tall corner has windows upstairs only.
    const t = open('bastion'), x = 24 + PANES.bastion[0][0], up = { inside: t.findIndex(k => k.art === 'bastion-top'), floor: 1 };
    const s = at([...t, { ...slab('high', x, 10, 2, 2), h: 4 }], { p: 0, at: { x, y: 10 } });
    expect(clearRay({ x, y: 14 }, { x, y: 27 }, s.terrain)).toBe(false);
    expect(clearRay({ x, y: 10 }, { x, y: 27 }, s.terrain)).toBe(true);
    expect(clearRay({ x: x + 0.85, y: 10 }, { x: x + 0.85, y: 27 }, s.terrain)).toBe(false);
    // From inside, every side is open.
    expect(clearRay({ x: x + 0.85, y: 22 }, { x: x + 0.85, y: 14 }, s.terrain, up)).toBe(true);
  });
  rule('house.low-wall', 'a low wall is solid and seen over, and gives cover to whoever is behind it', v => {
    const walls = wallsOf(open('bastion')[0]).filter(isLow);
    expect(walls.length).toBeGreaterThan(3);
    for (const w of walls) expect(w.h).toBeLessThanOrEqual(v.low);
    const s = at(open('bastion'), { p: 0, at: { x: 25.5, y: 26.5 }, n: 1 }, { p: 1, at: { x: 25.5, y: 29.5 }, n: 1 }), [a, b] = s.units;
    expect(visiblePoints(a.models[0], b.models[0], 0.5, s.terrain)).toBe(5);
    expect(inCover(s, a, b, a.def.weapons[0], false)).toBe(true);
    expect(inCover({ ...s, terrain: [] }, a, b, a.def.weapons[0], false)).toBe(false);
    expect(pathTo(s, a, { x: 25.5, y: 29 }, 3)).toBeNull();
  });
});
