import { describe, expect } from 'vitest';
import { begun, freeMoves, hasShot, mayCast, mayDo, moveLeft, newGame, reduce, whyNot } from '../../src/engine/game';
import { BUILTIN } from '../../src/data/teams';
import { COMMON_SPELLS } from '../../src/engine/spells';
import type { Action, GameState, Spell } from '../../src/engine/types';
import { V, diceLeft, hold, rig, rule, scene, slab, strikeBack, weapon, wounds, type Spec } from '../helpers';

const bolt: Spell = { name: 'Bolt', cost: 1, kind: 'hits', range: 18, targets: 1, hits: 2, rules: [], gives: '' };
const gift = (gives: string, kind: 'bless' | 'curse' = 'bless', targets = 1): Spell => ({ name: gives, cost: 1, kind, range: 12, targets, hits: 0, rules: [], gives });

/** u0 is a Caster with 2 tokens, u1 a Tough 6 enemy 8" away. */
function mage(spells: Spell[], a: Partial<Spec> = {}, b: Partial<Spec> = {}, tokens = 2) {
  const s = scene({ p: 0, at: { x: 10, y: 10 }, rules: 'Caster(2)', w: [], ...a }, { p: 1, at: { x: 10, y: 18 }, tough: 6, ...b }, { p: 1, at: { x: 40, y: 40 } });
  s.spells = [spells, [bolt]];
  s.units[0].tokens = tokens;
  return s;
}
const cast = (s: GameState, dice: number[], x: Partial<Extract<Action, { t: 'cast' }>> = {}) => {
  rig(...dice);
  const r = reduce(s, { t: 'cast', spell: 0, targets: ['u1'], boost: 0, ...x }, 0);
  expect(diceLeft()).toBe(0);
  return r;
};

describe('casting', () => {
  rule('special.Caster', 'tokens each round, up to the limit', v => {
    const s = mage([bolt], {}, { w: [] }, v.maxTokens - 1);
    s.units[2].activated = true;
    const r = hold(reduce(hold(s), { t: 'end' }, 0), 'u1', 1);
    expect(r.round).toBe(2);
    expect(r.units[0].tokens).toBe(v.maxTokens);
    let g = newGame([BUILTIN[1], BUILTIN[0]], ['A', 'B'], 1);
    expect(g.units.map(u => u.tokens).every(t => t === 0)).toBe(true);
  });
  rule('special.Caster', 'costs tokens, works on the roll, one try each', v => {
    const h = hold(mage([bolt]));
    expect(h.active?.stage).toBe('cast');
    const ok = cast(h, [v.castOn, 1, 1]);
    expect([wounds(ok, 1), ok.units[0].tokens]).toEqual([2, 1]);
    const no = cast(h, [v.castOn - 1]);
    expect([wounds(no, 1), no.units[0].tokens]).toEqual([0, 1]);
    expect(no.active).toBeNull(); // Nothing else to cast or shoot.
  });
  rule('special.Caster', 'too few tokens, bad targets and bad numbers are refused', () => {
    expect(hold(mage([{ ...bolt, cost: 3 }])).active).toBeNull();
    const h = hold(mage([bolt]));
    for (const x of [{ targets: ['u2'] }, { targets: ['u0'] }, { targets: [] }, { targets: ['u1', 'u1'] }, { targets: null as never }, { spell: 5 }, { boost: 2 }, { boost: -1 }, { boost: 0.5 }, { boost: NaN }])
      expect(() => reduce(h, { t: 'cast', spell: 0, targets: ['u1'], boost: 0, ...x }, 0), JSON.stringify(x)).toThrow();
  });
  rule('special.Caster', 'needs range and sight for enemies', () => {
    expect(hold(mage([{ ...bolt, range: 6 }])).active).toBeNull();
    const s = mage([bolt]);
    s.terrain = [slab('block', 10, 14, 4, 0.75)];
    expect(hold(s).active).toBeNull();
  });
  rule('special.Caster', 'after moving, before melee and after a rush', () => {
    const s = mage([bolt], { tough: 6, w: [weapon(0, 1)] });
    const c = reduce(s, { t: 'activate', unit: 'u0', action: 'charge', target: 'u1' }, 0);
    expect(c.active).toMatchObject({ stage: 'cast', foe: 'u1' });
    // The spell's wounds count towards the melee.
    const f = cast(c, [4, 1, 6, /* then the charge */ 1]);
    const r = strikeBack(f, [1, /* morale */ 1, 1]);
    expect(r.units[1].shaken).toBe(true);
    const run = reduce(mage([bolt]), { t: 'activate', unit: 'u0', action: 'rush', to: { x: 10, y: 11 } }, 0);
    expect(run.active?.stage).toBe('cast');
  });
  rule('special.Caster', 'until the first shot, and not after it', v => {
    const s = mage([bolt, { ...bolt, name: 'Second' }], { w: [weapon(24, 1), weapon(24, 1)], rules: 'Caster(3)' }, { tough: 9 }, 3);
    for (const action of ['hold', 'advance'] as const) {
      const c = reduce(s, { t: 'activate', unit: 'u0', action, to: { x: 10, y: 11 } } as Action, 0), g = reduce(c, { t: 'end' }, 0);
      expect(g.active?.stage).toBe('shoot');
      const one = cast(g, [v.castOn, 1, 6]);
      expect([wounds(one, 1), one.active?.stage, one.active?.cast]).toEqual([1, 'shoot', [0]]);
      expect(cast(one, [v.castOn - 1], { spell: 1 }).active?.stage).toBe('shoot');
      rig(1);
      const shot = reduce(one, { t: 'shoot', weapon: 0, target: 'u1' }, 0);
      // It has another weapon to fire, but no more spells.
      expect(shot.active?.stage).toBe('shoot');
      expect(mayCast(shot, shot.units[0])).toBe(false);
      expect(() => cast(shot, [], { spell: 1 })).toThrow();
    }
  });
  rule('special.Caster', 'after the last target is killed by a spell there may still be others to cast', () => {
    const s = mage([bolt, gift('Fast')], { w: [weapon(24, 1)], rules: 'Caster(3)' }, { tough: 1 }, 3);
    s.units[2].models = [{ x: 46, y: 46, w: 0 }];
    const r = cast(reduce(hold(s), { t: 'end' }, 0), [4, 1, 1]);
    expect(r.units[1].status).toBe('dead');
    expect(r.active?.stage).toBe('shoot');
    expect(hasShot(r, r.units[0])).toBe(false);
    expect(cast(r, [4], { spell: 1, targets: ['u0'] }).active).toBeNull();
  });
  rule('special.Caster', 'killing the charge target ends the melee early', () => {
    const c = reduce(mage([bolt], { w: [weapon(0, 1)] }, { tough: 1 }), { t: 'activate', unit: 'u0', action: 'charge', target: 'u1' }, 0);
    expect(cast(c, [4, 1, 1]).pending[0]).toMatchObject({ t: 'consolidate', player: 0 });
  });
  rule('special.Caster', 'Shaken units do not cast', () => {
    const s = mage([bolt]);
    s.units[0].shaken = true;
    expect(hold(s).active).toBeNull();
  });
  rule('special.Spell Amplifier', 'easier rolls', v => {
    const h = hold(mage([bolt], { rules: 'Caster(1), Spell Amplifier' }));
    expect(wounds(cast(h, [V('special.Caster').castOn - v.bonus, 1, 6]), 1)).toBe(1);
    expect(wounds(cast(h, [V('special.Caster').castOn - v.bonus - 1]), 1)).toBe(0);
  });
});

describe('casting before choosing an action', () => {
  const early = (s: GameState, dice: number[], x: Partial<Extract<Action, { t: 'cast' }>> = {}) => cast(s, dice, { unit: 'u0', ...x });
  const second: Spell = { ...bolt, name: 'Second' };

  rule('special.Caster', 'then the unit still has every action, and nobody else can act', v => {
    const s = mage([bolt, second], { w: [weapon(24, 1)] });
    s.units.push({ ...structuredClone(s.units[0]), id: 'u3', models: [{ x: 30, y: 10, w: 0 }] });
    const r = early(s, [v.castOn, 1, 1]);
    expect([wounds(r, 1), r.units[0].tokens, r.active, r.turn]).toEqual([2, 1, null, 0]);
    expect(r.units[0].activated).toBe(false);
    for (const a of ['hold', 'advance', 'rush', 'charge'] as const) expect(mayDo(r, r.units[0], a)).toBe(true);
    expect(() => hold(r, 'u3')).toThrow();
    expect(() => early(r, [], { unit: 'u3' })).toThrow();
    const m = reduce(r, { t: 'activate', unit: 'u0', action: 'advance', to: { x: 10, y: 12 } }, 0);
    expect(m.start).toBeNull();
    // One try for each spell, before and after moving together.
    expect(m.active).toMatchObject({ stage: 'cast', cast: [0] });
    expect(() => cast(m, [])).toThrow();
    expect(wounds(cast(m, [v.castOn, 1, 6], { spell: 1 }), 1)).toBe(3);
  });
  rule('special.Caster', 'one try each, also when it fizzles', v => {
    const r = early(mage([bolt]), [v.castOn - 1]);
    expect([wounds(r, 1), r.units[0].tokens]).toEqual([0, 1]);
    expect(() => early(r, [])).toThrow();
    expect(hold(r).active).toBeNull();
  });
  rule('special.Caster', 'only by a unit of the player whose turn it is that could activate', () => {
    for (const unit of [undefined, 'u1', 'u9', 7 as never]) expect(() => early(mage([bolt]), [], { unit }), String(unit)).toThrow();
    for (const k of ['shaken', 'activated'] as const) { const s = mage([bolt]); s.units[0][k] = true; expect(() => early(s, []), k).toThrow(); }
    const s = mage([bolt]);
    s.phase = 'ambush';
    expect(() => early(s, [])).toThrow();
  });
  rule('special.Caster', 'a spell that helps with moving counts for this move', () => {
    const r = early(mage([gift('Fast')]), [4], { targets: ['u0'] }), max = V('action.advance').move + V('special.Fast').advance;
    const go = (d: number) => reduce(r, { t: 'activate', unit: 'u0', action: 'advance', to: { x: 10 + d, y: 10 } }, 0);
    expect(() => go(max + 0.1)).toThrow();
    expect(go(max).units[0].boons).toEqual([]);
  });
  rule('house.dispel', 'the enemy may resist, and then the unit goes on to act', () => {
    const s = mage([bolt], {}, { rules: 'Caster(1)' });
    s.units[1].tokens = 1;
    const d = early(s, []);
    expect(d.pending[0]).toMatchObject({ t: 'dispel', player: 1, unit: 'u0' });
    expect(() => hold(d)).toThrow();
    rig(4);
    const r = reduce(d, { t: 'dispel', n: 1 }, 1);
    expect([wounds(r, 1), r.active, r.start?.unit, r.turn]).toEqual([0, null, 'u0', 0]);
  });
  rule('army.Bounding', 'goes together with a spell, in either order', () => {
    const s = mage([bolt], { rules: 'Caster(2), Bounding' }), r = early(s, [1]);
    expect(freeMoves(r, r.units[0])).toEqual(['bound']);
    rig(1);
    const b = reduce(reduce(r, { t: 'free', unit: 'u0', rule: 'bound' }, 0), { t: 'move', to: { x: 11, y: 10 } }, 0);
    expect(b.start).toMatchObject({ unit: 'u0', bound: true, cast: [0] });
    expect(freeMoves(b, b.units[0])).toEqual([]);
    rig(1);
    const first = reduce(reduce(s, { t: 'free', unit: 'u0', rule: 'bound' }, 0), { t: 'move', to: null }, 0);
    expect(early(first, [1]).start).toMatchObject({ bound: true, cast: [0] });
  });
  rule('army.Teleport', 'after a spell a minefield it leaves still counts', () => {
    const s = mage([bolt], { rules: 'Caster(2), Teleport' });
    s.terrain = [slab('mines', 10, 10, 1, 1)];
    const t = reduce(reduce(early(s, [1]), { t: 'free', unit: 'u0', rule: 'blink' }, 0), { t: 'move', to: { x: 13, y: 10 } }, 0);
    expect(t.start).toEqual({ ...begun('u0'), blink: 'move', mines: true, cast: [0] });
    expect(wounds(early(reduce(reduce(s, { t: 'free', unit: 'u0', rule: 'blink' }, 0), { t: 'move', to: null }, 0), [4, 1, 1]), 1)).toBe(2);
  });
  rule('special.Caster', 'wounds from it count for morale at the end of the activation', () => {
    const r = early(mage([bolt], { w: [] }, { tough: 3 }), [4, 1, 1]);
    expect(r.units[1].hurt).toBeGreaterThan(0);
    rig(1);
    expect(hold(r).units[1].shaken).toBe(true);
  });
  rule('special.Caster', 'ends the game if it kills the last enemy', () => {
    const s = mage([bolt], {}, { tough: 1 });
    s.units.pop();
    expect(early(s, [4, 1, 1])).toMatchObject({ phase: 'over', winner: 0 });
  });
});

describe('casting in the middle of a move', () => {
  const adv = V('action.advance').move, run = V('action.rush').move;
  /** Moves the Caster by `d` inches to the right and casts. */
  const go = (s: GameState, d: number, dice: number[], x: object = {}) => cast(s, dice, { unit: 'u0', move: { as: d > V('action.advance').move - (s.start?.used ?? 0) ? 'rush' : 'advance', to: { x: s.units[0].models[0].x + d, y: 10 } }, ...x });
  const act = (s: GameState, action: 'advance' | 'rush', d: number) => reduce(s, { t: 'activate', unit: 'u0', action, to: { x: s.units[0].models[0].x + d, y: 10 } }, 0);
  const open = (s: GameState) => (['hold', 'advance', 'rush', 'charge'] as const).filter(a => mayDo(s, s.units[0], a));
  const two = (a: Partial<Spec> = {}, b: Partial<Spec> = {}) => mage([bolt, { ...bolt, name: 'Second' }, { ...bolt, name: 'Third' }], { rules: 'Caster(3)', w: [weapon(0, 1)], ...a }, b, 6);

  rule('special.Caster', 'what it moved is gone, and the rest is left for any action but Hold', v => {
    const r = go(two(), adv / 2, [v.castOn, 1, 6]);
    expect([r.units[0].models[0].x, r.active, r.turn, wounds(r, 1)]).toEqual([10 + adv / 2, null, 0, 1]);
    expect(open(r)).toEqual(['advance', 'rush', 'charge']);
    expect(whyNot(r, r.units[0], 'hold')).toBe('It has already moved');
    expect(() => hold(r)).toThrow();
    expect(moveLeft(r, r.units[0], 'advance')).toBeCloseTo(adv / 2);
    expect(moveLeft(r, r.units[0], 'rush')).toBeCloseTo(run - adv / 2);
    expect(() => act(r, 'advance', adv / 2 + 0.1)).toThrow();
    expect(act(r, 'advance', adv / 2).units[0].models[0].x).toBeCloseTo(10 + adv);
    expect(() => act(r, 'rush', run - adv / 2 + 0.1)).toThrow();
    expect(act(r, 'rush', run - adv / 2).units[0].models[0].x).toBeCloseTo(10 + run);
    // It may also stop right there.
    expect(act(r, 'advance', 0).log.some(l => / ends its advance$/.test(l.text))).toBe(true);
  });
  rule('special.Caster', 'more spells on the way use up more of the move, until only a Rush or a Charge is left', v => {
    const a = go(two(), 4, [v.castOn - 1]), b = go(a, 4, [v.castOn - 1], { spell: 1 });
    expect(b.start).toMatchObject({ cast: [0, 1], used: 8 });
    expect(open(b)).toEqual(['rush', 'charge']);
    expect(whyNot(b, b.units[0], 'advance')).toBe('Not enough movement');
    expect(() => go(b, run - 8 + 0.1, [], { spell: 2 })).toThrow();
    const c = go(b, run - 8, [v.castOn - 1], { spell: 2 });
    expect(() => act(c, 'rush', 0.2)).toThrow();
    expect(act(c, 'rush', 0).units[0].activated).toBe(true);
  });
  rule('special.Caster', 'a charge is as much shorter', v => {
    const charge = (x: number) => reduce(go(two({}, { at: { x, y: 10 } }), 5, [v.castOn - 1]), { t: 'activate', unit: 'u0', action: 'charge', target: 'u1' }, 0);
    expect(charge(10 + run).active?.foe).toBe('u1');
    expect(() => charge(10 + run + 2)).toThrow('Out of charge reach');
  });
  rule('special.Caster', 'range and sight are measured from where it casts', () => {
    const s = mage([{ ...bolt, range: 6 }], {}, { at: { x: 20, y: 10 } });
    expect(() => cast(s, [], { unit: 'u0' })).toThrow();
    expect(wounds(go(s, 5, [4, 1, 6]), 1)).toBe(1);
    // Nothing happens if it can't be cast from there.
    expect(() => go(s, 1, [])).toThrow();
    for (const move of [{}, { as: 'rush', to: null }, { as: 'charge', to: { x: 15, y: 10 } }, { as: 'rush', to: { x: NaN, y: 1 } }, { as: 'rush', to: { x: 15, y: 10 }, into: 0.5 }, { as: 'rush', to: { x: 15, y: 10 }, into: 99 }, 7]) expect(() => cast(s, [], { unit: 'u0', move: move as never }), JSON.stringify(move)).toThrow();
  });
  rule('terrain.difficult', 'counts for the whole move, also on either side of a spell', v => {
    const s = two();
    s.terrain = [slab('rubble', 13, 10, 0.5, 20)];
    const r = go(s, 5, [1]);
    expect(r.start?.rough).toBe(true);
    for (const a of ['advance', 'rush'] as const) expect(moveLeft(r, r.units[0], a)).toBeCloseTo(v.max - 5);
    // The other way round: too far gone to go in at all.
    const t = two();
    t.terrain = [slab('rubble', 19, 10, 0.5, 20)];
    const u = go(t, 7, [1]);
    expect(() => act(u, 'rush', 4)).toThrow();
    expect(() => act(u, 'rush', 0.5)).not.toThrow();
  });
  rule('special.Caster', 'goes the way that was planned, and not a longer one that it could also afford', () => {
    const s = two();
    s.terrain = [slab('rubble', 13, 10, 0.5, 2)];
    expect(go(s, 5, [1]).start).toMatchObject({ used: 5, rough: true });
  });
  rule('terrain.dangerous', 'is rolled for once, before the spell, and a Caster that dies of it casts nothing', () => {
    const s = two({ tough: 1 });
    s.terrain = [slab('mines', 12, 10, 1, 20)];
    const r = go(s, 4, [2, 1]);
    expect(r.start).toMatchObject({ dared: true, used: 4 });
    expect(act(r, 'advance', -0).units[0].status).toBe('board');
    expect(diceLeft()).toBe(0);
    const dead = go(s, 4, [1]);
    expect([dead.units[0].status, dead.start, dead.phase, wounds(dead, 1)]).toEqual(['dead', null, 'over', 0]);
  });
  rule('army.Bounding', 'comes before any of the move', () => {
    const r = go(mage([bolt], { rules: 'Caster(2), Bounding' }), 2, [1]);
    expect(freeMoves(r, r.units[0])).toEqual([]);
  });
  rule('special.Caster', 'not after it has chosen its action', () => {
    expect(() => go(hold(mage([bolt])), 1, [])).toThrow();
  });
});

describe('tokens for and against', () => {
  rule('house.dispel', 'extra tokens help, then the enemy may resist', () => {
    const s = mage([bolt], {}, { rules: 'Caster(1)' }, 3);
    s.units[1].tokens = 2;
    const d = cast(hold(s), [], { boost: 1 });
    expect(d.pending[0]).toMatchObject({ t: 'dispel', player: 1, boost: 1 });
    expect(d.units[0].tokens).toBe(1);
    const answer = (n: number, dice: number[]) => { rig(...dice); return reduce(d, { t: 'dispel', n }, 1); };
    expect(wounds(answer(0, [3, 1, 6]), 1)).toBe(1);
    expect(wounds(answer(2, [4]), 1)).toBe(0);
    const hit = answer(2, [5, 1, 6]);
    expect([wounds(hit, 1), hit.units[1].tokens]).toEqual([1, 0]);
    for (const n of [3, -1, 0.5, NaN]) expect(() => reduce(d, { t: 'dispel', n }, 1)).toThrow();
  });
  rule('special.Caster', 'helpers must be in range', v => {
    const at = (gap: number) => {
      const s = mage([bolt]);
      Object.assign(s.units[2].models[0], { x: 10 + 1 + gap, y: 10 });
      s.units[2].tokens = 1;
      return cast(hold(s), gap > v.helpRange ? [1] : []).pending.length;
    };
    expect(at(v.helpRange - 0.1)).toBe(1);
    expect(at(v.helpRange + 0.1)).toBe(0);
  });
});

describe('effects', () => {
  rule('army.Spell Resistance', 'against spells', v => {
    const h = hold(mage([bolt], {}, { rules: 'Spell Resistance' }));
    expect(wounds(cast(h, [4, 1, 1, v.spellOn, v.spellOn - 1]), 1)).toBe(1);
  });
  rule('army.Shielded', 'does not help against spells', () => {
    expect(wounds(cast(hold(mage([bolt], {}, { rules: 'Shielded' })), [4, 3, 3]), 1)).toBe(2);
  });
  rule('special.Caster', 'weapon rules on spells work, and cover does not help', () => {
    const s = mage([{ ...bolt, rules: [{ n: 'AP', v: 1 }, { n: 'Surge' }] }]);
    s.terrain = [slab('ruin', 10, 18, 2, 2)];
    expect(wounds(cast(hold(s), [4, 6, 1, 4, 4, 5]), 1)).toBe(2);
  });
  rule('house.boon', 'lasts for one use', () => {
    // u0 gives itself Precise, then shoots with it this activation. Next time it is gone.
    const s = mage([gift('Precise')], { w: [weapon(24, 1)] });
    const h = cast(hold(s), [4], { targets: ['u0'] });
    expect(h.active?.stage).toBe('shoot');
    rig(3, 1);
    const r = reduce(h, { t: 'shoot', weapon: 0, target: 'u1' }, 0);
    expect(wounds(r, 1)).toBe(1);
    expect(r.units[0].boons).toEqual([]);
  });
  rule('house.boon', 'waits until it is needed', () => {
    const s = mage([gift('Slow', 'curse')], {}, { w: [] });
    const r = cast(hold(s), [4]);
    expect(r.units[1].boons.map(b => b.n)).toEqual(['Slow']);
    const max = V('action.advance').move - V('special.Slow').advance;
    const go = (d: number) => reduce(r, { t: 'activate', unit: 'u1', action: 'advance', to: { x: 10, y: 18 + d } }, 1);
    expect(() => go(max + 0.1)).toThrow();
    expect(go(max).units[1].boons).toEqual([]);
  });
  rule('house.boon', 'a unit that has the rule already is no target', () => {
    expect(hold(mage([gift('Precise')], { rules: 'Caster(1), Precise' })).active).toBeNull();
  });
  rule('special.Caster', 'several targets', () => {
    const s = mage([gift('Exposed', 'curse', 2)]);
    Object.assign(s.units[2].models[0], { x: 14, y: 18 });
    expect(cast(hold(s), [4], { targets: ['u1', 'u2'] }).units.map(u => u.boons.length)).toEqual([0, 1, 1]);
  });
  rule('special.Caster', 'teams bring their own spells or use the common ones', () => {
    const g = newGame([BUILTIN[1], BUILTIN[0]], ['A', 'B'], 1);
    expect(g.spells).toEqual([BUILTIN[1].spells, COMMON_SPELLS]);
  });
});
