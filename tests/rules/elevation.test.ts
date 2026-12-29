import { describe, expect } from 'vitest';
import { reduce } from '../../src/engine/game';
import { chargePath, pathTo } from '../../src/engine/movement';
import { levelAt } from '../../src/engine/geometry';
import { V, diceLeft, rig, rule, scene, shoot, slab, wounds, type Spec } from '../helpers';
import type { GameState, Pt } from '../../src/engine/types';

const deck = (x: number, y: number, hw: number, hh: number, h: number) => ({ ...slab('high', x, y, hw, hh), h });
/** u0 at `at`, with platforms. Wide ones, so there is no way round. */
const on = (at: Pt, decks: ReturnType<typeof deck>[], a: Partial<Spec> = {}) => {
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
  rule('house.climb', 'walking round is used when shorter', () => {
    const s = on({ x: 20, y: 10 }, [deck(20, 14, 1.5, 2, tall)]);
    expect(len(s, { x: 20, y: 17 }, 12)!).toBeLessThan(7 + tall);
  });
  rule('house.climb', 'charging someone above costs the climb', () => {
    const s = scene({ p: 0, at: { x: 20, y: 10 } }, { p: 1, at: { x: 20, y: 16 } });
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
  rule('special-move.push', 'never uphill', () => {
    const s = shoot({}, { tough: 2 }, [4, 1, 1, 4], x => { x.terrain = [deck(10, 21, 4, 2, 2)]; });
    expect(() => reduce(s, { t: 'move', to: { x: 10, y: 19.5 } }, 0)).toThrow();
    expect(() => reduce(s, { t: 'move', to: { x: 8, y: 18 } }, 0)).not.toThrow();
  });
});

describe('sight', () => {
  const sees = (decks: ReturnType<typeof deck>[]) => { try { shoot({}, {}, [1], s => { s.terrain = decks; }); return true; } catch { return false; } };
  rule('house.high-sight', 'from the ground and from above', () => {
    const wall = (h: number) => deck(10, 14, 4, 1, h), under = deck(10, 10, 2, 2, tall), there = deck(10, 18, 2, 2, tall);
    expect(sees([wall(low)])).toBe(false);
    expect(sees([wall(low), under])).toBe(true);
    expect(sees([wall(low), there])).toBe(true);
    expect(sees([wall(tall), under])).toBe(true);
    expect(sees([wall(tall), deck(10, 10, 2, 2, low)])).toBe(false);
    expect(sees([there])).toBe(true);
  });
});
