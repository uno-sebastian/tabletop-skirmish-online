import { describe, expect, test } from 'vitest';
import { beat, duelTime, lines, pairUp } from '../../src/ui/table/duel';
import { TRAY, mould } from '../../src/ui/table/throw';
import { broken, clash, duel, fallen } from '../../src/ui/rolls';
import { newGame, reduce, actor } from '../../src/engine/game';
import { official } from '../../src/ai/official';
import { BUILTIN } from '../../src/data/teams';

describe('dice that fight each other', () => {
  test.each([['the usual', 2.2], ['a computer', 1.47], ['a phone', 0.92], ['a phone on its side', 4.3]])('both sides fit in the tray of %s without touching', (_, aspect) => {
    mould(aspect);
    for (let n = 1; n <= 40; n++) {
      const { size, at } = lines(n);
      expect(at).toHaveLength(n);
      expect(size).toBeGreaterThan(0.35);
      at.forEach((a, i) => {
        expect(a.x - size / 2).toBeGreaterThan(size / 2);
        expect(a.x + size / 2).toBeLessThanOrEqual(TRAY.w / 2);
        expect(Math.abs(a.z) + size / 2).toBeLessThanOrEqual(TRAY.d / 2);
        for (const b of at.slice(i + 1)) expect(Math.max(Math.abs(a.x - b.x), Math.abs(a.z - b.z))).toBeGreaterThan(size);
      });
    }
    Object.assign(TRAY, { w: 15, d: 6.6 });
  });
  test('a big fight does not drag on', () => {
    expect(beat(40) * 39).toBeLessThan(2);
    expect(duelTime(40)).toBeLessThan(4.5);
  });
  test('every block die faces a hit, even when Blast makes more hits than dice', () => {
    expect(pairUp([5, 6], 0, [1, 2, 3], [true, true, false]).map(s => s.hit)).toEqual([5, 6, 5]);
    expect(pairUp([5, 6], 1, [4], [false])).toEqual([{ hit: 6, block: 4, through: false }]);
    expect(pairUp([], 0, [4], [true])[0].hit).toBe(0);
  });
  test('dice that let a wound through match the log', () => {
    expect(broken([2, 5, 4], 4, 'X blocks: 1 wound through')).toEqual([true, false, false]);
    expect(broken([2, 5, 1, 2], undefined, 'X blocks (cover): 2 wounds through')).toEqual([true, false, true, false]);
  });
  test('who fights whom and who falls are known at every step', () => {
    let back = 0, more = 0, fled = 0, slain = 0, some = 0;
    for (let seed = 1; seed < 13; seed++) {
      let s = newGame([BUILTIN[seed % BUILTIN.length], BUILTIN[(seed + 1) % BUILTIN.length]], ['A', 'B'], seed);
      for (let i = 0; i < 900 && s.phase !== 'over'; i++) {
        const next = reduce(s, official.choose(s), actor(s)), d = duel(s, next);
        if (d) {
          expect(d.a.owner).not.toBe(d.b.owner);
          // Some defenders strike first when they are charged.
          if (d.line.p !== undefined && d.kind === 'ranged') expect(d.line.p).toBe(d.a.owner);
          if (s.pending[0]?.t === 'strikeBack') { back++; expect(d.a.id).toBe(s.pending[0].unit); expect(d.b.id).toBe(s.pending[0].target); }
          else if (!clash(s, next)) more++;
        }
        const falls = fallen(s, next), dead = (g: typeof s) => g.units.filter(u => u.status === 'dead').length;
        const losses = falls.flatMap(f => f.losses), models = (g: typeof s) => g.units.reduce((a, u) => a + (u.status === 'board' ? u.models.length : 0), 0);
        expect(losses.filter(l => !l.left)).toHaveLength(dead(next) - dead(s));
        // Every miniature that leaves the table is accounted for.
        if (s.phase === 'play') expect(losses.reduce((a, l) => a + (l.unit.status === 'board' ? l.models : 0), 0)).toBe(models(s) - models(next));
        some += losses.filter(l => l.left).length;
        for (const f of falls) { expect(f.losses.every(l => l.unit.owner === f.owner)).toBe(true); if (f.fled) fled++; else slain++; }
        s = next;
      }
    }
    expect(back).toBeGreaterThan(3);
    expect(more).toBeGreaterThan(3);
    expect(fled).toBeGreaterThan(0);
    expect(slain).toBeGreaterThan(5);
    expect(some).toBeGreaterThan(5);
  });
});
