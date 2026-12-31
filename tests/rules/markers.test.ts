import { expect, test } from 'vitest';
import { newGame, reduce, actor } from '../../src/engine/game';
import { official } from '../../src/ai/official';
import { tactical } from '../../src/ai/tactical';
import { BUILTIN } from '../../src/data/teams';
import { V, rig, rule } from '../helpers';

const ask = (deployLast: 0 | 1 | null = null) => newGame([BUILTIN[0], BUILTIN[1]], ['A', 'B'], 5, deployLast, 'random', null, true);

rule('house.marker-count', 'a player may roll or pick any number the roll could give', v => {
  const s = ask();
  expect(s.objectivesTotal).toBe(0);
  for (let n = v.least; n <= v.most; n++) expect(reduce(s, { t: 'markers', n }, 0).objectivesTotal).toBe(n);
  for (const n of [v.least - 1, v.most + 1, 3.5, NaN, '4' as unknown as number]) expect(() => reduce(s, { t: 'markers', n }, 0)).toThrow();
});
rule('mission.objectives', 'the roll is D3+2, and nobody places one before it is settled', v => {
  for (let d = 1; d <= 6; d++) {
    rig(d);
    const s = reduce(ask(), { t: 'markers', n: null }, 0);
    expect(s.objectivesTotal).toBe(Math.ceil(d / 2) + v.plus);
    expect(s.log.some(l => l.dice?.[0] === d)).toBe(true);
    expect(() => reduce(s, { t: 'markers', n: 3 }, actor(s))).toThrow();
  }
  expect(() => reduce(ask(), { t: 'objective', to: { x: 24, y: 24 } }, 0)).toThrow();
});
test('against a computer it is always the player who decides', () => {
  expect(actor(ask(1))).toBe(0);
  expect(actor(ask(0))).toBe(1);
  expect(V('house.marker-count')).toEqual({ least: 3, most: 5 });
});
test('both AIs can decide it too', () => {
  for (const ai of [official, tactical()]) expect(reduce(ask(), ai.choose(ask()), 0).objectivesTotal).toBeGreaterThan(0);
});
