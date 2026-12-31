import { expect, test } from 'vitest';
import { AIS, MENU, findAI } from '../../src/ai';
import { playMatch } from '../../src/ai/match';
import { actor, newGame, reduce } from '../../src/engine/game';
import { BUILTIN } from '../../src/data/teams';
import { cautious, easy, aggressive } from '../../src/ai/levels';
import { tactical } from '../../src/ai/tactical';
import { referee } from './referee';

test('the default opponent is the official one', () => {
  expect(AIS[0].id).toBe('official');
  // Many tests play these two against each other by their place in the list.
  expect(AIS[1].id).toBe('tactical');
  expect(findAI('nonsense').id).toBe('official');
});

test('every opponent is in the menu once, under its own name', () => {
  expect([...MENU].sort((a, b) => (a.id < b.id ? -1 : 1))).toEqual([...AIS].sort((a, b) => (a.id < b.id ? -1 : 1)));
  for (const k of ['id', 'name', 'blurb'] as const) expect(new Set(AIS.map(a => a[k])).size).toBe(AIS.length);
});

test.each([easy, cautious, aggressive].map((a, i) => [a.id, a, i] as const))('%s plays a whole game by the rules, and not as Tactical would', (_, ai, i) => {
  const plain = tactical();
  let other = 0;
  playMatch([ai, AIS[0]], [BUILTIN[i], BUILTIN[(i + 1) % 3]], 300 + i, (a, action, b) => {
    referee(a, action, b);
    if (actor(a) === 0 && action.t === 'activate' && JSON.stringify(plain.choose(a)) !== JSON.stringify(action)) other++;
  });
  expect(other).toBeGreaterThan(0);
});

test('Easy also deploys, shoots and casts without a plan', () => {
  const plain = tactical(), odd = { deploy: 0, shoot: 0, cast: 0 };
  // Mire Brood has a caster.
  playMatch([easy, AIS[0]], [BUILTIN.find(t => t.id === 'mire')!, BUILTIN[0]], 1, (a, action, b) => {
    referee(a, action, b);
    if (actor(a) === 0 && action.t in odd && JSON.stringify(plain.choose(a)) !== JSON.stringify(action)) odd[action.t as keyof typeof odd]++;
  });
  for (const n of Object.values(odd)) expect(n).toBeGreaterThan(0);
});

test('the same seed always gives the same game', () => {
  const go = () => { const r = playMatch([AIS[0], AIS[1]], [BUILTIN[0], BUILTIN[1]], 77); return [r.winner, r.score, r.actions]; };
  expect(go()).toEqual(go());
});

test.each(AIS.map(a => [a.id, a] as const))('%s never changes the state it is given or the dice', (_, ai) => {
  let s = newGame([BUILTIN[1], BUILTIN[2]], ['A', 'B'], 5);
  for (let i = 0; i < 40 && s.phase !== 'over'; i++) {
    const copy = JSON.stringify(s), a = ai.choose(s);
    expect(JSON.stringify(s)).toBe(copy);
    s = reduce(s, a, actor(s));
  }
});
