import { expect, test } from 'vitest';
import { AIS, findAI } from '../../src/ai';
import { playMatch } from '../../src/ai/match';
import { actor, newGame, reduce } from '../../src/engine/game';
import { BUILTIN } from '../../src/data/teams';

test('the default opponent is the official one', () => {
  expect(AIS[0].id).toBe('official');
  expect(findAI('nonsense').id).toBe('official');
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
