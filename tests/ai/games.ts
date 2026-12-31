import { expect, test } from 'vitest';
import { AIS } from '../../src/ai';
import { playMatch } from '../../src/ai/match';
import { BUILTIN } from '../../src/data/teams';
import { referee } from './referee';

/**
 * Whole refereed games for one home team. One file per team so they run in parallel.
 * The teams form a ring: each hosts only the next one, so every team plays at home and away with both AIs.
 * VITE_PAIRS=all plays every team against every team, and VITE_GAMES=5 plays five boards per pairing.
 */
export function games(home: number) {
  const n = Number(import.meta.env.VITE_GAMES ?? 1), all = import.meta.env.VITE_PAIRS === 'all';
  const away = all ? BUILTIN : [BUILTIN[(home + 1) % BUILTIN.length]];
  test.each(away.map(t => [t.name, t] as const))(`${BUILTIN[home].name} v %s, refereed`, (_, away) => {
    for (let i = 0; i < n; i++) for (const [a, b] of [[0, 1], [1, 0]]) {
      const r = playMatch([AIS[a], AIS[b]], [BUILTIN[home], away], 1000 * i + home * 17 + a, referee);
      expect(r.score[0] + r.score[1]).toBeLessThanOrEqual(5);
    }
  });
}
