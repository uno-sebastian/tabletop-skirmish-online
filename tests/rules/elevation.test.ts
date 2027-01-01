import { describe, expect } from 'vitest';
import { newGame, reduce } from '../../src/engine/game';
import { MAPS } from '../../src/engine/maps';
import { BUILTIN } from '../../src/data/teams';
import { FLAG, canPlaceObjective, canStand, chargePath, DETOUR, pathTo, reach } from '../../src/engine/movement';
import { MAX_CLIMB } from '../../src/engine/buildings';
import { container, landmark } from '../../src/engine/terrain';
import { formation, levelAt } from '../../src/engine/geometry';
import { baseRadius } from '../../src/engine/rules';
import { V, diceLeft, rig, rule, scene, shoot, slab, wounds, type Spec } from '../helpers';
import type { GameState, Pt, Terrain } from '../../src/engine/types';

const deck = (x: number, y: number, hw: number, hh: number, h: number) => ({ ...slab('high', x, y, hw, hh), h, ...(h > MAX_CLIMB ? { art: 'storey' } : {}) });
/** Just as high, but without a ladder. */
const pillar = (x: number, y: number, hw: number, hh: number, h: number) => ({ ...slab('high', x, y, hw, hh), h });
/** u0 at `at`, with platforms. Wide ones, so there is no way round. */
const on = (at: Pt, decks: Terrain[], a: Partial<Spec> = {}) => {
  const s = scene({ p: 0, at, tough: 6, ...a }, { p: 1, at: { x: 40, y: 45 } });
  s.terrain = decks;
  return s;
};
const { low, tall } = V('house.climb');
const len = (s: GameState, to: Pt, max: number) => { const p = pathTo(s, s.units[0], to, max); return p && !p.jumps.length ? p.len : null; };
const rush = (s: GameState, to: Pt, dice: number[]) => { rig(...dice); const r = reduce(s, { t: 'activate', unit: 'u0', action: 'rush', to }, 0); expect(diceLeft()).toBe(0); return r; };

describe('climbing', () => {
  rule('house.climb', 'costs height going up, and down when tall', () => {
    for (const h of [low, tall]) {
      const s = on({ x: 20, y: 10 }, [deck(20, 14, 19, 2, h)]);
      expect(len(s, { x: 20, y: 14 }, 12)).toBeCloseTo(4 + h);
      expect(len(s, { x: 20, y: 14 }, 4 + h - 0.1)).toBeNull();
      // Over the top and down the far side.
      expect(len(s, { x: 20, y: 17 }, 16)).toBeCloseTo(7 + h + (h > V('special-move.jump').freeDrop ? h : 0));
    }
  });
  rule('house.climb', 'more than 3" at once needs a ladder', v => {
    expect(MAX_CLIMB).toBe(v.most);
    const at = { x: 20, y: 10 }, up = { x: 20, y: 14 };
    expect(len(on(at, [pillar(20, 14, 19, 2, v.most)]), up, 12)).toBeCloseTo(4 + v.most);
    const s = on(at, [pillar(20, 14, 19, 2, v.most + 0.1)]);
    expect(pathTo(s, s.units[0], up, 30)).toBeNull();
    expect(reach(s, s.units[0], 30).some(n => n.x > 1 && n.x < 39 && n.y > 12 && n.y < 16)).toBe(false);
    // Nor from a lower roof next to it that has a ladder of its own, unless the rest is low enough.
    for (const [h, ok] of [[2 + v.most, true], [2.5 + v.most, false]] as const)
      expect(len(on(at, [{ ...deck(20, 14, 19, 2, 2), art: 'storey' }, pillar(20, 18, 19, 2, h)]), { x: 20, y: 18 }, 30) !== null).toBe(ok);
    // Whoever is up there can't be charged from below, and gets down only by jumping. Flying still works.
    const foe = scene({ p: 0, at }, { p: 1, at: { x: 20, y: 13 } });
    foe.terrain = [pillar(20, 14, 19, 2, 4)];
    expect(chargePath(foe, foe.units[0], foe.units[1], 30)).toBeNull();
    s.units[0].models[0] = { ...s.units[0].models[0], ...up };
    expect(len(s, at, 30)).toBeNull();
    expect(pathTo(s, s.units[0], at, 12)?.jumps).toHaveLength(1);
    const f = on(at, [pillar(20, 14, 19, 2, 6)], { rules: 'Flying' });
    expect(pathTo(f, f.units[0], up, 12)?.len).toBeCloseTo(4);
  });
  rule('house.climb', 'storeys that touch cost only the difference', () => {
    const steps = [deck(20, 14.25, 19, 2, 2), deck(20, 18.25, 19, 2, 4), deck(20, 22.25, 19, 2, 6)];
    const s = on({ x: 20, y: 10 }, steps);
    for (const [y, h] of [[14, 2], [18, 4], [22, 6]]) expect(len(s, { x: 20, y }, 20)).toBeCloseTo(y - 10 + h);
    // Going down the steps again is free, but not off the back wall.
    s.units[0].models[0] = { ...s.units[0].models[0], x: 20, y: 22 };
    expect(len(s, { x: 20, y: 11 }, 11)).toBeCloseTo(11);
    expect(len(s, { x: 20, y: 26 }, 12)).toBeCloseTo(4 + 6);
    expect(levelAt({ x: 20, y: 22 }, steps)).toBe(6);
  });
  rule('house.container', 'can be climbed, crossed and jumped between', v => {
    const box = container(20, 14, 19, 0.75);
    expect(box.h).toBe(v.height);
    const s = on({ x: 20, y: 11 }, [box, container(20, 17.5, 19, 0.75)], { tough: 1 });
    expect(len(s, { x: 20, y: 14 }, 12)).toBeCloseTo(3 + v.height);
    expect(len(s, { x: 20, y: 14 }, 3 + v.height - 0.1)).toBeNull();
    s.units[0].models[0] = { ...s.units[0].models[0], x: 20, y: 14 };
    // Down is free. The next one is a 2" jump away, for a unit without the movement to climb it.
    expect(len(s, { x: 20, y: 11 }, 3)).toBeCloseTo(3);
    expect(pathTo(s, s.units[0], { x: 20, y: 17.5 }, 3)).toMatchObject({ jumps: [{ dice: 2, fall: v.height }] });
  });
  rule('house.edge', 'an objective stands only where a miniature with its base could', v => {
    expect(FLAG).toBe(v.flag);
    const s = on({ x: 20, y: 8 }, []), u = s.units[0], r = baseRadius(u.def);
    // A miniature is held to the same limits, only its base is a little larger or smaller.
    for (const piece of [deck(20, 24, 3, 1, 2), slab('block', 20, 24, 3, 1)]) {
      s.terrain = [piece];
      for (const [x, y, edge] of [[20, 23, 'y'], [17, 24, 'x']] as const) for (const d of [-0.05, 0.05]) {
        const at = (k: number) => (edge === 'y' ? { x, y: y - k + d } : { x: x - k + d, y });
        expect(canPlaceObjective(s, at(FLAG)), `${piece.kind} ${edge} ${d}`).toBe(d < 0);
        expect(canStand(s, u, at(r)), `${piece.kind} ${edge} ${d}`).toBe(d < 0);
      }
    }
    s.terrain = [];
    expect(canPlaceObjective(s, { x: FLAG - 0.05, y: 24 })).toBe(false);
    expect(canPlaceObjective(s, { x: FLAG + 0.05, y: 24 })).toBe(true);
  });
  rule('house.flag-woods', 'an objective stays clear of woods, and a unit need not', () => {
    const s = on({ x: 20, y: 8 }, [{ ...slab('woods', 20, 24, 3, 3), round: true }]);
    for (const [x, fine] of [[20, false], [23 + FLAG - 0.05, false], [23 + FLAG + 0.05, true]] as const) {
      expect(canPlaceObjective(s, { x, y: 24 }), `at ${x}`).toBe(fine);
      expect(canStand(s, s.units[0], { x, y: 24 }), `at ${x}`).toBe(true);
    }
    // Other rough ground is fine.
    s.terrain = [slab('rubble', 20, 24, 3, 3)];
    expect(canPlaceObjective(s, { x: 20, y: 24 })).toBe(true);
  });
  rule('house.edge', 'nothing is put down inside the side of a platform', () => {
    const s = on({ x: 20, y: 8 }, [deck(20, 14, 3, 1, 2)]), u = s.units[0], r = 0.98;
    for (const [y, fine] of [[13 - r - 0.05, true], [13 - r + 0.05, false], [12.95, false], [13.05, true], [15.05, false]] as const) {
      expect(!!pathTo(s, u, { x: 20, y }, 20), `at ${y}`).toBe(fine);
      expect(canStand(s, u, { x: 20, y }), `at ${y}`).toBe(fine);
    }
    // Everything offered to an AI or drawn as reach is allowed.
    for (const n of reach(s, u, 12)) expect(canStand(s, u, n)).toBe(true);
    // After a charge it may already be there. Then it can stay or leave.
    u.models[0] = { ...u.models[0], x: 20, y: 12.5 };
    expect(pathTo(s, u, { x: 20, y: 12.5 }, 6)!.len).toBe(0);
    expect(pathTo(s, u, { x: 20, y: 12.3 }, 6)).toBeNull();
    expect(pathTo(s, u, { x: 20, y: 10 }, 6)).not.toBeNull();
    u.models[0] = { ...u.models[0], x: 20, y: 8 };
    // Walking past is fine.
    expect(len(s, { x: 20, y: 17 }, 11)).toBeCloseTo(9 + 2);
    s.terrain = [deck(20, 24, 3, 1, 2)];
    expect(canPlaceObjective(s, { x: 20, y: 22.7 })).toBe(false);
    expect(canPlaceObjective(s, { x: 20, y: 22.1 })).toBe(true);
    expect(canPlaceObjective(s, { x: 20, y: 24 })).toBe(true);
  });
  rule('house.climb', 'walking round is used when shorter', () => {
    const s = on({ x: 20, y: 10 }, [deck(20, 14, 1.5, 2, tall)]);
    expect(len(s, { x: 20, y: 17 }, 12)!).toBeLessThan(7 + tall);
  });
  rule('house.climb', 'walking round is used when shorter, also by a unit that could go over the top', () => {
    const to = { x: 21.5, y: 17.5 };
    for (const t of [deck(20, 14, 2, 2, low), deck(20, 14, 2, 2, tall)]) for (const max of [12, 16, 24]) {
      const s = on({ x: 20, y: 11 }, [t], { tough: 1 }), foe = scene({ p: 0, at: { x: 20, y: 11 } }, { p: 1, at: { x: to.x, y: to.y + 1.2 } });
      foe.terrain = [t];
      // Round the corner it is under 9 inches. Straight over the top costs the climb as well.
      expect(len(s, to, max)!).toBeLessThan(9);
      expect(reach(s, s.units[0], max).find(n => n.x === to.x && n.y === to.y)!.g).toBeLessThan(9);
      expect(chargePath(foe, foe.units[0], foe.units[1], max)!.len).toBeLessThan(9);
    }
  });
  rule('house.climb', 'no spot on any map is farther by the route shown than by the one that was found first', () => {
    for (const map of MAPS) for (const at of [{ x: 12, y: 10 }, { x: 24, y: 24 }, { x: 35, y: 30 }]) {
      const s = newGame([BUILTIN[0], BUILTIN[1]], ['A', 'B'], 7, null, map.id), u = s.units.find(x => x.def.models > 1)!;
      s.units = [u];
      u.status = 'board';
      u.models = formation(at, u.def.models, baseRadius(u.def)).map(m => ({ ...m, w: 0 }));
      if (!canStand(s, u, at)) continue;
      for (const n of reach(s, u, 12, 'clear').filter((_, i) => i % 41 === 0)) {
        const p = pathTo(s, u, n, 12)!;
        // Only to stay in formation it goes a little farther than its models would one by one.
        expect(p.len).toBeLessThanOrEqual(n.g + (n.prev ? 0 : DETOUR) + 1e-6);
        // More movement than it needs doesn't send it another way.
        expect(pathTo(s, u, n, 16)!.len).toBeLessThanOrEqual(p.len + (p.lanes ? DETOUR : 0) + 1e-6);
      }
    }
  });
  rule('house.climb', 'charging someone above costs the climb', () => {
    // Far enough from the edge for the charger to stand on the roof too.
    const s = scene({ p: 0, at: { x: 20, y: 10 } }, { p: 1, at: { x: 20, y: 16.5 } });
    const flat = chargePath(s, s.units[0], s.units[1], 12)!.len;
    s.terrain = [deck(20, 17, 19, 2, tall)];
    expect(chargePath(s, s.units[0], s.units[1], 12)!.len).toBeCloseTo(flat + tall);
    expect(chargePath(s, s.units[0], s.units[1], flat + tall - 0.1)).toBeNull();
  });
});

describe('jumping', () => {
  const gapDecks = (g: number) => [deck(20, 10, 19, 2, tall), deck(20, 14 + g, 19, 2, tall)];
  rule('special-move.jump', 'small drops and gaps need no roll', v => {
    expect(low).toBeLessThanOrEqual(v.freeDrop);
    expect(len(on({ x: 20, y: 14 }, [deck(20, 14, 19, 2, low)]), { x: 20, y: 18 }, 12)).toBeCloseTo(4);
    const s = on({ x: 20, y: 10 }, gapDecks(v.freeGap));
    expect(len(s, { x: 20, y: 15 }, 12)).toBeCloseTo(5);
  });
  rule('special-move.jump', 'bigger gaps cost a die per inch but no movement', v => {
    for (const g of [2, 3, v.maxJump]) {
      const s = on({ x: 20, y: 10 }, gapDecks(g));
      const p = pathTo(s, s.units[0], { x: 20, y: 14 + g }, 4)!;
      expect(p.len).toBeCloseTo(4);
      expect(p.jumps).toMatchObject([{ dice: g, fall: tall }]);
    }
    const s = on({ x: 20, y: 10 }, gapDecks(v.maxJump + 0.5));
    expect(pathTo(s, s.units[0], { x: 20, y: 14 + v.maxJump + 0.5 }, 5)).toBeNull();
  });
  rule('house.jump-measure', 'a hair over a whole inch is not another die', v => {
    const dice = (g: number, x = 20) => {
      const s = on({ x: 20, y: 10 }, gapDecks(g));
      return pathTo(s, s.units[0], { x, y: 14 + g }, 5)!.jumps[0].dice;
    };
    expect(dice(2, 20.3)).toBe(2);
    expect(dice(2 + v.slack - 0.01)).toBe(2);
    expect(dice(2 + v.slack + 0.01)).toBe(3);
  });
  rule('special-move.jump', 'every die must succeed', v => {
    const s = on({ x: 20, y: 10 }, gapDecks(6));
    const to = { x: 20, y: 22 };
    expect(rush(s, to, Array(6).fill(v.passOn)).units[0].models[0].y).toBe(22);
    const f = rush(s, to, [6, 6, 6, 6, 6, v.passOn - 1, /* fall */ 6, 6, 6, 6]);
    expect(levelAt(f.units[0].models[0], f.terrain)).toBe(0);
  });
  rule('special-move.jump', 'dropping off something tall', v => {
    expect(tall).toBeGreaterThan(v.freeDrop);
    const s = on({ x: 20, y: 10 }, [deck(20, 10, 19, 2, tall)]);
    const p = pathTo(s, s.units[0], { x: 20, y: 16 }, 6)!;
    expect(p).toMatchObject({ jumps: [{ dice: tall, fall: tall }] });
    expect(p.len).toBeCloseTo(6);
  });
  rule('special-move.jump', 'Strider rolls half, Flying not at all', () => {
    const s = on({ x: 20, y: 10 }, gapDecks(5), { rules: 'Strider' });
    s.units[0].def.rules.push({ n: 'Slow' });
    expect(rush(s, { x: 20, y: 21 }, [2, 2, 2]).units[0].models[0].y).toBe(21);
    const f = on({ x: 20, y: 10 }, gapDecks(5), { rules: 'Flying' });
    expect(pathTo(f, f.units[0], { x: 20, y: 19 }, 9)).toMatchObject({ jumps: [], len: 9 });
  });
  rule('house.jump-last', 'never jumps when it can climb', () => {
    const s = on({ x: 20, y: 10 }, [deck(20, 10, 19, 2, tall)]);
    expect(len(s, { x: 20, y: 14 }, 12)).toBeCloseTo(4 + tall);
    expect(pathTo(s, s.units[0], { x: 20, y: 14 }, 12)!.jumps).toEqual([]);
  });
});

describe('falling', () => {
  rule('special-move.fall', 'a die per inch, then the activation ends', v => {
    const s = on({ x: 20, y: 10 }, [deck(20, 10, 19, 2, tall)]);
    s.units[0].def.rules = [{ n: 'Slow' }]; // Too slow to climb down that far.
    rig(1, 6, 6, 6, v.woundOn, v.woundOn, v.woundOn + 1, 6);
    const r = reduce(s, { t: 'activate', unit: 'u0', action: 'rush', to: { x: 20, y: 17 } }, 0);
    expect(diceLeft()).toBe(0);
    expect(wounds(r, 0)).toBe(2);
    expect(r.active).toBeNull();
    expect(levelAt(r.units[0].models[0], r.terrain)).toBe(0);
    expect(Math.abs(r.units[0].models[0].y - 12)).toBeLessThan(3);
  });
  /** u1 is on a platform and gets pushed after becoming Shaken. */
  const pushed = (h: number) => shoot({}, { tough: 2 }, [4, 1, 1, 4], s => {
    s.terrain = [deck(10, 18, 4, 1, h)];
    // The shooter stands as high, so it can see.
    s.terrain.push(deck(10, 10, 2, 2, h));
  });
  rule('special-move.fall', 'pushing someone off', v => {
    for (const h of [v.minHeight, tall]) {
      const s = pushed(h);
      rig(...Array(h).fill(6));
      const r = reduce(s, { t: 'move', to: { x: 10, y: 19.5 } }, 0);
      expect(diceLeft()).toBe(0);
      expect(levelAt(r.units[1].models[0], r.terrain)).toBe(0);
    }
    const s = pushed(tall);
    rig(v.woundOn, 6, 6, 6);
    expect(reduce(s, { t: 'move', to: { x: 10, y: 19.5 } }, 0).units[1].status).toBe('dead');
    const small = pushed(v.minHeight - 0.5);
    rig();
    expect(wounds(reduce(small, { t: 'move', to: { x: 10, y: 19.5 } }, 0), 1)).toBe(1);
  });
  rule('special-move.fall', 'only as far as the next storey', () => {
    const s = shoot({}, { tough: 2 }, [4, 1, 1, 4], x => { x.terrain = [deck(10, 10, 2, 2, 4), deck(10, 17.75, 4, 1.5, 4), deck(10, 21.25, 4, 2, 2)]; });
    rig(6, 6);
    const r = reduce(s, { t: 'move', to: { x: 10, y: 19.9 } }, 0);
    expect(diceLeft()).toBe(0);
    expect(levelAt(r.units[1].models[0], r.terrain)).toBe(2);
  });
  rule('special-move.push', 'never uphill', () => {
    const s = shoot({}, { tough: 2 }, [4, 1, 1, 4], x => { x.terrain = [deck(10, 21, 4, 2, 2)]; });
    expect(() => reduce(s, { t: 'move', to: { x: 10, y: 19.5 } }, 0)).toThrow();
    expect(() => reduce(s, { t: 'move', to: { x: 8, y: 18 } }, 0)).not.toThrow();
  });
});

describe('sight', () => {
  const sees = (decks: Terrain[]) => { try { shoot({}, {}, [1], s => { s.terrain = decks; }); return true; } catch { return false; } };
  rule('house.high-sight', 'from the ground and from above', () => {
    const wall = (h: number) => deck(10, 14, 4, 1, h), under = deck(10, 10, 2, 2, tall), there = deck(10, 18, 2, 2, tall);
    expect(sees([wall(low)])).toBe(false);
    expect(sees([wall(low), under])).toBe(true);
    expect(sees([wall(low), there])).toBe(true);
    expect(sees([wall(tall), under])).toBe(true);
    expect(sees([wall(tall), deck(10, 10, 2, 2, low)])).toBe(false);
    expect(sees([there])).toBe(true);
    const rock = landmark('saucer', 10, 14);
    expect(sees([rock])).toBe(false);
    expect(sees([rock, deck(10, 10, 2, 2, low)])).toBe(true);
    expect(sees([landmark('crag', 10, 14), deck(10, 10, 2, 2, low)])).toBe(false);
  });
});
