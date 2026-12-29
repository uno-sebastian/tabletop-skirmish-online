import { describe, expect, test } from 'vitest';
import { reduce } from '../../src/engine/game';
import { hold, rig, rule, scene, shoot, slab, weapon, wounds } from '../helpers';
import type { GameState } from '../../src/engine/types';

const gun = (r: string, a = 1) => ({ w: [weapon(24, a, r)] });
const far = { at: { x: 10, y: 24 } };

describe('hitting and blocking', () => {
  rule('general.quality', 'equal or higher succeeds', () => {
    for (const q of [2, 3, 4, 5, 6]) {
      expect(wounds(shoot({ q }, {}, [q, 1]), 1)).toBe(1);
      if (q > 2) expect(wounds(shoot({ q }, {}, [q - 1]), 1)).toBe(0);
    }
  });
  rule('general.modifiers', '6 always passes and 1 always fails', v => {
    expect(wounds(shoot(gun('AP(9)'), { d: 2 }, [4, v.alwaysPass]), 1)).toBe(0);
    expect(wounds(shoot({ q: 6 }, { ...far, rules: 'Stealth' }, [v.alwaysPass, 1]), 1)).toBe(1);
    expect(wounds(shoot({ q: 2 }, {}, [v.alwaysFail]), 1)).toBe(0);
    const ruin = (s: GameState) => { s.terrain = [slab('ruin', 10, 18, 2, 2)]; };
    expect(wounds(shoot({}, { d: 2 }, [4, v.alwaysFail], ruin), 1)).toBe(1);
  });
  rule('shoot.hit', 'one die per attack per model', () => {
    expect(wounds(shoot({ n: 3, ...gun('', 2) }, {}, [4, 4, 4, 1, 1, 1, 1, 1, 6]), 1)).toBe(2);
  });
  rule('shoot.block', 'Defense or higher blocks', () => {
    for (const d of [2, 3, 4, 5, 6]) {
      expect(wounds(shoot({}, { d }, [4, d]), 1)).toBe(0);
      if (d > 2) expect(wounds(shoot({}, { d }, [4, d - 1]), 1)).toBe(1);
    }
  });
  rule('shoot.wounds', 'a model dies when wounds reach its Tough', () => {
    const s = shoot(gun('', 2), { tough: 2, n: 3 }, [4, 4, 1, 1]);
    expect(s.units[1].models.length).toBe(2);
  });
  rule('shoot.allocation', 'finishes the wounded model before the next', () => {
    const s = shoot(gun('', 3), { tough: 2, n: 3 }, [4, 4, 4, 1, 1, 1]);
    expect(s.units[1].models.map(m => m.w).sort()).toEqual([0, 1]);
  });
});

describe('range, sight and targets', () => {
  rule('shoot.range', 'base to base, per model', () => {
    // Bases are 0.5" and 0.98" here, so centres 25.4" apart is within 24" but 25.6" is not.
    const at = (y: number) => () => shoot({}, { at: { x: 10, y } }, [1]);
    expect(at(10 + 24 + 1.4)).not.toThrow();
    expect(at(10 + 24 + 1.6)).toThrow();
    // Only the front model of this group reaches.
    const s = shoot({ n: 3, w: [weapon(6.9, 1)] }, { at: { x: 10, y: 19 } }, [1]);
    expect(s.log.filter(l => l.k === 'dice')[0].dice!.length).toBe(1);
  });
  rule('shoot.targets', 'no more than two targets', v => {
    const foes = [14, 18, 22].map(y => ({ p: 1 as const, at: { x: 10, y }, tough: 6 }));
    let h = hold(scene({ p: 0, at: { x: 10, y: 10 }, w: [0, 1, 2, 3].map(() => weapon(24, 1)) }, ...foes));
    for (let i = 0; i < v.max; i++) { rig(1); h = reduce(h, { t: 'shoot', weapon: i, target: `u${i + 1}` }, 0); }
    expect(() => reduce(h, { t: 'shoot', weapon: 2, target: 'u3' }, 0)).toThrow();
    expect(() => reduce(h, { t: 'shoot', weapon: 0, target: 'u1' }, 0)).toThrow();
    rig(1);
    expect(() => reduce(h, { t: 'shoot', weapon: 2, target: 'u1' }, 0)).not.toThrow();
  });
  rule('house.solid', 'bulkheads block sight', () => {
    expect(() => shoot({}, {}, [1], s => { s.terrain = [slab('block', 10, 14, 4, 0.75)]; })).toThrow();
  });
  rule('house.woods-sight', 'into and out of, not through', () => {
    const woods = (y: number) => (s: GameState) => { s.terrain = [slab('woods', 10, y, 4, 1.5)]; };
    expect(() => shoot({}, {}, [1], woods(14))).toThrow();
    expect(() => shoot({}, {}, [1], woods(18))).not.toThrow();
    expect(() => shoot({}, {}, [1], woods(10))).not.toThrow();
  });
  rule('house.units-sight', 'units do not block shots', () => {
    expect(() => shoot({}, {}, [1], s => { Object.assign(s.units[2].models[0], { x: 10, y: 14 }); })).not.toThrow();
  });
});

describe('cover', () => {
  rule('terrain.cover', '+1 Defense in terrain or behind solid cover', v => {
    const ruin = (s: GameState) => { s.terrain = [slab('ruin', 10, 18, 2, 2)]; };
    const need = 4 - v.defense;
    expect(wounds(shoot({}, {}, [4, need], ruin), 1)).toBe(0);
    expect(wounds(shoot({}, {}, [4, need]), 1)).toBe(1);
    // A block hiding most of the base.
    const corner = (s: GameState) => { s.terrain = [slab('block', 8, 14, 2.05, 0.75)]; };
    expect(wounds(shoot({}, {}, [4, need], corner), 1)).toBe(0);
  });
  rule('terrain.cover', 'groups need most models fully inside', v => {
    // Three models around (10,18). A strip that covers every centre but no whole base gives nothing.
    const strip = (hh: number) => (s: GameState) => { s.terrain = [slab('ruin', 10.6, 18.5, 1.3, hh)]; };
    const need = 4 - v.defense;
    expect(wounds(shoot({}, { n: 3, tough: 2 }, [4, need], strip(0.6)), 1)).toBe(1);
    expect(wounds(shoot({}, { n: 3, tough: 2 }, [4, need], strip(1.3)), 1)).toBe(0);
  });
});

describe('weapon and unit rules', () => {
  rule('special.AP', '-X to Defense', () => {
    for (const x of [1, 2]) expect(wounds(shoot(gun(`AP(${x})`), { d: 3 }, [4, 3 + x - 1]), 1)).toBe(1);
    for (const x of [1, 2]) expect(wounds(shoot(gun(`AP(${x})`), { d: 3 }, [4, 3 + x]), 1)).toBe(0);
  });
  rule('special.Rending', 'AP on natural 6 and no Regeneration', v => {
    expect(wounds(shoot(gun('Rending'), { d: 2 }, [6, 2 + v.ap - 1]), 1)).toBe(1);
    expect(wounds(shoot(gun('Rending'), { d: 2 }, [5, 2]), 1)).toBe(0);
    expect(wounds(shoot(gun('Rending'), { rules: 'Regeneration' }, [4, 1]), 1)).toBe(1);
  });
  rule('special.Surge', 'one extra hit, which is not itself a 6', () => {
    expect(wounds(shoot(gun('Surge'), {}, [6, 1, 1]), 1)).toBe(2);
    expect(wounds(shoot(gun('Surge'), {}, [5, 1]), 1)).toBe(1);
    // With Rending, only the original hit gets AP(+4): a 5 fails the first block, passes the second.
    expect(wounds(shoot(gun('Surge, Rending'), {}, [6, 5, 5]), 1)).toBe(1);
  });
  rule('special.Reliable', 'hits at the fixed Quality', v => {
    expect(wounds(shoot({ q: 6, ...gun('Reliable') }, {}, [v.quality, 1]), 1)).toBe(1);
  });
  rule('special.Bane', 're-rolls natural 6s to block and ignores Regeneration', v => {
    expect(wounds(shoot(gun('Bane'), {}, [4, v.reroll, 1]), 1)).toBe(1);
    expect(wounds(shoot(gun('Bane'), {}, [4, v.reroll, v.reroll]), 1)).toBe(0);
    expect(wounds(shoot(gun('Bane'), { rules: 'Regeneration' }, [4, 1]), 1)).toBe(1);
  });
  rule('special.Shred', 'natural 1 to block is an extra wound', () => {
    expect(wounds(shoot(gun('Shred'), {}, [4, 1]), 1)).toBe(2);
    expect(wounds(shoot(gun('Shred'), {}, [4, 2]), 1)).toBe(1);
  });
  rule('special.Relentless', 'extra hit only beyond its range', v => {
    const y = (gap: number) => ({ at: { x: 10, y: 10 + gap + 0.5 + 0.98 } });
    expect(wounds(shoot({ rules: 'Relentless' }, y(v.beyond + 0.1), [6, 1, 1]), 1)).toBe(2);
    expect(wounds(shoot({ rules: 'Relentless' }, y(v.beyond - 0.1), [6, 1]), 1)).toBe(1);
  });
  rule('special.Stealth', 'penalty only beyond its range', v => {
    const y = (gap: number) => ({ at: { x: 10, y: 10 + gap + 0.5 + 0.98 }, rules: 'Stealth' });
    expect(wounds(shoot({}, y(v.beyond + 0.1), [4 + v.penalty - 1]), 1)).toBe(0);
    expect(wounds(shoot({}, y(v.beyond + 0.1), [4 + v.penalty, 1]), 1)).toBe(1);
    expect(wounds(shoot({}, y(v.beyond - 0.1), [4, 1]), 1)).toBe(1);
  });
  rule('special.Unstoppable', 'ignores Stealth and Regeneration', () => {
    expect(wounds(shoot(gun('Unstoppable'), { ...far, rules: 'Stealth, Regeneration' }, [4, 1]), 1)).toBe(1);
  });
  rule('special.Regeneration', 'ignores each wound on a roll', v => {
    expect(wounds(shoot({}, { rules: 'Regeneration' }, [4, 1, v.ignoreOn]), 1)).toBe(0);
    expect(wounds(shoot({}, { rules: 'Regeneration' }, [4, 1, v.ignoreOn - 1]), 1)).toBe(1);
  });
  rule('special.Deadly', 'multiplies on one model without carrying over', () => {
    expect(shoot(gun('Deadly(3)'), { n: 3, tough: 1 }, [4, 1]).units[1].models.length).toBe(2);
    expect(shoot(gun('Deadly(3)'), { n: 3, tough: 2 }, [4, 1]).units[1].models.map(m => m.w)).toEqual([0, 0]);
    expect(wounds(shoot(gun('Deadly(2)'), {}, [4, 1]), 1)).toBe(2);
  });
  rule('special.Blast', 'multiplies, capped by models, splashes nearby, ignores cover', v => {
    expect(wounds(shoot(gun('Blast(3)'), {}, [4, 1]), 1)).toBe(1);
    expect(shoot(gun('Blast(3)'), { n: 5, tough: 1 }, [4, 1, 1, 6]).units[1].models.length).toBe(3);
    const beside = (gap: number) => (s: GameState) => {
      s.units[2].def.tough = 6;
      Object.assign(s.units[2].models[0], { x: 10 + 2 * 0.98 + gap, y: 18 });
    };
    const near = shoot(gun('Blast(3)'), {}, [4, 1, 1], beside(v.splash - 0.1));
    expect([wounds(near, 1), wounds(near, 2)]).toEqual([1, 1]);
    expect(wounds(shoot(gun('Blast(3)'), {}, [4, 1], beside(v.splash + 0.1)), 2)).toBe(0);
    expect(wounds(shoot(gun('Blast(3)'), {}, [4, 3], s => { s.terrain = [slab('ruin', 10, 18, 2, 2)]; }), 1)).toBe(1);
  });
  rule('special.Indirect', 'needs Hold, no sight, ignores sight cover but not terrain cover', () => {
    const wall = (s: GameState) => { s.terrain = [slab('block', 10, 14, 4, 0.75)]; };
    expect(wounds(shoot(gun('Indirect'), {}, [4, 3], wall), 1)).toBe(1);
    expect(wounds(shoot(gun('Indirect'), {}, [4, 3], s => { wall(s); s.terrain.push(slab('ruin', 10, 18, 2, 2)); }), 1)).toBe(0);
    const s = scene({ p: 0, at: { x: 10, y: 10 }, ...gun('Indirect') }, { p: 1, at: { x: 10, y: 18 } });
    wall(s);
    const moved = reduce(s, { t: 'activate', unit: 'u0', action: 'advance', to: { x: 10, y: 11 } }, 0);
    expect(moved.active).toBeNull(); // Nothing to shoot at after moving, so the activation is over.
  });
  rule('special.Limited', 'once per game', () => {
    const s = shoot(gun('Limited'), {}, [1]);
    s.units[0].activated = false; s.turn = 0; s.active = null;
    expect(hold(s).active).toBeNull();
  });
  test('weapons carried by some models only roll for those models', () => {
    const w = { ...weapon(24, 1), count: 1 };
    const s = shoot({ n: 3, w: [w] }, {}, [4, 1]);
    expect(wounds(s, 1)).toBe(1);
  });
});
