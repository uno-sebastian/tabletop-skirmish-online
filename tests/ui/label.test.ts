import { expect, test } from 'vitest';
import { orbs, pennant, purse } from '../../src/ui/label';
import { spendTokens } from '../../src/engine/spells';
import { baseRadius } from '../../src/engine/rules';
import { scene } from '../helpers';

const caster = { rules: 'Caster(2)' };
/** U0 casts. Of the other side, U1 and U2 are near enough to resist, U3 is not. */
const table = () => {
  const s = scene({ p: 0, at: { x: 4, y: 4 }, ...caster }, { p: 1, at: { x: 4, y: 18 }, ...caster }, { p: 1, at: { x: 4, y: 10 }, ...caster }, { p: 1, at: { x: 40, y: 40 }, ...caster });
  [3, 1, 2, 5].forEach((n, i) => { s.units[i].tokens = n; });
  return s;
};

test('says whose tokens can be spent, and whose are too far away', () => {
  const s = table(), name = (i: number) => s.units[i].def.name;
  expect(purse(s, s.units[0], 1)).toBe(`You can spend 3 tokens: ${name(2)} has 2, ${name(1)} has 1. The closest pays first. Too far away to help, over 18": ${name(3)} with 5.`);
  // And so it does.
  spendTokens(s, s.units[0], 1, 2);
  expect(s.units.map(u => u.tokens)).toEqual([3, 1, 0, 5]);
  expect(purse(s, s.units[0], 1)).toContain(`You can spend 1 token: ${name(1)} has 1. Too far`);
});

test('the price of the spell is taken off first', () => {
  const s = table(), u = s.units[0];
  expect(purse(s, u, 0, 1)).toBe(`You can spend 2 more: ${u.def.name} has 2.`);
});

test('only Casters get dots, one for each token', () => {
  const s = table(), u = s.units[0], dots = () => orbs(u).match(/<s>/g)?.length ?? 0;
  expect(dots()).toBe(3);
  u.tokens = 0;
  expect(orbs(u)).toContain('class="none"');
  // A state from another player can hold any number.
  u.tokens = 1e9;
  expect(dots()).toBe(6);
  u.tokens = 0; u.def.rules = [];
  expect(orbs(u)).toBe('');
});

test('a little flag for units in range of an objective, by the same distance that counts at the end of the round', () => {
  const s = scene({ p: 0, at: { x: 10, y: 10 } }), u = s.units[0], r = baseRadius(u.def), sign = (x = 10) => pennant(s, u, [{ x, y: 10 }]);
  s.objectives = [{ x: 10 + r + 3, y: 10, owner: null }, { x: 30, y: 10, owner: 1 }];
  expect(sign()).toContain('data-hint="In range of objective 1"');
  expect(sign()).toContain('counts at the end of the round');
  expect(sign(9.9)).toBe('');
  // Where it might go counts, not where it stands.
  expect(sign(30)).toContain('objective 2"');
  s.objectives[1].x = 16;
  expect(sign(13)).toContain('objective 1 and 2"');
  expect(pennant(s, u, [])).toBe('');
  u.shaken = true;
  expect(sign()).toContain('idle');
  expect(sign()).toContain('Shaken');
  u.shaken = false; u.ambushRound = s.round;
  expect(sign()).toContain('arrived this round');
});
