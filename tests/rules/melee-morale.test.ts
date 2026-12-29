import { describe, expect } from 'vitest';
import { reduce } from '../../src/engine/game';
import { gap } from '../../src/engine/geometry';
import { charge, hold, rig, rule, scene, shoot, strikeBack, weapon, wounds } from '../helpers';
import type { GameState } from '../../src/engine/types';

const sword = (r = '', a = 1) => ({ w: [weapon(0, a, r)] });

describe('melee', () => {
  rule('melee.contact', 'chargers touch their target', () => {
    // The strike-back decision comes before units separate, so contact is visible there.
    const s = charge({}, {}, [1]);
    expect(gap(s.units[0], s.units[1])).toBeLessThan(0.05);
  });
  rule('melee.reach', 'only models close enough strike', v => {
    // A single file of 5 bases would be longer; the hex pack keeps everyone in reach.
    const s = charge({ n: 5, tough: 1 }, {}, [1, 1, 1, 1, 1]);
    for (const m of s.units[0].models)
      expect(Math.hypot(m.x - s.units[1].models[0].x, m.y - s.units[1].models[0].y) - 0.5 - 0.98).toBeLessThanOrEqual(v.range);
  });
  rule('melee.pile-in', 'defenders reach further, but Immobile ones do not', v => {
    // Defender group of 5 bases: the back model is over 3" away, inside 3" + pile-in.
    const back = (rules: string) => {
      const s = charge({}, { n: 5, tough: 3, rules }, [1], x => { x.units[1].models[4].y += 3; });
      return strikeBack(s, [1, 1, 1, 1, 1, 1]).log.filter(l => l.k === 'dice').at(-1)!.dice!.length;
    };
    expect(v.move).toBe(3);
    expect(back('')).toBe(5);
    expect(back('Immobile')).toBe(4);
  });
  rule('melee.strike-back', 'optional', () => {
    const s = charge({}, {}, [1]);
    expect(s.pending[0]).toMatchObject({ t: 'strikeBack', player: 1 });
    expect(wounds(strikeBack(s, [4, 1, 6]), 0)).toBe(1);
    const no = strikeBack(s, [], false);
    expect(wounds(no, 0)).toBe(0);
    expect(no.units[1].fatigued).toBe(false);
  });
  rule('melee.fatigue', 'only natural 6s hit, and they trigger nothing', v => {
    const tired = (s: GameState) => { s.units[0].fatigued = true; };
    expect(wounds(charge({ q: 2 }, {}, [v.hitOn - 1], tired), 1)).toBe(0);
    expect(wounds(charge(sword('Surge'), {}, [v.hitOn, 1], tired), 1)).toBe(1);
    const both = strikeBack(charge({}, {}, [1]), [1]);
    expect(both.units.slice(0, 2).map(u => u.fatigued)).toEqual([true, true]);
  });
  rule('melee.fatigue', 'wears off at the end of the round', () => {
    const s = scene({ p: 0, at: { x: 10, y: 10 }, w: [] }, { p: 1, at: { x: 40, y: 40 }, w: [] });
    s.units[0].fatigued = true;
    const r = hold(hold(s), 'u1', 1);
    expect(r.round).toBe(2);
    expect(r.units[0].fatigued).toBe(false);
  });
  rule('melee.result', 'most wounds suffered loses, a tie tests nobody', () => {
    const lost = strikeBack(charge({}, {}, [4, 1]), [1, /* defender morale */ 1, /* push */ 1]);
    expect(lost.units[1].shaken).toBe(true);
    const tie = strikeBack(charge({}, {}, [4, 1]), [4, 1]);
    expect(tie.units.some(u => u.shaken)).toBe(false);
  });
  rule('melee.separate', 'charger steps back', v => {
    const s = strikeBack(charge({}, {}, [1]), [1]);
    expect(gap(s.units[0], s.units[1])).toBeGreaterThanOrEqual(v.gap);
    expect(gap(s.units[0], s.units[1])).toBeLessThan(v.gap + 0.5);
  });
  rule('melee.consolidate', 'survivor may move after a kill', v => {
    const c = charge({}, { tough: 1 }, [4, 1]);
    expect(c.pending[0]).toMatchObject({ t: 'consolidate', player: 0 });
    const m = c.units[0].models[0];
    expect(() => reduce(c, { t: 'move', to: { x: m.x + v.move + 0.1, y: m.y } }, 0)).toThrow();
    expect(reduce(c, { t: 'move', to: { x: m.x + v.move, y: m.y } }, 0).units[0].models[0].x).toBeCloseTo(m.x + v.move);
    expect(reduce(c, { t: 'move', to: null }, 0).turn).toBe(1);
  });
  rule('house.kill-wins', 'no morale test after wiping out the enemy', () => {
    // Counter hurts the charger first, then the charger kills the lone defender.
    const s = charge({}, { tough: 1, ...sword('Counter', 2) }, [4, 4, 1, 1, 4, 1]);
    expect(wounds(s, 0)).toBe(2);
    expect(s.pending[0].t).toBe('consolidate');
    expect(s.units[0].shaken).toBe(false);
  });
});

describe('melee rules', () => {
  rule('special.Assault', 'the gun also fights', () => {
    expect(wounds(charge({ w: [weapon(12, 1, 'Assault')] }, {}, [4, 1]), 1)).toBe(1);
    expect(() => charge({ w: [weapon(12, 1)] }, {}, [])).toThrow();
  });
  rule('special.Counter', 'strikes first, unless fatigued', () => {
    const s = charge({}, sword('Counter'), [4, 1, 1, 6]);
    expect(wounds(s, 0)).toBe(1);
    expect(s.pending).toEqual([]);
    const tired = charge({}, sword('Counter'), [1], x => { x.units[1].fatigued = true; });
    expect(tired.pending[0].t).toBe('strikeBack');
  });
  rule('special.Fear', 'counts as extra wounds', () => {
    const s = strikeBack(charge({}, { rules: 'Fear(2)' }, [4, 1]), [1, /* charger tests */ 1, 1]);
    expect(s.units.map(u => u.shaken)).toEqual([true, false, false]);
  });
  rule('special.Furious', 'extra hit when charging only', () => {
    expect(wounds(charge({ rules: 'Furious' }, {}, [6, 1, 1]), 1)).toBe(2);
    expect(wounds(strikeBack(charge({}, { rules: 'Furious' }, [1]), [6, 1, 6]), 0)).toBe(1);
  });
  rule('special.Impact', 'automatic dice on the charge', v => {
    expect(wounds(charge({ rules: 'Impact(2)' }, {}, [v.hitOn, v.hitOn - 1, 1, 1]), 1)).toBe(1);
    expect(wounds(charge({ rules: 'Impact(2)' }, {}, [1], s => { s.units[0].fatigued = true; }), 1)).toBe(0);
  });
  rule('special.Thrust', '+1 to hit and AP(+1) when charging', v => {
    expect(wounds(charge(sword('Thrust'), {}, [4 - v.hit, 4 + v.ap - 1]), 1)).toBe(1);
    expect(wounds(strikeBack(charge({}, sword('Thrust'), [1]), [3]), 0)).toBe(0);
  });
});

describe('morale', () => {
  rule('morale.wounds', 'tests at half or less, for single models and groups', v => {
    const big = (tough: number) => shoot({}, { tough }, [4, 1, ...(1 >= tough * v.fraction ? [1, 1] : [])]).units[1].shaken;
    expect(big(2)).toBe(true);
    expect(big(3)).toBe(false);
    expect(shoot({ w: [weapon(24, 2)] }, { n: 4, tough: 1 }, [4, 4, 1, 1, 1, 1]).units[1].shaken).toBe(true);
    expect(shoot({}, { n: 3, tough: 1 }, [4, 1]).units[1].shaken).toBe(false);
  });
  rule('morale.wounds', 'being at half already is not enough without new wounds', () => {
    const s = shoot({}, { tough: 2 }, [1], x => { x.units[1].models[0].w = 1; });
    expect(s.units[1].shaken).toBe(false);
  });
  rule('morale.melee', 'fighters skip the wounds test', () => {
    // The charger is at half but won, so nobody asks it to test. The defender lost while healthy, and tests.
    const s = strikeBack(charge({ tough: 2, w: [weapon(0, 2)] }, {}, [4, 4, 1, 1]), [4, 1, /* defender */ 1, 1]);
    expect(s.units.slice(0, 2).map(u => u.shaken)).toEqual([false, true]);
  });
  rule('morale.rout', 'destroyed when failing at half or less', () => {
    expect(strikeBack(charge({}, { tough: 2 }, [4, 1]), [1, 1]).units[1].status).toBe('dead');
    expect(strikeBack(charge({}, { tough: 2 }, [4, 1]), [1, 4]).units[1]).toMatchObject({ status: 'board', shaken: false });
  });
  rule('morale.shaken', 'idle, fatigued when striking back, always fails', () => {
    const s = scene({ p: 0, at: { x: 10, y: 10 } }, { p: 1, at: { x: 10, y: 18 } });
    s.units[0].shaken = true;
    for (const a of ['advance', 'rush'] as const) expect(() => reduce(s, { t: 'activate', unit: 'u0', action: a, to: { x: 10, y: 9 } }, 0)).toThrow();
    expect(() => reduce(s, { t: 'activate', unit: 'u0', action: 'charge', target: 'u1' }, 0)).toThrow();
    expect(hold(s).active).toBeNull(); // Idle: no shooting.
    const shaken = (x: GameState) => { x.units[1].shaken = true; };
    expect(wounds(strikeBack(charge({}, { q: 2 }, [1], shaken), [5]), 0)).toBe(0);
    // Loses with no die rolled for morale, and routs because it is at half.
    expect(strikeBack(charge({}, { tough: 2 }, [4, 1], shaken), [1]).units[1].status).toBe('dead');
  });
  rule('morale.recover', 'one idle activation', () => {
    const s = scene({ p: 0, at: { x: 10, y: 10 } }, { p: 1, at: { x: 10, y: 18 } });
    s.units[0].shaken = true;
    expect(hold(s).units[0]).toMatchObject({ shaken: false, activated: true });
  });
  rule('special.Fearless', 'second chance', v => {
    const t = { tough: 2, rules: 'Fearless' };
    expect(shoot({}, t, [4, 1, 1, v.passOn]).units[1].shaken).toBe(false);
    expect(shoot({}, t, [4, 1, 1, v.passOn - 1, 1]).units[1].shaken).toBe(true);
  });
  rule('special.Hero', 'lends Quality in range unless Shaken', v => {
    const hero = (gapTo: number, shaken = false) => (s: GameState) => {
      Object.assign(s.units[2].models[0], { x: 10 + 1 + gapTo, y: 18 });
      Object.assign(s.units[2], { shaken });
      s.units[2].def.quality = 2; s.units[2].def.rules = [{ n: 'Hero' }];
    };
    const test = (f: (s: GameState) => void, dice: number[]) => shoot({}, { tough: 2 }, [4, 1, ...dice], f).units[1].shaken;
    expect(test(hero(v.range - 0.1), [2])).toBe(false);
    expect(test(hero(v.range + 0.1), [2, 1])).toBe(true);
    expect(test(hero(3, true), [2, 1])).toBe(true);
  });
  rule('special-move.push', 'attacker may shove a newly Shaken unit', v => {
    const s = shoot({}, { tough: 2 }, [4, 1, 1, v.on]);
    expect(s.pending[0]).toMatchObject({ t: 'push', player: 0, unit: 'u1' });
    const m = s.units[1].models[0];
    expect(() => reduce(s, { t: 'move', to: { x: m.x, y: m.y + v.move + 0.1 } }, 0)).toThrow();
    expect(reduce(s, { t: 'move', to: { x: m.x, y: m.y + v.move } }, 0).units[1].models[0].y).toBeCloseTo(m.y + v.move);
    expect(shoot({}, { tough: 2 }, [4, 1, 1, v.on - 1]).pending).toEqual([]);
    expect(shoot({}, { tough: 2, rules: 'Immobile' }, [4, 1, 1]).pending).toEqual([]);
  });
});
rig();
