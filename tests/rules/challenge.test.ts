import { describe, expect, test } from 'vitest';
import { AIS } from '../../src/ai';
import { playMatch } from '../../src/ai/match';
import { meleeOut } from '../../src/ai/shared';
import { BUILTIN } from '../../src/data/teams';
import { expected, spellWounds } from '../../src/engine/combat';
import { newGame, reduce } from '../../src/engine/game';
import type { Bonuses, GameState, Player, Spell } from '../../src/engine/types';
import { charge, diceLeft, hold, rig, rule, scene, shoot, weapon, wounds, type Spec } from '../helpers';
import { referee } from '../ai/referee';

const bonus = (side: Player, ...on: ('activations' | 'tied' | 'losing')[]): Bonuses =>
  ({ side, activations: on.includes('activations'), tied: on.includes('tied'), losing: on.includes('losing') });
/** Gives the bonuses to a side, with this many objectives held by each. */
const held = (b: Bonuses, mine: number, theirs: number) => (s: GameState) => {
  s.challenge = { ...b, left: 0 };
  const own = (n: number, owner: Player | null) => Array.from({ length: n }, () => ({ x: 1, y: 24, owner }));
  s.objectives = [...own(mine, b.side), ...own(theirs, b.side ? 0 : 1), ...own(1, null)];
};

describe('to hit and to block', () => {
  // Quality 4+: a 3 only hits with +1. Then a 1 to block always fails.
  const hits = (die: number, tweak: (s: GameState) => void) => wounds(shoot({}, {}, die >= 4 ? [die, 1] : [die], tweak), 1);
  const helped = (die: number, tweak: (s: GameState) => void) => wounds(shoot({}, {}, [die, 1], tweak), 1);

  rule('solo.challenge.tied', 'to hit, only while tied and only for its own side', v => {
    const need = 4 - v.hit;
    expect(helped(need, held(bonus(0, 'tied'), 0, 0))).toBe(1);
    expect(helped(need, held(bonus(0, 'tied'), 2, 2))).toBe(1);
    expect(hits(need - 1, held(bonus(0, 'tied'), 1, 1))).toBe(0);
    for (const [a, b] of [[1, 0], [0, 1]]) expect(hits(need, held(bonus(0, 'tied'), a, b))).toBe(0);
    expect(hits(need, held(bonus(0, 'losing'), 1, 1))).toBe(0);
    expect(hits(need, held(bonus(1, 'tied'), 1, 1))).toBe(0);
  });
  rule('solo.challenge.tied', 'does not help to block', () => {
    expect(wounds(shoot({}, {}, [4, 3], held(bonus(1, 'tied', 'losing'), 1, 1)), 1)).toBe(1);
  });
  rule('solo.challenge.losing', 'to hit, only while behind', v => {
    const need = 4 - v.hit;
    expect(helped(need, held(bonus(0, 'losing'), 0, 1))).toBe(1);
    expect(hits(need - 1, held(bonus(0, 'losing'), 0, 1))).toBe(0);
    expect(hits(need, held(bonus(0, 'losing'), 1, 0))).toBe(0);
    expect(hits(need, held(bonus(0, 'tied'), 0, 1))).toBe(0);
  });
  rule('solo.challenge.losing', 'to block, only while behind', v => {
    const need = 4 - v.defense, behind = held(bonus(1, 'losing'), 0, 1);
    expect(wounds(shoot({}, {}, [4, need], behind), 1)).toBe(0);
    expect(wounds(shoot({}, {}, [4, need - 1], behind), 1)).toBe(1);
    expect(wounds(shoot({}, {}, [4, need], held(bonus(1, 'losing'), 1, 1)), 1)).toBe(1);
    expect(wounds(shoot({}, {}, [4, need], held(bonus(0, 'losing'), 1, 0)), 1)).toBe(1);
  });
  rule('solo.challenge.losing', 'a rolled 1 still fails', () => {
    const s = held(bonus(0, 'losing', 'tied'), 0, 1), t = held(bonus(1, 'losing'), 0, 1);
    expect(wounds(shoot({ q: 2 }, {}, [1], s), 1)).toBe(0);
    expect(wounds(shoot({}, { d: 2 }, [4, 1], t), 1)).toBe(1);
  });
  rule('solo.challenge.losing', 'also blocks Impact and Blast hits on neighbours', v => {
    const need = 4 - v.defense, behind = held(bonus(1, 'losing'), 0, 1);
    // Impact: one die to hit, one to block. Then the charger misses with its weapon, and may be struck back.
    const slam = (tweak?: (s: GameState) => void) => wounds(charge({ rules: 'Impact(1)', w: [weapon(0, 1)] }, {}, [2, need, 1], tweak), 1);
    expect(slam(behind)).toBe(0);
    expect(slam()).toBe(1);
    // One hit becomes two: one on each of two units standing close together.
    const boom = (tweak?: (s: GameState) => void) => {
      const s = scene({ p: 0, at: { x: 10, y: 10 }, w: [weapon(24, 1, 'Blast(2)')] }, { p: 1, at: { x: 10, y: 18 }, tough: 3 }, { p: 1, at: { x: 12.5, y: 18 }, tough: 3 });
      tweak?.(s);
      const h = hold(s);
      rig(4, need, need);
      const out = reduce(h, { t: 'shoot', weapon: 0, target: 'u1' }, 0);
      expect(diceLeft()).toBe(0);
      return [wounds(out, 1), wounds(out, 2)];
    };
    expect(boom(behind)).toEqual([0, 0]);
    expect(boom()).toEqual([1, 1]);
  });
  rule('solo.challenge.losing', 'the AIs count on it when they judge a fight', () => {
    const s = scene({ p: 0, at: { x: 10, y: 10 }, rules: 'Impact(2)' }, { p: 1, at: { x: 10, y: 18 } });
    const [u, t] = s.units, o = { melee: false, charging: false, hold: true };
    const spell: Spell = { name: 'Zap', cost: 1, kind: 'hits', range: 18, targets: 1, hits: 2, rules: [], gives: '' };
    const judge = () => [expected(s, u, u.def.weapons[0], 1, t, o), spellWounds(s, spell, t), meleeOut(s, u, t, true)];
    const plain = judge();
    held(bonus(0, 'losing'), 0, 1)(s);
    const mine = judge();
    expect(mine[0]).toBeCloseTo(plain[0] * (4 / 3));
    expect(mine[1]).toBe(plain[1]);
    held(bonus(1, 'losing'), 0, 1)(s);
    // It fails to block on 2 faces instead of 3.
    judge().forEach((x, i) => expect(x).toBeCloseTo(plain[i] * (2 / 3)));
  });
});

describe('extra activations', () => {
  const line = (p: Player, n: number): Spec[] => Array.from({ length: n }, (_, i) => ({ p, at: { x: 4 + i * 6, y: p ? 44 : 4 }, w: [weapon(0, 1)] }));
  const start = (mine: number, foes: number) => {
    const s = scene(...line(0, foes), ...line(1, mine));
    s.challenge = { ...bonus(1, 'activations'), left: 0 };
    return s;
  };
  const go = (s: GameState) => reduce(s, { t: 'activate', unit: s.units.find(u => u.owner === s.turn && !u.activated)!.id, action: 'hold' }, s.turn);

  rule('solo.challenge.activations', 'a D3 each time play passes to the AI', v => {
    for (let die = 1; die <= 6; die++) {
      let s = start(6, 6);
      rig(die);
      s = go(s);
      expect(diceLeft()).toBe(0);
      const n = Math.ceil(die / (6 / v.dieSize));
      for (let i = 0; i < n; i++) { expect(s.turn).toBe(1); s = go(s); }
      expect(s.turn).toBe(0);
      expect(s.units.filter(u => u.owner === 1 && u.activated)).toHaveLength(n);
      // And again the next time.
      rig(1);
      s = go(go(s));
      expect(diceLeft()).toBe(0);
      expect(s.turn).toBe(0);
    }
  });
  rule('solo.challenge.activations', 'stops when it runs out of units, and starts afresh next round', () => {
    let s = start(2, 3);
    rig(6);
    s = go(go(go(s)));
    expect(s.turn).toBe(0);
    s = go(go(s));
    expect(s.round).toBe(2);
    // The AI finished first, so it starts, with a new roll.
    expect(s.turn).toBe(1);
    expect(s.log.filter(l => / activates \d /.test(l.text))).toHaveLength(2);
  });
  rule('solo.challenge.activations', 'does not roll when it makes no difference', () => {
    const rolls = (s: GameState) => go(s).log.filter(l => l.dice).length;
    expect(rolls(start(1, 3))).toBe(0);
    expect(rolls(start(3, 1))).toBe(0);
    expect(rolls(start(3, 3))).toBe(1);
  });
});

test('without bonuses a game is the same as ever, and the choice never touches the dice', () => {
  const make = (b?: Bonuses) => newGame([BUILTIN[0], BUILTIN[1]], ['A', 'B'], 9, 1, 'random', b);
  expect(make().challenge).toBeNull();
  const { challenge, ...rest } = make(bonus(1, 'tied', 'losing', 'activations')), { challenge: none, ...plain } = make();
  expect(challenge).toMatchObject({ side: 1, tied: true, losing: true, activations: true, left: 0 });
  expect(none).toBeNull();
  expect(rest).toEqual(plain);
});

test.each([0, 1] as Player[])('whole games with every bonus follow the rules, for side %i', side => {
  let bursts = 0;
  for (let i = 0; i < 2; i++) playMatch([AIS[0], AIS[0]], [BUILTIN[i], BUILTIN[(i + 1) % 3]], 50 + i, (a, action, b) => {
    referee(a, action, b);
    if (b.challenge!.left > 0) bursts++;
  }, 'random', bonus(side, 'activations', 'tied', 'losing'));
  expect(bursts).toBeGreaterThan(0);
});
