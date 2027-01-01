import { describe, expect, test } from 'vitest';
import { reduce } from '../../src/engine/game';
import { ALIASES, RULES, moveLimit } from '../../src/engine/rules';
import { canDeploy, chargePath } from '../../src/engine/movement';
import { expected } from '../../src/engine/combat';
import { parseRules } from '../../src/data/points';
import { V, charge, hold, rig, rule, scene, shoot, slab, strikeBack, weapon, wounds, type Spec } from '../helpers';
import type { GameState } from '../../src/engine/types';

const gun = (r: string, a = 1) => ({ w: [weapon(24, a, r)] });
const far = { at: { x: 10, y: 24 } };
/** Did u1 suffer anything? Read from the log, since some tests start it wounded. */
const hits = (s: GameState) => s.log.some(l => l.p === 1 && /takes \d|destroyed/.test(l.text));

/** Checks the lowest roll that hits. Quality is 4. */
const needs = (n: number, a: Partial<Spec>, b: Partial<Spec>, fight = shoot, tweak?: (s: GameState) => void) => {
  expect(hits(fight(a, b, [n, 1], tweak))).toBe(true);
  expect(hits(fight(a, b, [n - 1], tweak))).toBe(false);
};
/** Checks the lowest roll that blocks. */
const blocks = (n: number, a: Partial<Spec>, b: Partial<Spec>, hit = 4, fight = shoot, tweak?: (s: GameState) => void) => {
  expect(hits(fight(a, b, [hit, n], tweak))).toBe(false);
  expect(hits(fight(a, b, [hit, n - 1], tweak))).toBe(true);
};

describe('to hit', () => {
  rule('army.Precise', 'every attack', v => { needs(4 - v.hit, { rules: 'Precise' }, {}); needs(4 - v.hit, { rules: 'Precise' }, {}, charge); });
  rule('army.Imprecise', 'every attack', v => { needs(4 + v.hit, { rules: 'Imprecise' }, {}); needs(4 + v.hit, { rules: 'Imprecise' }, {}, charge); });
  rule('army.Good Shot', 'shooting only', v => { needs(4 - v.hit, { rules: 'Good Shot' }, {}); needs(4, { rules: 'Good Shot' }, {}, charge); });
  rule('army.Bad Shot', 'shooting only', v => { needs(4 + v.hit, { rules: 'Bad Shot' }, {}); needs(4, { rules: 'Bad Shot' }, {}, charge); });
  rule('army.Evasive', 'every attack, unless Unstoppable', v => {
    needs(4 + v.hit, {}, { rules: 'Evasive' });
    needs(4 + v.hit, {}, { rules: 'Evasive' }, charge);
    needs(4, gun('Unstoppable'), { rules: 'Evasive' });
  });
  rule('army.Melee Evasion', 'melee only', v => { needs(4 + v.hit, {}, { rules: 'Melee Evasion' }, charge); needs(4, {}, { rules: 'Melee Evasion' }); });
  rule('army.Dodge', 'melee, while fresh', v => {
    needs(4 + v.hit, {}, { rules: 'Dodge' }, charge);
    needs(4, {}, { rules: 'Dodge' }, charge, s => { s.units[1].fatigued = true; });
    needs(4, {}, { rules: 'Dodge' });
  });
  rule('army.Screened', 'until it moves', v => {
    needs(4 + v.hit, {}, { rules: 'Screened' });
    needs(4 + v.hit, {}, { rules: 'Screened' }, charge);
    needs(4, {}, { rules: 'Screened' }, shoot, s => { s.units[1].moved = true; });
  });
  rule('army.Predator', 'one more attack, which gives no more', () => {
    expect(wounds(shoot({ rules: 'Predator' }, {}, [6, 6, 1, 1]), 1)).toBe(2);
    expect(wounds(shoot({ rules: 'Predator' }, {}, [5, 1]), 1)).toBe(1);
  });
});

describe('piercing', () => {
  rule('army.Piercing Charge', 'charging only', v => {
    blocks(4 + v.ap, { rules: 'Piercing Charge' }, {}, 4, charge);
    blocks(4, { rules: 'Piercing Charge' }, {});
  });
  rule('army.Piercing Marksman', 'long range only', v => {
    const y = (gap: number) => ({ at: { x: 10, y: 10 + gap + 0.5 + 0.98 } });
    blocks(4 + v.ap, { rules: 'Piercing Marksman' }, y(v.beyond + 0.1));
    blocks(4, { rules: 'Piercing Marksman' }, y(v.beyond - 0.1));
  });
  rule('army.Slayer', 'big targets, charging or holding', v => {
    blocks(4 + v.ap, { rules: 'Slayer' }, { tough: v.tough });
    blocks(4 + v.ap, { rules: 'Slayer' }, { tough: v.tough }, 4, charge);
    blocks(4, { rules: 'Slayer' }, { tough: v.tough - 1 });
  });
  rule('army.Melee Slayer', 'big targets, charging', v => {
    blocks(4 + v.ap, { rules: 'Melee Slayer' }, { tough: v.tough }, 4, charge);
    blocks(4, { rules: 'Melee Slayer' }, { tough: v.tough - 1 }, 4, charge);
    blocks(4, { rules: 'Melee Slayer' }, { tough: v.tough });
  });
  rule('army.Purge', 'Shaken or Fatigued', v => {
    for (const k of ['shaken', 'fatigued'] as const) blocks(4 + v.ap, gun('Purge'), {}, 4, shoot, s => { s.units[1][k] = true; });
    blocks(4, gun('Purge'), {});
  });
  rule('army.Destructive', 'above half', v => {
    blocks(4 + v.ap, gun('Destructive'), {});
    blocks(4, gun('Destructive'), { tough: 12 }, 4, shoot, s => { s.units[1].models[0].w = 6; s.units[1].def.quality = 2; s.units[1].shaken = true; });
  });
  rule('army.Disintegrate', 'big targets, ignores Regeneration', v => {
    blocks(4 + v.ap, gun('Disintegrate'), { tough: v.tough, rules: 'Regeneration' });
    blocks(4, gun('Disintegrate'), { tough: v.tough - 1, rules: 'Regeneration' });
  });
  rule('army.Puncture', 'armoured targets, ignores Regeneration', v => {
    blocks(v.defense + v.ap, gun('Puncture'), { d: v.defense, rules: 'Regeneration' });
    blocks(4, gun('Puncture'), { d: v.defense + 1 });
  });
  rule('army.Fracture', 'natural 6s', v => { blocks(3 + v.ap, gun('Fracture'), { d: 3 }, 6); blocks(3, gun('Fracture'), { d: 3 }, 5); });
  rule('army.Shatter', 'natural 6s', v => { blocks(2 + v.ap, gun('Shatter'), { d: 2 }, 6); blocks(2, gun('Shatter'), { d: 2 }, 5); });
  rule('army.Fortified', 'less AP, never better than none', v => {
    blocks(4 + 2 - v.ap, gun('AP(2)'), { rules: 'Fortified' });
    blocks(4, {}, { rules: 'Fortified' });
  });
  for (const [id, who, fight] of [['army.Unpredictable', 'Unpredictable', shoot], ['army.Unpredictable Shooter', 'Unpredictable Shooter', shoot], ['army.Unpredictable Fighter', 'Unpredictable Fighter', charge]] as const)
    test(`${id} rolls between AP and accuracy`, () => {
      const v = V(id);
      expect(hits(fight({ rules: who }, {}, [v.apUpTo, 4, 4]))).toBe(true); // AP(+1): a 4 no longer blocks.
      expect(hits(fight({ rules: who }, {}, [v.apUpTo, 3]))).toBe(false);
      expect(hits(fight({ rules: who }, {}, [v.apUpTo + 1, 3, 3]))).toBe(true);
      expect(hits(fight({ rules: who }, {}, [v.apUpTo + 1, 3, 4]))).toBe(false);
    });
  rule('army.Unpredictable', 'works in melee too', v => expect(hits(charge({ rules: 'Unpredictable' }, {}, [v.apUpTo + 1, 3, 3]))).toBe(true));
  rule('army.Unpredictable Shooter', 'not in melee', () => needs(4, { rules: 'Unpredictable Shooter' }, {}, charge));
  rule('army.Unpredictable Fighter', 'not when shooting', () => needs(4, { rules: 'Unpredictable Fighter' }, {}));
  rule('army.Versatile Expert', 'takes the better bonus', v => {
    needs(5 - v.hit, { q: 5, rules: 'Versatile Expert' }, { d: 5 }); // Accuracy helps a poor shot more.
    blocks(2 + v.ap, { q: 2, rules: 'Versatile Expert' }, { d: 2 }, 2); // A Quality 2+ unit can't hit better.
  });
});

describe('shrouding', () => {
  /** Can a 24" gun, a 7" gun or a 5" gun hit it from this far, and can it be charged? */
  const shot = (r: string, range: number, gap: number, moved = false) => {
    const s = scene({ p: 0, at: { x: 10, y: 10 }, w: [weapon(range, 1)] }, { p: 1, at: { x: 10, y: 11 + gap }, rules: r });
    s.units[1].moved = moved;
    return hold(s).active?.stage === 'shoot';
  };
  const charged = (r: string, gap: number, mine = '', moved = false) => {
    const s = scene({ p: 0, at: { x: 10, y: 10 }, rules: mine }, { p: 1, at: { x: 10, y: 11 + gap }, rules: r });
    s.units[1].moved = moved;
    return !!chargePath(s, s.units[0], s.units[1], moveLimit(s.units[0].def, 'charge'));
  };
  const walk = V('action.charge').move, slow = walk - V('special.Slow').rush;
  for (const id of ['army.Ranged Shrouding', 'army.Shrouded']) test(`${id} shortens guns until it moves`, () => {
    const v = V(id), r = id.slice(5);
    expect([shot(r, 24, 24 - v.range - 0.1), shot(r, 24, 24 - v.range + 0.1), shot(r, 24, 23.9, true)]).toEqual([true, false, true]);
    expect([shot(r, 7, v.least - 0.1), shot(r, 7, v.least + 0.1)], 'never under 6 inches').toEqual([true, false]);
    expect([shot(r, 5, 4.9), shot(r, 5, 5.1)], 'a shorter gun stays as it is').toEqual([true, false]);
  });
  for (const id of ['army.Melee Shrouding', 'army.Shrouded']) test(`${id} shortens charges until it moves`, () => {
    const v = V(id), r = id.slice(5);
    expect([charged(r, walk - v.charge - 0.1), charged(r, walk - v.charge + 0.1), charged(r, walk - 0.1, '', true)]).toEqual([true, false, true]);
    expect([charged(r, v.least - 0.1, 'Slow'), charged(r, Math.max(v.least, slow - v.charge) + 0.1, 'Slow')]).toEqual([true, false]);
  });
  rule('army.Ranged Shrouding', 'does nothing against charges', () => expect(charged('Ranged Shrouding', walk - 0.1)).toBe(true));
  rule('army.Melee Shrouding', 'does nothing against guns', () => expect(shot('Melee Shrouding', 24, 23.9)).toBe(true));
  rule('army.Shrouded', 'the engine refuses the charge too', v => {
    const s = scene({ p: 0, at: { x: 10, y: 10 } }, { p: 1, at: { x: 10, y: 11 + walk - v.charge + 0.1 }, rules: 'Shrouded' });
    expect(() => reduce(s, { t: 'activate', unit: 'u0', action: 'charge', target: 'u1' }, 0)).toThrow('Out of charge reach');
  });
});

describe('closest target', () => {
  /** Another enemy, closer than the target. Walled in, nobody can see or reach it. */
  const closer = (walled = false) => (s: GameState) => {
    s.units[2].models[0] = { x: 14, y: 10, w: 0 };
    if (walled) s.terrain = [slab('block', 12.5, 10, 0.3, 2.5), slab('block', 15.5, 10, 0.3, 2.5), slab('block', 14, 7.8, 1.8, 0.3), slab('block', 14, 12.2, 1.8, 0.3)];
  };
  const dealt = (r: string, fight: typeof shoot, dice: number[], tweak?: (s: GameState) => void) => wounds(fight({ rules: r }, {}, dice, tweak), 1);
  rule('army.Brutal', 'natural 6s against the closest', v => {
    for (const fight of [shoot, charge]) {
      expect(dealt('Brutal', fight, [6, 1, 1])).toBe(1 + v.extraHits);
      expect(dealt('Brutal', fight, [5, 1])).toBe(1);
      expect(dealt('Brutal', fight, [6, 1], closer())).toBe(1);
      expect(dealt('Brutal', fight, [6, 1, 1], closer(true)), 'the closer one is no valid target').toBe(1 + v.extraHits);
    }
    // The extra hit is not a 6 itself, so only one of the two gets the AP.
    blocks(3, { rules: 'Brutal', ...gun('Fracture') }, { d: 3 }, 5);
    expect(wounds(shoot({ rules: 'Brutal', ...gun('Fracture') }, { d: 3 }, [6, 4, 4]), 1)).toBe(1);
  });
  rule('army.Brutal', 'not when striking back', () => {
    expect(wounds(strikeBack(charge({}, { rules: 'Brutal' }, [1]), [6, 1]), 0)).toBe(1);
  });
  rule('army.Brutal Gunner', 'shooting only', v => {
    expect(dealt('Brutal Gunner', shoot, [6, 1, 1])).toBe(1 + v.extraHits);
    expect(dealt('Brutal Gunner', shoot, [6, 1], closer())).toBe(1);
    expect(dealt('Brutal Gunner', charge, [6, 1])).toBe(1);
  });
  rule('army.Violent', 'natural 1s to block', v => {
    for (const fight of [shoot, charge]) {
      expect(dealt('Violent', fight, [4, 1])).toBe(1 + v.extraWounds);
      expect(dealt('Violent', fight, [4, 2])).toBe(1);
      expect(dealt('Violent', fight, [4, 1], closer())).toBe(1);
    }
    expect(wounds(strikeBack(charge({}, { rules: 'Violent' }, [1]), [4, 1]), 0)).toBe(1);
  });
  rule('army.Piercing Warrior', 'AP on the closest', v => {
    for (const fight of [shoot, charge]) {
      blocks(4 + v.ap, { rules: 'Piercing Warrior' }, {}, 4, fight);
      blocks(4, { rules: 'Piercing Warrior' }, {}, 4, fight, closer());
    }
  });
  rule('army.Versatile Warrior', 'the better bonus on the closest', v => {
    for (const fight of [shoot, charge]) {
      needs(5 - v.hit, { q: 5, rules: 'Versatile Warrior' }, { d: 5 }, fight);
      needs(5, { q: 5, rules: 'Versatile Warrior' }, { d: 5 }, fight, closer());
    }
    blocks(2 + v.ap, { q: 2, rules: 'Versatile Warrior' }, { d: 2 }, 2);
  });
});

describe('blocking', () => {
  for (const [id, w, b, tweak] of [
    ['army.Lacerate', 'Lacerate', {}, undefined], ['army.Decimate', 'Decimate', {}, undefined], ['army.Smash', 'Smash', far, undefined],
  ] as const) test(`${id} makes natural 6s re-roll`, () => {
    expect(hits(shoot(gun(w), b, [4, 6, 1], tweak))).toBe(true);
    expect(hits(shoot(gun(w), b, [4, 6, 6], tweak))).toBe(false);
  });
  rule('army.Lacerate', 'does not ignore Regeneration', () => expect(hits(shoot(gun('Lacerate'), { rules: 'Regeneration' }, [4, 6, 1, 5]))).toBe(false));
  rule('army.Decimate', 'not at half strength', () => expect(hits(shoot(gun('Decimate'), {}, [4, 6], s => { s.units[1].models[0].w = 3; }))).toBe(false));
  rule('army.Smash', 'not up close', () => expect(hits(shoot(gun('Smash'), {}, [4, 6]))).toBe(false));
  rule('army.Shielded', 'any weapon', v => { blocks(4 - v.defense, {}, { rules: 'Shielded' }); blocks(4 - v.defense, {}, { rules: 'Shielded' }, 4, charge); });
  rule('army.Exposed', 'any weapon', v => blocks(4 + v.defense, {}, { rules: 'Exposed' }));
  rule('army.Ignores Cover', 'in ruins', () => {
    const ruin = (s: GameState) => { s.terrain = [{ kind: 'ruin', x: 10, y: 18, hw: 2, hh: 2 }]; };
    blocks(4, gun('Ignores Cover'), {}, 4, shoot, ruin);
    blocks(3, {}, {}, 4, shoot, ruin);
  });
  rule('army.Ignores Regeneration', 'no roll is made', () => expect(hits(shoot(gun('Ignores Regeneration'), { rules: 'Regeneration' }, [4, 1]))).toBe(true));
  rule('army.Protected', 'on a 6, even against Bane', v => {
    expect(hits(shoot({}, { rules: 'Protected' }, [4, 1, v.ignoreOn]))).toBe(false);
    expect(hits(shoot({}, { rules: 'Protected' }, [4, 1, v.ignoreOn - 1]))).toBe(true);
    expect(hits(shoot(gun('Bane'), { rules: 'Protected' }, [4, 1, v.ignoreOn]))).toBe(false);
  });
  rule('army.Spell Resistance', 'other wounds', v => {
    expect(hits(shoot({}, { rules: 'Spell Resistance' }, [4, 1, v.otherOn]))).toBe(false);
    expect(hits(shoot({}, { rules: 'Spell Resistance' }, [4, 1, v.otherOn - 1]))).toBe(true);
  });
});

describe('melee', () => {
  rule('army.Ravage', 'before striking, no block, while fresh', v => {
    expect(wounds(charge({ rules: 'Ravage(2)' }, {}, [v.woundOn, v.woundOn - 1, 1]), 1)).toBe(1);
    expect(wounds(charge({ rules: 'Ravage(2)' }, {}, [1], s => { s.units[0].fatigued = true; }), 1)).toBe(0);
    expect(wounds(strikeBack(charge({}, { rules: 'Ravage(1)' }, [1]), [v.woundOn, 1, 1]), 0)).toBe(1);
  });
  rule('army.Retaliate', 'X hits per wound', () => {
    const s = charge({}, { rules: 'Retaliate(2)' }, [4, 1, /* two hits back */ 1, 4]);
    expect([wounds(s, 0), wounds(s, 1)]).toEqual([1, 1]);
    expect(wounds(shoot({}, { rules: 'Retaliate(2)' }, [4, 1]), 0)).toBe(0);
  });
});

describe('moving', () => {
  const base = { advance: V('action.advance').move, rush: V('action.rush').move, charge: V('action.charge').move };
  const pace = (r: string) => { const d = parseRules(r, RULES, 'unit'); return (['advance', 'rush', 'charge'] as const).map(a => moveLimit(d, a) - base[a]); };
  rule('army.Agile', 'all moves', v => expect(pace('Agile')).toEqual([v.advance, v.rush, v.rush]));
  rule('army.Quick', 'all moves', v => expect(pace('Quick')).toEqual([v.advance, v.rush, v.rush]));
  rule('army.Rapid Advance', 'Advance only', v => expect(pace('Rapid Advance')).toEqual([v.advance, 0, 0]));
  rule('army.Rapid Rush', 'Rush only', v => expect(pace('Rapid Rush')).toEqual([0, v.rush, 0]));
  rule('army.Agile', 'adds to Fast and is enforced', v => {
    const max = base.advance + V('special.Fast').advance + v.advance;
    const go = (d: number) => () => reduce(scene({ p: 0, at: { x: 10, y: 10 }, rules: 'Fast, Agile' }, { p: 1, at: { x: 40, y: 40 } }), { t: 'activate', unit: 'u0', action: 'advance', to: { x: 10, y: 10 + d } }, 0);
    expect(go(max)).not.toThrow();
    expect(go(max + 0.1)).toThrow();
  });
  rule('army.Quick Shot', 'shoots after a Rush', () => {
    const s = scene({ p: 0, at: { x: 10, y: 10 }, rules: 'Quick Shot' }, { p: 1, at: { x: 10, y: 30 } });
    expect(reduce(s, { t: 'activate', unit: 'u0', action: 'rush', to: { x: 10, y: 20 } }, 0).active?.stage).toBe('shoot');
  });
  const skirmish = (s: GameState, move: number, by: 0 | 1, id: number) => {
    expect(s.pending[0]).toMatchObject({ t: 'skirmish', player: by, unit: `u${id}` });
    const m = s.units[id].models[0];
    expect(() => reduce(s, { t: 'move', to: { x: m.x + move + 0.1, y: m.y } }, by)).toThrow();
    const r = reduce(s, { t: 'move', to: { x: m.x + move, y: m.y } }, by);
    expect(r.units[id].models[0].x).toBeCloseTo(m.x + move);
    expect(r.active).toBeNull();
    return r;
  };
  const fought = (a: string, b = '') => strikeBack(charge({ rules: a }, { rules: b }, [1]), [1]);
  rule('army.Hit & Run', 'after shooting and melee, once per round', v => {
    skirmish(shoot({ rules: 'Hit & Run' }, {}, [1]), v.move, 0, 0);
    skirmish(fought('Hit & Run'), v.move, 0, 0);
    // A defender that has already used it this round gets nothing.
    skirmish(fought('', 'Hit & Run'), v.move, 1, 1);
    expect(shoot({ rules: 'Hit & Run' }, {}, [1], s => { s.units[0].ran = true; }).pending).toEqual([]);
    expect(hold(scene({ p: 0, at: { x: 10, y: 10 }, rules: 'Hit & Run', w: [] }, { p: 1, at: { x: 40, y: 40 } })).pending).toEqual([]);
  });
  rule('army.Hit & Run Shooter', 'only after shooting', v => {
    skirmish(shoot({ rules: 'Hit & Run Shooter' }, {}, [1]), v.move, 0, 0);
    expect(fought('Hit & Run Shooter').pending).toEqual([]);
  });
  rule('army.Hit & Run Fighter', 'only after melee', v => {
    skirmish(fought('Hit & Run Fighter'), v.move, 0, 0);
    expect(shoot({ rules: 'Hit & Run Fighter' }, {}, [1]).pending).toEqual([]);
  });
  const other: Spec = { p: 1, at: { x: 40, y: 40 } };
  const free = (s: GameState, rule: 'bound' | 'blink', dice: number[] = []) => { rig(...dice); return reduce(s, { t: 'free', unit: 'u0', rule }, 0); };
  const to = (s: GameState, x: number, y: number) => reduce(s, { t: 'move', to: { x, y } }, 0);
  rule('army.Bounding', 'D3+1 inches before acting', v => bounds('Bounding', v.dieSize, v.plus));
  rule('army.Nimble', 'D3 inches before acting', v => bounds('Nimble', v.dieSize, 0));
  function bounds(rules: string, size: number, plus: number) {
    const s = scene({ p: 0, at: { x: 10, y: 10 }, rules }, { p: 0, at: { x: 20, y: 10 }, rules }, other);
    for (const [die, n] of [[1, 1], [2, 1], [3, 2], [6, size]]) expect(free(s, 'bound', [die]).pending[0]).toMatchObject({ t: 'bound', player: 0, unit: 'u0', max: n + plus });
    const most = size + plus, b = free(s, 'bound', [6]);
    expect(() => to(b, 10 + most + 0.1, 10)).toThrow();
    const m = to(b, 10 + most, 10);
    expect(m.units[0]).toMatchObject({ moved: true, activated: false });
    // Then it has to be the one to act, with its whole move, and only once.
    expect(() => hold(m, 'u1')).toThrow();
    expect(() => free(m, 'bound', [6])).toThrow();
    expect(reduce(m, { t: 'activate', unit: 'u0', action: 'advance', to: { x: 10 + most, y: 10 + base.advance } }, 0).units[0].models[0].y).toBeCloseTo(10 + base.advance);
    // It may also stay where it is, but the roll is made.
    const stay = reduce(b, { t: 'move', to: null }, 0);
    expect(stay.units[0].moved).toBe(false);
    expect(() => hold(stay, 'u1')).toThrow();
  }
  rule('army.Bounding', 'adds to Nimble, and not for units that may not move', v => {
    expect(free(scene({ p: 0, at: { x: 10, y: 10 }, rules: 'Bounding, Nimble' }, other), 'bound', [6, 6]).pending[0]).toMatchObject({ max: v.dieSize + v.plus + V('army.Nimble').dieSize });
    for (const rules of ['', 'Bounding, Immobile']) expect(() => free(scene({ p: 0, at: { x: 10, y: 10 }, rules }, other), 'bound', [6])).toThrow();
    const s = scene({ p: 0, at: { x: 10, y: 10 }, rules: 'Bounding' }, other);
    s.units[0].shaken = true;
    expect(() => free(s, 'bound', [6])).toThrow();
  });
  rule('army.Bounding', 'does not get around a minefield', () => {
    const go = (mines: number) => {
      const s = scene({ p: 0, at: { x: 10, y: 10 }, tough: 6, w: [], rules: 'Bounding' }, other);
      s.terrain = [slab('mines', mines, 10, 0.5, 2)];
      const b = to(free(s, 'bound', [6]), 14, 10);
      rig(1, 2, 2, 2, 2, 2);
      return wounds(hold(b), 0);
    };
    expect([go(10), go(12), go(20)], 'stood in one, crossed one, came near none').toEqual([1, 1, 0]);
  });
  rule('army.Teleport', 'near before an Advance or a Charge, far before a Rush', v => {
    const s = scene({ p: 0, at: { x: 10, y: 10 }, rules: 'Teleport' }, { p: 1, at: { x: 10, y: 20 } });
    // Right through a wall.
    s.terrain = [slab('block', 11.5, 10, 0.3, 5)];
    const b = free(s, 'blink');
    expect(() => to(b, 10 + v.rush + 0.1, 10)).toThrow();
    expect(() => to(b, 11.5, 10), 'not into it').toThrow();
    const near = to(b, 10 + v.near, 10), far = to(b, 10 + v.near + 0.1, 10), x = 10 + v.near;
    expect(() => hold(near)).toThrow();
    expect(reduce(near, { t: 'activate', unit: 'u0', action: 'advance', to: { x: x + base.advance, y: 10 } }, 0).units[0].models[0].x).toBeCloseTo(x + base.advance);
    rig(1);
    expect(reduce(near, { t: 'activate', unit: 'u0', action: 'charge', target: 'u1' }, 0).log.some(l => / charges /.test(l.text))).toBe(true);
    for (const a of [{ action: 'hold' }, { action: 'advance', to: { x: 15, y: 10 } }, { action: 'charge', target: 'u1' }] as const)
      expect(() => reduce(far, { t: 'activate', unit: 'u0', ...a }, 0)).toThrow('only Rush');
    expect(reduce(far, { t: 'activate', unit: 'u0', action: 'rush', to: { x: 20, y: 10 } }, 0).units[0].models[0].x).toBeCloseTo(20);
    expect(() => free(near, 'blink'), 'once').toThrow();
  });
  rule('army.Teleport', 'can be called off, and follows Bounding', () => {
    const s = scene({ p: 0, at: { x: 10, y: 10 }, rules: 'Teleport, Bounding' }, { p: 0, at: { x: 20, y: 10 } }, other);
    expect(hold(reduce(free(s, 'blink'), { t: 'move', to: null }, 0), 'u1').units[1].activated).toBe(true);
    expect(to(free(to(free(s, 'bound', [6]), 14, 10), 'blink'), 17, 10).units[0].models[0].x).toBe(17);
    expect(() => free(to(free(s, 'blink'), 12, 10), 'bound', [6]), 'bounding comes first').toThrow();
  });
  const arrive = (mine: string, theirs: string, gap: number) => {
    const s = scene({ p: 0, at: { x: 1, y: 1 }, rules: mine }, { p: 1, at: { x: 24, y: 20 }, rules: theirs });
    s.units[0].status = 'reserve'; s.units[0].models = []; s.phase = 'ambush';
    return canDeploy(s, s.units[0], { x: 24, y: 21 + gap });
  };
  rule('army.Infiltrate', 'closer than Ambush', v => { expect(arrive('Infiltrate', '', v.gap + 0.1)).toBe(true); expect(arrive('Infiltrate', '', v.gap - 0.1)).toBe(false); });
  rule('army.Repel Ambushers', 'keeps both kinds away', v => {
    for (const r of ['Ambush', 'Infiltrate']) { expect(arrive(r, 'Repel Ambushers', v.gap + 0.1)).toBe(true); expect(arrive(r, 'Repel Ambushers', v.gap - 0.1)).toBe(false); }
  });
});

describe('morale', () => {
  /** Shoots u1 down to half, then it tests on a 4+ with this roll. */
  const shaken = (rules: string, dice: number[], tweak?: (s: GameState) => void) => shoot({}, { tough: 2, rules }, [4, 1, ...dice], tweak).units[1];
  rule('army.Bravery', 'easier', v => { expect(shaken('Bravery', [4 - v.morale]).shaken).toBe(false); expect(shaken('Bravery', [4 - v.morale - 1, 1]).shaken).toBe(true); });
  rule('army.Wavering', 'harder', v => { expect(shaken('Wavering', [4 + v.morale]).shaken).toBe(false); expect(shaken('Wavering', [4, 1]).shaken).toBe(true); });
  rule('army.Valiant', 'until it moves', v => {
    expect(shaken('Valiant', [4 - v.morale]).shaken).toBe(false);
    expect(shaken('Valiant', [4 - v.morale, 1], s => { s.units[1].moved = true; }).shaken).toBe(true);
  });
  rule('army.No Retreat', 'pays in wounds instead', v => {
    expect(shaken('No Retreat', [1, v.woundOn + 1])).toMatchObject({ shaken: false, status: 'board' });
    expect(shaken('No Retreat, Protected', [1, 1, v.woundOn]).status).toBe('dead');
    expect(strikeBack(charge({}, { tough: 2, rules: 'No Retreat' }, [4, 1]), [1, 1, v.woundOn + 1]).units[1].status).toBe('board');
  });
  rule('army.Steadfast', 'recovers as the round starts', v => {
    const go = (d: number) => {
      const s = scene({ p: 0, at: { x: 10, y: 10 }, w: [], rules: 'Steadfast' }, { p: 1, at: { x: 40, y: 40 }, w: [] });
      s.units[0].activated = true; s.units[0].shaken = true; s.turn = 1;
      rig(d);
      return hold(s, 'u1', 1).units[0].shaken;
    };
    expect(go(v.on)).toBe(false);
    expect(go(v.on - 1)).toBe(true);
  });
  rule('army.Mend', 'D3 wounds, one model, once', v => {
    const s = scene({ p: 0, at: { x: 10, y: 10 }, rules: 'Mend', w: [] }, { p: 0, at: { x: 10, y: 10 + 0.5 + 0.98 + v.range - 0.1 }, tough: 6 }, { p: 1, at: { x: 40, y: 40 } });
    s.units[1].models[0].w = 5;
    const h = hold(s);
    expect(h.active?.stage).toBe('cast');
    rig(6);
    const r = reduce(h, { t: 'mend', unit: 'u1' }, 0);
    expect(wounds(r, 1)).toBe(5 - v.dieSize);
    expect(r.active).toBeNull();
    s.units[1].models[0].y += 0.3;
    expect(hold(s).active).toBeNull();
  });
});

test('names used by army books give the matching rule', () => {
  for (const [name, real] of Object.entries(ALIASES)) expect(parseRules(name, RULES, 'unit').rules.map(r => r.n), name).toEqual([real]);
});

test('previews match the average of many real attacks', () => {
  const kits: [string, string, string][] = [['Predator', 'Surge', ''], ['Versatile Expert', 'Fracture', 'Fortified'], ['Unpredictable', 'Shred', 'Shielded'], ['', 'Bane', 'Evasive'], ['', 'Rending', 'Protected'], ['Precise', 'Lacerate, AP(1)', 'Regeneration'], ['', 'Deadly(3), AP(1)', 'Spell Resistance'], ['Imprecise', 'Smash', 'Exposed'],
    ['Brutal', 'AP(1)', ''], ['Violent', 'Shred', ''], ['Versatile Warrior', '', 'Fortified']];
  for (const [mine, w, theirs] of kits) {
    const s = scene({ p: 0, at: { x: 10, y: 10 }, rules: mine, ...gun(w, 12) }, { p: 1, at: { x: 10, y: 24 }, tough: 12, rules: theirs });
    // Too tough to die, so no wounds are wasted.
    s.units[1].def.tough = 1000;
    const h = hold(s), want = expected(h, h.units[0], h.units[0].def.weapons[0], 1, h.units[1], { melee: false, charging: false, hold: true });
    let sum = 0;
    const N = 1500;
    for (let i = 0; i < N; i++) { h.rng = i * 7919; sum += wounds(reduce(h, { t: 'shoot', weapon: 0, target: 'u1' }, 0), 1); }
    expect(Math.abs(sum / N - want), `${mine} ${w} v ${theirs}: ${sum / N} against ${want}`).toBeLessThan(0.06 * want + 0.12);
  }
});
