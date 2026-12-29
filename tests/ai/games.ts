import { expect, test } from 'vitest';
import { AIS } from '../../src/ai';
import { playMatch } from '../../src/ai/match';
import { BUILTIN } from '../../src/data/teams';
import { referee } from './referee';

/** Whole refereed games for one home team. One file per team so they run in parallel. */
export function games(home: number) {
  const n = Number(import.meta.env.VITE_GAMES ?? 1);
  test.each(BUILTIN.map(t => [t.name, t] as const))(`${BUILTIN[home].name} v %s, refereed`, (_, away) => {
    for (let i = 0; i < n; i++) for (const [a, b] of [[0, 1], [1, 0]]) {
      const r = playMatch([AIS[a], AIS[b]], [BUILTIN[home], away], 1000 * i + home * 17 + a, referee);
      expect(r.score[0] + r.score[1]).toBeLessThanOrEqual(5);
    }
  });
}
